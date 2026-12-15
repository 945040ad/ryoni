import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { projectDirectory } from "./projects";

const formats = new Map([
  [".svg", "svg"], [".png", "png_pipe"], [".ico", "ico"], [".webp", "webp_pipe"],
  [".jpg", "jpeg_pipe"], [".jpeg", "jpeg_pipe"], [".gif", "gif"], [".bmp", "bmp_pipe"],
]);
const skip = new Set(["node_modules", "vendor", "dist", "out", "target", "venv", "__pycache__", "coverage", "secrets", "credentials"]);
const preferred = /^(app|assets?|branding|desktop|drawable.*|icons?|images?|linux|main|packaging|public|release|res|resources|src|static)$/i;
const compact = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

async function candidates(root: string) {
  const names = [basename(root)];
  if (["main", "master", "unstable-dev"].includes(names[0])) names.push(basename(dirname(root)));
  const projects = names.map(compact).filter(Boolean);
  const files: { path: string; format: string; rank: number }[] = [];
  const queue = [{ path: root, depth: 0 }];
  const deadline = Date.now() + 800;
  let remaining = 5000;
  for (let i = 0; i < Math.min(queue.length, 80) && remaining && Date.now() < deadline; i++) {
    const { path, depth } = queue[i];
    try {
      if (depth && await lstat(join(path, ".git")).catch(() => undefined)) continue;
      const children: string[] = [];
      for await (const entry of await opendir(path)) {
        if (--remaining === 0 || Date.now() >= deadline) break;
        const name = entry.name;
        if (name.startsWith(".")) continue;
        // Wails keeps the source icon at build/appicon.png alongside generated files.
        if (basename(path) === "build" && name !== "appicon.png") continue;
        if (entry.isDirectory() && depth < 6 && !skip.has(name)) children.push(name);
        if (!entry.isFile()) continue;
        const extension = extname(name);
        const format = formats.get(extension.toLowerCase());
        if (!format) continue;
        const stem = basename(name, extension).toLowerCase();
        const title = compact(stem.split(".").at(-1)!);
        const rank = projects.includes(title) || /^(appicon|logo|icon|brand|mark|iclauncher)$/.test(title) ? 0
          : /(^|[._-])(logo|icon|brand|mark|apple-touch-icon|favicon)([._-]|$)/.test(stem) ? 1
          : /^(64|128|256|512)x\1$/.test(stem) ? 2 : 3;
        files.push({ path: join(path, name), format, rank: rank * 10 + depth });
      }
      children.sort((a, b) => Number(preferred.test(b)) - Number(preferred.test(a)) || a.localeCompare(b));
      for (const child of children) queue.push({ path: join(path, child), depth: depth + 1 });
    } catch { /* A missing directory does not invalidate the other candidates. */ }
  }
  return files.sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path)).slice(0, 4);
}

async function thumbnail(path: string, format: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let data: Buffer;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size || stat.size > 4 * 1024 * 1024 || await realpath("/proc/self/fd/" + file.fd) !== path) return;
    data = Buffer.alloc(stat.size);
    if ((await file.read(data)).bytesRead !== stat.size) return;
  } finally { await file.close(); }

  // Only a small, re-encoded PNG leaves the engine. Give neither decoder a file path or URL to follow.
  const svg = format === "svg";
  if (svg && /<!ENTITY|<script|<foreignObject|<image\b|@import|href\s*=\s*["'](?!#)/i.test(data.toString())) return;
  const args = svg ? ["-w", "72", "-h", "72", "-a"] : [
    "-nostdin", "-v", "error", "-protocol_whitelist", "pipe", "-max_pixels", "16777216", "-threads", "1", "-f", format,
    "-i", "pipe:0", "-frames:v", "1", "-vf", "scale=72:72:force_original_aspect_ratio=decrease,format=rgba",
    "-map_metadata", "-1", "-threads", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1",
  ];
  return new Promise<string | undefined>(resolve => {
    const child = execFile(svg ? "rsvg-convert" : "ffmpeg", args, {
      encoding: "buffer", timeout: 1400, killSignal: "SIGKILL", maxBuffer: 48 * 1024, env: { PATH: process.env.PATH },
    }, (error, image) => resolve(!error && image.length > 24 && image.toString("ascii", 1, 4) === "PNG"
      ? "data:image/png;base64," + image.toString("base64") : undefined));
    child.stdin?.on("error", () => {}).end(data);
  });
}

async function findArtwork(path: string, until: number) {
  const root = await projectDirectory(path);
  if (root === "/" || root === homedir() || root === "/tmp" || root === tmpdir()) return;
  for (const file of await candidates(root)) {
    if (Date.now() >= until) return;
    const image = await thumbnail(file.path, file.format).catch(() => undefined);
    if (image) return image;
  }
}

export async function projectArtwork(paths: string[]) {
  const images: Record<string, string> = {};
  if (!Array.isArray(paths)) return images;
  const until = Date.now() + 8000;
  const unique = [...new Set(paths.slice(0, 12))];
  for (let start = 0; start < unique.length && Date.now() < until; start += 3) {
    await Promise.all(unique.slice(start, start + 3).map(async path => {
      const image = await findArtwork(path, until).catch(() => undefined);
      if (image) images[path] = image;
    }));
  }
  return images;
}
