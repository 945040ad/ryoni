import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

/** Whether this computer runs Ryoku. The engine asks the same question of the computer it is on. */
export const ryokuHere = () => (process.env.PATH ?? "").split(delimiter).some(directory => {
  if (!directory.startsWith("/")) return false;
  try { accessSync(join(directory, "ryoku-shell"), constants.X_OK); return true; } catch { return false; }
});
