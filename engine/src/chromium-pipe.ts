import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as wait } from "node:timers/promises";
import { OmpError } from "./harness/omp/client";
import { runHome } from "./paths";

type Response = { id?: number; result?: unknown; error?: { message?: string } };

export async function openChromium() {
  const folder = await mkdtemp(join(runHome, "visual-browser-"));
  const child = spawn(process.env.RYONI_CHROMIUM || "chromium", ["--headless", "--remote-debugging-pipe", `--user-data-dir=${folder}`,
    "--no-first-run", "--no-default-browser-check", "--disable-dev-shm-usage", "--disable-background-networking", "--mute-audio", "about:blank"],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const input = child.stdio[3] as Writable;
  const output = child.stdio[4] as Readable;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let sequence = 0, closed = false, rest = "";
  let onClose = (_error: Error) => {};
  let closeReason: Error | undefined;
  function finish(error: Error) {
    if (closed) return;
    closed = true;
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error); }
    pending.clear();
    closeReason = error;
    onClose(error);
  }
  child.on("error", () => finish(new OmpError("Visual Browser needs Chromium. Install Chromium or set RYONI_CHROMIUM to its executable.")));
  const exited = new Promise<void>(resolve => child.once("close", () => {
    finish(new OmpError("The visual browser closed. Open it again to continue."));
    void rm(folder, { recursive: true, force: true }).catch(() => undefined).then(resolve);
  }));
  input.on("error", () => finish(new OmpError("The visual browser closed. Open it again to continue.")));
  output.setEncoding("utf8").on("data", (chunk: string) => {
    const frames = (rest + chunk).split("\0");
    rest = frames.pop() ?? "";
    for (const frame of frames) {
      let response: Response;
      try { response = JSON.parse(frame) as Response; } catch { continue; }
      const request = response.id === undefined ? undefined : pending.get(response.id);
      if (!request) continue;
      clearTimeout(request.timer);
      pending.delete(response.id!);
      if (response.error) request.reject(new OmpError(response.error.message ?? "Chromium could not complete the action."));
      else request.resolve(response.result);
    }
  });

  function call<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    if (closed) return Promise.reject(new OmpError("The visual browser is closed."));
    const id = ++sequence;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new OmpError("The visual browser did not answer in time."));
      }, 8000);
      pending.set(id, { resolve: value => resolve(value as T), reject, timer });
      input.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }
  async function close() {
    if (!closed) {
      try { await call("Browser.close"); } catch { child.kill(); }
    }
    const done = await Promise.race([exited.then(() => true), wait(1000, false, { ref: false })]);
    if (!done) {
      child.kill("SIGKILL");
      await Promise.race([exited, wait(1000, undefined, { ref: false })]);
    }
  }
  try { await call("Browser.getVersion"); }
  catch (error) { if (!closed) child.kill(); throw error; }
  return { call, close, onClose: (listener: (error: Error) => void) => { onClose = listener; if (closeReason) listener(closeReason); } };
}
