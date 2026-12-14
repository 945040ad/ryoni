import { randomUUID } from "node:crypto";
import type { VaultEvent, VaultRequest, VaultState } from "../../desktop/src/agent-vault-api";
import type { BotAppConnection, ConnectorTarget } from "../../desktop/src/connector-app-api";
import type { ConversationApproval } from "../../desktop/src/conversation-tools-api";
import { controllerBotId } from "../../desktop/src/model";
import { approveConversationAction } from "./conversation-approvals";
import { composioTools, connectComposio, executeComposio, revokeComposio, searchComposio, type ComposioAccount } from "./connector-composio";
import { boundedResult, checkedMetadata, checkedSecret, checkSession, expiry, newSource, safeOutput, sessionSignal, vaultRequest, type SecretSource } from "./agent-vault-transport";
import { matchesProject, projectVariables } from "./project-policy";
import { runProjectTool } from "./project-tool";
import { vaultStore } from "./agent-vault-store";
import { OmpError } from "./harness/omp/client";

type Link = BotAppConnection & { vaultId: string; account?: ComposioAccount };
type Data = { sources: SecretSource[]; apps: Link[]; events: VaultEvent[] };
type Origin = ConversationApproval["origin"];
const changed = () => new OmpError("Vault access changed. Check the account and request permission again.");
const metadata = ({ account: _account, ...app }: Link): BotAppConnection => app;
const event = (resource: string, action: string, actor = "Owner", outcome: VaultEvent["outcome"] = "changed"): VaultEvent =>
  ({ resource, action, actor, outcome, at: Date.now() });
const record = (data: Data, item: VaultEvent) => ({ ...data, events: [item, ...data.events].slice(0, 100) });

export function openAgentVault(botExists: (id: string) => boolean) {
  const store = vaultStore<Data>(() => ({ sources: [], apps: [], events: [] }));
  const revisions = new Map<string, AbortController>();
  const revoking = new Set<string>();

  function update(change: (data: Data) => Data, changedId?: string) {
    store.update(change);
    if (changedId) {
      revisions.get(changedId)?.abort();
      revisions.delete(changedId);
    }
  }
  function scope(signal: AbortSignal, sourceId: string, linkId?: string) {
    // A rotated project invalidates all its accounts. Editing one link leaves unrelated approvals intact.
    const signals = [signal, store.signal()];
    for (const id of [sourceId, linkId]) {
      if (!id) continue;
      const revision = revisions.get(id) ?? new AbortController();
      revisions.set(id, revision);
      signals.push(revision.signal);
    }
    return sessionSignal(sourceFor(sourceId), AbortSignal.any(signals));
  }
  function list() { return store.peek()?.apps.map(metadata) ?? []; }
  function sourceFor(id: string) {
    const source = store.peek()?.sources.find(row => row.id === id);
    if (!source) throw changed();
    return source;
  }
  function project(id: string) {
    const source = sourceFor(id);
    if (source.kind !== "composio") throw new OmpError("Choose a Composio project from Agent Vault.");
    return source;
  }
  function granted(app: Link, target: ConnectorTarget) {
    const source = store.peek()?.sources.find(row => row.id === app.vaultId);
    if (!source || source.sessionExpiresAt && source.sessionExpiresAt <= Date.now()) return false;
    if (source.project) {
      if (target.kind === "project" && !matchesProject(target.cwd, source.project.directory)) return false;
      if (source.project.mcpTool && !source.inputSchema) return false;
    }
    return app.enabled && (target.kind === "project" ? app.projectAccess || !!target.chatId && !!app.chatIds?.includes(target.chatId) :
      target.id !== controllerBotId && botExists(target.id) && app.botIds.includes(target.id));
  }
  function allowed(target: ConnectorTarget, id: string) {
    const app = store.peek()?.apps.find(row => row.id === id);
    if (!app || !granted(app, target)) throw changed();
    return app;
  }

  async function manage(owner: string, request: VaultRequest, legacy: string[], clear: () => Promise<void>): Promise<VaultState> {
    let variables: string[] | undefined;
    let discoveredTools: string[] | undefined;
    if (request.action === "unlock" || request.action === "create") await store.open(owner, request.passphrase, request.action === "create");
    else if (request.action !== "status") {
      store.requireOwner(owner);
      if (request.action === "lock") store.lock();
      else if (request.action === "schema") {
        variables = await projectVariables(request.directory);
        store.requireOwner(owner);
      } else if (request.action === "discover") {
        const source = newSource({ name: "MCP discovery", kind: "project", storage: "local", secret: randomUUID(),
          method: "GET", auth: "bearer", endpoint: "https://discovery.invalid/list",
          project: { ...request.project, variable: request.project?.variable || "DISCOVERY_TOKEN", mcpTool: "discover" } });
        const signal = AbortSignal.any([store.signal(), AbortSignal.timeout(12_000)]);
        const attempt = event("Local MCP", "List tools", "Owner", "unconfirmed");
        update(data => record(data, attempt));
        try {
          discoveredTools = await runProjectTool(source, undefined, signal, true);
          signal.throwIfAborted();
        } finally {
          if (store.peek()?.events.includes(attempt)) update(data => ({
            ...data, events: data.events.map(row => row === attempt ? { ...row, outcome: discoveredTools ? "allowed" : "failed" } : row),
          }));
        }
      } else if (request.action === "check") {
        await check(request.id);
      } else if (request.action === "import") {
        update(data => {
          const sources = [...data.sources];
          for (const secret of new Set(legacy)) {
            if (sources.some(item => item.kind === "composio" && item.storage === "local" && item.secret === secret)) continue;
            sources.push(newSource({ name: "Imported Composio " + (sources.length + 1), kind: "composio", storage: "local", secret }));
          }
          return record({ ...data, sources }, event("Composio", "Imported project keys"));
        });
        await clear();
        legacy = [];
      } else if (request.action === "save") {
        const source = newSource(request.input);
        update(data => {
          if (data.sources.length >= 100) throw new OmpError("Remove an unused credential first.");
          if (data.sources.some(item => item.name.toLowerCase() === source.name.toLowerCase())) throw new OmpError("Choose a different name for this credential.");
          const apps = [...data.apps];
          if (source.kind !== "composio") apps.push({
            id: randomUUID(), vaultId: source.id, app: source.kind, route: "vault", name: source.name, host: new URL(source.endpoint!).host,
            projectPath: source.project?.directory,
            enabled: true, projectAccess: false, botIds: [], toolCount: 1,
          });
          return record({ ...data, apps, sources: [...data.sources, source] }, event(source.name, "Added"));
        });
      } else if (request.action === "revoke") {
        await revoke(request.id);
      } else if (request.action === "remove" || request.action === "rotate") {
        const old = sourceFor(request.id);
        update(data => request.action === "remove" ?
          record({ ...data, sources: data.sources.filter(item => item !== old), apps: data.apps.filter(item => item.vaultId !== old.id) },
            event(old.name, "Removed with grants")) :
          record({ ...data, sources: data.sources.map(item => item !== old ? item : {
            ...old, secret: checkedSecret(request.secret), verifiedAt: undefined, inputSchema: undefined,
            sessionExpiresAt: old.storage === "infisical" ? expiry(request.sessionExpiresAt) : undefined,
          }) }, event(old.name, old.storage === "infisical" ? "Renewed session" : "Replaced credential")), old.id);
      } else throw new OmpError("Choose a vault action.");
    }
    const state = store.state(owner);
    const data = state.status === "open" ? store.peek() : undefined;
    return { ...state, variables, discoveredTools, sources: data?.sources.map(({ secret: _secret, ca: _ca, userId: _user, inputSchema: _schema, ...source }) => source) ?? [],
      apps: data?.apps.map(metadata) ?? [], events: data?.events ?? [], previousKeys: new Set(legacy).size };
  }

  async function check(id: string) {
    const source = sourceFor(id);
    const signal = scope(AbortSignal.timeout(12_000), id);
    const action = source.project ? source.project.mcpTool ? "Inspect MCP tool" : "Run command once" :
      source.storage === "infisical" ? "Verify session" : "Check connection";
    const attempt = event(source.name, action, "Owner", "unconfirmed");
    update(data => record(data, attempt));
    let inputSchema: Record<string, unknown> | undefined;
    let success = false;
    try {
      if (source.project) {
        const result = await runProjectTool(source, undefined, signal);
        if (source.project.mcpTool) {
          if (JSON.stringify(result).length > 24000) throw new OmpError("This MCP tool has a schema too large to share with a chat.");
          inputSchema = checkedMetadata(result, source).inputSchema;
        }
      } else if (source.storage === "infisical") await checkSession(source, signal);
      else if (source.kind === "composio") await searchComposio(source, "", signal);
      else if (source.method === "GET") await vaultRequest(source, "", signal);
      else throw new OmpError("POST services are checked only when you approve a request.");
      signal.throwIfAborted();
      success = true;
    } finally {
      if (store.peek()?.events.includes(attempt)) update(data => ({
        ...data, sources: data.sources.map(item => item !== source ? item : {
          ...source, verifiedAt: success ? Date.now() : undefined, inputSchema: success ? inputSchema : undefined,
        }), events: data.events.map(row => row === attempt ? { ...row, outcome: success ? "allowed" : "failed" } : row),
      }));
    }
  }

  async function connect(id: string, toolkit: string, name: string, botId: string | undefined, replaceId: string | undefined,
    browser: (url: URL) => void, received: () => void, parent: AbortSignal) {
    const source = project(id);
    if (replaceId && revoking.has(replaceId)) throw changed();
    const signal = scope(parent, id, replaceId);
    if (botId === controllerBotId) throw new OmpError("Choose a worker bot for this account.");
    const account = await connectComposio(source, toolkit, browser, signal);
    received();
    const { total } = await composioTools(source, toolkit, account, signal);
    signal.throwIfAborted();
    const linked: Link = { id: replaceId ?? randomUUID(), app: toolkit, route: "composio", name, host: "backend.composio.dev",
      vaultId: id, account, toolCount: total, checkedAt: Date.now(), enabled: true, botIds: botId ? [botId] : [], projectAccess: false };
    update(data => {
      if (botId && !botExists(botId)) throw changed();
      if (data.apps.length >= 160 && !replaceId) throw new OmpError("Remove an unused connection first.");
      if (replaceId && !data.apps.some(row => row.id === replaceId && row.app === toolkit && row.route === "composio")) throw changed();
      return record({ ...data, sources: data.sources.map(row => row.id === id && row.storage === "local" ? { ...row, verifiedAt: Date.now() } : row),
        apps: [...data.apps.filter(row => row.id !== linked.id), linked] },
        event(name, replaceId ? "Reconnected · grants reset" : "Connected"));
    }, replaceId);
    return linked.id;
  }

  async function revoke(id: string) {
    const link = store.peek()?.apps.find(item => item.id === id);
    if (!link?.account || revoking.has(id)) throw changed();
    const source = project(link.vaultId);
    const attempt = event(link.name, "Revoke at provider", "Owner", "unconfirmed");
    // Stop in-flight work before requesting remote revocation. Keep the link paused on any ambiguous outcome.
    update(data => record({ ...data, apps: data.apps.map(item => item === link ? { ...item, enabled: false } : item) }, attempt), id);
    const signal = scope(AbortSignal.timeout(18_000), source.id, id);
    revoking.add(id);
    try {
      await revokeComposio(source, link.app, link.account, signal);
      signal.throwIfAborted();
      update(data => ({ ...data, apps: data.apps.filter(item => item.id !== id),
        events: data.events.map(row => row === attempt ? { ...row, action: "Revoked in Composio", outcome: "changed" } : row) }), id);
    } catch {
      if (store.peek()?.sources.includes(source)) store.update(data => ({ ...data,
        events: data.events.map(row => row === attempt ? { ...row, outcome: "failed" } : row) }), false);
      throw new OmpError("Revocation could not be confirmed. Access is paused in Ryoni. Check the connection in Composio and revoke access at the provider.");
    } finally { revoking.delete(id); }
  }

  function changeLink(id: string, action: "access" | "enabled" | "disconnect", enabled = false, target?: ConnectorTarget) {
    if (revoking.has(id)) throw changed();
    update(data => {
      const item = data.apps.find(row => row.id === id);
      if (!item || typeof enabled !== "boolean") throw changed();
      let next = item;
      let detail = "";
      if (action === "access") {
        if (target?.kind === "project" && target.chatId !== undefined) {
          const chat = target.chatId;
          if (typeof chat !== "string" || !/^[a-z0-9][a-z0-9_:-]{2,119}$/i.test(chat) || item.projectAccess) throw new OmpError("Choose one project chat.");
          const ids = item.chatIds ?? [];
          next = { ...item, chatIds: enabled ? [...new Set([...ids, chat])] : ids.filter(id => id !== chat) };
          detail = "chat " + chat.slice(0, 10);
        } else if (target?.kind === "project") {
          next = { ...item, projectAccess: enabled, chatIds: [] };
          detail = "project chats";
        } else if (target?.kind === "bot" && target.id !== controllerBotId && botExists(target.id)) {
          next = { ...item, botIds: enabled ? [...new Set([...item.botIds, target.id])] : item.botIds.filter(bot => bot !== target.id) };
          detail = target.id;
        } else throw new OmpError("Choose project chats or a worker bot.");
        detail = (enabled ? "Granted to " : "Revoked from ") + detail;
      } else if (action === "enabled") {
        next = { ...item, enabled };
        detail = enabled ? "Resumed" : "Paused";
      } else {
        if (item.route !== "composio") throw new OmpError("Remove this credential in Agent Vault.");
        return record({ ...data, apps: data.apps.filter(row => row !== item) }, event(item.name, "Disconnected"));
      }
      return record({ ...data, apps: data.apps.map(row => row === item ? next : row) }, event(item.name, detail));
    }, id);
  }

  async function inspect(id: string, parent: AbortSignal, filter: { query?: string; cursor?: string; name?: string } = {}) {
    const item = store.peek()?.apps.find(app => app.id === id && app.enabled);
    if (!item) throw changed();
    const signal = scope(parent, item.vaultId, id);
    const source = sourceFor(item.vaultId);
    if (item.account) {
      const result = await composioTools(source, item.app, item.account, signal, filter);
      signal.throwIfAborted();
      return result;
    }
    if (source.project) {
      return { tools: [{ name: source.project.mcpTool ?? "run", title: source.name,
        description: "Approved project tool · " + source.method + " " + source.endpoint,
        inputSchema: source.inputSchema ?? { type: "object", additionalProperties: false } }], total: 1, cursor: undefined };
    }
    return { tools: [{ name: "request", title: source.name, description: source.method + " " + source.endpoint,
      inputSchema: { type: "object", additionalProperties: source.method === "POST" } }], total: 1, cursor: undefined };
  }

  async function run(id: string, target: ConnectorTarget, origin: Origin, input: Record<string, unknown>, name: string,
    args: Record<string, unknown>, parent: AbortSignal) {
    const app = allowed(target, id);
    const signal = scope(parent, app.vaultId, id);
    const source = sourceFor(app.vaultId);
    if (input.action === "tools") {
      const page = await inspect(id, signal, { query: typeof input.query === "string" ? input.query.slice(0, 100) : undefined,
        cursor: typeof input.cursor === "string" ? input.cursor.slice(0, 2048) : undefined, name: name || undefined });
      allowed(target, id);
      const summary = { tools: page.tools.map(({ name, title, description }) => ({ name, title, description })),
        cursor: page.cursor, hint: "Set tool to one exact name with action tools for its input schema." };
      const result = safeOutput(page, source);
      return result.length <= 28000 ? result : boundedResult(safeOutput(summary, source));
    }
    const immutable = JSON.stringify(args);
    const reviewed = immutable.replace(/\p{Cf}/gu, char => char.split("").map(unit =>
      "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0")).join(""));
    if (input.action !== "call" || reviewed.length > 7500 || !name ||
      (app.account ? !/^(?!COMPOSIO_)[A-Z][A-Z0-9_]{1,159}$/.test(name) :
        source.project ? name !== (source.project.mcpTool ?? "run") || !source.project.mcpTool && Object.keys(args).length :
        name !== "request" || source.method === "GET" && Object.keys(args).length)) {
      throw new OmpError("Choose a listed tool and arguments that fit the approval.");
    }
    const actor = target.kind === "bot" ? target.id : "Chat " + origin.id.slice(0, 10);
    const action = app.account ? name : source.project ? source.project.mcpTool ?? "Run command" : source.method!;
    let outcome: VaultEvent["outcome"] = "denied";
    const attempt = event(app.name, action, actor, "unconfirmed");
    try {
      const destination = app.account ? source.name + " · " + app.app + " · " + app.id.slice(0, 8) : source.project ?
        ["Run on this machine", source.project.directory, source.project.command,
          source.project.variable + " → " + source.method + " " + source.endpoint, "Only run trusted code. This is not a sandbox."].join("\n") : source.endpoint;
      await approveConversationAction({ action: "vault", target: app.name, origin, projectTool: source.project && {
        ...source.project, method: source.method!, endpoint: source.endpoint!,
        header: source.auth === "bearer" ? "Authorization" : "X-API-Key", arguments: immutable === "{}" ? undefined : reviewed,
      },
        detail: destination + "\n" + action + (immutable === "{}" ? "" : "\n" + reviewed) }, signal);
      signal.throwIfAborted();
      allowed(target, id);
      // Keep a receipt even if the service accepts a write just before Ryoni exits.
      store.update(data => record(data, attempt));
      outcome = "failed";
      const result = app.account ? await executeComposio(source, app.app, app.account, name, JSON.parse(immutable), signal) :
        source.project ? await runProjectTool(source, JSON.parse(immutable), signal) :
        await vaultRequest(source, "", signal, source.method!, source.method === "POST" ? JSON.parse(immutable) : undefined);
      signal.throwIfAborted();
      allowed(target, id);
      const output = boundedResult(safeOutput(result, source));
      outcome = "allowed";
      return output;
    } finally {
      if (store.peek()?.sources.some(item => item.id === source.id)) {
        store.update(data => {
          if (outcome === "denied") return record(data, { ...attempt, outcome });
          return { ...data,
            apps: data.apps.map(row => row.id === id && outcome === "allowed" ? { ...row, lastUsedAt: Date.now() } : row),
            events: data.events.map(row => row === attempt ? { ...row, outcome } : row) };
        }, outcome === "allowed");
      }
    }
  }
  return { manage, run, inspect, connect, changeLink, list, grantSignal: scope, requireOwner: store.requireOwner, lock: store.lock,
    owned: (owner: string) => store.state(owner).status === "open",
    search: (id: string, query: string) => searchComposio(project(id), query, scope(AbortSignal.timeout(12_000), id)),
    available: (target: ConnectorTarget) => store.peek()?.apps.filter(row => granted(row, target)).map(metadata) ?? [] };
}
