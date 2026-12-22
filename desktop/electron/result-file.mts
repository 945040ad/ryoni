import { stat } from "node:fs/promises";
import type { Shell } from "electron";

/** Opens a chat's file with the system's own apps, where Ryoku's are not there to do it. */
export async function openResultFile(shell: Pick<Shell, "openPath" | "showItemInFolder">, path: string, action: unknown) {
  // An agent may have written this file, so one the system would run is only shown in its folder.
  const runs = /\.(desktop|appimage|jar|exe|msi)$/i.test(path) || ((await stat(path)).mode & 0o111) !== 0;
  if (action === "editor" && !runs) return await shell.openPath(path) === "";
  shell.showItemInFolder(path);
  return true;
}
