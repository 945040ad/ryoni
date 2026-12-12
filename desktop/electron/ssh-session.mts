import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { sessionAskpass, type PromptForSsh } from "./ssh-prompts.mjs";

export function sshFailure(stderr: string, fallback: string) {
  return new Error(stderr.split("\n").filter(line => !line.startsWith("(Use `node") && !line.startsWith("(node:")).join("\n").trim().slice(-1300) || fallback);
}

export function captured(binary: string, args: string[], timeout: number, input: Buffer | string = "", signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024, signal }, (error, stdout, stderr) => {
      if (signal?.aborted) reject(signal.reason);
      else if (error) reject(sshFailure(stderr, error.killed ? "The SSH request timed out." : "The SSH request failed."));
      else resolve(stdout);
    });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(input);
  });
}

export class SshSession {
  public readonly socket: string;
  private readonly control: string;

  constructor(public readonly directory: string, private readonly child: ChildProcess, private readonly target: string) {
    this.socket = join(directory, "engine");
    this.control = join(directory, "control");
  }

  get running() { return this.child.exitCode === null && this.child.signalCode === null && !!this.child.pid; }

  private command(args: string[]) {
    return ["-S", this.control, "-o", "ControlMaster=no", "-o", "BatchMode=yes",
      "-o", "StrictHostKeyChecking=yes", "-o", "ProxyCommand=false", "-o", "RemoteCommand=none", "-o", "ClearAllForwardings=no", ...args, "--", this.target];
  }

  async forward(spec: string) {
    if (!this.running) throw new Error("The SSH connection closed.");
    await captured("ssh", this.command(["-O", "forward", "-L", spec]), 10_000);
  }

  exec(command: string, input: Buffer | string = "", timeout = 20_000, signal?: AbortSignal) {
    if (!this.running) throw new Error("The SSH connection closed.");
    return captured("ssh", [...this.command(["-T"]), command], timeout, input, signal);
  }

  transfer(command: string) {
    if (!this.running) throw new Error("The SSH connection closed.");
    return spawn("ssh", [...this.command(["-T"]), command], { stdio: ["pipe", "pipe", "pipe"] });
  }

  close() {
    this.child.kill();
    void rm(this.directory, { recursive: true, force: true }).catch(() => undefined);
  }

  static async start(args: string[], target: string, prompt?: PromptForSsh) {
    // A short, private path also fits the platform's Unix-socket length limit.
    const directory = await mkdtemp(join(tmpdir(), "rssh-"));
    const control = join(directory, "control");
    let askpass: Awaited<ReturnType<typeof sessionAskpass>> | undefined;
    let session: SshSession | undefined;
    try {
      askpass = prompt && await sessionAskpass(directory, prompt, () => session?.close());
      const child = spawn("ssh", [...args, "-M", "-N", "-T", "-S", control,
        "-o", "ControlPersist=no", "-o", "ClearAllForwardings=yes", "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2",
        "-o", "NumberOfPasswordPrompts=3", "-o", `BatchMode=${askpass ? "no" : "yes"}`, "-o", `StrictHostKeyChecking=${askpass ? "ask" : "yes"}`,
        "--", target], { stdio: ["ignore", "ignore", "pipe"], env: askpass?.env });
      session = new SshSession(directory, child, target);
      let error = "";
      child.stderr.on("data", data => { error = (error + data).slice(-4000); });
      child.once("error", cause => { error = cause.message; });
      child.once("exit", () => { void rm(directory, { recursive: true, force: true }).catch(() => undefined); });
      const until = Date.now() + (askpass ? 115_000 : 12_000);
      while (session.running && Date.now() < until) {
        if (await stat(control).then(value => value.isSocket(), () => false)) {
          await captured("ssh", session.command(["-O", "check"]), 5000);
          return session;
        }
        await delay(95);
      }
      throw sshFailure(error, "Could not authenticate to the SSH host.");
    } catch (cause) {
      session?.close();
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
      throw cause;
    } finally { askpass?.close(); }
  }
}
