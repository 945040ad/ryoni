import { createHash, randomUUID } from "node:crypto";
import type { RyoportContainer, RyoportInventory, RyoportPreview, RyoportResult, RyoportServer, RyoportTargetAction } from "../../../../desktop/src/integrations/ryoku/ryoku-native-api";
import { OmpError } from "../../harness/omp/client";
import { shellEnvironment } from "../../harness/omp/environment";
import { localCommand, openDesktopApp } from "../../commands";

// Keep SSH askpass mode and unrelated provider credentials out of RyoSSH.
function native(program: string, args: string[], signal?: AbortSignal) {
  const env = shellEnvironment(process.cwd());
  if (program === "ryoport" && process.env.DOCKER_HOST?.startsWith("unix://")) env.DOCKER_HOST = process.env.DOCKER_HOST;
  if (program === "ryossh" && args[0] === "connect") env.TERMINAL = process.env.TERMINAL;
  return localCommand(program, args, 10_000, { env, signal });
}
const targetName = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,254}$/;
const validName = (name: unknown): name is string => typeof name === "string" && targetName.test(name);
const label = (value: unknown) => typeof value === "string" && value.length <= 256 && !/[\p{Cc}\p{Cf}]/u.test(value) ? value : undefined;
const port = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535;
type Row = Record<string, unknown>;
const record = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
function list(value: unknown) {
  if (!Array.isArray(value)) throw new Error();
  return value.filter(record);
}

async function servers() {
  try {
    const rows = list(JSON.parse(await native("ryossh", ["list"])));
    return rows.flatMap(row => {
      if (!validName(row.alias)) return [];
      const item: RyoportServer = { alias: row.alias, port: port(row.port) ? row.port : 22,
        group: label(row.group) || undefined, pinned: row.pinned === true,
        tags: Array.isArray(row.tags) ? row.tags.map(label).filter((tag): tag is string => !!tag).slice(0, 24) : [] };
      // Recheck the destination on approval without keeping addresses, usernames or key paths.
      const identity = createHash("sha256").update(JSON.stringify([row.hostName, row.user, row.port, row.identityFile, row.proxyJump])).digest("hex");
      return [{ item, identity }];
    });
  } catch { throw new OmpError("Could not read RyoSSH servers. Check the Ryoport installation and SSH configuration."); }
}

async function containers() {
  // Older Ryoport treats an unknown positional argument as a VM to start. Check the verb first.
  const usage = await native("ryoport", ["--help"]).catch(error => error instanceof OmpError ? error.message : "");
  if (!/\|\s*containers\s*\|/.test(usage.replace(/\[.*?\]/g, ""))) throw new OmpError("Update Ryoport to browse containers.");
  try {
    const rows = list(JSON.parse(await native("ryoport", ["containers"])));
    return rows.flatMap(row => {
      if (!validName(row.name)) return [];
      const ports = Array.isArray(row.ports) ? list(row.ports).flatMap(p => {
        if (!port(p.containerPort) || typeof p.protocol !== "string" || !["tcp", "udp", "sctp"].includes(p.protocol)) return [];
        return [(port(p.hostPort) ? p.hostPort + " → " : "") + p.containerPort + "/" + p.protocol];
      }) : [];
      const item: RyoportContainer = { name: row.name, image: label(row.image) || "Unknown image",
        state: label(row.state) || "unknown", health: label(row.health) || undefined, ports: [...new Set(ports)],
        restarts: typeof row.restartCount === "number" && Number.isSafeInteger(row.restartCount) ? row.restartCount : 0,
        project: record(row.compose) ? label(row.compose.project) || undefined : undefined };
      return [{ item, identity: label(row.id) }];
    });
  } catch (error) {
    if (error instanceof OmpError && /permission denied/i.test(error.message)) throw new OmpError("Ryoport needs access to the container engine.");
    throw new OmpError("Could not read containers. Check that Docker or Podman is running and available to Ryoport.");
  }
}

export async function ryoportInventory(): Promise<RyoportInventory> {
  const [ssh, boxes] = await Promise.allSettled([servers(), containers()]);
  return {
    servers: ssh.status === "fulfilled" ? ssh.value.map(row => row.item) : [],
    containers: boxes.status === "fulfilled" ? boxes.value.map(row => row.item) : [],
    serverError: ssh.status === "rejected" ? ssh.reason.message : undefined,
    containerError: boxes.status === "rejected" ? boxes.reason.message : undefined,
  };
}

const descriptions: Record<RyoportTargetAction, string> = {
  ping: "Check the SSH port once without signing in.",
  connect: "Open an interactive SSH session in your terminal through RyoSSH.",
  server: "Show this server in Ryoport.",
  container: "Show this container in Ryoport.",
  servers: "Open the Servers page in Ryoport.",
  containers: "Open the Containers page in Ryoport.",
};

async function identity(action: RyoportTargetAction, name: string) {
  if (action === "servers" || action === "containers") return action;
  const selected = action === "container" ? (await containers()).find(row => row.item.name === name)
    : (await servers()).find(row => row.item.alias === name);
  if (!selected) throw new OmpError("This target is unavailable. Refresh Ryoport and select it again.");
  return selected.identity;
}

export async function targetPlan(action: RyoportTargetAction, target: unknown) {
  if (typeof action !== "string" || !Object.hasOwn(descriptions, action)) throw new OmpError("Choose a Ryoport action.");
  const page = action === "servers" || action === "containers";
  const name = page ? action === "servers" ? "Servers" : "Containers" : target;
  if (!validName(name)) throw new OmpError("Select a server or container in Ryoport.");
  const command = action === "ping" || action === "connect" ? ["ryossh", action, name]
    : page ? ["ryoport", "--page", action] : ["ryoport", "--select", action + ":" + name];
  return { action, name, command, description: descriptions[action], identity: await identity(action, name) };
}
type Plan = Awaited<ReturnType<typeof targetPlan>>;

export async function runTarget(plan: Plan, signal?: AbortSignal): Promise<RyoportResult> {
  const { action, name, command: [program, ...args] } = plan;
  if (await identity(action, name) !== plan.identity) throw new OmpError("The selected target changed. Refresh Ryoport and review the command again.");
  signal?.throwIfAborted();
  if (program === "ryoport") {
    await openDesktopApp(program, args);
    return { message: "Requested " + name + " in Ryoport." };
  }
  try {
    const result: unknown = JSON.parse(await native(program, args, signal));
    if (!record(result) || result.alias !== name) throw new Error();
    if (action === "connect" && result.launched === true) return { message: "RyoSSH opened a terminal for " + name + "." };
    if (action !== "ping" || typeof result.up !== "boolean" || typeof result.sshUp !== "boolean") throw new Error();
    const rttMs = typeof result.rttMs === "number" && result.rttMs >= 0 ? result.rttMs : undefined;
    return { message: result.sshUp ? "SSH port reachable" + (rttMs === undefined ? "." : " in " + rttMs + " ms.") : "SSH port unreachable.",
      up: result.up, sshUp: result.sshUp, rttMs };
  } catch {
    signal?.throwIfAborted();
    throw new OmpError("RyoSSH could not complete this request. Check the server in Ryoport.");
  }
}

// The renderer receives a single-use handle, never an editable execution request.
const pending = new Map<string, { plan: Plan; until: number }>();
export async function previewTarget(action: RyoportTargetAction, target?: string): Promise<RyoportPreview> {
  const plan = await targetPlan(action, target);
  const id = randomUUID();
  for (const [key, value] of pending) if (value.until <= Date.now() || pending.size >= 32) pending.delete(key);
  pending.set(id, { plan, until: Date.now() + 120_000 });
  return { id, action, name: plan.name, command: plan.command.join(" "), description: plan.description };
}

export function confirmTarget(id: string) {
  const entry = pending.get(id);
  pending.delete(id);
  if (!entry || entry.until <= Date.now()) throw new OmpError("This preview expired. Review the command again.");
  return runTarget(entry.plan);
}
