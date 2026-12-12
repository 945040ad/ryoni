import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { copyFile, link, mkdir, mkdtemp, open, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { promisify } from "node:util";
import { BrowserWindow, dialog, type WebContents } from "electron";
import type { VoiceDevice, VoiceModel } from "./voice.mjs";

const exec = promisify(execFile);
const directory = () => join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "ryoni", "voice-models");
export const whisperTiny = {
  id: "whisper:tiny", label: "Whisper Tiny", detail: "Multilingual · 99 languages", size: "78 MB",
  file: "ggml-tiny.bin", bytes: 77_691_713,
  sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
};

async function isModel(path: string) {
  try {
    const file = await open(path);
    try {
      const magic = Buffer.alloc(4);
      await file.read(magic);
      return magic.readUInt32LE() === 0x67676d6c;
    } finally { await file.close(); }
  } catch { return false; }
}

export async function whisperModels(): Promise<(VoiceModel & { path?: string })[] | undefined> {
  try { await exec("whisper-cli", ["--help"], { timeout: 3000 }); }
  catch { return undefined; }
  const base = directory();
  const path = join(base, whisperTiny.file);
  const files = await readdir(base, { withFileTypes: true }).catch(() => []);
  const imports = files.filter(file => file.isFile() && file.name !== whisperTiny.file && /^[\w .()-]{1,120}\.bin$/i.test(file.name));
  return [{ ...whisperTiny, installed: await isModel(path), path }, ...await Promise.all(imports.map(async ({ name }) => ({
    id: `whisper:file:${name}`, label: name.replace(/-[a-f\d]{8}\.bin$/i, ".bin"), detail: "Imported Whisper model", installed: await isModel(join(base, name)), path: join(base, name),
  })))];
}

async function publish(file: string, name: string) {
  const target = join(directory(), name);
  try { await link(file, target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST" || !await isModel(target)) throw error;
  }
}

export const whisperTinyPath = () => join(directory(), whisperTiny.file);

export async function downloadWhisper(progress: (value: number) => void, signal: AbortSignal) {
  const path = whisperTinyPath();
  if (await isModel(path)) return whisperTiny.id;
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const stage = await mkdtemp(join(directory(), ".download-"));
  try {
    const response = await fetch(`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${whisperTiny.file}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(600_000)]) });
    if (!response.ok || !response.body) throw new Error("Whisper Tiny could not be downloaded.");
    const hash = createHash("sha256");
    let received = 0;
    let displayed = 0;
    const meter = new Transform({ transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      if (received > whisperTiny.bytes) { done(new Error("The model download has an unexpected size.")); return; }
      hash.update(chunk);
      const percent = Math.floor(received * 99 / whisperTiny.bytes);
      if (percent !== displayed) { displayed = percent; progress(percent); }
      done(undefined, chunk);
    } });
    const file = join(stage, whisperTiny.file);
    await pipeline(Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>), meter, createWriteStream(file, { mode: 0o600 }), { signal });
    if (received !== whisperTiny.bytes || hash.digest("hex") !== whisperTiny.sha256 || !await isModel(file)) throw new Error("The downloaded speech model did not match its published checksum.");
    signal.throwIfAborted();
    await publish(file, whisperTiny.file);
    progress(100);
    return whisperTiny.id;
  } catch (error) {
    const failure = error as NodeJS.ErrnoException;
    if (failure.code === "ENOSPC" || failure.code === "EDQUOT" || failure.errno === -122) throw new Error("There is not enough storage for the speech model.");
    throw error;
  } finally { await rm(stage, { recursive: true, force: true }); }
}

export async function importWhisper(sender: WebContents, signal: AbortSignal) {
  const parent = BrowserWindow.fromWebContents(sender);
  const options: Electron.OpenDialogOptions = { title: "Import Whisper model", properties: ["openFile"], filters: [{ name: "Whisper GGML model", extensions: ["bin"] }] };
  const chosen = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  const source = chosen.filePaths[0];
  if (chosen.canceled || !source) return undefined;
  const size = await stat(source);
  if (!size.isFile() || size.size < 1024 * 1024 || size.size > 4_000_000_000 || !await isModel(source)) throw new Error("Choose a Whisper.cpp GGML model file.");
  const stem = basename(source, ".bin").replace(/[^\w .()-]/g, "").replace(/^\.+/, "").slice(0, 88).trim() || "Whisper model";
  const identity = createHash("sha256").update(source).update(`${size.size}:${size.mtimeMs}`).digest("hex").slice(0, 8);
  const name = `${stem}-${identity}.bin`;
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const stage = await mkdtemp(join(directory(), ".import-"));
  try {
    const incoming = join(stage, name);
    await copyFile(source, incoming);
    signal.throwIfAborted();
    await publish(incoming, name);
    return `whisper:file:${name}`;
  } finally { await rm(stage, { recursive: true, force: true }); }
}

export async function transcribeWithWhisper(input: string, path: string, device: VoiceDevice, language: string | undefined, signal: AbortSignal, translate = false) {
  const output = `${input}-transcript`;
  const args = ["-m", path, "-f", input, "-l", language ?? "auto", "-otxt", "-of", output];
  if (translate && !/\.en(?:[.-]|$)/i.test(basename(path))) args.push("--translate");
  const run = (cpu: boolean) => exec("whisper-cli", cpu ? [...args, "-ng"] : args, { signal, timeout: 120_000 });
  try { await run(device === "cpu"); }
  catch (error) {
    signal.throwIfAborted();
    if (device !== "auto") throw error;
    await run(true);
  }
  return (await readFile(`${output}.txt`, "utf8")).trim();
}
