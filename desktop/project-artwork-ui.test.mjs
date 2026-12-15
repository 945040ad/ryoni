// Run with node --test project-artwork-ui.test.mjs. All folder responses come from an isolated engine fixture.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import electron from "electron";
import { build } from "vite";

test("project picker shares visible artwork, leaves unbranded projects neutral and isolates SSH environments", async t => {
  const home = await mkdtemp(join(tmpdir(), "ryoni-project-art-"));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const entry = join(import.meta.dirname, "project-artwork-test.tsx");
  const logo = execFileSync("rsvg-convert", ["-w", "72", join(import.meta.dirname, "../release/ryoni.svg")]);
  const artwork = { ryoni: "data:image/png;base64," + logo.toString("base64") };
  const fixture = `
    import { createRoot } from "react-dom/client";
    import { OmpProjectMenu, ProjectIcon } from "./src/components/projects/project-menu";
    import { TooltipProvider } from "./src/ui/tooltip";
    import "./src/styles.css";
    const artwork = ${JSON.stringify(artwork)};
    window.requests = [];
    window.ryoni = {
      currentEnvironment: () => window.host,
      engine: async ({ paths }) => {
        requests.push(paths);
        return { ompProjectArtwork: window.host ? {} : Object.fromEntries(paths.map(p => [p, artwork[p.slice(1)]])) };
      },
    };
    const root = createRoot(document.getElementById("root"));
    window.draw = () => root.render(<TooltipProvider><div key={window.host?.id}>
      <OmpProjectMenu scope="/ryoni" projects={[...Object.keys(artwork).map(p => "/" + p), "/other"]} />
      <ProjectIcon path="/ryoni" size={30} repository /><ProjectIcon path={null} />
      <div style={{display:"none"}}><ProjectIcon path="/hidden" /></div>
    </div></TooltipProvider>);
    draw();
  `;
  await build({
    root: import.meta.dirname, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "artwork-test", resolveId: id => id === entry ? entry : null, load: id => id === entry ? fixture : null }],
    build: { outDir: home, lib: { entry, name: "IconTest", formats: ["iife"], fileName: () => "render.js", cssFileName: "render" } },
  });
  await writeFile(join(home, "index.html"), '<!doctype html><html class="dark"><meta charset="utf-8"><link rel="stylesheet" href="render.css"><div id="root" style="padding:16px"></div><script src="render.js"></script></html>');
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ width: 360, height: 570, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(__dirname + "/index.html");
      const run = fn => win.webContents.executeJavaScript("(" + fn.toString() + ")()");
      await run(async () => {
        window.until = async check => {
          for (let i=0; i<100; ++i) {
            if (check()) return;
            await new Promise(resolve => setTimeout(resolve, 20));
          }
          throw Error("Timed out waiting for " + check);
        };
        await until(() => document.querySelectorAll(".omp-project-mark img").length === 2);
        document.querySelector('[aria-label="Projects"]').click();
        await until(() => document.querySelector(".omp-project-option img")?.naturalWidth === 72);
        await new Promise(resolve => setTimeout(resolve, 250));
        const row = [...document.querySelectorAll(".omp-project-option")].find(el => el.innerText.trim() === "other");
        if (!row?.querySelector(".omp-project-mark svg") || row.querySelector(".omp-project-mark").innerText) throw Error("Expected a folder icon");
      });
      if (process.env.RYONI_CAPTURE) require("node:fs").writeFileSync(process.env.RYONI_CAPTURE + "/project-menu.png", (await win.webContents.capturePage()).toPNG());
      const result = await run(async () => {
        const before = requests.flat();
        window.host = { id: "remote" };
        draw();
        await until(() => requests.flat().length > before.length);
        return { before, images: document.querySelectorAll(".omp-project-mark img").length };
      });
      console.log(JSON.stringify(result));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const output = execFileSync("xvfb-run", ["-a", "-s", "-screen 0 1024x768x24", electron, "--force-device-scale-factor=1", "--disable-gpu", "--ozone-platform=x11", join(home, "test.cjs")], {
    env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home, RYONI_CAPTURE: process.env.RYONI_CAPTURE }, timeout: 25_000, encoding: "utf8", stdio: "pipe",
  });
  const { before, images } = JSON.parse(output.trim().split("\n").at(-1));
  assert.deepEqual(before.sort(), [...Object.keys(artwork).map(p => "/" + p), "/other"].sort());
  assert.equal(images, 0);
});
