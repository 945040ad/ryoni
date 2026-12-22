// Run with node --test ryoport-ui.test.mjs. Only the fixture receives Ryoport requests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import electron from "electron";
import { build } from "vite";

const fixture = `
  import { createRoot } from "react-dom/client";
  import { MachineWorkspace } from "./src/integrations/ryoku/machine-workspace";
  import { TooltipProvider } from "./src/ui/tooltip";
  import "./src/styles.css";
  import "./src/components/visual-workspace.css";
  import "./src/integrations/ryoku/ryoku-native.css";
  window.requests = [];
  window.inventory = {
    servers: [{ alias: "atlas", group: "Production", pinned: true, port: 22, tags: ["Web", "API"] },
      { alias: "staging-west", group: "Engineering", pinned: false, port: 2222, tags: ["Test"] },
      { alias: "archive", group: "Storage", pinned: false, port: 22, tags: [] }],
    containers: [{ name: "wiki-db", image: "postgres:17", state: "running", project: "wiki", health: "healthy", ports: ["5432/tcp"], restarts: 0 },
      { name: "wiki-web", image: "nginx:stable", state: "exited", project: "wiki", ports: ["8080 → 80/tcp"], restarts: 2 }]
  };
  window.ryoni = { engine: async request => {
    requests.push(request);
    const { op, action, name } = request;
    if (op === "ryoport-fleet") return { ryoportFleet: { ready: true, machines: [], jobs: [], images: [], build: { available: false } } };
    if (op === "ryoport-inventory") return { ryoportInventory: { ...inventory } };
    if (op === "ryoport-preview") return { ryoportPreview: {
      action, name: name || "Servers", id: "request-" + requests.length,
      command: ["ping", "connect"].includes(action) ? "ryossh " + action + " " + name : "ryoport --select " + action + ":" + name,
      description: "Check the SSH port without signing in."
    } };
    if (op === "ryoport-confirm") return { ryoportResult: { message: "SSH reachable.", up: true, sshUp: true, rttMs: 43 } };
    throw Error("Unexpected operation " + op);
  }};
  createRoot(document.getElementById("root")).render(<TooltipProvider>
    <div className="visual-workspace" data-surface="machine"><div className="visual-panel-content">
      <MachineWorkspace select={() => {}} browse={async () => {}} />
    </div></div>
  </TooltipProvider>);
`;

test("Ryoport browses locally and requires confirmation of a target-specific command", async t => {
  const home = await mkdtemp(join(tmpdir(), "ryoni-ryoport-ui-"));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const entry = join(import.meta.dirname, "ryoport-test-entry.tsx");
  await build({
    root: import.meta.dirname, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "machine-test", resolveId: id => id === entry ? entry : null, load: id => id === entry ? fixture : null }],
    build: { outDir: home, lib: { entry, name: "RyoportTest", formats: ["iife"], fileName: () => "render.js", cssFileName: "render" } },
  });
  const capture = process.env.RYONI_CAPTURE;
  if (capture) {
    await mkdir(capture, { recursive: true });
    execFileSync("go", ["build", "-o", join(home, "look"), "./cmd/lithic-desktop-json"], { cwd: join(import.meta.dirname, "../native") });
  }
  await writeFile(join(home, "index.html"), '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="render.css"><div id="root" style="height:100vh"></div><script src="render.js"></script>');
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    const { writeFileSync } = require("node:fs");
    const { execFileSync } = require("node:child_process");
    const { setTimeout: wait } = require("node:timers/promises");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ width: 420, height: 690, webPreferences: { backgroundThrottling: false } });
      const web = win.webContents;
      const run = fn => web.executeJavaScript("(" + fn.toString() + ")()");
      await win.loadFile(__dirname + "/index.html");
      const capture = async name => {
        if (!process.env.RYONI_CAPTURE) return;
        await wait(230);
        writeFileSync(process.env.RYONI_CAPTURE + "/" + name + ".png", (await web.capturePage()).toPNG());
      };
      await run(async () => {
        window.until = async check => {
          for (let i = 0; i < 80; i++) {
            const result = check();
            if (result) return result;
            await new Promise(resolve => setTimeout(resolve, 25));
          }
          throw Error("Waiting for " + check + " in " + document.body.innerText.slice(0, 500));
        };
        window.find = selector => until(() => document.querySelector(selector));
        window.click = async label => (await until(() => [...document.querySelectorAll("button")].find(el => el.innerText.trim() === label))).click();
        await until(() => document.body.innerText.includes("No local machines"));
        (await find('[role="tab"][aria-label="Servers"]')).focus();
        await until(() => document.body.innerText.includes("RyoSSH"));
        (await find('[aria-label="Select staging-west"]')).click();
        if (requests.some(r => !["ryoport-fleet", "ryoport-inventory"].includes(r.op))) throw Error("Browsing triggered an action");
      });
      await capture("servers");
      await run(async () => {
        await click("Connect…");
        await until(() => document.querySelector('[role="dialog"] code')?.textContent === "ryossh connect staging-west");
        await click("Cancel");
        await until(() => !document.querySelector('[role="dialog"]'));
        await click("Check SSH…");
        await until(() => document.querySelector('[role="dialog"] code')?.textContent === "ryossh ping staging-west");
        if (requests.some(r => r.op === "ryoport-confirm")) throw Error("Action ran without confirmation");
      });
      await capture("review");
      await run(async () => {
        await click("Check SSH");
        await until(() => document.body.innerText.includes("SSH reachable."));
        (await find('[role="tab"][aria-label="Containers"]')).focus();
        await until(() => document.body.innerText.includes("postgres:17"));
      });
      await capture("containers");
      win.setContentSize(830, 640);
      await run(async () => {
        await until(() => innerWidth >= 800);
        const list = document.querySelector(".target-list");
        const detail = document.querySelector(".target-detail");
        if (list.getBoundingClientRect().right > detail.getBoundingClientRect().left) throw Error("Expanded panel overlaps");
        if (requests.filter(r => r.op === "ryoport-inventory").length !== 1) throw Error("Inventory fetched again on tab change");
      });
      await capture("expanded");
      win.setContentSize(420, 690);
      for (const design of process.env.RYONI_CAPTURE ? ["lithic", "material", "fluent", "adwaita"] : []) {
        for (const mode of ["dark", "light"]) {
          const look = JSON.parse(execFileSync(__dirname + "/look", [], { env: { HOME: __dirname, LITHIC_DESIGN: design, LITHIC_MODE: mode } }));
          await web.executeJavaScript("window.look=" + JSON.stringify(look));
          await run(() => {
            const root = document.documentElement;
            root.dataset.ryokuLook = look.design;
            root.dataset.ryokuReducedMotion = "true";
            root.classList.toggle("dark", look.dark);
            for (const [key, value] of Object.entries(look.variables)) root.style.setProperty(key, value);
          });
          await capture(design + "-" + mode);
        }
      }
      win.setContentSize(320, 635);
      const result = await run(async () => {
        await until(() => innerWidth <= 320);
        const panel = document.querySelector(".visual-panel-content");
        const fits = panel.scrollWidth <= panel.clientWidth + 1;
        window.search = value => {
          const input = document.querySelector('input[type="search"]');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        };
        search("not available");
        await until(() => document.body.innerText.includes("No matching containers"));
        if (document.querySelector(".target-actions")) throw Error("Stale target actions");
        search("nginx");
        (await find('[aria-label="Select wiki-web"]')).click();
        await until(() => document.body.innerText.includes("8080 → 80/tcp"));
        await click("Open in Ryoport…");
        await until(() => document.querySelector('[role="dialog"] code')?.textContent === "ryoport --select container:wiki-web");
        const dialog = document.querySelector('[role="dialog"]');
        if (dialog.scrollWidth > dialog.clientWidth + 1) throw Error("Narrow preview overflows");
        await click("Cancel");
        await until(() => !document.querySelector('[role="dialog"]'));
        inventory.serverError = "RyoSSH unavailable.";
        inventory.containers = [];
        (await find('[aria-label="Refresh inventory"]')).click();
        await until(() => document.body.innerText.includes("No containers"));
        (await find('[role="tab"][aria-label="Servers"]')).focus();
        await until(() => document.body.innerText.includes("RyoSSH unavailable."));
        if (document.querySelector(".target-actions")) throw Error("Unavailable targets can still be used");
        (await find('[role="tab"][aria-label="Virtual machines"]')).focus();
        await until(() => document.body.innerText.includes("No local machines"));
        return { fits, confirmations: requests.filter(r => r.op === "ryoport-confirm"),
          expected: requests.findIndex(r => r.action === "ping") + 1 };
      });
      console.log(JSON.stringify(result));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const output = execFileSync("xvfb-run", ["-a", "-s", "-screen 0 1440x940x24", electron, "--disable-gpu", "--force-device-scale-factor=1", "--ozone-platform=x11", join(home, "test.cjs")], {
    timeout: 30_000, env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home, RYONI_CAPTURE: capture }, encoding: "utf8", stdio: "pipe",
  });
  const result = JSON.parse(output.trim().split("\n").at(-1));
  assert.deepEqual(result.confirmations, [{ op: "ryoport-confirm", id: "request-" + result.expected }]);
  assert.equal(result.fits, true);
});
