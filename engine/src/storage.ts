import { lstat, opendir, statfs } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, isAbsolute, join, resolve } from "node:path";

const groups: Record<string, string> = {
  zip: "Archives", gz: "Archives", xz: "Archives", tar: "Archives", rar: "Archives", "7z": "Archives",
  pdf: "Documents", txt: "Documents", docx: "Documents", md: "Documents", epub: "Documents",
  iso: "Disk images and installers", img: "Disk images and installers", deb: "Disk images and installers", appimage: "Disk images and installers",
  mp4: "Video", mov: "Video", mkv: "Video", webm: "Video",
  jpg: "Images", jpeg: "Images", png: "Images", webp: "Images", heic: "Images",
  mp3: "Audio", wav: "Audio", flac: "Audio", m4a: "Audio",
};

function downloadsDirectory() {
  const configured = process.env.XDG_DOWNLOAD_DIR;
  if (!configured) return join(homedir(), "Downloads");
  const path = configured.replace(/^\$(?:HOME|\{HOME\})(?=\/|$)/, homedir());
  return isAbsolute(path) ? resolve(path) : join(homedir(), "Downloads");
}

export async function reviewStorage(signal?: AbortSignal) {
  const root = downloadsDirectory();
  const totals = new Map<string, { files: number; bytes: number }>();
  const folders = [root];
  const limit = 12_000;
  const deadline = Date.now() + 9000;
  let examined = 0;
  let files = 0;
  let bytes = 0;
  let skipped = 0;
  let truncated = false;
  let hasDownloads = true;
  const volume = await statfs(homedir()).catch(() => undefined);
  while (folders.length && !truncated) {
    signal?.throwIfAborted();
    const folder = folders.pop()!;
    try {
      const info = await lstat(folder);
      if (!info.isDirectory()) { skipped++; continue; }
      const directory = await opendir(folder);
      for await (const entry of directory) {
        signal?.throwIfAborted();
        if (++examined > limit || Date.now() > deadline) { truncated = true; break; }
        const path = join(folder, entry.name);
        if (entry.isDirectory()) { folders.push(path); continue; }
        if (!entry.isFile()) continue;
        const stat = await lstat(path).catch(() => undefined);
        if (!stat?.isFile()) { skipped++; continue; }
        const suffix = extname(entry.name).slice(1).toLowerCase();
        const group = Object.hasOwn(groups, suffix) ? groups[suffix] : "Other files";
        const result = totals.get(group) ?? { files: 0, bytes: 0 };
        result.files++;
        result.bytes += stat.size;
        totals.set(group, result);
        files++;
        bytes += stat.size;
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (folder === root && (error as NodeJS.ErrnoException).code === "ENOENT") hasDownloads = false;
      else skipped++;
    }
  }
  return { files, bytes, skipped, truncated, hasDownloads,
    freeBytes: volume === undefined ? null : volume.bavail * volume.bsize,
    groups: Array.from(totals, ([name, value]) => ({ name, ...value })).sort((a, b) => b.bytes - a.bytes) };
}

export type StorageReport = Awaited<ReturnType<typeof reviewStorage>>;
const units = ["B", "KiB", "MiB", "GiB", "TiB"];
function displaySize(bytes: number) {
  const unit = Math.min(units.length - 1, bytes ? Math.floor(Math.log(bytes) / Math.log(1024)) : 0);
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes / 1024 ** unit)} ${units[unit]}`;
}

export function formatStorage(report: StorageReport) {
  const lines = report.hasDownloads
    ? [`Downloads contains ${report.files.toLocaleString()} ${report.files === 1 ? "file" : "files"} totaling ${displaySize(report.bytes)}${report.truncated ? " in the part scanned" : ""}.`]
    : ["The Downloads folder could not be found."];
  if (report.freeBytes !== null) lines.push(`The home filesystem has ${displaySize(report.freeBytes)} available.`);
  for (const group of report.groups.slice(0, 4)) lines.push(`${group.name} · ${displaySize(group.bytes)} (${group.files.toLocaleString()})`);
  if (report.skipped) lines.push(`Could not inspect ${report.skipped.toLocaleString()} ${report.skipped === 1 ? "entry" : "entries"}.`);
  return lines.join("\n");
}
