import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ryoniProviders, type HarnessRequest, type RyoniProvider } from "../../../../desktop/src/harness/harness-api";
import { sdkModule } from "./sdk";
import { fileCredentials } from "./signin-store";
import { importPiSignIns } from "./signin";
import { homedir } from "node:os";
import { engineHome } from "../../paths";
import { rememberSecret } from "../../secret-mask";
import { record, string, type Choice, type HarnessProbe } from "../adapter";
import { OmpError } from "../omp/client";
import { poolChain, poolConfigured, poolModelsFor, readPool, setDirectTester, setPaid, setupPool, startPool } from "./pool";
import { extraProviders, featured, freeTwin, modelsDevReady, needsMore, newestFirst, setupCatalog, signup } from "./catalog";
import { failover } from "./pool-direct";
import type { CatalogEntry } from "../../../../desktop/src/harness/harness-api";

export const loadSdk = (): Promise<typeof import("@earendil-works/pi-coding-agent")> => sdkModule("pi-coding-agent");
const loadModels = (): Promise<typeof import("@earendil-works/pi-ai")> => sdkModule("pi-ai");

export const agentDir = join(engineHome, "harness", "ryoni");
const file = join(agentDir, "providers.json");
// Claude and ChatGPT sign-ins live apart from the API keys, and from pi's
const credentialsFile = join(agentDir, "credentials.json");
export const signIns = fileCredentials(credentialsFile);
const signedIn = (): string[] => { try { return Object.keys(JSON.parse(readFileSync(credentialsFile, "utf8"))); } catch { return []; } };
type Change = Extract<HarnessRequest, { op: "harness-connect" | "harness-disconnect" }>;
type Local = { baseUrl: string; model: string; contextWindow: number };
type Providers = { [id: string]: string | Local | undefined; local?: Local };
const keyOf = (config: Providers, id: string) => typeof config[id] === "string" ? config[id] as string : undefined;
// a provider id as pi and models.dev write them; "pool" is the model pool's own page
const providerId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) && id !== "pool";
const providerIds = (config: Providers) => Object.keys(config) as RyoniProvider[];
let revision = 0;
export const providerRevision = () => revision;

function validate(provider: string, value: unknown) {
  if (!providerId(provider)) throw new OmpError("Choose a Ryoni provider.");
  if (provider === "local") {
    const { baseUrl, model, contextWindow = 32768 } = record(value);
    if (typeof contextWindow !== "number" || !Number.isSafeInteger(contextWindow) || contextWindow < 4096 || contextWindow > 1048576)
      throw new OmpError("Enter a context window between 4,096 and 1,048,576 tokens.");
    const url = typeof baseUrl === "string" && baseUrl.length <= 2048 && URL.parse(baseUrl);
    if (!url || !["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        || url.username || url.password || url.search || url.hash) throw new OmpError("Enter a local server URL such as http://localhost:11434/v1.");
    if (typeof model !== "string" || !/^[^\s\x00-\x1f\x7f]{1,240}$/.test(model)) throw new OmpError("Enter the model ID from your local server.");
    return { baseUrl: url.href.replace(/\/+$/, ""), model, contextWindow };
  }
  if (typeof value !== "string" || !/^[!-~]{6,8192}$/.test(value)) throw new OmpError("Enter a valid API key.");
  rememberSecret(value);
  return value;
}

function readProviders(): Providers {
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    // a provider a newer Ryoni saved is skipped, so it never hides the others
    return Object.fromEntries(Object.entries(data).filter(([id]) => providerId(id)).map(([id, value]) => [id, validate(id, value)]));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new OmpError("Ryoni could not read its saved providers. Check the provider file and its permissions.");
  }
}

export function changeProvider(request: Change) {
  const { provider } = request;
  if (request.id !== "ryoni" || !providerId(provider)) throw new OmpError("Choose a Ryoni provider.");
  const config = readProviders();
  if (request.op === "harness-disconnect") {
    delete config[provider];
    void signIns.delete(provider);
  }
  // Ember is only marked on; its key stays in the desktop's keyring (see accountKey)
  else (config as Record<string, unknown>)[provider] = provider === "ember" ? "account" : validate(provider, provider === "local" ? request : string(request.apiKey)?.trim());
  if (provider === "ember") cached = undefined;
  const tmp = file + "." + randomUUID();
  try {
    mkdirSync(agentDir, { recursive: true, mode: 0o700 });
    writeFileSync(tmp, JSON.stringify(config), { mode: 0o600, flag: "wx", flush: true });
    renameSync(tmp, file);
    revision++;
  } catch { throw new OmpError("Could not save Ryoni’s providers. Check file permissions and disk space."); }
  finally { rmSync(tmp, { force: true }); }
}

// Ember on the Ryoku Ember plan: one model, routed and paid for by the account server. The key is
// this computer's, made by `ryoku-hub account ember` after the desktop signs in.
const emberUrl = `${(process.env.RYOKU_ACCOUNTS_URL || "https://ai.ryoku.dev").replace(/\/+$/, "")}/v1/ember`;

// The desktop's Ryoku Account makes this computer's Ember key; nobody types or sees one.
export function emberKey(): Promise<string> {
  return new Promise((resolve, reject) => execFile("ryoku-hub", ["account", "ember"], { timeout: 60_000 }, (error, stdout) => {
    let key: unknown;
    try { key = JSON.parse(stdout).key; } catch { /* refused below */ }
    if (!error && typeof key === "string" && key.startsWith("emb_")) resolve(key);
    else reject(new OmpError("Sign in to your Ryoku Account in Ryoku Settings first. Ember comes with Ryoku Ember."));
  }));
}

let cached: { key?: string; at: number } | undefined;
const accountKey = async () => {
  if (!cached || Date.now() - cached.at > 60_000) cached = { key: await emberKey().catch(() => undefined), at: Date.now() };
  return cached.key;
};

// the pool's paid lane reaches the keys saved here; Ember's comes from the account each time
setupPool(agentDir, async id => id === "ember" ? (readProviders().ember ? await accountKey() : undefined) : id === "local" ? undefined : keyOf(readProviders(), id));
setupCatalog(agentDir);
// Test in Settings › Providers: one short reply through the member's own client
setDirectTester(async (provider, id) => {
  const config = readProviders(), models = await runtime(config), key = keyOf(config, provider);
  if (key && key !== "account" && !signedIn().includes(provider)) await models.setRuntimeApiKey(provider, key);
  const model = models.getModel(provider, id);
  if (!model) return { ok: false, text: "This model is gone. Choose another." };
  let headers: Headers | undefined;
  const reply = await models.completeSimple(model, { messages: [{ role: "user", content: "Reply with one short friendly sentence that says you are ready.", timestamp: Date.now() }] },
    { maxTokens: 400, signal: AbortSignal.timeout(90_000), onResponse: response => { headers = new Headers(response.headers); } });
  if (reply.stopReason === "error" || reply.stopReason === "aborted") return { ok: false, text: reply.errorMessage ?? "No reply.", headers };
  const text = reply.content.flatMap(part => part.type === "text" ? [part.text] : []).join("").trim();
  return { ok: true, text: text || "(it was still thinking when the test ended)", headers };
});

// pi's catalog refreshes from pi.dev at most every four hours; the copy is kept beside the keys
let catalogAt = 0;
const fresh = (models: { refresh(options: { allowNetwork: boolean }): Promise<unknown> }) => {
  if (Date.now() - catalogAt < 4 * 3600_000) return;
  catalogAt = Date.now();
  void models.refresh({ allowNetwork: true }).catch(() => { catalogAt = 0; });
};


export async function runtime(config: Providers = readProviders()) {
  const { ModelRuntime } = await loadSdk();
  // Ryoni keeps no copy of the Ember key: signing out in Ryoku Hub turns Ember off here too
  const ember = config.ember && await accountKey();
  // Ryoni's own models.json (none by default) keeps its catalog copy apart from pi's and OMP's
  const models = await ModelRuntime.create({ credentials: signIns, modelsPath: join(agentDir, "models.json"), allowModelNetwork: true, refreshOnCreate: false });
  fresh(models);
  const piIds = new Set(models.getProviders().map(item => item.id));
  // a models.dev provider with a saved key joins as an OpenAI-compatible one
  for (const extra of extraProviders(piIds)) {
    const key = keyOf(config, extra.id);
    if (!key) continue;
    models.registerProvider(extra.id, { baseUrl: extra.api, api: "openai-completions", apiKey: key,
      models: extra.models.map(model => ({ id: model.id, name: model.name, input: model.image ? ["text", "image"] : ["text"], reasoning: model.reasoning,
        contextWindow: model.context, maxTokens: Math.min(model.output, Math.floor(model.context / 2)), cost: { input: model.cost.input, output: model.cost.output, cacheRead: 0, cacheWrite: 0 } })) });
  }
  if (ember) models.registerProvider("ember", { baseUrl: emberUrl, api: "openai-completions", apiKey: ember,
    models: [{ id: "ember", name: "Ember", input: ["text", "image"], reasoning: false, contextWindow: 272_000, maxTokens: 16_384,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  // Charm Hyper speaks OpenAI's chat API; its Prism models as Charm lists them
  if (config.charm) models.registerProvider("charm", { baseUrl: "https://hyper.charm.land/v1", api: "openai-completions", apiKey: keyOf(config, "charm")!,
    models: ([["prism-flash", "Prism Flash", 0.33, 1.31, 0.03], ["prism-core", "Prism Core", 1.7, 5, 0.16], ["prism", "Prism", 2.2, 11, 0.22]] as const).map(([id, name, input, output, cacheRead]) =>
      ({ id, name, input: ["text", "image"], reasoning: false, contextWindow: 1_000_000, maxTokens: 131_072, cost: { input, output, cacheRead, cacheWrite: 0 } })) });
  // fed first, so keys and sign-ins count toward the pool's members
  feedPool(models, config, !!ember);
  const pool = await poolModelsFor();
  // one model in the picker; the gateway on loopback picks the provider behind it
  if (pool.length) models.registerProvider("pool", { baseUrl: await startPool(), api: "openai-completions", apiKey: readPool().token,
    models: pool.map(({ id, name, context }) => ({ id, name, input: ["text"], reasoning: false, contextWindow: context, maxTokens: 16_384,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: "max_tokens", sendSessionAffinityHeaders: true } })) });
  if (config.local) {
    const { baseUrl, model, contextWindow } = config.local;
    // OpenAI-compatible clients require a nonempty key even on unauthenticated loopback servers.
    models.registerProvider("local", { baseUrl, api: "openai-completions", apiKey: "ryoni-local",
      models: [{ id: model, name: model, input: ["text"], reasoning: false, contextWindow, maxTokens: Math.min(4096, Math.floor(contextWindow / 8)),
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  }
  return models;
}

// the model a provider opens with; any other starts at its newest
const preferred: Record<string, string> = { pool: "free", ember: "ember", anthropic: "claude-sonnet-5-5", google: "gemini-flash-latest",
  openrouter: "~anthropic/claude-sonnet-latest", mistral: "mistral-medium-latest", deepseek: "deepseek-flash", charm: "prism-flash",
  "github-copilot": "claude-sonnet-5.5" };

// Keys and sign-ins also serve the model pool's paid lane. Gateway: requests pass through Ryoni's
// local OpenAI-compatible gateway. A subscription never does: its own client calls it directly.
const gatewayBase: Record<string, string> = { anthropic: "https://api.anthropic.com/v1", google: "https://generativelanguage.googleapis.com/v1beta/openai",
  openai: "https://api.openai.com/v1", mistral: "https://api.mistral.ai/v1", xai: "https://api.x.ai/v1" };
function feedPool(models: Awaited<ReturnType<typeof runtime>>, config: Providers, ember: boolean) {
  const subscribed = new Set(signedIn());
  const ids = [...new Set([...providerIds(config), ...subscribed])].filter(id => id !== "local" && id !== "pool" && (id !== "ember" || ember));
  setPaid(ids.map(id => {
    const listed = models.getModels(id), first = preferred[id];
    const sorted = newestFirst(listed).sort((a, b) => Number(b.id === first) - Number(a.id === first));
    const keyed = !!keyOf(config, id) && config[id] !== "account";
    const compatible = gatewayBase[id] ?? listed.find(model => model.api === "openai-completions")?.baseUrl;
    return { id, name: models.getProvider(id)?.name ?? ryoniProviders[id as keyof typeof ryoniProviders] ?? id, subscription: subscribed.has(id) && !keyed,
      gateway: id === "ember" ? "ember" : keyed && compatible && !/[{}]/.test(compatible) ? compatible : undefined,
      models: sorted.map(model => ({ id: model.id, name: model.name, context: model.contextWindow })) };
  }));
}

/** Every provider Ryoni can use, for Settings › Providers. */
export async function catalog(): Promise<CatalogEntry[]> {
  const config = readProviders(), subscribed = new Set(signedIn()), models = await runtime(config);
  // the first time, OpenCode's list is still downloading: wait for it rather than show half the providers
  await modelsDevReady();
  const piIds = new Set(models.getProviders().map(item => item.id));
  const entry = (id: string, name: string, rest: Partial<CatalogEntry> & Pick<CatalogEntry, "key" | "models" | "source">): CatalogEntry =>
    ({ id, name, connected: id in config || subscribed.has(id), signedIn: subscribed.has(id) || undefined, featured: featured.has(id) || undefined, signup: signup[id], ...rest });
  return [
    entry("ember", "Ryoku Ember", { key: false, models: 1, source: "ryoni", featured: true, connected: !!config.ember }),
    ...models.getProviders().filter(item => !needsMore.has(item.id) && !freeTwin[item.id] && item.id !== "pool" && item.id !== "ember" && item.id !== "local")
      .map(item => entry(item.id, item.name, { key: !!item.auth?.apiKey, subscription: item.auth?.oauth?.isSubscription ? item.auth.oauth.name : undefined,
        models: models.getModels(item.id).length, source: "pi" })),
    ...extraProviders(piIds).map(item => entry(item.id, item.name, { key: true, models: item.models.length, source: "models.dev", signup: item.doc })),
    entry("local", "Local server", { key: false, models: config.local ? 1 : 0, source: "ryoni", featured: true }),
  ];
}

// the pi TUI's keys and sign-ins, brought over the first time Ryoni looks
const importPi = () => importPiSignIns({ from: join(homedir(), ".pi", "agent", "auth.json"), marker: join(agentDir, ".pi-imported"), store: signIns,
  saveKey: (provider, apiKey) => { if (providerId(provider)) changeProvider({ op: "harness-connect", id: "ryoni", provider, apiKey }); } })
  .catch(() => []);

export async function probe(): Promise<HarnessProbe> {
  try {
    await importPi();
    const config = readProviders(), own = [...new Set([...providerIds(config), ...signedIn()])];
    if (!own.length && !(await poolModelsFor()).length) return { installed: true, connections: [], models: [] };
    const [catalog, { getSupportedThinkingLevels, clampThinkingLevel }] = await Promise.all([runtime(config), loadModels()]);
    const connections = [...(await poolModelsFor()).length ? ["pool"] : [], ...own] as RyoniProvider[];
    const models = connections.flatMap(provider => {
      const first = provider === "local" ? config.local?.model : preferred[provider];
      return newestFirst(catalog.getModels(provider)).map(model => ({
        provider, id: model.id, name: model.name, context: model.contextWindow,
        efforts: model.reasoning ? getSupportedThinkingLevels(model) : [],
        effort: model.reasoning ? clampThinkingLevel(model, "medium") : undefined,
      })).sort((a, b) => Number(b.id === first) - Number(a.id === first));
    });
    // Ember signed out in Ryoku Hub: show it as not connected rather than empty
    return { installed: true, connections: connections.filter(id => id !== "ember" || models.some(model => model.provider === "ember")), models };
  } catch (error) {
    return { installed: true, models: [], problem: error instanceof OmpError ? error.message : "The built-in harness could not load. Update or reinstall Ryoni." };
  }
}

// the providers saved in Ryoni's settings, by id
export const connectedProviders = (): string[] => [...new Set([...poolConfigured() ? ["pool"] : [], ...providerIds(readProviders()), ...signedIn()])];

export async function selectedModel(choice?: Choice, effort?: string) {
  const config = readProviders();
  const provider = connectedProviders().find(id => id === choice?.provider) as RyoniProvider | undefined;
  if (!provider || !choice) throw new OmpError("Connect a provider in Settings › Harnesses › Ryoni and choose a model.");
  const modelRuntime = await runtime(config);
  const model = modelRuntime.getModel(provider, choice.id);
  if (!model) throw new OmpError("Choose an available model for Ryoni.");
  // a subscription signed in from Settings wins over a saved key
  const key = keyOf(config, provider);
  if (provider !== "local" && provider !== "ember" && provider !== "pool" && key && !signedIn().includes(provider)) await modelRuntime.setRuntimeApiKey(provider, key);
  else if (provider === "pool") {
    // members marked direct (every subscription) are called by their own client, never the gateway
    const stream = modelRuntime.streamSimple.bind(modelRuntime);
    for (const [id, key] of Object.entries(config)) if (typeof key === "string" && key !== "account" && id !== "local" && !signedIn().includes(id) && modelRuntime.getProvider(id))
      await modelRuntime.setRuntimeApiKey(id, key).catch(() => undefined);
    const { createAssistantMessageEventStream } = await loadModels();
    modelRuntime.streamSimple = (target, context, options) => target.provider !== "pool" ? stream(target, context, options)
      : failover({ target, context, options, stream, steps: poolChain(target.id), model: (id: string, modelId: string) => modelRuntime.getModel(id, modelId), create: createAssistantMessageEventStream });
  }
  else if (model.contextWindow < 32768) {
    // pi-ai 1.10 subtracts 4096 tokens even for a 4K request. Keep one eighth as
    // headroom on loopback. Only the transport sees the adjustment, never compaction.
    const stream = modelRuntime.streamSimple.bind(modelRuntime);
    modelRuntime.streamSimple = (target, context, options) => stream(target.provider === "local"
      ? { ...target, contextWindow: target.contextWindow + 4096 - Math.floor(target.contextWindow / 8) } : target, context, options);
  }
  const { getSupportedThinkingLevels, clampThinkingLevel } = await loadModels();
  const thinkingLevel = model.reasoning ? getSupportedThinkingLevels(model).find(level => level === effort) ?? clampThinkingLevel(model, "medium") : "off";
  return { model, modelRuntime, thinkingLevel };
}
