import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { installRelease } from "../../../../desktop/electron/install-release.mjs";
import { engineHome } from "../../paths";

// Only Hub packages omit the expanded SDK. Unpack once per engine, off the
// server's event loop, and only when the native harness actually needs it.
async function sdkRoot() {
  const dist = dirname(process.argv[1]);
  let digest;
  try { digest = (await readFile(join(dist, "sdk.sha256"), "utf8")).trim(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid Ryoni SDK checksum.");
  const temp = await mkdtemp(join(engineHome, ".sdk-"));
  const cleanup = () => rmSync(temp, { recursive: true, force: true });
  process.once("exit", cleanup);
  try {
    await promisify(execFile)(process.execPath, ["-e", installRelease, temp, digest, join(dist, "ssh-runtime.gz")]);
    return join(temp, digest, "node_modules");
  } catch (error) {
    process.off("exit", cleanup);
    cleanup();
    throw error;
  }
}

let root: ReturnType<typeof sdkRoot> | undefined;
export async function sdkModule(name: "pi-coding-agent" | "pi-ai" | "pi-agent-core" | "pi-mcp") {
  const dir = await (root ??= sdkRoot().catch(error => { root = undefined; throw error; }));
  const specifier = "@earendil-works/" + name;
  return import(dir ? pathToFileURL(join(dir, specifier, "dist/index.js")).href : specifier);
}
