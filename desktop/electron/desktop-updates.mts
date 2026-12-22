import { app, ipcMain, shell, type BrowserWindow } from "electron";
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import {
  automaticCheckDue, cachedRelease, downloadRelease, installation, installedNewerThan, latestRelease, newer, rateLimitMessage, ReleaseCheckError,
  releasePage, updateRoot, type Installation, type Release,
} from "./desktop-release.mjs";
import { followHubUpdate, hubUpdateError, type HubStage } from "./hub-update.mjs";
import { ryokuHere } from "./ryoku.mjs";
import { sourceCopy } from "./source-copy.mjs";

const run = promisify(execFile);
const pkexec = "/usr/bin/pkexec";
const host = "/usr/bin/ryoku-host";
export type UpdateAction = "read" | "check" | "enable" | "disable" | "download" | "cancel" | "install" | "notes";
export type UpdateState = {
  kind: Installation; current: string; latest?: string; automatic: boolean; lastCheck: number; unstable?: boolean;
  phase: "idle" | "checking" | "available" | "downloading" | "ready" | "installing" | "restart" | "restarting";
  startedAt?: number; stage?: "preflight" | "authorization" | HubStage;
  size: number; received: number; error?: string;
};

export function registerDesktopUpdates(renderer: string, getWindow: () => BrowserWindow | null,
  lock: () => Promise<void>, setRestarting: (value: boolean) => void) {
  const base = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "ryoni");
  const frontend = realpathSync(dirname(app.getAppPath()));
  const root = updateRoot(frontend);
  const kind = installation(root, base, ryokuHere() && existsSync(pkexec) && existsSync(host));
  const stable = kind === "user" ? join(base, "app") : root;
  const file = join(app.getPath("userData"), "desktop-updates.json");
  const state: UpdateState = { kind, current: app.getVersion(), automatic: kind === "user" || kind === "hub",
    lastCheck: 0, phase: "idle", received: 0, size: 0 };
  let release: Release | undefined;
  let download: string | undefined;
  let controller: AbortController | undefined;
  let transfer: Promise<void> | undefined;
  const limit = { until: 0 };
  let checkFailed = false;
  const installing = () => state.phase === "installing" || state.phase === "restarting";
  const busy = () => installing() || state.phase === "checking" || state.phase === "downloading";
  function change(patch: Partial<UpdateState>) {
    if (patch.phase && patch.phase !== state.phase) {
      state.stage = undefined;
      if (patch.phase !== "restarting") {
        state.startedAt = ["checking", "downloading", "installing"].includes(patch.phase) ? Date.now() : undefined;
      }
    }
    Object.assign(state, patch);
    const target = getWindow()?.webContents;
    if (target && !target.isDestroyed() && target.getURL() === renderer) target.send("ryoni:desktop-update-state", state);
  }

  const preferences = readFile(file, "utf8").then(text => {
    const saved = JSON.parse(text);
    if (saved.kind !== kind) return;
    if (kind !== "development" && typeof saved.automatic === "boolean") state.automatic = saved.automatic;
    if (saved.current !== state.current || saved.pending) return;
    if (Number.isSafeInteger(saved.lastCheck) && saved.lastCheck > 0 && saved.lastCheck <= Date.now()) state.lastCheck = saved.lastCheck;
  }).catch(() => {});
  const channel = readFile(join(root, "desktop/package.json"), "utf8").then(text => {
    state.unstable = JSON.parse(text).releaseBranch === "unstable-dev";
  }).catch(() => {});
  const ready = Promise.all([preferences, channel]);
  let saving = Promise.resolve();
  function save(pending = !!release) {
    if (kind === "development") return Promise.resolve();
    const json = JSON.stringify({ kind, current: state.current, automatic: state.automatic, lastCheck: state.lastCheck, pending });
    saving = saving.then(async () => {
      await writeFile(file + ".tmp", json, { mode: 0o600 });
      await rename(file + ".tmp", file);
    }).catch(() => change({ error: "Couldn’t save update preferences on this device." }));
    return saving;
  }

  // Ryoku Hub or a terminal updated the package under this running window: it only needs a restart
  async function installedNewer() {
    if ((kind !== "hub" && kind !== "package") || busy() || state.phase === "restart") return false;
    const version = await installedNewerThan(stable, state.current);
    if (!version) return false;
    release = { version, size: 0, digest: "" };
    change({ latest: version, phase: "restart", error: undefined });
    return true;
  }

  async function check() {
    if (busy() || download || state.phase === "restart" || await installedNewer()) return;
    change({ phase: "checking", error: undefined });
    try {
      const unstable = kind === "development" ? (await sourceCopy(root)).branch !== "main" : state.unstable;
      if (unstable === undefined) throw new ReleaseCheckError("Couldn’t read the installed Ryoni release channel. Reopen Ryoni and try again.");
      const next = await latestRelease(kind, unstable, limit);
      checkFailed = false;
      release = kind !== "development" && newer(next.version, state.current) ? next : undefined;
      if (release && kind === "user") download = await cachedRelease(base, release).catch(() => undefined);
      change({ latest: next.version, phase: download ? "ready" : release ? "available" : "idle",
        received: download ? next.size : 0, size: next.size, lastCheck: Date.now() });
      await save();
    } catch (error) {
      checkFailed = true;
      change({ phase: release ? "available" : "idle", error: error instanceof ReleaseCheckError
        ? error.message : "Couldn’t read the Ryoni release information. Try again later." });
    }
  }

  async function startDownload() {
    if (!release || kind !== "user" || state.phase !== "available") return;
    controller = new AbortController();
    const { signal } = controller;
    change({ phase: "downloading", received: 0, error: undefined });
    try {
      let last = 0;
      download = await downloadRelease(base, release, signal, received => {
        if (Date.now() - last > 160) { change({ received }); last = Date.now(); }
      });
      change({ phase: "ready", received: state.size });
    } catch (error) {
      const diskFull = (error as NodeJS.ErrnoException).code === "ENOSPC";
      change({ phase: "available", received: 0, error: signal.aborted ? undefined
        : diskFull ? "Free up disk space, then try again." : "Couldn’t download and verify Ryoni. Try again." });
    } finally { controller = undefined; }
  }

  async function install() {
    if (!release || busy()) return;
    const restartOnly = state.phase === "restart";
    if (!restartOnly && !(kind === "user" && download && state.phase === "ready") && !(kind === "hub" && state.phase === "available")) return;
    const retry = state.phase;
    const engine = join(root, "bin/ryoku-ryoni-engine");
    const env = { ...process.env };
    delete env.RYONI_TUNNEL_SOCKET;
    change({ phase: "installing", stage: "preflight", error: undefined });
    try {
      await run(engine, ["background", "check-update"], { env, timeout: 18000 });
    } catch (error) {
      const busy = String((error as {stderr?: string}).stderr).includes("Finish active chats");
      change({ phase: retry, error: busy ? "Finish or pause desktop tasks. Finish active chats, bot runs, approvals, terminal programs and machine operations."
        : "Couldn’t verify that the local engine is idle. Retry in a moment." });
      return;
    }
    if (!restartOnly) {
      try {
        if (kind === "hub") {
          // The same policy and signed-in user prompt as Installed apps in Ryoku Hub.
          change({ stage: "authorization" });
          const pending = run(pkexec, [host, "apps", "ryoku", "update", "ryoni"], { maxBuffer: 4 * 1024 * 1024 });
          const output = pending.child.stdout;
          const lines = output && followHubUpdate(output, stage => change({ stage }));
          try { await pending; } finally { lines?.close(); }
        } else if (download) {
          change({ stage: "applying" });
          await run("/bin/bash", [join(root, "release/install.sh"), "--update", download, root, release.version, release.digest], { env });
        }
        change({ stage: "verifying" });
        const manifest = JSON.parse(await readFile(join(stable, "desktop/package.json"), "utf8"));
        if (typeof manifest.version !== "string" || !newer(manifest.version, state.current)) {
          if (kind === "hub") {
            change({ phase: retry, error: limit.until > Date.now() ? rateLimitMessage(limit.until)
              : "The previous version is still installed. Refresh Installed apps in Ryoku Settings and try again." });
            return;
          }
          throw new Error("Unchanged installation.");
        }
      } catch (error) {
        if (download && !(await cachedRelease(base, release).catch(() => undefined))) {
          download = undefined;
          change({ phase: "available", received: 0, error: "The download changed. Download a fresh copy to continue." });
          return;
        }
        change({ phase: retry, error: kind === "hub" ? hubUpdateError(error, limit.until)
          : "Couldn’t install the release. Check disk space and launcher ownership, then retry." });
        return;
      }
    }
    change({ phase: "restarting" });
    try {
      await lock();
      setRestarting(true);
      await run(engine, ["background", "finish-update"], { env, timeout: 55000 });
      if (download) await rm(download, { force: true }).catch(() => {});
      download = undefined;
      await save(false);
      // The frontend launcher selects a matching build or falls back to the newly installed package.
      app.relaunch({ execPath: join(kind === "hub" ? frontend : stable, "bin/ryoku-ryoni"), args: [] });
      app.quit();
    } catch {
      setRestarting(false);
      change({ phase: "restart", error: "Update installed. Finish any active work and retry the restart." });
    }
  }

  ipcMain.handle("ryoni:desktop-update", async (event, action: unknown) => {
    if (event.sender !== getWindow()?.webContents || event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame?.url !== renderer) throw new Error("Invalid desktop update request.");
    await ready;
    switch (action) {
      case "read": await installedNewer(); break;
      case "check": void check(); break;
      case "download": if (state.phase === "available" && kind === "user") transfer = startDownload(); break;
      case "cancel": controller?.abort(); break;
      case "install": void install(); break;
      case "notes": if (state.latest) await shell.openExternal(releasePage(state.latest)); break;
      case "enable": case "disable":
        if (kind === "development" || busy()) break;
        change({ automatic: action === "enable" });
        await save();
        if (state.automatic) void check();
        break;
      default: throw new Error("Unknown desktop update action.");
    }
    return state;
  });

  function checkIfDue() {
    if (automaticCheckDue(state, checkFailed)) void check();
  }
  void ready.then(checkIfDue);
  const timer = setInterval(checkIfDue, 15 * 60_000);
  timer.unref();
  app.on("browser-window-created", (_event, win) => {
    win.on("close", event => { if (win === getWindow() && state.phase === "installing") event.preventDefault(); });
  });
  app.on("before-quit", event => {
    if (controller && transfer) {
      event.preventDefault();
      controller.abort();
      void transfer.finally(() => app.quit());
    }
  });
  app.once("will-quit", () => clearInterval(timer));
}
