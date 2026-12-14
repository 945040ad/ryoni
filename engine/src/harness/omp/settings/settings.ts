import { ompEnvironment } from "../environment";
import { execFile } from "node:child_process";
import { link, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { isMap, parseDocument } from "yaml";
import type { OmpSetting, OmpSettingsCatalog, OmpSettingsRequest, OmpSettingType, OmpSettingValue } from "../../../../../desktop/src/harness/omp/settings-api";
import { engineHome } from "../../../paths";
import { downloadTinyModel, specializedSettings } from "./specialized";

type NativeSetting = { value?: OmpSettingValue; type: OmpSettingType; description?: string; redacted?: boolean };
type NativeSettings = Record<string, NativeSetting>;
type Presentation = { category: string; options?: string[] };

const execute = promisify(execFile);
const supported = new Set<OmpSettingType>(["array", "boolean", "enum", "number", "record", "string"]);
const secretField = /^(?:accessToken|apiKey|authToken|authorization|bearerToken|clientSecret|cookie|credentials?|oauthToken|password|privateKey|refreshToken|secret(?:Key)?|sessionToken|token)$/i;
const secretText = /(?:(?:https?|wss?):\/\/[^\s/]+:[^\s/@]+@|[?&](?:api[_-]?key|access[_-]?token|token|secret|password)=\S|\b(?:sk-|gh[pousr]_|github_pat_|gsk_|xox[baprs]-|AKIA)[A-Za-z0-9_-]{12,}|\b(?:Bearer|Basic)\s+[A-Za-z0-9._/+=-]{12,}|\b[A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD)\s*=\s*\S)/i;
const browserEndpoints = new Set(["browser.cdpUrl", "browser.relayUrl"]);
const specializedCredentials = new Set(["mnemopi.embeddingApiKey", "mnemopi.llmApiKey", "searxng.token", "searxng.basicPassword", ...browserEndpoints]);
const specializedRoles = new Set(["web", "judge", "tiny"]);
let writes: Promise<unknown> = Promise.resolve();

async function config(cwd: string, args: string[]) {
  try {
    return (await execute("omp", ["config", ...args], { cwd, env: ompEnvironment(cwd), timeout: 6000, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch (cause) {
    const error = cause as NodeJS.ErrnoException;
    if (error.code === "ENOENT") throw new Error("Could not find OMP. Install OMP and make sure it is on your PATH.");
    throw new Error(args.includes("set") ? "OMP rejected this setting value. Check the type and allowed choices."
      : args.includes("reset") ? "OMP could not reset this setting."
        : "Could not read OMP settings. Check that OMP’s config command works.");
  }
}

async function list(cwd: string, scope?: "global" | "project"): Promise<NativeSettings> {
  const raw = await config(cwd, ["list", "--json", ...(scope ? ["--scope", scope] : [])]);
  try {
    const values: unknown = JSON.parse(raw);
    if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error();
    return values as NativeSettings;
  } catch { throw new Error("OMP returned an unreadable settings list."); }
}

function presentation(text: string) {
  const metadata = new Map<string, Presentation>();
  let category = "other";
  for (const line of text.split(/\r?\n/)) {
    const heading = /^\[([\w .-]+)\]$/.exec(line);
    if (heading) { category = heading[1]; continue; }
    const setting = /^ {2}([^ =]+) = .* \(([^)]*)\)$/.exec(line);
    if (setting) metadata.set(setting[1], { category, options: setting[2].includes("|") ? setting[2].split("|") : undefined });
  }
  return metadata;
}

function credentialField(key: string) {
  return secretField.test(key.replaceAll(/[_-]/g, ""));
}

function hasCredential(value: unknown): boolean {
  if (typeof value === "string") return secretText.test(value);
  if (Array.isArray(value)) return value.some(hasCredential);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) => credentialField(key) || hasCredential(item));
}

function row(key: string, setting: NativeSetting, meta: Presentation | undefined, global: NativeSettings, project: NativeSettings): OmpSetting {
  const redacted = setting.redacted || specializedCredentials.has(key) || credentialField(key.split(".").at(-1) || key) || hasCredential(setting.value)
    || (Object.hasOwn(global, key) && (global[key]?.redacted || hasCredential(global[key]?.value)))
    || (Object.hasOwn(project, key) && (project[key]?.redacted || hasCredential(project[key]?.value)));
  return {
    key, category: meta?.category ?? "other", type: setting.type,
    value: redacted ? undefined : setting.value, description: setting.description || "",
    options: setting.type === "enum" ? meta?.options : undefined,
    overridden: Object.hasOwn(global, key), projectOverride: Object.hasOwn(project, key), redacted: redacted || undefined,
    credentialConfigured: specializedCredentials.has(key) ? setting.redacted || typeof setting.value === "string" && !!setting.value : undefined,
    editable: !redacted && supported.has(setting.type),
  };
}

async function workingDirectory(project: string | undefined) {
  if (project === undefined) return engineHome;
  if (typeof project !== "string" || !isAbsolute(project)) throw new Error("Select a project directory first.");
  try {
    const path = await realpath(project);
    if (!(await stat(path)).isDirectory()) throw new Error();
    return path;
  } catch { throw new Error("The selected OMP project directory is unavailable."); }
}

async function readSettings(project: string | undefined): Promise<OmpSettingsCatalog> {
  const cwd = await workingDirectory(project);
  const [values, nativePresentation, global, projectValues] = await Promise.all([
    list(cwd), config(cwd, ["list"]), list(cwd, "global"), project === undefined ? {} : list(cwd, "project"),
  ]);
  const metadata = presentation(nativePresentation);
  return {
    project: project === undefined ? undefined : cwd,
    settings: Object.entries(values).filter(([, setting]) => setting && typeof setting === "object")
      .map(([key, setting]) => row(key, setting, metadata.get(key), global, projectValues)),
  };
}

function encodedValue(setting: OmpSetting, value: OmpSettingValue) {
  const valid = setting.type === "array" ? Array.isArray(value)
    : setting.type === "record" ? typeof value === "object" && value !== null && !Array.isArray(value)
      : setting.type === "enum" ? typeof value === "string" && (!setting.options?.length || setting.options.includes(value))
        : typeof value === setting.type && (typeof value !== "number" || Number.isFinite(value));
  if (!valid) throw new Error("Enter a value of the type shown for this setting.");
  if (hasCredential(value)) throw new Error("Store credentials directly in OMP.");
  const encoded = typeof value === "string" ? value : JSON.stringify(value);
  if (encoded.includes("\0") || Buffer.byteLength(encoded, "utf8") > 65_536) throw new Error("This setting value is too large or contains invalid characters.");
  return encoded;
}

const metadata = (path: string) => lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") throw error;
  return undefined;
});

async function setCredential(key: string, value?: string) {
  if (!specializedCredentials.has(key) || !(await list(engineHome))[key]) throw new Error("This credential is unavailable in your OMP version.");
  if (value === undefined) { await config(engineHome, ["reset", key]); return; }
  if (typeof value !== "string" || value.length > 32768 || /[\x00-\x1f\x7f]/.test(value) || !value.trim()) throw new Error("Enter a valid value.");
  if (browserEndpoints.has(key)) {
    const url = URL.parse(value);
    if (!url || !["http:", "https:", "ws:", "wss:"].includes(url.protocol)) throw new Error("Enter a complete HTTP or WebSocket endpoint.");
  }

  // These native OMP settings are stored in config.yml. The CLI takes writes on argv and echoes them.
  const root = (await config(engineHome, ["path"])).trim();
  if (!isAbsolute(root) || root.includes("\n")) throw new Error("OMP could not locate the active profile.");
  const path = join(root, "config.yml");
  const original = await metadata(path);
  if (original && (!original.isFile() || original.size > 4_194_304n)) throw new Error("The active OMP config cannot be edited safely.");
  const source = original ? await readFile(path, "utf8") : "";
  const doc = parseDocument(source || "{}");
  const section = doc.get(key.split(".")[0], true);
  if (doc.errors.length || !isMap(doc.contents) || (section !== undefined && !isMap(section))) throw new Error("Check the active OMP configuration’s YAML.");
  doc.setIn(key.split("."), value.trim());
  await mkdir(root, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(join(root, ".ryoni-config-"));
  try {
    const draft = join(folder, "config.yml");
    await writeFile(draft, doc.toString(), { mode: 0o600 });
    if (!original) { await link(draft, path); return; }
    const current = await metadata(path);
    if (!current || current.ino !== original.ino || current.dev !== original.dev || current.mtimeNs !== original.mtimeNs || current.size !== original.size) {
      throw new Error("The active OMP config changed while editing. Try again.");
    }
    await rename(draft, path);
  } finally { await rm(folder, { recursive: true, force: true }); }
}

async function setRole(role: string, model: string) {
  if (!specializedRoles.has(role) || typeof model !== "string" || model.length > 256 || !/^[a-z0-9_.:@/-]*$/i.test(model)) throw new Error("Choose a valid model selector.");
  const { modelRoles } = await list(engineHome, "global");
  const roles = { ...(modelRoles?.value as Record<string, OmpSettingValue> | undefined) };
  if (model) roles[role] = model;
  else delete roles[role];
  await config(engineHome, Object.keys(roles).length ? ["set", "modelRoles", "--", JSON.stringify(roles)] : ["reset", "modelRoles"]);
}

export function handleOmpSettings(request: OmpSettingsRequest): Promise<OmpSettingsCatalog> {
  if (request.op === "omp-settings") return readSettings(request.project);
  if (request.op === "omp-specialized-settings" && request.progressOnly) return specializedSettings().then(specialized => ({ settings: [], specialized }));
  if (request.op === "omp-specialized-settings") return Promise.all([readSettings(undefined), specializedSettings(request.refresh)])
    .then(([settings, specialized]) => ({ ...settings, specialized }));
  const write = writes.then(async () => {
    if (request.op === "omp-setting-credential") { await setCredential(request.key, request.value); return readSettings(undefined); }
    if (request.op === "omp-role-set") { await setRole(request.role, request.model); return readSettings(undefined); }
    if (request.op === "omp-tiny-model-download") {
      await downloadTinyModel(request.model);
      return { ...await readSettings(undefined), specialized: await specializedSettings() };
    }
    const catalog = await readSettings(request.project);
    const row = catalog.settings.find(setting => setting.key === request.key);
    if (!row?.editable) throw new Error("OMP manages this setting directly.");
    const args = request.op === "omp-setting-set" ? ["set", row.key, "--", encodedValue(row, request.value)] : ["reset", row.key];
    await config(engineHome, args);
    return readSettings(request.project);
  });
  writes = write.catch(() => undefined);
  return write;
}
