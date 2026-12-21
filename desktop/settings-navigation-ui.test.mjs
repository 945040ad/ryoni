// Run with node --test settings-navigation-ui.test.mjs in an isolated virtual display.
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
  import { AppSettings } from "./src/components/app-settings";
  import { TooltipProvider } from "./src/ui/tooltip";
  import "./src/styles.css";
  const [section, mode] = location.search.slice(1).split("&");
  // "fail" answers the shared notes read with an error, the way a restarting engine does.
  const call = async request => mode === "fail" && request.op === "shared-memory"
    ? Promise.reject(new Error("down")) : new Promise(() => {});
  createRoot(document.getElementById("root")).render(<TooltipProvider delay={0}>
    <AppSettings workspace={{preferences: { sharedModel: { harness: "ryoni", provider: "pool", model: "auto" } }, bots: [], theme: "dark"}} call={call} close={() => {}} project="/tmp/ryoni-notes" initialSection={section || undefined} />
  </TooltipProvider>);
`;

test("Settings keeps navigation light and opens search results and legacy links", async t => {
  const home = await mkdtemp(join(tmpdir(), "settings-nav-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const entry = join(import.meta.dirname, "settings-nav-test-entry.tsx");
  await build({
    root: import.meta.dirname, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "settings-nav-test", resolveId: id => id === entry ? entry : null, load: id => id === entry ? fixture : null }],
    build: { outDir: home, lib: { entry, name: "SettingsTest", formats: ["iife"], fileName: () => "render.js", cssFileName: "render" } },
  });
  await writeFile(join(home, "index.html"), '<!doctype html><link rel="stylesheet" href="render.css"><div id="root"></div><script src="render.js"></script>');
  await writeFile(join(home, "test.cjs"), `
    const { app, BrowserWindow } = require("electron");
    const { setTimeout: wait } = require("node:timers/promises");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ width: 1200, height: 820, webPreferences: { backgroundThrottling: false } });
      const web = win.webContents;
      const read = fn => web.executeJavaScript("(" + fn.toString() + ")()");
      await win.loadFile(__dirname + "/index.html");
      const samples = [];
      for (const width of [1200, 640, 1200]) {
        web.sendInputEvent({ type: "mouseMove", x: 1, y: 1 });
        win.setContentSize(width, 820);
        await wait(300);
        const point = await read(() => {
          const tab = document.querySelector('[role="tab"][aria-label="Voice"]');
          const rect = tab.getBoundingClientRect();
          return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
        });
        web.sendInputEvent({ type: "mouseMove", ...point });
        await wait(250);
        samples.push(await read(() => {
          const tab = document.querySelector('[role="tab"][aria-label="Voice"]');
          return {
            hovered: tab.matches(":hover"),
            label: tab.querySelector("span").getClientRects().length > 0,
            tooltip: document.querySelector('[role="tooltip"]')?.textContent ?? null,
            backdrop: getComputedStyle(document.querySelector(".settings-modal-backdrop")).backdropFilter
          };
        }));
      }
      await read(() => document.querySelector('input[aria-label="Search settings"]').focus());
      web.insertText("archive");
      await wait(100);
      const result = await read(() => document.querySelector('.settings-search-results [data-found]')?.textContent);
      web.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
      await wait(150);
      const row = await read(() => {
        const el = document.querySelector('[data-setting="settle-chats"].settings-search-target-pulse');
        if (!el) return null;
        const box = el.getBoundingClientRect();
        const page = el.closest('.settings-page-scroll').getBoundingClientRect();
        const [description, control] = [el.firstElementChild, el.querySelector('[role=combobox]')].map(item => item.getBoundingClientRect());
        return { visible: box.top >= page.top && box.bottom <= page.bottom, title: document.querySelector('h1')?.textContent,
          grid: getComputedStyle(el).display, rightAligned: control.left >= description.right && Math.abs(control.right - box.right) < 20,
          contentWidth: control.width >= 160 && control.width < 220 };
      });
      await read(() => document.querySelector('[aria-label="Models"]').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true })));
      await wait(400);
      const loading = await read(() => {
        const skeleton = document.querySelector('.settings-page-content .settings-skeleton');
        return skeleton && { label: skeleton.textContent.trim(), bars: skeleton.querySelectorAll('i').length,
          animations: skeleton.getAnimations({ subtree: true }).length };
      });
      const links = {};
      for (const id of ['pool', 'providers', 'harnesses', 'browser', 'vault', 'prowl', 'environments', 'credentials', 'omp', 'omp-memory']) {
        await win.loadFile(__dirname + '/index.html', { search: id });
        await wait(250);
        links[id] = await read(() => {
          const section = document.querySelector('.settings-navigation [aria-selected=true]')?.ariaLabel;
          const subpage = document.querySelector('[aria-label="OMP pages"] [aria-selected=true]')?.textContent;
          return subpage ? section + ' / ' + subpage : section;
        });
      }
      // Opening OMP from the sidebar or the search keeps the sub-tab the owner left.
      await win.loadFile(__dirname + '/index.html');
      await wait(250);
      await read(() => document.querySelector('.settings-navigation [aria-label="OMP"]')
        ?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true })));
      await wait(300);
      const first = await read(() => document.querySelector('[aria-label="OMP pages"] [aria-selected=true]')?.textContent);
      await read(() => [...document.querySelectorAll('[aria-label="OMP pages"] button')].find(b => b.textContent === 'Memory')
        ?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true })));
      await wait(300);
      await read(() => document.querySelector('input[aria-label="Search settings"]').focus());
      web.insertText('accounts');
      await wait(150);
      web.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      await wait(300);
      // first is the sub-tab the sidebar left behind, read on this side.
      const omp = { first, ...await read(() => ({
        section: document.querySelector('.settings-navigation [aria-selected=true]')?.ariaLabel,
        tab: document.querySelector('[aria-label="OMP pages"] [aria-selected=true]')?.textContent })) };
      // A row that sits in another sub-view of its own page still gets found.
      await win.loadFile(__dirname + '/index.html', { search: 'browser-computer' });
      await wait(250);
      await read(() => [...document.querySelectorAll('.browser-settings-nav button')].find(b => b.textContent.includes('Search and fetch'))?.click());
      await wait(200);
      const away = await read(() => !!document.querySelector('[data-setting="browser-viewport"]'));
      await read(() => document.querySelector('input[aria-label="Search settings"]').focus());
      web.insertText('viewport');
      await wait(150);
      web.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      await wait(400);
      const viewport = { away, found: await read(() => !!document.querySelector('[data-setting="browser-viewport"].settings-search-target-pulse')) };
      // Activating a focused search result leaves focus inside the page.
      await win.loadFile(__dirname + '/index.html');
      await wait(250);
      await read(() => document.querySelector('input[aria-label="Search settings"]').focus());
      web.insertText('wrap');
      await wait(150);
      const pressed = await read(() => {
        const row = [...document.querySelectorAll('.settings-search-results button')].find(b => b.textContent.includes('Wrap code lines'));
        row?.focus();
        row?.click();
        return !!row;
      });
      await wait(250);
      const focused = { pressed, ...await read(() => ({
        inPage: !!document.activeElement?.closest?.('.settings-page-scroll'),
        pulsed: !!document.querySelector('[data-setting="wrap-code"].settings-search-target-pulse'),
      })) };
      // Notes that failed to read stay an error the owner can act on, not a loader.
      await win.loadFile(__dirname + '/index.html', { search: 'memory&fail' });
      await wait(300);
      const failed = await read(() => document.querySelector('.shared-notes [role=alert]')?.textContent ?? null);
      await read(() => [...document.querySelectorAll('.shared-notes-scope button')].at(-1)?.click());
      await wait(350);
      const notes = { failed, ...await read(() => ({
        alert: document.querySelector('.shared-notes [role=alert]')?.textContent ?? null,
        skeleton: !!document.querySelector('.settings-page-content .settings-skeleton'),
      })) };
      console.log(JSON.stringify({ samples, result, row, loading, links, omp, viewport, focused, notes }));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const output = execFileSync("xvfb-run", ["-a", electron, "--disable-gpu", "--ozone-platform=x11", join(home, "test.cjs")], {
    timeout: 45_000, env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home }, encoding: "utf8", stdio: "pipe",
  });
  // Assert the cost drivers directly. Wall-clock frame timings vary with machine load.
  const wide = { hovered: true, label: true, tooltip: null, backdrop: "none" };
  const { samples, result, row, loading, links, omp, viewport, focused, notes } = JSON.parse(output.trim());
  assert.deepEqual(samples, [wide, { ...wide, label: false, tooltip: "Voice" }, wide]);
  assert.equal(result, "Settle inactive chats");
  assert.deepEqual(row, { visible: true, title: "Chat appearance", grid: "grid", rightAligned: true, contentWidth: true });
  assert.deepEqual(loading, { label: "Loading settings", bars: 6, animations: 0 });
  assert.deepEqual(links, { pool: "Models", providers: "Models", harnesses: "Other agents", browser: "Browser and computer",
    vault: "Secrets", prowl: "Code search", environments: "Remote machines", credentials: "OMP / Accounts",
    omp: "OMP / Settings", "omp-memory": "OMP / Memory" });
  // The legacy links above pick their OMP page; a normal visit keeps the last one.
  assert.deepEqual(omp, { first: "Accounts", section: "OMP", tab: "Memory" });
  assert.deepEqual(viewport, { away: false, found: true });
  assert.deepEqual(focused, { pressed: true, inPage: true, pulsed: true });
  assert.deepEqual(notes, { failed: "Could not read the shared notes.",
    alert: "Could not read the shared notes.", skeleton: false });
});
