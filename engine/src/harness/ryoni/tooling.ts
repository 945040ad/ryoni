import { accessSync, constants, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { maskSecrets } from "../../secret-mask";
import { record } from "../adapter";

let preferRtk = () => true;
export function setRtkPreference(read: () => boolean) { preferRtk = read; }

function rtkBinary() {
  const path = process.env.RYONI_RTK;
  if (!path || !isAbsolute(path) || process.env.RTK_DISABLED === "1" || !preferRtk()) return;
  try {
    accessSync(path, constants.X_OK);
    if (statSync(path).isFile()) return path;
  } catch { /* An unpackaged or incomplete installation keeps plain shell commands. */ }
}

export const rtkEnabled = () => !!rtkBinary();

// Only wrap simple, human-readable summaries and test runs. Leave exact formats, shell
// expressions and explicit "command ..." requests alone. Never retry a failed command.
const summary = /^git (?:status|diff (?:--(?:cached|staged) )?--stat|log(?: -[1-9]\d?)?)$/;
const tests = /^(?:(?:npm|pnpm|yarn|bun) (?:run )?test(?::[\w.-]+)?|go test|cargo test|node --test|pytest|python3? -m pytest)(?: (?:[\w./@][\w./@-]*|-[vpq]|-run|--prefix|--workspace))*$/;

/** Change the SDK's validated arguments before approval so the user sees the exact command. */
export function rewriteShell(args: unknown) {
  const input = record(args), command = input.command;
  if (typeof command !== "string" || command.length > 1024 || maskSecrets(command) !== command) return;
  const prefix = summary.test(command) ? "" : tests.test(command) ? "test -- " : undefined;
  if (prefix === undefined) return;
  const binary = rtkBinary();
  if (binary) input.command = "'" + binary.replaceAll("'", "'\\''") + "' " + prefix + command;
}
