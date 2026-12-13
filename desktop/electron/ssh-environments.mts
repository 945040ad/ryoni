import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { request } from "node:http";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { checkSshHost, provisionSshNode } from "./ssh-node.mjs";
import { sshAliases } from "./ssh-config.mjs";
import { captured as capture, SshSession } from "./ssh-session.mjs";
import { login, node, remoteValue, report } from "./ssh-remote.mjs";
import type { PromptForSsh } from "./ssh-prompts.mjs";

type Host = { id: string; name: string; target: string; port?: number; identity?: string; jump?: string; reconnect?: boolean };
type Catalog = { active?: string; hosts: Host[] };

const releaseRoot = 'runtime="${XDG_DATA_HOME:-$HOME/.local/share}/ryoni-ssh"; export RYONI_ENGINE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}/ryoni-ssh/engine"; ';
const installRelease = `
const fs = require("node:fs"), p = require("node:path"), crypto = require("node:crypto");
const [root, version] = process.argv.slice(1);
const dest = p.join(root, version);
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const files = [input.server, input.cli, input.varlock].map(data => Buffer.from(data, "base64"));
if (crypto.createHash("sha256").update(files[0]).update(files[1]).update(files[2]).digest("hex") !== version)
  throw Error("Runtime integrity check failed.");
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
const temp = fs.mkdtempSync(p.join(root, ".install-"));
try {
  fs.writeFileSync(p.join(temp, "server.mjs"), files[0], { mode: 0o600 });
  fs.writeFileSync(p.join(temp, "cli.mjs"), files[1], { mode: 0o600 });
  const runtime = JSON.parse(require("node:zlib").gunzipSync(files[2], { maxOutputLength: 16777216 }));
  for (const [path, data] of runtime) {
    if (p.isAbsolute(path) || path.split("/").includes("..")) throw Error("Invalid project runtime path.");
    const file = p.join(temp, "varlock", path);
    fs.mkdirSync(p.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, Buffer.from(data, "base64"), { mode: 0o600, flag: "wx" });
  }
  try { fs.renameSync(temp, dest); }
  catch (error) { if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error; }
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
`;

function existingKnownHosts(value: string) {
  const existing = (path: string) => existsSync(path.startsWith("~/") ? join(homedir(), path.slice(2)) : path);
  // ssh -G flattens the path list and strips quotes from names containing spaces.
  if (existing(value)) return [value];
  return value.split(/\s+(?=[/~%])/).flatMap(path => existing(path) ? [path] : path.split(/\s+/))
    .filter(path => path && path !== "none");
}

function runtime(launcher: string) {
  const local = process.env.XDG_DATA_HOME || join(homedir(), ".local/share");
  for (const dir of [join(dirname(realpathSync(launcher)), "../engine/dist"), join(local, "ryoku/ryoni-engine/dist")]) {
    try {
      const server = readFileSync(join(dir, "server.mjs"));
      const cli = readFileSync(join(dir, "cli.mjs"));
      const source = join(dir, "varlock");
      const paths = readdirSync(source, { recursive: true, withFileTypes: true }).filter(item => item.isFile())
        .map(item => join(item.parentPath, item.name).slice(source.length + 1)).sort();
      const varlock = gzipSync(JSON.stringify(paths.map(path => [path, readFileSync(join(source, path)).toString("base64")])));
      return { version: createHash("sha256").update(server).update(cli).update(varlock).digest("hex"),
        input: JSON.stringify({ server: server.toString("base64"), cli: cli.toString("base64"), varlock: varlock.toString("base64") }) };
    } catch { continue; }
  }
  throw new Error("The installed Ryoni engine bundle is missing.");
}

async function ping(socketPath: string) {
  return new Promise<void>((resolve, reject) => {
    const req = request({ socketPath, path: "/rpc", method: "POST", timeout: 1500,
      headers: { "Content-Type": "application/json", "Content-Length": 12 } }, response => {
      response.resume();
      if (response.statusCode === 200) resolve();
      else reject(new Error("The remote Ryoni engine did not respond."));
    });
    req.on("timeout", () => req.destroy(new Error("The remote channel timed out.")));
    req.on("error", reject);
    req.end('{"op":"get"}');
  });
}

function profile(value: unknown, id = randomUUID() as string): Host {
  if (!value || typeof value !== "object") throw new Error("Enter an SSH host.");
  const { name, target, port, identity, jump, reconnect } = value as Partial<Host>;
  const address = typeof target === "string" ? target.trim() : "";
  if (!/^(?:[\w][\w.-]*@)?(?:[A-Za-z0-9_][A-Za-z0-9_.-]*|\[[\da-fA-F:]+\]|[\da-fA-F][\da-fA-F:]+)$/.test(address) || address.length > 250) {
    throw new Error("Enter an SSH alias or user@host.");
  }
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("Use a port from 1 to 65535.");
  if (identity && (typeof identity !== "string" || !isAbsolute(identity) || /[\r\n\0]/.test(identity))) throw new Error("Choose an SSH identity file.");
  if (jump && (typeof jump !== "string" || jump.length > 250 || jump.split(",").some(hop => {
    const match = /^(?:[\w][\w.-]*@)?(?:[\w][\w.-]*|\[[\da-fA-F:]+\])(?::(\d{1,5}))?$/.exec(hop);
    return !match || match[1] && (Number(match[1]) < 1 || Number(match[1]) > 65535);
  }))) throw new Error("Enter a jump host or SSH alias, with an optional port.");
  return { id, name: (typeof name === "string" ? name.trim().slice(0, 64) : "") || address,
    target: address, port, identity, jump: jump || undefined, reconnect: reconnect === false ? false : undefined };
}

export class SshEnvironments {
  readonly file: string;
  readonly knownHosts: string;
  private catalog: Catalog = { hosts: [] };
  private tunnel?: SshSession;
  private opening?: Promise<SshSession>;
  private forwards = new Map<number, Promise<number>>();
  private busy = false;
  private passiveFailure?: { host: string; retryAt: number; cause: unknown };
  private tested?: { key: string; session: SshSession; timer: ReturnType<typeof setTimeout> };

  constructor(private store: string, private launcher: string) {
    this.file = join(store, "ssh-environments.json");
    this.knownHosts = join(store, "ssh-known-hosts");
    try {
      const catalog = JSON.parse(readFileSync(this.file, "utf8")) as Catalog;
      const hosts = catalog.hosts.map(host => profile(host, host.id));
      this.catalog = { hosts, active: hosts.some(host => host.id === catalog.active && host.reconnect !== false) ? catalog.active : undefined };
    } catch { /* Start on this computer when no catalog exists. */ }
  }

  get active() { return this.catalog.active; }
  get current() { return this.catalog.hosts.find(host => host.id === this.active); }

  list() {
    return { ...this.catalog, connected: this.tunnel?.running ?? false };
  }

  private async save(value: Catalog) {
    await mkdir(this.store, { recursive: true, mode: 0o700 });
    const temp = this.file + ".next";
    await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
    await rename(temp, this.file);
    this.catalog = value;
  }

  private targetArgs(host: Host) {
    return ["-o", "ConnectTimeout=8", "-o", "ForwardAgent=no", "-o", "UpdateHostKeys=no", "-o", "PermitLocalCommand=no",
      ...(host.port ? ["-p", String(host.port)] : []),
      ...(host.jump ? ["-J", host.jump] : []),
      ...(host.identity ? ["-o", "IdentitiesOnly=yes", "-i", host.identity] : [])];
  }

  private async start(host: Host, prompt?: PromptForSsh) {
    const args = this.targetArgs(host);
    const config = await capture("ssh", [...args, "-G", "--", host.target], 8000);
    const known = config.split("\n").find(line => line.startsWith("userknownhostsfile "))?.slice("userknownhostsfile ".length);
    const trusted = [this.knownHosts, ...existingKnownHosts(known ?? "~/.ssh/known_hosts ~/.ssh/known_hosts2")]
      .map(path => '"' + path.replaceAll("\\", "\\\\").replaceAll('"', '\\"') + '"').join(" ");
    await mkdir(this.store, { recursive: true, mode: 0o700 });
    return SshSession.start([...args, "-o", `UserKnownHostsFile=${trusted}`], host.target, prompt);
  }

  private testKey(host: Host) { return JSON.stringify([host.target, host.port, host.identity, host.jump]); }

  private takeTest(host?: Host) {
    const tested = this.tested;
    if (!tested) return;
    this.tested = undefined;
    clearTimeout(tested.timer);
    if (host && tested.key === this.testKey(host) && tested.session.running) return tested.session;
    tested.session.close();
  }

  private async open(host: Host, prompt?: PromptForSsh): Promise<SshSession> {
    const session = this.takeTest(host) ?? await this.start(host, prompt);
    try {
      const prereqs = await checkSshHost(session);
      if (prereqs.provision) await provisionSshNode(session, prereqs.provision);
      const bundle = runtime(this.launcher);
      const dir = '$runtime/' + bundle.version;
      const launch = releaseRoot + `test -s "${dir}/server.mjs" && test -s "${dir}/cli.mjs" && node "${dir}/cli.mjs" ssh-ensure`;
      let stdout = await session.exec(login(releaseRoot + `test -s "${dir}/cli.mjs" && printf yes || :`));
      if (!stdout.trim().endsWith("yes")) {
        const install = releaseRoot + node(installRelease) + ` "$runtime" ${bundle.version}`;
        await session.exec(login(install), bundle.input, 55_000);
      }
      stdout = await session.exec(login(launch));
      const remote = remoteValue<{ socket: string }>(stdout).socket;
      if (typeof remote !== "string" || !isAbsolute(remote) || /[:\r\n]/.test(remote)) {
        throw new Error("The remote runtime returned an invalid socket.");
      }
      try {
        await session.forward(`${session.socket}:${remote}`);
        for (let attempt = 0; attempt < 5; attempt++) {
          try { await ping(session.socket); return session; }
          catch { if (!session.running || attempt === 4) throw new Error("The remote Ryoni engine did not respond."); }
          await delay(120);
        }
      } catch (cause) {
        throw new Error("Could not open the private workspace channel. Check SSH stream-local forwarding on the host.", { cause });
      }
      throw new Error("The remote workspace is unavailable.");
    } catch (cause) { session.close(); throw cause; }
  }

  private detach() {
    this.forwards.clear();
    this.tunnel?.close();
    this.tunnel = undefined;
  }

  dispose() { this.takeTest(); this.detach(); }

  async forwardPort(remotePort: number) {
    if (!this.current) return remotePort;
    const session = await this.connection();
    if (!session) throw new Error("The SSH workspace changed.");
    const existing = this.forwards.get(remotePort);
    if (existing) return existing;
    const job = new Promise<number>((resolve, reject) => {
      const reservation = createServer();
      reservation.once("error", reject);
      reservation.listen(0, "127.0.0.1", () => {
        const address = reservation.address();
        reservation.close(error => {
          if (error || !address || typeof address === "string") reject(error ?? new Error("Could not allocate a local port."));
          else resolve(address.port);
        });
      });
    }).then(async localPort => {
      if (this.tunnel !== session) throw new Error("The SSH workspace changed.");
      await session.forward(`127.0.0.1:${localPort}:127.0.0.1:${remotePort}`);
      return localPort;
    }).catch(error => { if (this.forwards.get(remotePort) === job) this.forwards.delete(remotePort); throw error; });
    this.forwards.set(remotePort, job);
    return job;
  }

  async connection(prompt?: PromptForSsh) {
    const host = this.current;
    if (!host) return;
    if (this.tunnel?.running) return this.tunnel;
    // A passive retry may already be in progress when the user clicks Reconnect.
    if (prompt && this.opening) await this.opening.catch(() => undefined);
    if (this.tunnel?.running) return this.tunnel;
    if (!prompt && this.passiveFailure?.host === host.id && this.passiveFailure.retryAt > Date.now()) {
      throw this.passiveFailure.cause;
    }
    const attempt = this.opening ??= this.open(host, prompt).then(session => {
      if (this.active !== host.id) { session.close(); throw new Error("The environment changed."); }
      this.detach();
      this.tunnel = session;
      this.passiveFailure = undefined;
      return session;
    }).catch(cause => {
      if (this.active === host.id) this.passiveFailure = { host: host.id, retryAt: Date.now() + 5000, cause };
      throw cause;
    }).finally(() => { this.opening = undefined; });
    return attempt;
  }

  async socket() { return (await this.connection())?.socket; }

  async action(action: string, data?: unknown, prompt?: PromptForSsh) {
    if (action === "list") return this.list();
    if (action === "aliases") return sshAliases();
    if (this.busy) throw new Error("Wait for the current environment operation to finish.");
    this.busy = true;
    try {
      if (action === "test") {
        const host = profile(data);
        this.takeTest();
        const session = await this.start(host, prompt);
        try {
          const status = await checkSshHost(session);
          const timer = setTimeout(() => this.takeTest(), 120_000);
          timer.unref();
          this.tested = { key: this.testKey(host), session, timer };
          return status;
        } catch (cause) { session.close(); throw cause; }
      }
      if (action === "save") {
        const id = (data as Partial<Host> | undefined)?.id;
        if (id && (!this.catalog.hosts.some(host => host.id === id) || this.active === id)) throw new Error("Switch to this computer before editing that environment.");
        const host = profile(data, id);
        if (this.catalog.hosts.some(item => item.id !== id && this.testKey(item) === this.testKey(host))) {
          throw new Error("This SSH environment is already saved.");
        }
        if (this.catalog.hosts.length >= 30 && !id) throw new Error("Remove an environment before adding another.");
        await this.save({ ...this.catalog, hosts: [...this.catalog.hosts.filter(item => item.id !== host.id), host] });
        return this.list();
      }
      if (action === "remove") {
        if (data === this.active) throw new Error("Switch to this computer before removing that environment.");
        await this.save({ ...this.catalog, hosts: this.catalog.hosts.filter(host => host.id !== data) });
        return this.list();
      }
      if (action === "connect") {
        const host = this.catalog.hosts.find(item => item.id === data);
        if (!host) throw new Error("Choose a saved SSH environment.");
        const next = host.id === this.active ? undefined : await this.open(host, prompt);
        if (!next) await this.connection(prompt);
        else {
          try { await this.save({ ...this.catalog, active: host.id }); }
          catch (cause) { next.close(); throw cause; }
          this.detach();
          this.tunnel = next;
        }
        return this.list();
      }
      if (action === "local") {
        await this.save({ ...this.catalog, active: undefined });
        this.takeTest();
        this.detach();
        return this.list();
      }
      throw new Error("Unknown environment action.");
    } finally { this.busy = false; }
  }

  async folders(path?: string, iso = false) {
    const session = await this.connection();
    if (!session) throw new Error("Choose an SSH environment.");
    if (path !== undefined && (!isAbsolute(path) || path.length > 4096)) throw new Error("Enter an absolute remote path.");
    const script = `const fs=require("node:fs"), p=require("node:path"), os=require("node:os");
const input=p.resolve(process.argv[1] || os.homedir());
const findImages=process.argv[2]==="iso";
let here=input, folders=[], images=[], selected;
try {
  if(findImages&&/\\.iso$/i.test(input)&&fs.statSync(input,{throwIfNoEntry:false})?.isFile()){
    here=p.dirname(input); selected=input;
  }
  const rows=fs.readdirSync(here,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name));
  for (const entry of rows) {
    let details=entry;
    if (entry.isSymbolicLink()) {
      try { details=fs.statSync(p.join(here,entry.name)); } catch { continue; }
    }
    if (details.isDirectory()&&folders.length<500) folders.push(entry.name);
    else if(findImages&&details.isFile()&&/\\.iso$/i.test(entry.name)&&images.length<500) images.push(entry.name);
  }
}
catch { console.error("Unable to read that remote folder."); process.exit(1); }
${report}{path:here,parent:p.dirname(here),folders,images,selected}));`;
    return remoteValue<{ path: string; parent: string; folders: string[]; images?: string[]; selected?: string }>(
      await session.exec(login(node(script, path ?? "", iso ? "iso" : ""))));
  }
}
