import { spawn } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { isRyokuPage, nativePollMs, type RyokuLook, type RyokuNativeStatus } from "../../../../desktop/src/integrations/ryoku/ryoku-native-api";
import { installed, localCommand, openDesktopApp } from "../../commands";
import { OmpError } from "../../harness/omp/client";

let here: { expires: number; value: Promise<boolean> } | undefined;
/** The one check for a Ryoku desktop. Everything Ryoku only exists where this answers yes. */
export function ryokuHere() {
  if (!here || here.expires <= Date.now()) here = { expires: Date.now() + 4000, value: installed("ryoku-shell") };
  return here.value;
}

const lookReader = () => join(typeof __dirname === "string" ? __dirname : fileURLToPath(new URL(".", import.meta.url)), "lithic-desktop-json");
let native: { expires: number; value: Promise<RyokuNativeStatus> } | undefined;
/** Drop the cached shell status, for a test that swapped the commands on PATH. */
export function forgetRyokuNative() { here = native = undefined; }
export async function ryokuNative(look = false): Promise<RyokuNativeStatus> {
  if (!native || native.expires <= Date.now()) native = { expires: Date.now() + 4000, value: Promise.all([
    ryokuHere(),
    localCommand("ryoport", ["version"]).then(value => /^v?\d+\.\d+(?:\.\d+)?[\w.-]*$/.test(value) ? value : undefined, () => undefined),
  ]).then(([shell, ryoport]) => ({ shell, ryoport })) };
  const status = await native.value;
  if (!status.shell || !look) return status;
  const output = await localCommand(lookReader(), []).then(parseLook, () => undefined);
  return { ...status, look: output };
}

function parseLook(line: string): RyokuLook | undefined {
  try {
    const look = JSON.parse(line) as RyokuLook;
    if (["lithic", "material", "fluent", "adwaita"].includes(look?.design) && typeof look.dark === "boolean"
      && typeof look.reduceMotion === "boolean" && look.variables && !Array.isArray(look.variables)
      && typeof look.variables === "object" && Object.values(look.variables).every(value => typeof value === "string")) return look;
  } catch { /* A broken reader falls back to a fresh one-shot read. */ }
}

export function createRyokuLookWatch(reader = lookReader(), pollMs = nativePollMs) {
  const listeners = new Set<(status: RyokuNativeStatus) => void>();
  let latest: RyokuNativeStatus | undefined;
  let stop: (() => void) | undefined;
  function start() {
    let cancelled = false;
    let child: ReturnType<typeof spawn> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let pending = false;
    stop = () => { cancelled = true; child?.kill(); clearTimeout(timeout); clearInterval(timer); };
    const publish = (status: RyokuNativeStatus) => {
      if (cancelled || JSON.stringify(latest) === JSON.stringify(status)) return;
      latest = status;
      for (const receive of listeners) receive(status);
    };
    const refresh = async () => {
      if (cancelled || pending) return;
      pending = true;
      try {
        const status = await ryokuNative();
        const look = status.shell ? await localCommand(reader, []).then(parseLook, () => undefined) : undefined;
        publish({ ...status, look });
      } finally { pending = false; }
    };
    const fallback = () => {
      if (cancelled || timer) return;
      clearTimeout(timeout);
      child?.kill();
      void refresh();
      timer = setInterval(() => void refresh(), pollMs).unref();
    };
    void ryokuNative().then(status => {
      if (cancelled) return;
      if (!status.shell) { publish(status); fallback(); return; }
      const watch = spawn(reader, ["--watch"], { stdio: ["ignore", "pipe", "ignore"] });
      child = watch;
      timeout = setTimeout(fallback, 4_000).unref();
      createInterface({ input: watch.stdout }).on("line", line => {
        if (timer || cancelled) return;
        const look = parseLook(line);
        if (!look) { fallback(); return; }
        clearTimeout(timeout);
        publish({ ...status, look });
      });
      watch.once("error", fallback);
      watch.once("close", fallback);
    });
  }
  return (receive: (status: RyokuNativeStatus) => void) => {
    listeners.add(receive);
    if (latest) receive(latest);
    if (!stop) start();
    return () => {
      listeners.delete(receive);
      if (listeners.size) return;
      stop?.();
      stop = undefined;
      latest = undefined;
    };
  };
}

let desktopWatch: ReturnType<typeof createRyokuLookWatch> | undefined;
export const watchRyokuLook = (receive: (status: RyokuNativeStatus) => void) => (desktopWatch ??= createRyokuLookWatch())(receive);

export async function openRyokuSettings(page: unknown) {
  if (!isRyokuPage(page)) throw new OmpError("Choose a Ryoku Settings page.");
  if (!await ryokuHere()) throw new OmpError("Ryoku Settings is unavailable here.");
  if (page === "ryostore") await openDesktopApp("ryostore-app", []);
  else await localCommand("ryoku-shell", ["hub", "open", page]);
}

export async function openRyoport(name?: string) {
  await openDesktopApp("ryoport", name ? ["--select", `machine:${name}`] : ["--page", "machines"]);
}
