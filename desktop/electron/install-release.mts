// Shared by SSH provisioning, release staging and the compact Hub package.
export const installRelease = `
const fs = require("node:fs"), p = require("node:path"), crypto = require("node:crypto");
const [root, version, sdkArchive] = process.argv.slice(1);
const dest = p.join(root, version);
const input = fs.readFileSync(sdkArchive ?? 0);
if (crypto.createHash("sha256").update(input).digest("hex") !== version)
  throw Error("Runtime integrity check failed.");
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
const temp = fs.mkdtempSync(p.join(root, ".install-"));
try {
  const runtime = JSON.parse(require("node:zlib").gunzipSync(input, { maxOutputLength: 128 * 1024 * 1024 }));
  for (const [path, data] of runtime) {
    if (p.isAbsolute(path) || path.split("/").includes("..")) throw Error("Invalid project runtime path.");
    if (sdkArchive && !path.startsWith("node_modules/")) continue;
    const file = p.join(temp, path);
    fs.mkdirSync(p.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, Buffer.from(data, "base64"), { mode: 0o600, flag: "wx" });
  }
  try { fs.renameSync(temp, dest); }
  catch (error) { if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error; }
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
`;
