import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { shell } from "electron";

const exec = promisify(execFile);
const fileManagers = ["org.gnome.Nautilus.desktop", "org.kde.dolphin.desktop", "thunar.desktop", "nemo.desktop",
  "org.kde.krusader.desktop", "pcmanfm.desktop", "pcmanfm-qt.desktop", "caja.desktop"];

export async function revealFolder(value: string) {
  try {
    const path = await realpath(value);
    if (!(await stat(path)).isDirectory()) return false;
    if (process.platform !== "linux") return await shell.openPath(path) === "";

    const uri = pathToFileURL(path).href;
    try {
      await exec("gdbus", ["call", "--session", "--timeout", "3", "--dest", "org.freedesktop.FileManager1",
        "--object-path", "/org/freedesktop/FileManager1", "--method", "org.freedesktop.FileManager1.ShowFolders",
        JSON.stringify([uri]), ""], { timeout: 4000 });
      return true;
    } catch { /* Fall back to a graphical desktop entry when the D-Bus interface is unavailable. */ }
    // Directory associations may intentionally point to a terminal. These are file manager entries.
    for (const id of fileManagers) {
      try {
        await exec("gtk-launch", [id, uri], { timeout: 2500 });
        return true;
      } catch { /* Check the next installed graphical manager. */ }
    }
    return false;
  } catch { return false; }
}

const editors: Record<string, string[]> = {
  "Visual Studio Code": ["code.desktop", "visual-studio-code.desktop", "com.visualstudio.code.desktop"],
  "Code - OSS": ["code-oss.desktop"],
  "VSCodium": ["codium.desktop", "com.vscodium.codium.desktop"],
  Zed: ["dev.zed.Zed.desktop", "zed.desktop"],
  Cursor: ["cursor.desktop", "co.anysphere.cursor.desktop"],
  "Sublime Text": ["sublime_text.desktop", "com.sublimetext.three.desktop"],
  Kate: ["org.kde.kate.desktop"],
};

async function editorEntry(name: string) {
  if (process.platform !== "linux" || !Object.hasOwn(editors, name)) return;
  const roots = [process.env.XDG_DATA_HOME || join(homedir(), ".local/share"),
    ...(process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":")].filter(root => root.startsWith("/"));
  for (const entry of editors[name]) {
    for (const root of roots) {
      if (await stat(join(root, "applications", entry)).then(file => file.isFile(), () => false)) return entry;
    }
  }
}

export async function workspaceEditors() {
  const available = await Promise.all(Object.keys(editors).map(async name => await editorEntry(name) ? name : ""));
  return available.filter(Boolean);
}

export async function editWorkspace(name: string, value: string) {
  try {
    const entry = await editorEntry(name);
    if (!entry) return false;
    const path = await realpath(value);
    if (!(await stat(path)).isDirectory()) return false;
    await exec("gtk-launch", [entry, pathToFileURL(path).href], { timeout: 4000 });
    return true;
  } catch { return false; }
}
