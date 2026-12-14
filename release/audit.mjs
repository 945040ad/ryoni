import { readFileSync, readdirSync, lstatSync, readlinkSync } from "node:fs";
import { join, relative } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const root = process.argv[2];
const skills = [];
function scan(dir) {
  for (const item of readdirSync(dir)) {
    const file = join(dir, item);
    const path = relative(root, file);
    const stat = lstatSync(file);
    assert(!/^(\.omp|\.env.*|\.git|node_modules|sessions|memories|workspace\.json|auth\.json|.*\.(pem|key|sqlite|db|log|jsonl|map))$/i.test(item), path);
    if (stat.isDirectory()) scan(file);
    else if (stat.isSymbolicLink()) {
      assert.equal(path, "runtime/prowl-agent");
      assert.equal(readlinkSync(file), "prowl");
    } else {
      assert(stat.isFile(), path);
      if (item === "SKILL.md") skills.push(path);
      if (!/^(desktop\/(dist|dist-electron)|engine\/dist|skills)\//.test(path) || !/\.(m?js|cjs|md|json|html|css)$/.test(item)) continue;
      const source = readFileSync(file, "utf8");
      assert(!/\/home\/[A-Za-z0-9_.-]+\/(?:Work|\.omp|\.config|\.local)\/|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{32,}|sk-(?:proj-)?[A-Za-z0-9_-]{40,}/.test(source), path);
    }
  }
}
scan(root);
const starters = readFileSync(join(root, "skills/preset"), "utf8").trim().split("\n").flatMap(line => line.split(" ").slice(1));
assert.deepEqual(skills.sort(), starters.map(name => `skills/${name}/SKILL.md`).sort());
assert.equal(createHash("sha256").update(readFileSync(join(root, "skills/ponytail/SKILL.md"))).digest("hex"),
  "9badd22a32e19cb884e46dfa8d3aae82bb81dfa5484105b8b4f0262df823a509");
for (const file of ["runtime/rtk", "release/install.sh", "desktop/licenses/rtk.txt", "desktop/licenses/ponytail.txt"]) {
  assert(lstatSync(join(root, file)).size > 0, file);
}
console.log("Release data audit passed.");
