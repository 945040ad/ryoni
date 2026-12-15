// Run with node --test oni-helper-ui.test.mjs. This uses only a virtual X display and a fake local catalog.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import electron from "electron";

test("choosing a reasoning model by keyboard returns focus to the helper settings", async t => {
  const home = await mkdtemp(join(tmpdir(), "oni-picker-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  await build({
    stdin: { loader: "tsx", resolveDir: import.meta.dirname, contents: `
      import { createRoot } from "react-dom/client";
      import { OniHelperSettings } from "./src/components/oni-helper-settings";
      const model = { provider: "local", id: "fast", thinking: ["low", "high"] };
      const preferences = { enabled: true, browser: false, configured: false, harness: "pi", provider: "", model: "" };
      window.ryoni = { currentEnvironment: () => null, oniHelper: async (action, patch) => {
        if (action === "configure") Object.assign(preferences, patch, { configured: true });
        return { preferences: { ...preferences } };
      }};
      const call = async () => ({ harnesses: [{ id: "pi", enabled: true, installed: true, models: [model] }],
        ompModelPicker: { rows: [model], total: 1 } });
      createRoot(document.getElementById("root")).render(<OniHelperSettings call={call} navigate={() => {}} />);
    ` },
    bundle: true, jsx: "automatic", outfile: join(home, "render.js"), loader: { ".css": "empty", ".svg": "text" },
    alias: { "~": join(import.meta.dirname, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  });
  await writeFile(join(home, "index.html"), '<div id="root" data-app-modal></div><script src="render.js"></script>');
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(__dirname + "/index.html");
      const result = await win.webContents.executeJavaScript(\`(async () => {
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        async function find(selector) {
          for (let i = 0; i < 100; ++i) {
            const el = document.querySelector(selector);
            if (el) return el;
            await wait(25);
          }
          throw Error(selector);
        }
        const button = await find('[aria-label="Choose model for Pi"]');
        button.focus();
        button.click();
        await find(".omp-popup-option");
        const input = await find('[aria-label="Search models"]');
        input.focus();
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        await find(".oni-choice[data-selected]");
        await wait(300);
        const current = await find('[aria-label="Choose model for Pi"]');
        return [current.getAttribute("aria-expanded"), document.activeElement === current];
      })()\`);
      console.log(JSON.stringify(result));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const output = execFileSync("xvfb-run", ["-a", electron, "--disable-gpu", "--ozone-platform=x11", join(home, "test.cjs")], {
    timeout: 20_000, env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home }, encoding: "utf8", stdio: "pipe",
  });
  assert.deepEqual(JSON.parse(output.trim()), ["false", true]);
});
