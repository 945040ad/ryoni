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
import { poolConfigured, poolModelsFor, readPool, setupPool, startPool } from "./pool";

export const loadSdk = (): Promise<typeof import("@earendil-works/pi-coding-agent")> => sdkModule("pi-coding-agent");
const loadModels = (): Promise<typeof import("@earendil-works/pi-ai")> => sdkModule("pi-ai");

export const agentDir = join(engineHome, "harness", "ryoni");
const file = join(agentDir, "providers.json");
// Claude and ChatGPT sign-ins live apart from the API keys, and from pi's
const credentialsFile = join(agentDir, "credentials.json");
export const signIns = fileCredentials(credentialsFile);
const signedIn = (): string[] => { try { return Object.keys(JSON.parse(readFileSync(credentialsFile, "utf8"))); } catch { return []; } };
type Change = Extract<HarnessRequest, { op: "harness-connect" | "harness-disconnect" }>;
type Providers = Partial<Record<Exclude<RyoniProvider, "local" | "pool">, string>> & { local?: { baseUrl: string; model: string; contextWindow: number } };
const providerIds = (config: Providers) => Object.keys(config) as RyoniProvider[];
let revision = 0;
export const providerRevision = () => revision;

function validate(provider: string, value: unknown) {
  if (!Object.hasOwn(ryoniProviders, provider)) throw new OmpError("Choose a Ryoni provider.");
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
    return Object.fromEntries(Object.entries(data).filter(([id]) => Object.hasOwn(ryoniProviders, id) && id !== "pool").map(([id, value]) => [id, validate(id, value)]));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new OmpError("Ryoni could not read its saved providers. Check the provider file and its permissions.");
  }
}

export function changeProvider(request: Change) {
  const { provider } = request;
  if (request.id !== "ryoni" || typeof provider !== "string" || !Object.hasOwn(ryoniProviders, provider)) throw new OmpError("Choose a Ryoni provider.");
  if (provider === "pool") throw new OmpError("Set up the model pool in Settings › Model pool.");
  const config = readProviders();
  if (request.op === "harness-disconnect") {
    delete config[provider];
    void signIns.delete(provider);
  }
  // Ember is only marked on; its key stays in the desktop's keyring (see accountKey)
  else Object.assign(config, { [provider]: provider === "ember" ? "account" : validate(provider, provider === "local" ? request : string(request.apiKey)?.trim()) });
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
setupPool(agentDir, async id => id === "ember" ? (readProviders().ember ? await accountKey() : undefined) : readProviders()[id as keyof Providers] as string | undefined);

export async function runtime(config: Providers = readProviders()) {
  const { ModelRuntime } = await loadSdk();
  const pool = await poolModelsFor();
  // Ryoni keeps no copy of the Ember key: signing out in Ryoku Hub turns Ember off here too
  const ember = config.ember && await accountKey();
  const models = await ModelRuntime.create({ credentials: signIns, modelsPath: null, refreshOnCreate: false });
  if (ember) models.registerProvider("ember", { baseUrl: emberUrl, api: "openai-completions", apiKey: ember,
    models: [{ id: "ember", name: "Ember", input: ["text", "image"], reasoning: false, contextWindow: 272_000, maxTokens: 16_384,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  // Charm Hyper speaks OpenAI's chat API; its Prism models as Charm lists them
  if (config.charm) models.registerProvider("charm", { baseUrl: "https://hyper.charm.land/v1", api: "openai-completions", apiKey: config.charm,
    models: ([["prism-flash", "Prism Flash", 0.33, 1.31, 0.03], ["prism-core", "Prism Core", 1.7, 5, 0.16], ["prism", "Prism", 2.2, 11, 0.22]] as const).map(([id, name, input, output, cacheRead]) =>
      ({ id, name, input: ["text", "image"], reasoning: false, contextWindow: 1_000_000, maxTokens: 131_072, cost: { input, output, cacheRead, cacheWrite: 0 } })) });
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

const preferred = { pool: "free", ember: "ember", openai: "gpt-5.4-mini", anthropic: "claude-sonnet-4-6", google: "gemini-flash-latest",
  openrouter: "~anthropic/claude-sonnet-latest", mistral: "mistral-medium-latest", deepseek: "deepseek-flash", charm: "prism-flash",
  "openai-codex": "gpt-6-luna" };

// the pi TUI's keys and sign-ins, brought over the first time Ryoni looks
const importPi = () => importPiSignIns({ from: join(homedir(), ".pi", "agent", "auth.json"), marker: join(agentDir, ".pi-imported"), store: signIns,
  saveKey: (provider, apiKey) => { if (Object.hasOwn(ryoniProviders, provider)) changeProvider({ op: "harness-connect", id: "ryoni", provider: provider as RyoniProvider, apiKey }); } })
  .catch(() => []);

export async function probe(): Promise<HarnessProbe> {
  try {
    await importPi();
    const config = readProviders(), connections = [...new Set([...(await poolModelsFor()).length ? ["pool"] : [], ...providerIds(config), ...signedIn()])] as RyoniProvider[];
    if (!connections.length) return { installed: true, connections, models: [] };
    const [catalog, { getSupportedThinkingLevels, clampThinkingLevel }] = await Promise.all([runtime(config), loadModels()]);
    const models = connections.flatMap(provider => {
      const first = provider === "local" ? config.local?.model : preferred[provider];
      return catalog.getModels(provider).map(model => ({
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
  if (provider !== "local" && provider !== "ember" && provider !== "pool" && config[provider] && !signedIn().includes(provider)) await modelRuntime.setRuntimeApiKey(provider, config[provider]!);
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
