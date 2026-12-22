import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import type { RyoportGuest, RyoportMachine } from "../../../../desktop/src/integrations/ryoku/ryoku-native-api";
import { OmpError } from "../../harness/omp/client";
import { engineHome } from "../../paths";
import { localCommand } from "../../commands";

export type NativeMachine = Omit<RyoportMachine, "spice"> & {
  spice?: string; ssh?: string; sshReady?: boolean; sshUser?: string; burn?: boolean; conf: string; dir: string;
};

export async function nativeMachine(name: string): Promise<NativeMachine> {
  const value = JSON.parse(await localCommand("ryovm", ["get", name], 8000)) as NativeMachine;
  if (value?.name !== name) throw new OmpError("Ryoport did not return the selected machine.");
  return value;
}

async function machinePaths(detail: NativeMachine) {
  const { vms } = JSON.parse(await localCommand("ryovm", ["paths"])) as { vms?: string };
  if (!vms || !detail.dir || !isAbsolute(vms) || !isAbsolute(detail.dir)) throw new OmpError("Ryoport returned an invalid machine folder.");
  return { root: await realpath(vms), configuredRoot: vms };
}

async function machineDirectory(detail: NativeMachine) {
  const [{ root }, folder] = await Promise.all([machinePaths(detail), realpath(detail.dir)]);
  const inside = relative(root, folder);
  if (!inside || inside === ".." || inside.startsWith("../") || isAbsolute(inside)) throw new OmpError("The machine folder is outside the Ryoport workspace.");
  const info = await stat(folder);
  if (!info.isDirectory() || info.uid !== process.getuid?.()) throw new OmpError("The Ryoport machine folder is unavailable.");
  return { folder, info };
}

export async function guardMachineStorage(detail: NativeMachine, removing: boolean) {
  const { root, configuredRoot } = await machinePaths(detail);
  if (relative(configuredRoot, detail.dir) !== detail.name) throw new OmpError("This VM uses a shared or custom disk folder. Manage its storage from Ryoport.");
  const info = await lstat(detail.dir).catch(error => {
    if (removing && error?.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info) return;
  if (!info.isDirectory() || info.uid !== process.getuid?.() || await realpath(detail.dir) !== join(root, detail.name)) {
    throw new OmpError("The VM disk folder is unavailable or has moved.");
  }
}

const loginName = /^[a-z_][a-z0-9_.-]{0,63}$/i;

async function provisionedFactoryPassword(detail: NativeMachine) {
  if (detail.sshUser !== "ryoku" || !detail.instant) return false;
  const directory = await machineDirectory(detail).catch(() => undefined);
  if (!directory) return false;
  const seed = await open(join(directory.folder, "user-data"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => undefined);
  if (!seed) return false;
  try {
    const info = await seed.stat();
    if (!info.isFile() || info.uid !== process.getuid?.() || info.size > 128 * 1024) return false;
    const data = await seed.readFile("utf8");
    const managedAccount = /^  - name: ryoku[ \t]*\r?\n((?:^    [^\n]*\n?)*)/m.exec(data)?.[1];
    return /^ssh_pwauth: true[ \t]*\r?$/m.test(data) &&
      /^    plain_text_passwd: ryoku[ \t]*\r?$/m.test(managedAccount ?? "") &&
      /^    lock_passwd: false[ \t]*\r?$/m.test(managedAccount ?? "");
  } finally { await seed.close(); }
}

export async function guestLogin(detail: NativeMachine): Promise<RyoportGuest> {
  const connection = { sshReady: detail.running && detail.sshReady === true, sshForwarded: detail.running && !!detail.ssh };
  if (!detail.instant) return { authentication: "guest-configured", ...connection,
    hint: "This image or installer manages its own login. Inspect the guest documentation or use its console. Ryoni has no verified factory password for this guest." };
  const username = detail.sshUser && loginName.test(detail.sshUser) ? detail.sshUser : "ryoku";
  const factory = await provisionedFactoryPassword(detail);
  return { username, ...connection, authentication: factory ? "key-or-factory-password" : "ryoport-key", factoryPassword: factory ? "ryoku" : undefined,
    hint: factory ? "This older Ryoport cloud seed sets the factory password. Prefer guest-exec with Ryoport’s SSH key. The guest owner may have changed the password or SSH policy."
      : "No factory password was verified. Use guest-exec with Ryoport’s managed SSH key." };
}

export async function machineIdentity(detail: NativeMachine) {
  const info = await lstat(detail.conf).catch(() => undefined);
  if (!info?.isFile() || info.uid !== process.getuid?.()) throw new OmpError("The machine configuration is unavailable.");
  return `${info.dev}:${info.ino}:${info.ctimeMs}`;
}

export interface GuestCommand { command: string; tty: boolean; input: string; timeout: number }

export function guestCommand(value: Record<string, unknown>): GuestCommand {
  if (typeof value.command !== "string" || !value.command.trim() || value.command.length > 8000 || value.command.includes("\0")) {
    throw new OmpError("Provide a guest shell command up to 8,000 characters.");
  }
  if (value.stdin !== undefined && (typeof value.stdin !== "string" || value.stdin.length > 8000)) throw new OmpError("Guest input can contain up to 8,000 characters.");
  const seconds = value.timeoutSeconds ?? 30;
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 1 || seconds > 120) throw new OmpError("Choose a guest timeout from 1 to 120 seconds.");
  return { command: value.command, tty: value.tty === true, input: typeof value.stdin === "string" ? value.stdin : "", timeout: seconds * 1000 };
}

function terminalText(value: string) {
  return value.replace(/\x1b\][^\u0007]*(?:\u0007|\x1b\\)/g, "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").slice(-18000);
}

export async function runGuestCommand(detail: NativeMachine, command: GuestCommand, signal: AbortSignal) {
  const port = Number(detail.ssh);
  if (!detail.running || !Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new OmpError("The machine has no forwarded guest SSH port. Start the machine, then inspect it again.");
  }
  if (!detail.sshUser || !loginName.test(detail.sshUser)) throw new OmpError("Ryoport has no valid guest SSH username.");
  const { folder, info } = await machineDirectory(detail);
  const data = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  const key = join(data, "ryoku", "keys", "ryovm");
  const identity = await lstat(key).catch(() => undefined);
  if (!identity?.isFile() || identity.uid !== process.getuid?.() || (identity.mode & 0o077) !== 0) {
    throw new OmpError("The private Ryoport SSH identity is unavailable. Provision an instant machine through Ryoport first.");
  }
  const hosts = join(engineHome, "ryoport-hosts");
  await mkdir(hosts, { recursive: true, mode: 0o700 });
  const fingerprintFile = createHash("sha256").update(`${folder}:${info.dev}:${info.ino}:${info.birthtimeMs}`).digest("hex");
  const args = ["-F", "/dev/null", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none",
    "-o", "StrictHostKeyChecking=accept-new", "-o", `UserKnownHostsFile=${JSON.stringify(join(hosts, fingerprintFile))}`,
    "-o", "GlobalKnownHostsFile=/dev/null", "-o", "ConnectTimeout=8", "-o", "ClearAllForwardings=yes", "-i", key, "-p", String(port),
    "-l", detail.sshUser, command.tty ? "-tt" : "-T", "127.0.0.1", command.command];
  signal.throwIfAborted();
  return new Promise<{ exitCode: number | null; stdout: string; stderr: string; interrupted?: boolean }>((resolve, reject) => {
    const child = execFile("ssh", args, { signal, timeout: command.timeout, maxBuffer: 180_000, env: { ...process.env, TERM: "xterm" } },
      (error, stdout, stderr) => {
        if (signal.aborted) { reject(signal.reason); return; }
        if (error?.code === "ENOENT") { reject(new OmpError("OpenSSH is unavailable on this host.")); return; }
        resolve({ exitCode: error ? typeof error.code === "number" ? error.code : null : 0,
          stdout: terminalText(stdout), stderr: terminalText(stderr), interrupted: error?.killed || undefined });
      });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(command.input);
  });
}
