import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { testHomeProblem } from "./test-home";

export const engineHome = process.env.RYONI_ENGINE_HOME || join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "ryoku", "ryoni-engine");
// Every folder below is created on import, so a test bundle that forgot its own home would write
// real chats, pictures and keys into the owner's state. Refuse it instead.
const sharedHome = testHomeProblem();
if (sharedHome) throw new Error(sharedHome);
const profile = createHash("sha256").update(engineHome).digest("hex").slice(0, 14);
export const runHome = join((process.env.RYONI_ENGINE_HOME ? engineHome : process.env.XDG_RUNTIME_DIR) || engineHome, "ryoni-" + profile);
export const socketPath = process.env.RYONI_TUNNEL_SOCKET || join(runHome, "engine.sock");
export const lockPath = join(runHome, "start.lock");
export const supervisorPath = join(runHome, "systemd-unit");
export const handoffPath = join(runHome, "systemd-handoff");
