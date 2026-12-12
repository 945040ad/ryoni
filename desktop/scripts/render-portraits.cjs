// Run with Electron when changing the roster. Ship stills so lists and transcripts need no GPU.
const { app, BrowserWindow } = require("electron");
const { build } = require("esbuild");
const { writeFile } = require("node:fs/promises");
const { join } = require("node:path");

async function generate() {
  const root = join(__dirname, "..");
  const bundle = await build({
    absWorkingDir: root, bundle: true, write: false, format: "iife", globalName: "roster",
    stdin: { resolveDir: root, contents: `
      export { characterIds } from "./src/bot-characters";
      export { renderPortrait } from "./src/ui/portrait-renderer";
    ` },
  });
  await app.whenReady();
  const win = new BrowserWindow({ show: true, webPreferences: { backgroundThrottling: false } });
  await win.loadURL("about:blank");
  const images = await win.webContents.executeJavaScript(bundle.outputFiles[0].text + `
    (async () => {
      if (!document.createElement("canvas").getContext("webgl2")) throw new Error("Rendering the fluffy finish requires WebGL 2.");
      const host = document.createElement("div");
      const size = 192;
      host.style.cssText = "width:192px;height:192px";
      document.body.append(host);
      const images = {};
      for (const id of roster.characterIds) {
        const portrait = roster.renderPortrait(host, id, { still: true });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const layer = host.querySelector("canvas");
        const frame = document.createElement("canvas");
        frame.width = frame.height = size;
        frame.getContext("2d").drawImage(layer, parseFloat(layer.style.left), parseFloat(layer.style.top),
          parseFloat(layer.style.width), parseFloat(layer.style.height));
        images[id] = frame.toDataURL("image/webp", .91).split(",")[1];
        portrait.destroy();
      }
      return images;
    })()`);
  for (const [id, data] of Object.entries(images)) {
    await writeFile(join(root, "src/assets/team/portraits", id + ".webp"), Buffer.from(data, "base64"));
  }
  console.log("Rendered", Object.keys(images).length, "portraits.");
}

generate().then(() => app.quit(), error => { console.error(error); app.exit(1); });
