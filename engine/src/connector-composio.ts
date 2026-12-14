import { setTimeout as wait } from "node:timers/promises";
import { checkedMetadata, vaultRequest, type SecretSource } from "./agent-vault-transport";
import { OmpError } from "./harness/omp/client";

export type ComposioAccount = { accountId: string; configId: string };
type Routing = { id: string; user_id: string; status: string; is_disabled: boolean;
  toolkit: { slug: string }; auth_config: { id: string; is_disabled: boolean } };
type Action = { slug: string; name: string; description: string; toolkit: { slug: string }; input_parameters: Record<string, unknown> };
type SessionConfig = {
  user_id: string; toolkits?: { enabled?: string[] }; instant: false | object;
  connected_accounts?: Record<string, string[]>; auth_configs?: Record<string, string>;
  tools?: Record<string, { enabled?: string[] }>; manage_connections?: { enabled?: boolean };
  workbench?: { enable?: boolean }; proxy_execute?: { enable?: boolean };
};
const validId = (value: string) => typeof value === "string" && /^[\w-]{1,200}$/.test(value);
const toolkitSlug = (value: string) => typeof value === "string" && /^[a-z][a-z0-9_-]{0,71}$/.test(value) && value !== "composio";
const only = (list: string[] | undefined, expected: string) => Array.isArray(list) && list.length === 1 && list[0] === expected;

export async function searchComposio(source: SecretSource, query: string, signal: AbortSignal) {
  const params = new URLSearchParams({ limit: "25", search: query.slice(0, 100), sort_by: "usage" });
  const page = await vaultRequest<{ items: { slug: string; name: string }[] }>(source, "toolkits?" + params, signal);
  return checkedMetadata(page.items.filter(item => toolkitSlug(item.slug) && typeof item.name === "string")
    .slice(0, 25).map(item => ({ slug: item.slug, name: item.name.slice(0, 80) })), source);
}

async function session<T>(source: SecretSource, toolkit: string, signal: AbortSignal, work: (base: string) => Promise<T>,
  account?: ComposioAccount, action?: string) {
  if (!toolkitSlug(toolkit)) throw new OmpError("Choose a Composio toolkit.");
  const created = await vaultRequest<{ session_id: string; config: SessionConfig }>(source, "tool_router/session", signal, "POST", {
    user_id: source.userId, toolkits: { enable: [toolkit] }, instant: false,
    manage_connections: { enable: false }, workbench: { enable: false }, proxy_execute: { enable: false },
    ...(account && { connected_accounts: { [toolkit]: [account.accountId] }, auth_configs: { [toolkit]: account.configId },
      multi_account: { enable: true, require_explicit_selection: true } }),
    ...(action && { tools: { [toolkit]: { enable: [action] } } }),
  });
  if (!validId(created.session_id)) throw new OmpError("Composio did not create a session.");
  const base = "tool_router/session/" + created.session_id;
  try {
    // The API normalizes request allowlists from "enable" to "enabled" in the session receipt.
    const config = created.config;
    if (config?.user_id !== source.userId || !only(config.toolkits?.enabled, toolkit) ||
        config.instant !== false || config.workbench?.enable || config.proxy_execute?.enable || config.manage_connections?.enabled ||
        account && (!only(config.connected_accounts?.[toolkit], account.accountId) || config.auth_configs?.[toolkit] !== account.configId) ||
        action && !only(config.tools?.[toolkit]?.enabled, action)) {
      throw new OmpError("Composio did not confirm the requested account and permissions. Nothing was sent to the app.");
    }
    signal.throwIfAborted();
    return await work(base);
  } finally {
    if (!signal.aborted) await vaultRequest(source, base, AbortSignal.any([signal, AbortSignal.timeout(2500)]), "DELETE").catch(() => undefined);
  }
}

export async function revokeComposio(source: SecretSource, toolkit: string, account: ComposioAccount, signal: AbortSignal) {
  const current = await accountState(source, toolkit, account.accountId, signal);
  if (current.configId !== account.configId) throw new OmpError("The linked account changed. Check this connection in Composio.");
  if (current.status === "REVOKED") return;
  const result = await vaultRequest<{ connected_account: { id: string; status: string } }>(
    source, "connected_accounts/" + account.accountId + "/revoke", signal, "POST");
  if (result.connected_account?.id !== account.accountId || result.connected_account.status !== "REVOKED") {
    throw new OmpError("Composio did not confirm revocation.");
  }
}

async function accountState(source: SecretSource, toolkit: string, id: string, signal: AbortSignal) {
  const account = await vaultRequest<Routing>(source, "connected_accounts/" + id, signal);
  if (account.id !== id || account.user_id !== source.userId || account.toolkit?.slug !== toolkit ||
      account.is_disabled !== false || account.auth_config?.is_disabled !== false || !validId(account.auth_config.id)) {
    throw new OmpError("This Composio account does not match the linked project and toolkit. Reconnect it in Settings.");
  }
  return { status: account.status, configId: account.auth_config.id };
}

export async function connectComposio(source: SecretSource, toolkit: string, browser: (url: URL) => void, signal: AbortSignal) {
  return session(source, toolkit, signal, async base => {
    const link = await vaultRequest<{ redirect_url: string; connected_account_id: string }>(source, base + "/link", signal, "POST", { toolkit });
    const accountId = link.connected_account_id;
    const url = new URL(link.redirect_url);
    if (!validId(accountId) || !["https://connect.composio.dev", "https://app.composio.dev", "https://backend.composio.dev"].includes(url.origin)
      || url.username || url.password) throw new OmpError("Composio did not return a valid sign-in link.");
    browser(url);
    while (!signal.aborted) {
      await wait(1400, undefined, { signal });
      const { status, configId } = await accountState(source, toolkit, accountId, signal);
      if (status === "ACTIVE") return { accountId, configId };
      if (!["INITIATED", "INITIALIZING"].includes(status)) break;
    }
    throw new OmpError("Composio sign-in did not finish. Try connecting again.");
  });
}

export async function composioTools(source: SecretSource, toolkit: string, account: ComposioAccount, signal: AbortSignal,
  filter: { name?: string; query?: string; cursor?: string } = {}) {
  const state = await accountState(source, toolkit, account.accountId, signal);
  if (state.status !== "ACTIVE" || state.configId !== account.configId) throw new OmpError("This account is no longer active. Reconnect it in Settings.");
  const params = new URLSearchParams({ toolkit_slug: toolkit, limit: "50", include_deprecated: "false" });
  if (filter.name) params.set("tool_slugs", filter.name);
  if (filter.query) params.set("search", filter.query);
  if (filter.cursor) params.set("cursor", filter.cursor);
  const page = await vaultRequest<{ items: Action[]; total_items: number; next_cursor?: string }>(source, "tools?" + params, signal);
  const tools = page.items.filter(item => item.toolkit?.slug === toolkit && /^[A-Z][A-Z0-9_]{1,159}$/.test(item.slug) && !item.slug.startsWith("COMPOSIO_"))
    .map(item => ({ name: item.slug, title: item.name, description: item.description?.slice(0, 400), inputSchema: item.input_parameters }));
  return checkedMetadata({ tools, total: page.total_items ?? tools.length, cursor: page.next_cursor ?? undefined }, source);
}

export async function executeComposio(source: SecretSource, toolkit: string, account: ComposioAccount,
  name: string, args: Record<string, unknown>, signal: AbortSignal) {
  const { tools } = await composioTools(source, toolkit, account, signal, { name });
  if (!tools.some(tool => tool.name === name)) throw new OmpError("Choose an action offered by this toolkit.");
  return session(source, toolkit, signal, async base => {
    const state = await accountState(source, toolkit, account.accountId, signal);
    if (state.status !== "ACTIVE" || state.configId !== account.configId) throw new OmpError("This account changed. Reconnect it in Settings.");
    const result = await vaultRequest<{ result_type: string; data: unknown; error?: string | null }>(source, base + "/execute", signal, "POST",
      { tool_slug: name, account: account.accountId, arguments: args, enable_auto_workbench_offload: false });
    if (result.result_type !== "completed" || result.error) throw new OmpError("Composio did not complete this action. Check the account and permissions before retrying.");
    return result.data;
  }, account, name);
}
