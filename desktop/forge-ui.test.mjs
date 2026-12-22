// Run with node --test forge-ui.test.mjs. The only GitHub responses come from the fixture.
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
  import { useState } from "react";
  import { TooltipProvider } from "./src/ui/tooltip";
  import { SourceControlView } from "./src/components/source-control-view";
  import "./src/styles.css";
  import "./src/integrations/ryoku/ryoku-native.css";
  const root = "/sandbox/studio";
  const repositories = ["", "/backend/queue", "/backend/api", "/backend/payments", "/backend-old/site", "/frontend", "/frontend/web", "/mirrors/queue"]
    .map(path => {
      const name = path.split("/").at(-1) || "studio";
      return { cwd: root + path, repository: { owner: "example", name, url: "https://github.com/example/" + name } };
    });
  window.requests = [];
  window.ryoni = { currentEnvironment: () => undefined, engine: async action => {
    if (action.op !== "omp-project-artwork") return {};
    const image = "data:image/png;base64,${execFileSync("rsvg-convert", ["-w", "64", join(import.meta.dirname, "../release/ryoni.svg")]).toString("base64")}";
    return { ompProjectArtwork: { [root + "/backend/api"]: image } };
  } };
  window.addEventListener("error", e => { window.failure = e.message; });
  const call = async action => {
    requests.push(action);
    if (action.op === "forge-discover") return { forgeDiscovery: { root, repositories, incomplete: false } };
    const paths = action.projects || [action.cwd];
    const items = repositories.filter(x => paths.includes(x.cwd)).map(({ cwd, repository }) => ({
      number: 1, state: "open", title: (action.kind === "issues" ? "Fix " : "Review ") + repository.name,
      project: cwd, repository, url: repository.url + "/" + action.kind + "/1", author: "dev", updated: "2026-10-10",
      labels: [], assignees: [], comments: 0
    }));
    if (action.op === "forge-list") {
      if (paths.length > 3) await new Promise(resolve => setTimeout(resolve, 100));
      return { forgePage: { items, project: paths[0], repository: items[0]?.repository, total: items.length, more: false } };
    }
    if (action.op === "forge-detail") return { forgeDetail: { ...items[0], body: "Fixture", requestedReviewers: [] } };
    if (action.op === "forge-content") return { forgeContent: { comments: [], checks: [] } };
    return {};
  };
  function App() {
    const [kind, setKind] = useState("issues");
    return <TooltipProvider><SourceControlView cwd={root} kind={kind} call={call} selectKind={setKind}
      startChat={async (_, folder) => { window.opened = folder; return true; }} /></TooltipProvider>;
  }
  createRoot(document.getElementById("root")).render(<App />);
`;

test("GitHub map scopes both lists, details and chat to a folder and keeps sibling prefixes separate", async t => {
  const home = await mkdtemp(join(tmpdir(), "ryoni-forge-"));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const entry = join(import.meta.dirname, "forge-test-entry.tsx");
  await build({
    root: import.meta.dirname, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "forge-test", resolveId: id => id === entry ? entry : null, load: id => id === entry ? fixture : null }],
    build: { outDir: home, lib: { entry, name: "ForgeTest", formats: ["iife"], fileName: () => "render.js", cssFileName: "render" } },
  });
  if (process.env.RYONI_CAPTURE) execFileSync("go", ["build", "-o", join(home, "look"), "./cmd/lithic-desktop-json"], { cwd: join(import.meta.dirname, "../native") });
  await writeFile(join(home, "index.html"), '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="render.css"><div id="root" style="display:flex;height:100vh"></div><script src="render.js"></script>');
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    const { writeFileSync } = require("node:fs");
    const { execFileSync } = require("node:child_process");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ width: 1060, height: 700, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(__dirname + "/index.html");
      win.setContentSize(1060, 700);
      const run = fn => win.webContents.executeJavaScript("(" + fn.toString() + ")()");
      await run(async () => {
        window.until = async check => {
          for (let i = 0; i < 80; ++i) {
            if (window.failure) throw Error(window.failure);
            const value = check();
            if (value) return value;
            await new Promise(resolve => setTimeout(resolve, 25));
          }
          throw Error("Timed out waiting for " + check + " in " + document.body.innerText.slice(0, 400));
        };
        window.find = selector => until(() => document.querySelector(selector));
        window.button = label => until(() => [...document.querySelectorAll("button")].find(btn => btn.innerText.trim() === label));
        await until(() => document.querySelectorAll(".forge-list-row").length === 7);
        if (document.querySelector('[aria-label="New issue"]')) throw Error("Ambiguous create target");
        const queue = [...document.querySelectorAll(".forge-list-row")].find(row => row.textContent.includes("Fix queue"));
        queue.querySelector('[aria-label="Start #1"]').click();
        (await find('[aria-label="Working copy"]')).click();
        await until(() => [...document.querySelectorAll('[role="option"]')].some(el => el.innerText.includes("/mirrors/queue")));
        [...document.querySelectorAll('[role="option"]')].find(el => el.innerText.includes("/mirrors/queue")).click();
        (await button("Current project")).click();
        await until(() => window.opened === "/sandbox/studio/mirrors/queue");
        window.opened = undefined;
        (await button("Project map")).click();
        const search = await find('[aria-label="Find a folder or repository"]');
        window.searchFor = text => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, text);
          search.dispatchEvent(new Event("input", { bubbles: true }));
        };
        searchFor("payments");
        await until(() => document.querySelectorAll(".forge-map-node").length === 3);
        searchFor("");
        (await find('[aria-label="Select folder frontend"]')).click();
        await until(() => document.querySelectorAll("aside .forge-preview-item").length === 4);
        if (!document.querySelector("aside").innerText.includes("Fix frontend")) throw Error("Missing parent repository");
        const toggle = await find('[aria-label="Collapse frontend"]');
        const web = '[aria-label*="repository example/web"]';
        const child = () => document.querySelector(web)?.closest(".forge-map-node");
        const opacity = () => child() ? Number(getComputedStyle(child()).opacity) : 0;
        const visible = () => opacity() === 1 && !child().inert && toggle.ariaExpanded === "true";
        const fading = () => opacity() > 0 && opacity() < 1;
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        // Clearing search moves the layout longer than the cards take to fade in.
        const layer = document.querySelector(".forge-map-scene");
        await until(() => visible() && !layer.getAnimations({ subtree: true }).length);
        const pin = toggle.getBoundingClientRect();
        toggle.click();
        await until(() => toggle.ariaExpanded === "false" && child()?.inert && fading());
        toggle.click();
        await until(visible);
        if (document.querySelectorAll(web).length !== 1) throw Error("Duplicate nodes on reversal");
        toggle.click();
        await until(() => !child());
        const folded = toggle.getBoundingClientRect();
        if (Math.hypot(pin.x - folded.x, pin.y - folded.y) > 2) throw Error("Folding moved the control away from the pointer");
        toggle.click();
        await until(fading);
        await until(visible);
        document.documentElement.dataset.ryokuReducedMotion = "true";
        toggle.click();
        await frame();
        if (child()) throw Error("Reduced motion left a closing node");
        // Open a folder just above the zoom bar, with room above for the whole branch.
        const pane = document.querySelector(".forge-map-scroll");
        const bar = document.querySelector(".forge-map-camera").getBoundingClientRect();
        const width = layer.getBoundingClientRect().width;
        const parent = toggle.closest(".forge-map-node");
        pane.dispatchEvent(new WheelEvent("wheel", { deltaY: parent.getBoundingClientRect().bottom - bar.top + 6 }));
        await until(() => Math.abs(parent.getBoundingClientRect().bottom - bar.top + 6) < 2);
        toggle.click();
        await frame();
        if (!visible()) throw Error("Reduced motion delayed the branch");
        await until(() => !layer.getAnimations().length);
        if (child().getBoundingClientRect().bottom > bar.top || parent.getBoundingClientRect().top < pane.getBoundingClientRect().top + 46)
          throw Error("Expanded branch is hidden behind map controls");
        if (Math.abs(layer.getBoundingClientRect().width - width) > 1) throw Error("Expanding changed the user's zoom");
        delete document.documentElement.dataset.ryokuReducedMotion;
        const zoom = await find('[aria-label="Reset zoom"]');
        const oldZoom = zoom.textContent;
        (await find('[aria-label="Zoom in"]')).click();
        await until(() => zoom.textContent !== oldZoom);
        zoom.click();
        (await find('[aria-label="Select folder backend"]')).click();
        await until(() => document.querySelectorAll("aside .forge-preview-item").length === 6);
        await new Promise(resolve => setTimeout(resolve, 180));
        if (document.querySelector("aside").innerText.includes("site")) throw Error("Late or sibling results in sidebar");
        const project = await find('[aria-label="Select folder studio"]');
        const folder = await find('[aria-label="Select folder backend"]');
        const api = await find('[aria-label*="repository example/api"]');
        await until(() => api.querySelector("img")?.naturalWidth > 0);
        if (project.getBoundingClientRect().bottom > folder.getBoundingClientRect().top ||
          folder.getBoundingClientRect().bottom > api.getBoundingClientRect().top) throw Error("Map should grow down from the workspace");
        if (document.querySelector("aside").clientWidth < 400) throw Error("Sidebar too narrow");
      });
      const drag = await run(async () => {
        const pane = document.querySelector(".forge-map-scroll");
        const panel = document.querySelector(".forge-preview");
        const rect = pane.getBoundingClientRect();
        (await find('[aria-label="Hide work panel"]')).click();
        await until(() => panel.inert && pane.clientWidth > rect.width && panel.getBoundingClientRect().left >= pane.getBoundingClientRect().right - 1);
        (await find('[aria-label="Show work panel"]')).click();
        await until(() => !panel.inert && Math.abs(panel.getBoundingClientRect().left - rect.right) < 1);
        const x = Math.round(rect.left + rect.width / 3), y = Math.round(rect.top + rect.height / 3);
        window.scene = () => document.querySelector(".forge-map-scene").getBoundingClientRect();
        const before = scene();
        pane.dispatchEvent(new WheelEvent("wheel", { clientX: x, clientY: y, deltaY: -60, ctrlKey: true, cancelable: true }));
        await until(() => scene().width > before.width + 1);
        const after = scene(), factor = after.width / before.width;
        if (Math.hypot(after.left + (x - before.left) * factor - x, after.top + (y - before.top) * factor - y) > 2)
          throw Error("Zoom moved the point under the cursor");
        window.from = after;
        return { x: Math.round(rect.left + 8), y: Math.round(rect.top + rect.height / 2) };
      });
      const end = { x: drag.x + 64, y: drag.y + 36 };
      win.webContents.sendInputEvent({ type: "mouseDown", ...drag, button: "left", clickCount: 1 });
      win.webContents.sendInputEvent({ type: "mouseMove", ...end, modifiers: ["leftButtonDown"] });
      win.webContents.sendInputEvent({ type: "mouseUp", ...end, button: "left", clickCount: 1 });
      await run(async () => {
        await until(() => Math.hypot(scene().x - from.x - 64, scene().y - from.y - 36) < 2);
        const saved = scene();
        (await button("Issues")).click();
        await until(() => document.querySelectorAll(".forge-list-row").length === 3);
        (await button("Project map")).click();
        await find(".forge-map-scene");
        await until(() => Math.hypot(scene().x - saved.x, scene().y - saved.y, scene().width - saved.width) < 2);
        (await find('[aria-label="Fit map"]')).click();
        const bounds = document.querySelector(".forge-map-scroll").getBoundingClientRect();
        await until(() => [...document.querySelectorAll(".forge-map-node")].every(node => {
          const box = node.getBoundingClientRect();
          return box.left >= bounds.left && box.top >= bounds.top && box.right <= bounds.right && box.bottom <= bounds.bottom;
        }));
        const layer = document.querySelector(".forge-map-scene");
        const zoom = await find('[aria-label="Reset zoom"]');
        await until(() => !layer.getAnimations({ subtree: true }).length && zoom.textContent === Math.round(scene().width / layer.offsetWidth * 100) + "%");
        await until(() => document.querySelectorAll("aside .forge-preview-item").length === 6);
      });
      if (process.env.RYONI_CAPTURE) writeFileSync(process.env.RYONI_CAPTURE + "/projects.png", (await win.webContents.capturePage()).toPNG());
      if (process.env.RYONI_CAPTURE) {
        for (const design of ["lithic", "material", "fluent", "adwaita"]) for (const mode of ["dark", "light"]) {
          const look = JSON.parse(execFileSync(__dirname + "/look", [], { env: { HOME: __dirname, LITHIC_DESIGN: design, LITHIC_MODE: mode } }));
          await win.webContents.executeJavaScript("window.look=" + JSON.stringify(look));
          await run(() => {
            const root = document.documentElement;
            root.dataset.ryokuLook = look.design;
            root.dataset.ryokuReducedMotion = "true";
            root.classList.toggle("dark", look.dark);
            for (const [key, value] of Object.entries(look.variables)) root.style.setProperty(key, value);
          });
          await new Promise(resolve => setTimeout(resolve, 450));
          writeFileSync(process.env.RYONI_CAPTURE + "/" + design + "-" + mode + ".png", (await win.webContents.capturePage()).toPNG());
        }
      }
      win.setSize(470, 690);
      const result = await run(async () => {
        await until(() => window.innerWidth < 500);
        await until(() => {
          const pane = document.querySelector(".forge-map-scroll").getBoundingClientRect();
          const box = document.querySelector(".forge-map-node[data-selected]").getBoundingClientRect();
          return box.left >= pane.left && box.right <= pane.right && box.top >= pane.top + 42 && box.bottom <= pane.bottom - 42;
        });
        const panel = document.querySelector(".forge-list-pane");
        const fits = panel.scrollWidth <= panel.clientWidth + 1 && document.querySelector("aside").getBoundingClientRect().right <= innerWidth + 1;
        (await until(() => [...document.querySelectorAll("aside .forge-preview-item")].find(el => el.textContent.includes("Review api")))).click();
        (await find(".forge-detail-back")).click();
        (await find('[aria-label="Show all issues"]')).click();
        await until(() => document.querySelectorAll(".forge-list-row").length === 3);
        const issues = document.querySelector(".forge-table").innerText;
        (await find('.forge-mode [aria-label="Pull requests"]')).click();
        await until(() => document.querySelectorAll('.forge-table[data-kind="pulls"] .forge-list-row').length === 3);
        (await until(() => [...document.querySelectorAll(".forge-list-row")].find(row => row.innerText.includes("Review payments")))).querySelector('[aria-label="Start #1"]').click();
        (await button("Current project")).click();
        await until(() => window.opened);
        (await find('[aria-label="Refresh list"]')).click();
        await until(() => requests.filter(r => r.op === "forge-discover").length === 2);
        await until(() => requests.some(r => r.op === "forge-list" && r.refresh && r.projects.length === 3));
        if (requests.filter(r => r.op === "forge-list").some(r => r.projects.some(p => !r.expectedRepositories[p]))) throw Error("Missing origin check");
        return { fits, issues, opened, detail: requests.find(r => r.op === "forge-detail") };
      });
      console.log(JSON.stringify(result));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const output = execFileSync("xvfb-run", ["-a", "-s", "-screen 0 1440x940x24", electron, "--force-device-scale-factor=1", "--disable-gpu", "--ozone-platform=x11", join(home, "test.cjs")], {
    env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home, RYONI_CAPTURE: process.env.RYONI_CAPTURE }, timeout: 25_000, encoding: "utf8", stdio: "pipe",
  });
  const result = JSON.parse(output.trim().split("\n").at(-1));
  assert.equal(result.fits, true);
  assert.equal(result.opened, "/sandbox/studio/backend/payments");
  assert.equal(result.detail.cwd, "/sandbox/studio/backend/api");
  assert.equal(result.detail.kind, "pulls");
  assert.equal(result.detail.expectedRepository, "https://github.com/example/api");
  assert.match(result.issues, /Fix queue/);
  assert.doesNotMatch(result.issues, /Fix (?:site|web|studio)/);
});
