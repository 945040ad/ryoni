// Run with node --test pets-ui.test.mjs in an isolated virtual display.
// A pet moves while its bot works, stands still by itself when idle, and never moves with reduced motion.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import electron from "electron";
import { build } from "vite";

const fixture = `
  import { createRoot } from "react-dom/client";
  import { BotPortrait } from "./src/ui/bot-portrait";
  import { TooltipProvider } from "./src/ui/tooltip";
  import { characterIds } from "./src/bot-characters";
  import { paintOni } from "./src/ui/jelly/paint";
  createRoot(document.getElementById("root")).render(<TooltipProvider>
    <style>{"p { --big: 96px } #idle .bot-portrait, #working .bot-portrait { --portrait-size: var(--big) }"}</style>
    <p id="small"><BotPortrait character="cat" working /></p>
    <p id="still"><BotPortrait character="star" /></p>
    <p id="idle"><BotPortrait character="crown" animate /></p>
    <p id="working"><BotPortrait character="book" working /></p>
  </TooltipProvider>);
  // The last frame has to meet the first, and no jump may reach the edge of its canvas.
  window.loops = () => characterIds.flatMap(id => [false, true].flatMap(busy => {
    const width = 152, x = Object.assign(document.createElement("canvas"), { width, height: width }).getContext("2d", { willReadFrequently: true });
    const at = loop => { paintOni(x, id, loop, 80, 36, busy); return x.getImageData(0, 0, width, width).data; };
    const first = at(0), jump = at(1).filter((value, i) => Math.abs(value - first[i]) > 24).length, faults = [];
    if (!first.some(Boolean)) faults.push(id + " is empty");
    if (jump) faults.push(id + " jumps at the end of its loop");
    for (let i = 0; i < 24; i++) {
      const frame = at(i / 24), alpha = (a, b) => frame[(b * width + a) * 4 + 3] > 8;
      if (Array.from({ length: width }, (_, k) => alpha(k, 0) || alpha(k, width - 1) || alpha(0, k) || alpha(width - 1, k)).some(Boolean)) { faults.push(id + " is cut off"); break; }
    }
    return faults;
  }));
  window.look = () => Object.fromEntries(["still", "small", "idle", "working"].map(id => {
    const canvas = document.querySelector("#" + id + " canvas");
    const live = !!canvas && getComputedStyle(canvas).display !== "none";
    return [id, { live, bounces: document.querySelector("#" + id + " img").getAnimations().length > 0, picture: getComputedStyle(document.querySelector("#" + id + " img")).visibility === "visible", frame: live ? canvas.toDataURL() : "" }];
  }));
`;

test("Pets move while working, rest when idle and stay still with reduced motion", async t => {
  const home = await mkdtemp(join(tmpdir(), "ryoni-pets-"));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  await build({
    root: import.meta.dirname, configFile: false, logLevel: "error", base: "./",
    plugins: [{ name: "pets-fixture", resolveId: id => id === "/pets-fixture.tsx" ? import.meta.dirname + id : undefined,
      load: id => id.endsWith("/pets-fixture.tsx") ? fixture : undefined,
      transformIndexHtml: { order: "pre", handler: () => `<!doctype html><html><body><div id="root"></div><script type="module" src="/pets-fixture.tsx"></script></body></html>` } }],
    esbuild: { jsx: "automatic" }, build: { outDir: home, emptyOutDir: false },
  });
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    const wait = ms => new Promise(done => setTimeout(done, ms));
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ width: 600, height: 500, webPreferences: { backgroundThrottling: false } });
      const run = code => win.webContents.executeJavaScript(code);
      await win.loadFile(__dirname + "/index.html");
      await wait(900); const early = await run("look()");
      await wait(300); const later = await run("look()");
      await wait(12500); const rested = await run("look()");
      await wait(300); const after = await run("look()");
      await run("document.documentElement.dataset.ryokuReducedMotion = ''"); const reduced = await run("look()");
      console.log(JSON.stringify({ early, later, rested, after, reduced, faults: await run("loops()") }));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const output = execFileSync("xvfb-run", ["-a", "-s", "-screen 0 1280x1024x24", electron, "--disable-gpu", "--ozone-platform=x11", join(home, "test.cjs")], {
    timeout: 120_000, maxBuffer: 1 << 26, env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home }, encoding: "utf8", stdio: "pipe",
  });
  const { early, later, rested, after, reduced, faults } = JSON.parse(output.trim().split("\n").at(-1));
  assert.deepEqual([early.still.live, early.still.picture], [false, true]);
  assert.deepEqual([early.small.live, early.small.bounces, reduced.small.bounces], [false, true, false], "a small pet is its picture, bouncing");
  for (const id of ["idle", "working"]) {
    assert.deepEqual([early[id].live, early[id].picture], [true, false], `${id} is drawn live`);
    assert.notEqual(early[id].frame, later[id].frame, `${id} moves`);
    assert.deepEqual([reduced[id].live, reduced[id].picture], [false, true], `${id} is a still picture with reduced motion`);
  }
  assert.equal(rested.idle.frame, after.idle.frame, "an idle pet comes to rest");
  assert.notEqual(rested.working.frame, after.working.frame, "a working pet keeps going");
  assert.deepEqual(faults, []);
});
