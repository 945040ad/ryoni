// Precompute the SSH transfer from an isolated npm ci. No developer files or project state.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../", import.meta.url));
const engine = join(root, "engine");
const files = [];
function include(path, source) {
  files.push([path, readFileSync(source).toString("base64")]);
}

for (const name of ["server.mjs", "cli.mjs"]) include("dist/" + name, join(engine, "dist", name));
for (const name of ["pi-MIT.txt", "ponytail.txt", "superpowers-MIT.txt", "wayfinder-MIT.txt"]) {
  include(name, join(root, "desktop/licenses", name));
}
// Include only the reviewed Markdown files, independent of OMP profiles, extensions and hooks.
include("skills-native/preset", join(engine, "skills-native/preset"));
for (const name of readFileSync(join(engine, "skills-native/preset"), "utf8").trim().split("\n")) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("Invalid built-in skill name.");
  const path = `skills-native/${name}/SKILL.md`;
  include(path, join(engine, path));
}
for (const [base, folder] of [[engine, "dist/varlock"], [process.argv[2], "node_modules"]]) {
  for (const entry of readdirSync(join(base, folder), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const source = join(entry.parentPath, entry.name);
    const path = relative(base, source);
    if (folder === "node_modules") {
      if (/(^|\/)(examples|docs|tests?|\.bin|\.cache)\//.test(path) || path.includes("/pi-coding-agent/dist/bundle/")) continue;
      if (entry.name.startsWith(".") && entry.name !== ".manifest.json") continue;
      const notice = /^(licen[cs]e|copying|notice)(-MIT|\.(txt|md))?$/i.test(entry.name) || path === "node_modules/data-uri-to-buffer/README.md";
      if (!notice && !/\.(c?js|mjs|json|wasm|png|html|css)$/.test(entry.name)) continue;
    }
    include(path, source);
  }
}
files.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
writeFileSync(join(engine, "dist/ssh-runtime.gz"), gzipSync(JSON.stringify(files)));
