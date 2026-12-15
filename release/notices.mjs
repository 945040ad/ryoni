import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
for (const project of ["desktop", "engine"]) {
  const base = new URL(`../${project}/`, import.meta.url);
  const lock = JSON.parse(readFileSync(new URL("package-lock.json", base)));
  for (const [sub, info] of Object.entries(lock.packages)) {
    if (!sub || (info.dev && sub !== "node_modules/yaml")) continue;
    const folder = new URL(sub + "/", base).pathname;
    if (!existsSync(folder)) continue;
    const name = sub.split("node_modules/").at(-1);
    console.log(name + " " + info.version + " (" + (info.license || "see package") + ")\nhttps://www.npmjs.com/package/" + name);
    for (const file of readdirSync(folder).filter(f => /^(licen[cs]e|copying|notice)(-MIT|\.(txt|md))?$/i.test(f))) {
      console.log(readFileSync(join(folder, file), "utf8"));
    }
    console.log("\n");
  }
}
