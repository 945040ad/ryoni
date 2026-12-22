// Run with node --test desktop-updates-ui.test.mjs. No updater or installer is launched.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import electron from "electron";
import { build } from "vite";

const fixture = `
  import { createRoot } from "react-dom/client";
  import { DesktopUpdateSettings, RailUpdate } from "./src/components/desktop-updates";
  import "./src/styles.css";
  import "./src/integrations/ryoku/ryoku-native.css";
  const listeners = new Set();
  let state = { kind: "hub", current: "0.1.16", latest: "0.1.24", automatic: true, lastCheck: Date.now(),
    phase: "installing", stage: "authorization", startedAt: Date.now(), size: 0, received: 0 };
  window.ryoni = {
    desktopUpdate: async () => state,
    onDesktopUpdate: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  };
  window.update = patch => {
    state = { ...state, ...patch };
    listeners.forEach(fn => fn(state));
  };
  createRoot(document.getElementById("root")).render(<>
    <nav className="activity-rail"><div className="rail-end"><RailUpdate /></div></nav>
    <div style={{margin: "auto 16px auto 320px", flex: 1}}><DesktopUpdateSettings /></div>
  </>);
`;

test("Ryoni shows ongoing Hub work across hide and reopen and measured progress during downloads", async t => {
  const home = await mkdtemp(join(tmpdir(), "ryoni-update-ui-"));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const entry = join(import.meta.dirname, "desktop-update-test.tsx");
  await build({
    root: import.meta.dirname, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "update-test", resolveId: id => id === entry ? entry : null, load: id => id === entry ? fixture : null }],
    build: { outDir: home, lib: { entry, name: "UpdateTest", formats: ["iife"], fileName: () => "render.js", cssFileName: "render" } },
  });
  if (process.env.RYONI_CAPTURE) await mkdir(process.env.RYONI_CAPTURE, { recursive: true });
  await writeFile(join(home, "index.html"), '<!doctype html><html class="dark"><meta charset="utf-8"><link rel="stylesheet" href="render.css"><div id="root" style="display:flex;height:100vh"></div><script src="render.js"></script></html>');
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ width: 900, height: 320, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(__dirname + "/index.html");
      const run = fn => win.webContents.executeJavaScript("(" + fn.toString() + ")()");
      await run(async () => {
        window.until = async check => {
          for (let i = 0; i < 150; i++) {
            if (check()) return;
            await new Promise(resolve => setTimeout(resolve, 20));
          }
          throw Error("Timed out waiting for " + check + " in " + document.body.innerText);
        };
        window.both = check => {
          const panels = [...document.querySelectorAll(".ry-update-row, .ry-update-popup")];
          return panels.length === 2 && panels.every(check);
        };
        await until(() => document.querySelector(".rail-update"));
        document.querySelector(".rail-update").click();
        await until(() => both(panel => /approv|authoriz/i.test(panel.innerText)));
        update({ stage: "package", startedAt: Date.now() - 610000 });
        const timer = panel => panel.querySelector('[role="timer"]')?.textContent;
        const active = panel => panel.querySelector("progress:indeterminate")?.offsetWidth &&
          /10:[0-9]{2} elapsed/.test(timer(panel)) && !/approv|authoriz/i.test(panel.innerText);
        await until(() => both(active));
        if (matchMedia("(prefers-reduced-motion: no-preference)").matches) {
          const position = () => getComputedStyle(document.querySelector(".ry-update-popup progress")).backgroundPosition;
          const start = position();
          await until(() => position() !== start);
        }
        const initial = timer(document.querySelector(".ry-update-popup"));
        await until(() => both(panel => active(panel) && timer(panel) !== initial));
        [...document.querySelectorAll(".ry-update-popup button")].find(el => el.innerText === "Hide").click();
        await until(() => !document.querySelector(".ry-update-popup"));
        document.querySelector(".rail-update").click();
        await until(() => both(active));
        await document.fonts.ready;
      });
      if (process.env.RYONI_CAPTURE) {
        await new Promise(resolve => setTimeout(resolve, 250));
        require("node:fs").writeFileSync(process.env.RYONI_CAPTURE + "/desktop-update.png", (await win.webContents.capturePage()).toPNG());
      }
      await run(async () => {
        document.documentElement.dataset.ryokuReducedMotion = "true";
        await until(() => both(panel => getComputedStyle(panel.querySelector("progress")).animationName === "none"));
        update({ stage: "verifying" });
        await until(() => both(panel => /verif|installed version/i.test(panel.innerText) && panel.querySelector("progress:indeterminate")));
        update({ phase: "available", stage: undefined, startedAt: undefined, error: "Update timed out." });
        await until(() => both(panel => panel.querySelector('[role="alert"]') && !panel.querySelector('progress, [role="timer"]')));
        update({ kind: "user", phase: "downloading", error: undefined, startedAt: Date.now() - 2000, size: 8000000, received: 2000000 });
        await until(() => both(panel => panel.querySelector("progress")?.position === 0.25 && panel.innerText.includes("25%")));
      });
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  execFileSync("xvfb-run", ["-a", "-s", "-screen 0 1100x720x24", electron, "--disable-gpu", "--force-device-scale-factor=1", "--ozone-platform=x11", join(home, "test.cjs")], {
    timeout: 25_000, stdio: "pipe", env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home, MESA_SHADER_CACHE_DISABLE: "true", RYONI_CAPTURE: process.env.RYONI_CAPTURE },
  });
});
