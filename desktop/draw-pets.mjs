// Draws the 24 pet pictures and docs/pets.webp from src/ui/jelly, after a change to a shape or colour there:
//   node draw-pets.mjs        (needs xvfb-run)
// Copy src/assets/team/portraits to Ryoku Kit when they should match there too.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import electron from "electron";
import { buildSync } from "esbuild";

const home = mkdtempSync(join(tmpdir(), "ryoni-pets-")), root = import.meta.dirname;
try {
  buildSync({
    stdin: { resolveDir: root, loader: "ts", contents: `
      import { characterIds } from "./src/bot-characters";
      import { paintOni, stillFrame } from "./src/ui/jelly/paint";
      const sheet = (width: number, height: number) => Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")!;
      const bytes = (x: CanvasRenderingContext2D) => x.canvas.toDataURL("image/webp", .92).split(",")[1];
      const together = sheet(1240, 840), pictures: Record<string, string> = {};
      together.fillStyle = "#16161a"; together.fillRect(0, 0, 1240, 840);
      characterIds.forEach((id, i) => {
        const x = sheet(320, 320); paintOni(x, id, stillFrame, 320);
        pictures["src/assets/team/portraits/" + id + ".webp"] = bytes(x);
        together.drawImage(x.canvas, 20 + i % 6 * 204, 14 + Math.floor(i / 6) * 208, 180, 180);
      });
      pictures["../docs/pets.webp"] = bytes(together);
      Object.assign(window, { pictures });` },
    bundle: true, outfile: join(home, "pets.js"),
  });
  writeFileSync(join(home, "index.html"), `<script src="pets.js"></script>`);
  writeFileSync(join(home, "main.cjs"), `const { app, BrowserWindow } = require("electron");
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ show: false });
      await win.loadFile(__dirname + "/index.html");
      require("node:fs").writeFileSync(__dirname + "/pictures.json", await win.webContents.executeJavaScript("JSON.stringify(pictures)"));
      app.exit();
    }).catch(error => { console.error(error); app.exit(1); });`);
  execFileSync("xvfb-run", ["-a", electron, "--disable-gpu", "--ozone-platform=x11", join(home, "main.cjs")], { stdio: ["ignore", "ignore", "inherit"], env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home } });
  const { default: pictures } = await import(join(home, "pictures.json"), { with: { type: "json" } });
  for (const [file, data] of Object.entries(pictures)) writeFileSync(join(root, file), Buffer.from(data, "base64"));
} finally { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
