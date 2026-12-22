import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdtemp, open, readFile, realpath, rm } from "node:fs/promises";
import { createConnection } from "node:net";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import type { RyoportConsole, RyoportInput } from "../../../../desktop/src/integrations/ryoku/ryoku-native-api";
import { OmpError } from "../../harness/omp/client";
import { runHome } from "../../paths";
import { localCommand } from "../../commands";

export const machineName = /^[a-z0-9][a-z0-9_.-]{0,62}$/i;
const qcodes = /^(?:[a-z0-9]|f[1-9]|f1[0-2]|esc|tab|ret|backspace|delete|insert|home|end|pgup|pgdn|up|down|left|right|spc|shift|ctrl|alt|meta_l|minus|equal|dot|slash|comma|semicolon|apostrophe|backslash|bracket_left|bracket_right|grave_accent)$/;
const inFlight = new Map<string, Promise<unknown>>();
const frames = new Map<string, Promise<RyoportConsole>>();

export function qmpSocket(name: string) {
  return join(runHome, `vm-${createHash("sha256").update(name).digest("hex").slice(0, 13)}.sock`);
}

export function vmLaunchEnvironment(name: string) {
  const socket = qmpSocket(name);
  const env = { ...process.env, public_dir: "none" };
  // Quickemu splits its extra_args string into arguments.
  if (socket.length >= 102 || !/^\/[\w/.-]+$/.test(socket)) return env;
  return { ...env, extra_args: `-qmp unix:${socket},server=on,wait=off` };
}

function serialize<T>(name: string, run: () => Promise<T>) {
  const next = (inFlight.get(name) ?? Promise.resolve()).catch(() => undefined).then(run);
  inFlight.set(name, next);
  return next.finally(() => { if (inFlight.get(name) === next) inFlight.delete(name); });
}

async function ownedSocket(socket: string) {
  const info = await lstat(socket).catch(() => undefined);
  return !!info?.isSocket() && info.uid === process.getuid?.();
}

async function hmpSocket(name: string) {
  const [{ vms }, detail] = await Promise.all([
    localCommand("ryovm", ["paths"]).then(value => JSON.parse(value) as { vms?: string }),
    localCommand("ryovm", ["get", name]).then(value => JSON.parse(value) as { running?: boolean; name?: string; dir?: string }),
  ]);
  if (!detail.running || detail.name !== name) throw new OmpError("Start this Ryoport machine to see its console.");
  if (!vms || !detail.dir || !isAbsolute(vms) || !isAbsolute(detail.dir)) throw new OmpError("Ryoport returned an invalid machine path.");
  const [root, folder] = await Promise.all([realpath(vms), realpath(detail.dir)]);
  const inside = relative(root, folder);
  if (!inside || inside === ".." || inside.startsWith("../") || isAbsolute(inside)) throw new OmpError("The machine console is outside the Ryoport machine folder.");
  const socket = join(folder, `${name}-monitor.socket`);
  if (!await ownedSocket(socket)) throw new OmpError("This machine has no local QEMU console.");
  return socket;
}

async function exchange(address: string, handle: (data: string, send: (value: string) => void) => boolean) {
  if (Buffer.byteLength(address) < 108 || process.platform !== "linux") return exchangeSocket(address, handle);
  // Quickemu binds relative to the VM directory. Its full path can exceed Linux's sockaddr_un limit.
  const directory = await open(dirname(address), constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { return await exchangeSocket(`/proc/self/fd/${directory.fd}/${basename(address)}`, handle); }
  finally { await directory.close(); }
}

async function exchangeSocket(path: string, handle: (data: string, send: (value: string) => void) => boolean) {
  await new Promise<void>((resolve, reject) => {
    const connection = createConnection({ path });
    let finished = false;
    function finish(error?: Error) {
      if (finished) return;
      finished = true;
      connection.destroy();
      if (error) reject(error); else resolve();
    }
    connection.setTimeout(2500, () => finish(new OmpError("The machine console did not respond.")));
    connection.on("error", () => finish(new OmpError("The machine console is unavailable.")));
    connection.on("end", () => finish(new OmpError("The machine console closed.")));
    connection.setEncoding("utf8").on("data", (data: string) => {
      try { if (handle(data, value => { connection.write(value + "\n"); })) finish(); }
      catch (error) { finish(error instanceof Error ? error : new OmpError("The machine console returned invalid data.")); }
    });
  });
}

async function hmp(path: string, command: string) {
  let text = "", sent = false;
  await exchange(path, (data, send) => {
    text += data;
    if (text.length > 100_000) throw new OmpError("The machine console response is too large.");
    if (!text.includes("(qemu)")) return false;
    if (!sent) { sent = true; text = ""; send(command); return false; }
    if (/unknown command|invalid parameter|could not|^error:/im.test(text)) throw new OmpError("QEMU could not complete the console action.");
    return true;
  });
}

async function qmp(path: string, execute: string, arguments_: object) {
  let buffer = "";
  await exchange(path, (data, send) => {
    buffer += data;
    if (buffer.length > 100_000) throw new OmpError("The machine console response is too large.");
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const value = JSON.parse(line);
      if (value.QMP) send(JSON.stringify({ execute: "qmp_capabilities", id: "ready" }));
      if (value.id === "ready") {
        if (value.error) throw new OmpError("QEMU did not accept the console connection.");
        send(JSON.stringify({ execute, arguments: arguments_, id: "action" }));
      }
      if (value.id === "action") {
        if (value.error) throw new OmpError("QEMU could not complete the console action.");
        return true;
      }
    }
    return false;
  });
}

export function machineScreen(name: string) {
  const reading = frames.get(name);
  if (reading) return reading;
  const next = serialize(name, async () => {
    const socket = qmpSocket(name);
    const pointer = await ownedSocket(socket);
    const folder = await mkdtemp(join(runHome, "machine-frame-"));
    const file = join(folder, "frame.png");
    try {
      if (pointer) await qmp(socket, "screendump", { filename: file, format: "png" });
      else await hmp(await hmpSocket(name), `screendump ${JSON.stringify(file)} -f png`);
      const info = await lstat(file).catch(() => undefined);
      if (!info?.isFile() || info.size > 8_000_000) throw new OmpError("A machine frame is unavailable or too large.");
      const png = await readFile(file);
      if (png.length < 24 || png.subarray(1, 4).toString() !== "PNG") throw new OmpError("QEMU returned an invalid screen frame.");
      return { image: png.toString("base64"), width: png.readUInt32BE(16), height: png.readUInt32BE(20), pointer };
    } finally { await rm(folder, { recursive: true, force: true }); }
  }).finally(() => frames.delete(name));
  frames.set(name, next);
  return next;
}

export function watchMachine(name: string, enabled: () => boolean, send: (state: { screen?: RyoportConsole; error?: string }) => void) {
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let previous: RyoportConsole | undefined;
  async function refresh() {
    try {
      if (!enabled()) throw new OmpError("Ryoport integration is off.");
      const screen = await machineScreen(name);
      if (!closed && (!previous || screen.image !== previous.image || screen.pointer !== previous.pointer)) send({ screen });
      previous = screen;
    } catch (error) {
      previous = undefined;
      if (!closed) send({ error: error instanceof OmpError ? error.message : "The guest display is unavailable." });
    }
    if (!closed) timer = setTimeout(() => void refresh(), previous?.pointer ? 225 : 700);
  }
  void refresh();
  return () => { closed = true; clearTimeout(timer); };
}

export async function machineInput(name: string, input: RyoportInput) {
  await serialize(name, async () => {
    const socket = qmpSocket(name);
    const hasQmp = await ownedSocket(socket);
    if ("key" in input) {
      const keys = typeof input.key === "string" ? input.key.split("-") : [];
      if (!keys.length || keys.length > 4 || keys.some(key => !qcodes.test(key))) throw new OmpError("Choose a supported guest key.");
      if (hasQmp) await qmp(socket, "send-key", { keys: keys.map(data => ({ type: "qcode", data })), "hold-time": 70 });
      else await hmp(await hmpSocket(name), `sendkey ${keys.join("-")} 70`);
      return;
    }
    if (!hasQmp) throw new OmpError("Start this machine from Ryoni for pointer input, or open its Ryoport console.");
    if (![input.x, input.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw new OmpError("Choose a point inside the guest screen.");
    const axis = (name: string, value: number) => ({ type: "abs", data: { axis: name, value: Math.round(value * 32767) } });
    const press = (down: boolean) => ({ type: "btn", data: { down, button: "left" } });
    await qmp(socket, "input-send-event", { events: [axis("x", input.x), axis("y", input.y), press(true)] });
    await qmp(socket, "input-send-event", { events: [press(false)] });
  });
}
