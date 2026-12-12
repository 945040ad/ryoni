import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

export const engineHome = process.env.RYONI_ENGINE_HOME || join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "ryoku", "ryoni-engine");
const profile = createHash("sha256").update(engineHome).digest("hex").slice(0, 14);
export const runHome = join((process.env.RYONI_ENGINE_HOME ? engineHome : process.env.XDG_RUNTIME_DIR) || engineHome, "ryoni-" + profile);
export const socketPath = process.env.RYONI_TUNNEL_SOCKET || join(runHome, "engine.sock");
export const lockPath = join(runHome, "start.lock");
export const supervisorPath = join(runHome, "systemd-unit");
export const handoffPath = join(runHome, "systemd-handoff");
