// Use the same verified payload and installer for local and remote engines.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { installRelease } from "../desktop/dist-electron/ssh-environments.mjs";

const stage = process.argv[2];
const input = readFileSync(new URL("../engine/dist/ssh-runtime.gz", import.meta.url));
const version = createHash("sha256").update(input).digest("hex");
execFileSync(process.execPath, ["-e", installRelease, stage, version], { input });
renameSync(join(stage, version), join(stage, "engine"));
