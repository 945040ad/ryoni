import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function version(run) {
  if (!Number.isSafeInteger(run) || run < 1) throw new Error("Invalid push number");
  const minor = Math.floor((run - 1) / 31) + 1;
  return [Math.floor(minor / 101), minor % 101, (run - 1) % 31].join(".");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const next = version(Number(process.argv[2]));
  for (const folder of ["desktop", "engine"]) {
    for (const manifest of ["package.json", "package-lock.json"]) {
      const path = new URL("../" + folder + "/" + manifest, import.meta.url);
      const data = JSON.parse(readFileSync(path, "utf8"));
      data.version = next;
      // The app reads this to pick the releases it updates from.
      if (folder === "desktop" && manifest === "package.json") data.releaseBranch = process.env.GITHUB_REF_NAME === "unstable-dev" ? "unstable-dev" : "main";
      if (data.packages?.[""]) data.packages[""].version = next;
      writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
    }
  }
  console.log(next);
}
