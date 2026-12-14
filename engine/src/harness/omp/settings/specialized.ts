import { ompEnvironment } from "../environment";
import { execFile } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import type { OmpSpecializedModel, OmpSpecializedSettings, OmpTinyModel } from "../../../../../desktop/src/harness/omp/settings-api";
import { engineHome } from "../../../paths";

const execute = promisify(execFile);
const kinds = new Set(["search", "judge", "embedding", "tiny"]);
type Download = Pick<OmpTinyModel, "state" | "progress" | "verifying">;
const downloads = new Map<string, Download>();
const downloadTimeout = 30 * 60_000;
let modelCache: { expires: number; result: Promise<OmpSpecializedModel[] | undefined> } | undefined;
let localCache: { expires: number; result: Promise<OmpTinyModel[] | undefined> } | undefined;

async function omp<T>(args: string[], timeout = 10_000) {
  const { stdout } = await execute("omp", args, { cwd: engineHome, env: ompEnvironment(engineHome), timeout, maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(stdout) as T;
}

function models(refresh: boolean) {
  if (!modelCache || refresh || modelCache.expires < Date.now()) {
    const result = omp<{ models: OmpSpecializedModel[] }>(["models", "--kind", "all", "--json", "--no-extensions"])
      .then(data => data.models.filter(row => kinds.has(row.kind) && [row.id, row.name, row.provider, row.selector].every(value => typeof value === "string"))
        .map(({ id, provider, selector, name, kind }) => ({ id, provider, selector, name, kind })))
      .catch(() => undefined);
    modelCache = { expires: Date.now() + 120_000, result };
  }
  return modelCache.result;
}

type NativeTiny = { key: string; label: string; description: string; ready?: boolean };

function tinyModels(refresh = false) {
  if (!localCache || refresh || localCache.expires < Date.now()) {
    const result = omp<{ models: NativeTiny[]; wordCompletion?: NativeTiny }>(["tiny-models", "list", "--json"])
      .then(({ models, wordCompletion }) => (wordCompletion ? [...models, wordCompletion] : models)
        .map(({ key, label, description, ready }) => ({ id: key, name: label, description, state: ready ? "ready" as const : undefined })))
      .catch(() => undefined);
    localCache = { expires: Date.now() + 120_000, result };
  }
  return localCache.result;
}

export async function specializedSettings(refresh = false): Promise<OmpSpecializedSettings> {
  const [catalog, local] = await Promise.all([models(refresh), tinyModels(refresh)]);
  return { models: catalog, local: local?.map(row => ({ ...row, ...downloads.get(row.id) })) };
}

async function downloadJson(id: string) {
  const reply = await omp<{ results: { model: string; ok: boolean }[] } | { model: string; ok: boolean }[]>(
    ["tiny-models", "download", id, "--json"], downloadTimeout);
  return (Array.isArray(reply) ? reply : reply.results)?.some(result => result.model === id && result.ok === true);
}

function downloadWithProgress(id: string, download: Download): Promise<boolean | undefined> {
  return new Promise(resolve => {
    // `script` supplies the tty on which OMP publishes its progress. The model ID is validated before it reaches the command string.
    const child = execFile("script", ["--quiet", "--return", "--flush", "--command", `exec omp tiny-models download '${id}'`, "/dev/null"],
      { cwd: engineHome, env: ompEnvironment(engineHome), timeout: downloadTimeout, maxBuffer: 4 * 1024 * 1024 }, error => {
        resolve((error as NodeJS.ErrnoException | null)?.code === "ENOENT" ? undefined : !error);
      });
    if (!child.stdout) return;
    const output = createInterface({ input: child.stdout, crlfDelay: Infinity });
    output.on("line", raw => {
      const line = raw.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").trim();
      const progress = /^(Downloading|Ready) .+ \[[█░]+\]\s+(\d{1,3}|--)\s*%/.exec(line);
      if (!progress) return;
      download.verifying = progress[1] === "Ready" || Number(progress[2]) === 100;
      if (progress[2] !== "--") download.progress = Math.min(100, Number(progress[2]));
    });
  });
}

export async function downloadTinyModel(id: string) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9.:-]{0,63}$/i.test(id) || !(await tinyModels())?.some(row => row.id === id)) {
    throw new Error("Choose a local model from OMP’s catalog.");
  }
  if (downloads.get(id)?.state === "downloading") return;
  if ([...downloads.values()].some(download => download.state === "downloading")) throw new Error("Wait for the current model download to finish.");
  const download: Download = { state: "downloading" };
  downloads.set(id, download);
  void (async () => {
    const interactive = process.platform === "linux" ? await downloadWithProgress(id, download) : undefined;
    const succeeded = interactive ?? await downloadJson(id);
    downloads.set(id, { state: succeeded ? "ready" : "failed" });
  })().catch(() => { downloads.set(id, { state: "failed" }); });
}
