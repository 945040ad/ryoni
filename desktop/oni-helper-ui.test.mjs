// Run with node --test oni-helper-ui.test.mjs. No real account or desktop session.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "vite";
import electron from "electron";

const fixture = `
  import { createRoot } from "react-dom/client";
  import { GearIcon } from "@phosphor-icons/react";
  import { SettingsPage } from "./src/components/settings-page";
  import { TabsContent } from "./src/ui/tabs";
  import { TooltipProvider } from "./src/ui/tooltip";
  import { OniHelperSettings } from "./src/components/oni-helper-settings";
  import "@fontsource-variable/ibm-plex-sans";
  import "./src/styles.css";
  import "./src/harness/harness-settings.css";
  const models = [
    ["openai", "GPT-5.4"], ["anthropic", "Claude Sonnet 4.6"], ["google", "Gemini 3 Pro"], ["local", "Qwen 3.5"],
    ["anthropic", "Claude Opus 4.6"], ["google", "Gemini 3 Flash"], ["openai", "GPT-5.4 mini"],
    ["anthropic", "Claude Sonnet 4.5"], ["openrouter", "Claude Sonnet 4.5"]
  ].map(([provider, name]) => ({ provider, name, id: name.toLowerCase().replaceAll(" ", "-"), thinking: ["low", "high"] }));
  const preferences = { enabled: true, browser: true, configured: true, harness: "omp", provider: "openai", model: "gpt-5.4" };
  window.ryoni = { currentEnvironment: () => null, oniHelper: async (action, patch) => {
    if (action === "configure") Object.assign(preferences, patch, { configured: true });
    return { preferences: { ...preferences } };
  }};
  const call = async ({ query = "" }) => {
    const rows = models.filter(model => query.split(" ").every(word =>
      (model.provider + "/" + model.id + " " + model.name).toLowerCase().includes(word)));
    return {
      harnesses: ["pi", "omp", "codex"].map(id => ({ id, enabled: true, installed: true, models })),
      providers: [...new Set(models.map(model => model.provider))].map(id => ({ id, connected: true, modelCount: 1 })),
      ompModelPicker: { rows, total: rows.length }
    };
  };
  const section = { id: "oni-helper", label: "Oni Helper", description: "Ask about selected text without leaving the app you’re using.", icon: GearIcon };
  createRoot(document.getElementById("root")).render(<TooltipProvider>
    <SettingsPage title="Settings" selected={section.id} sections={[section]} change={() => {}} close={() => {}}>
      <TabsContent value={section.id} className="settings-fields"><OniHelperSettings call={call} navigate={() => {}} /></TabsContent>
    </SettingsPage>
  </TooltipProvider>);
`;

test("the model picker stays inside Settings and returns focus after a keyboard choice", async t => {
  const home = await mkdtemp(join(tmpdir(), "oni-picker-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const entry = join(import.meta.dirname, "oni-test-entry.tsx");
  await build({
    root: import.meta.dirname, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "oni-test", resolveId: id => id === entry ? entry : null, load: id => id === entry ? fixture : null }],
    build: { outDir: home, lib: { entry, name: "OniTest", formats: ["iife"], fileName: () => "render.js", cssFileName: "render" } },
  });
  await writeFile(join(home, "index.html"), '<!doctype html><html class="dark"><meta charset="utf-8"><link rel="stylesheet" href="render.css"><div id="root"></div><script src="render.js"></script></html>');
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ width: 1080, height: 770, show: true, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(__dirname + "/index.html");
      const run = fn => win.webContents.executeJavaScript("(" + fn.toString() + ")()");
      const press = keyCode => {
        win.webContents.sendInputEvent({ type: "keyDown", keyCode });
        win.webContents.sendInputEvent({ type: "keyUp", keyCode });
      };
      await run(async () => {
        window.wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        window.getElement = async selector => {
          for (let i = 0; i < 100; ++i) {
            const el = document.querySelector(selector);
            if (el) return el;
            await wait(25);
          }
          throw Error("Timed out waiting for " + selector);
        };
        await getElement('[aria-label="Choose model for Pi"]');
        await document.fonts.ready;
      });

      const sizes = [];
      for (const [width, height] of [[1080, 770], [690, 560], [480, 640], [1600, 900]]) {
        win.setContentSize(width, height);
        const bounds = await run(async () => {
          await wait(250);
          const harness = innerWidth === 1080 || innerWidth === 480 ? "OMP" : "Pi";
          const button = await getElement('[aria-label="Choose model for ' + harness + '"]');
          button.scrollIntoView({ block: "nearest" });
          button.focus();
          const modal = document.querySelector("[data-app-modal]");
          const nav = document.querySelector(".settings-navigation");
          const x = nav.getBoundingClientRect().x;
          const trigger = button.getBoundingClientRect();
          let maxShift = 0;
          const observe = () => {
            maxShift = Math.max(maxShift, Math.abs(nav.getBoundingClientRect().x - x));
            frame = requestAnimationFrame(observe);
          };
          let frame = requestAnimationFrame(observe);
          button.click();
          await getElement(".omp-popup-option:not(:disabled)");
          await wait(200);
          cancelAnimationFrame(frame);
          const box = modal.getBoundingClientRect();
          const popup = document.querySelector(".omp-model-popup");
          const menu = popup.getBoundingClientRect();
          return {
            width: innerWidth, maxShift, scroll: modal.scrollLeft,
            inside: menu.left >= box.left && menu.right <= box.right && menu.top >= box.top && menu.bottom <= box.bottom,
            clear: menu.bottom <= trigger.top || menu.top >= trigger.bottom,
            overflow: [...popup.querySelectorAll("div")].some(el => el.scrollWidth > el.clientWidth),
            focused: document.activeElement.matches('[aria-label="Search models"]')
          };
        });
        sizes.push(bounds);
        press("Escape");
        await run(() => getElement("body:not(:has(.omp-model-popup))"));
      }

      const rail = await run(async () => {
        (await getElement('[aria-label="Choose model for OMP"]')).click();
        await getElement('.harness-rail [aria-label="OMP"][aria-pressed="true"]');
        await getElement('.omp-popup-option[aria-current="true"]:not(:disabled)');
        const names = [...document.querySelectorAll(".harness-rail [aria-pressed]")].map(el => el.ariaLabel);
        document.querySelector('.harness-rail [aria-label="Pi"]').click();
        await getElement('.harness-rail [aria-label="Pi"][aria-pressed="true"]');
        await getElement(".omp-popup-option:not(:disabled)");
        (await getElement('[aria-label="Filter providers"]')).click();
        return names;
      });
      await run(async () => {
        await getElement('.choice-select-option');
        const provider = [...document.querySelectorAll(".choice-select-option")].find(el => el.innerText === "Anthropic");
        provider.click();
        await wait(200);
        (await getElement('[aria-label="Search models"]')).focus();
      });
      await win.webContents.insertText("sonnet");
      const providers = await run(async () => {
        await wait(280);
        await getElement(".omp-popup-option:not(:disabled)");
        return [...document.querySelectorAll(".omp-popup-option small")].map(el => el.textContent);
      });
      press("Down");
      press("Enter");
      const choice = await run(async () => {
        const selected = await getElement('.oni-choice[data-selected]:has([aria-label="Choose model for Pi"])');
        const button = await getElement('[aria-label="Choose model for OMP"][aria-expanded="false"]');
        await wait(200);
        return [selected.querySelector("strong").textContent, selected.querySelector("p").textContent, document.activeElement === button];
      });
      const visible = await run(async () => {
        await getElement("body:not(:has(.omp-model-popup))");
        (await getElement('[aria-label="Choose model for Pi"]')).click();
        const current = await getElement('.omp-popup-option[aria-current="true"]:not(:disabled)');
        await wait(200);
        const list = current.parentElement.getBoundingClientRect();
        const item = current.getBoundingClientRect();
        return item.top >= list.top && item.bottom <= list.bottom;
      });
      console.log(JSON.stringify({ sizes, rail, providers, choice, visible }));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const output = execFileSync("xvfb-run", ["-a", "-s", "-screen 0 1780x1080x24", electron, "--disable-gpu", "--ozone-platform=x11", join(home, "test.cjs")], {
    timeout: 25_000, env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home }, encoding: "utf8", stdio: "pipe",
  });
  const { sizes, rail, providers, choice, visible } = JSON.parse(output.trim());
  for (const { width, maxShift, scroll, inside, clear, overflow, focused } of sizes) {
    assert.equal(maxShift, 0, "Settings moved during opening at " + width);
    assert.equal(scroll, 0, "Settings scrolled horizontally at " + width);
    assert.ok(inside && clear, "Picker outside Settings or covering its trigger at " + width);
    assert.ok(!overflow && focused, "Picker overflowed or lost search focus at " + width);
  }
  assert.ok(visible, "Saved model below the fold should be visible on reopen");
  assert.deepEqual(rail, ["Pi", "OMP"]);
  assert.deepEqual(providers, ["Anthropic", "Anthropic"]);
  assert.deepEqual(choice, ["Pi", "Anthropic · claude-sonnet-4.5", true]);
});
