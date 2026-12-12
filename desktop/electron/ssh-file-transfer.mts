import { constants, createWriteStream } from "node:fs";
import { mkdtemp, open, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, posix, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { login, node, remoteValue, report } from "./ssh-remote.mjs";
import { sshFailure, type SshSession } from "./ssh-session.mjs";

const marker = Buffer.from("RYONI_SSH_FILE\n");

function transferPayload() {
  let prefix: Buffer | undefined = Buffer.alloc(0);
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (!prefix) { callback(null, chunk); return; }
      prefix = Buffer.concat([prefix, chunk]);
      const start = prefix.indexOf(marker);
      if (start >= 0) {
        const data = prefix.subarray(start + marker.length);
        prefix = undefined;
        callback(null, data);
      } else if (prefix.length > 8192) callback(new Error("The remote file response was incomplete."));
      else callback();
    },
    flush(callback) { callback(prefix ? new Error("The remote file response was incomplete.") : undefined); },
  });
}

export async function streamSsh<T>(session: SshSession, command: string, pipe: (child: ReturnType<SshSession["transfer"]>) => Promise<T>) {
  const child = session.transfer(login(command));
  let stderr = "";
  child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-4000); });
  const closed = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(sshFailure(stderr, "The file transfer was interrupted.")));
  });
  try {
    const [, result] = await Promise.all([closed, pipe(child)]);
    return result;
  } finally { if (child.exitCode === null && child.signalCode === null) child.kill(); }
}

export class SshFileTransfer {
  private constructor(private session: SshSession, private staging: string) {}

  static async withStage<T>(session: SshSession, run: (files: SshFileTransfer) => Promise<T>) {
    const make = node(`const fs=require("node:fs"), p=require("node:path"), os=require("node:os");
const state=process.env.XDG_STATE_HOME||p.join(os.homedir(),".local","state");
const parent=p.join(state,"ryoni-ssh","transfers");
fs.mkdirSync(parent,{recursive:true,mode:0o700});
${report}fs.mkdtempSync(p.join(parent,"ryoni-transfer-"))));`);
    const dir = remoteValue<string>(await session.exec(login(make)));
    if (typeof dir !== "string" || !posix.isAbsolute(dir) || !/^ryoni-transfer-[A-Za-z0-9]+$/.test(posix.basename(dir))) {
      throw new Error("Could not prepare the remote file transfer.");
    }
    try { return await run(new SshFileTransfer(session, dir)); }
    finally {
      const remove = node('require("node:fs").rmSync(process.argv[1],{recursive:true,force:true});', dir);
      await session.exec(login(remove), "", 4000).catch(() => undefined);
    }
  }

  path(name: string) {
    if (!name || name === "." || name === ".." || name.includes(sep) || /[\\\0\r\n]/.test(name)) throw new Error("Invalid file name.");
    return posix.join(this.staging, name);
  }

  async upload(path: string, signal?: AbortSignal) {
    if (!isAbsolute(path)) throw new Error("Choose a local file.");
    const remote = this.path(basename(path));
    const input = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!(await input.stat()).isFile()) throw new Error("Choose a regular file.");
      const write = node(`const fs=require("node:fs"), {pipeline}=require("node:stream/promises");
pipeline(process.stdin,fs.createWriteStream(process.argv[1],{mode:0o600,flags:"wx"})).catch((error)=>{
  console.error(["EDQUOT","ENOSPC"].includes(error.code)||error.errno===-122?"The SSH host is out of space for this transfer.":error.message); process.exitCode=1;
});`, remote);
      await streamSsh(this.session, write, async child => {
        child.stdout.resume();
        await pipeline(input.createReadStream(), child.stdin, { signal });
      });
      return remote;
    } finally { await input.close(); }
  }

  async download(name: string, output: string) {
    const from = this.path(name);
    const temp = await mkdtemp(dirname(output) + sep + ".ryoni-export-");
    const filename = temp + sep + "chat.html";
    try {
      const read = node(`const fs=require("node:fs"), {pipeline}=require("node:stream/promises");
(async()=>{
  const handle = await fs.promises.open(process.argv[1],fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw Error("Choose a regular file.");
    process.stdout.write("RYONI_SSH_FILE\\n");
    await pipeline(handle.createReadStream(),process.stdout);
  } finally { await handle.close(); }
})().catch((error)=>{console.error(error.message); process.exitCode=1;});`, from);
      await streamSsh(this.session, read, child => {
        child.stdin.on("error", () => undefined);
        child.stdin.end();
        return pipeline(child.stdout, transferPayload(), createWriteStream(filename, { flags: "wx", mode: 0o600 }));
      });
      await rename(filename, output);
    } finally { await rm(temp, { recursive: true, force: true }); }
  }
}
