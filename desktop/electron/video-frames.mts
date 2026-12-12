import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, mkdtemp, open, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export const maxVideoBytes = 64 * 1024 * 1024;
export type VideoFrame = { time: number; data: string };
export type VideoSource = { path: string } | { bytes: ArrayBuffer; name: string };
export type VideoPreview = { path?: string; name: string; size: number; frames: VideoFrame[] };
const mediaInput = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm,avi,mpeg,mpegts,ogg"];
const videoExtension = /\.(mkv|mov|mp4|webm|m4v|avi|ogv|mpeg|mpg)$/i;
const exec = promisify(execFile);

async function recentTarget(uri: string) {
  const result = await exec("gio", ["info", "-a", "standard::target-uri", uri], { timeout: 3500, maxBuffer: 32768 });
  return /^\s*standard::target-uri:\s*(file:\/\/[^\r\n]+)/m.exec(result.stdout)?.[1];
}

export async function clipboardVideo(formats: string[], resolveRecent = recentTarget) {
  const seen = new Set<string>();
  for (const format of formats) for (const row of format.slice(0, 16_384).split(/\r?\n/).slice(0, 12)) {
    const uri = row.trim();
    if (seen.has(uri)) continue;
    seen.add(uri);
    const target = /^recent:\/\/\/[a-z\d_-]{1,256}$/i.test(uri) ? await resolveRecent(uri).catch(() => undefined) : uri;
    if (!target?.startsWith("file://")) continue;
    let path: string;
    try { path = fileURLToPath(target); } catch { continue; }
    if (videoExtension.test(path)) return { path };
  }
}

function run(program: string, arguments_: string[]) {
  return new Promise<Buffer>((resolve, reject) => {
    execFile(program, arguments_, { timeout: 9000, maxBuffer: 400 * 1024, encoding: "buffer" }, (error, stdout) => {
      if (error) reject(new Error(error.code === "ENOENT" ? "Video previews need FFmpeg." : "This video could not be decoded."));
      else resolve(stdout);
    });
  });
}

export async function sampleVideo(source: VideoSource, localDirectory?: string): Promise<VideoPreview> {
  if ("path" in source) {
    const { path } = source;
    if (typeof path !== "string" || !isAbsolute(path) || !videoExtension.test(path)) throw new Error("Choose a local video.");
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || !stat.size) throw new Error("This video is unavailable.");
      return { name: basename(path), size: stat.size, path: localDirectory ? path : undefined, frames: await sampleFrames(path) };
    } finally { await file.close(); }
  }

  // Clipboard blobs lack a backing file. Keep a private local original for draft recovery and subsequent turns.
  const { name, bytes } = source;
  if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > maxVideoBytes) throw new Error("Attach larger videos from disk.");
  if (localDirectory) await mkdir(localDirectory, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(join(localDirectory ?? tmpdir(), "ryoni-video-"));
  try {
    const file = join(folder, "clip");
    const buffer = Buffer.from(bytes);
    await writeFile(file, buffer, { mode: 0o600 });
    const frames = await sampleFrames(file);
    let path: string | undefined;
    if (localDirectory) {
      const extension = videoExtension.test(name) ? extname(name).toLowerCase() : ".video";
      path = join(localDirectory, createHash("sha256").update(buffer).digest("hex") + extension);
      await rename(file, path);
    }
    return { path, name: basename(name) || "video", size: bytes.byteLength, frames };
  } finally { await rm(folder, { recursive: true, force: true }); }
}

async function sampleFrames(file: string): Promise<VideoFrame[]> {
  const duration = Number((await run("ffprobe", ["-v", "error", ...mediaInput, "-show_entries",
    "format=duration", "-of", "default=nw=1:nk=1", file])).toString().trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("The video has no readable duration.");
  const frames: VideoFrame[] = [];
  for (const fraction of [0.02, 0.19, 0.36, 0.53, 0.70, 0.87]) {
    const time = duration * fraction;
    const frame = await run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", ...mediaInput,
      "-threads", "2", "-filter_threads", "1", "-ss", time.toFixed(3), "-i", file, "-map", "0:v:0",
      "-vf", "scale=400:224:force_original_aspect_ratio=decrease:force_divisible_by=2", "-frames:v", "1", "-c:v", "mjpeg",
      "-threads", "1", "-q:v", "4", "-f", "image2pipe", "pipe:1"]);
    if (frame.length) frames.push({ time, data: frame.toString("base64") });
  }
  if (!frames.length) throw new Error("The video did not produce any frames.");
  return frames;
}
