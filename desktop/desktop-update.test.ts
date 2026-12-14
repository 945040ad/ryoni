import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cachedRelease, downloadRelease, installation, latestRelease, newer, parseRelease, releasePage } from "./electron/desktop-release.mjs";

const content = Buffer.from("Ryoni release");
const digest = createHash("sha256").update(content).digest("hex");
const name = "ryoni-linux-x86_64.tar.gz";
const asset = (file: string) => ({ name: file, size: content.length, digest: "sha256:" + digest, state: "uploaded",
  browser_download_url: "https://github.com/Ryoku-dev/ryoni/releases/download/ryoni-v0.1.10/" + file });
const metadata = { tag_name: "ryoni-v0.1.10", draft: false, prerelease: false, assets: [asset(name), asset("ryoni-0.1.10-1-x86_64.pkg.tar.zst")] };
const release = { version: "0.1.10", size: content.length, digest };

test("only a newer stable release on Ryoni's desktop channel is eligible", () => {
  assert.ok(newer("0.1.10", "0.1.9"));
  assert.ok(newer("1.0.0", "0.99.30"));
  for (const version of ["0.1.9", "0.1.10", "v0.1.11", "0.01.11", "1.0.0-rc", "../next"]) assert.ok(!newer(version, "0.1.10"));
  assert.deepEqual(parseRelease(metadata, "user"), release);
  assert.deepEqual(parseRelease(metadata, "hub"), release);
  assert.throws(() => releasePage("../foo"));
  for (const change of [{ tag_name: "v0.1.10" }, { tag_name: "ryoni-v0.1.10-beta" }, { draft: true }, { prerelease: true },
    { assets: [] }, { assets: [asset(name), asset(name)] }]) assert.throws(() => parseRelease({ ...metadata, ...change }, "user"));
  assert.throws(() => parseRelease({ ...metadata, assets: [asset(name)] }, "hub"));
  for (const change of [{ digest: "" }, { state: "open" }, { size: 0 }, { size: 2 ** 32 }, { browser_download_url: "https://example.com/" }]) {
    assert.throws(() => parseRelease({ ...metadata, assets: [{ ...asset(name), ...change }] }, "user"));
  }
});

test("a build from the unstable branch takes the newest prerelease and others never see one", async t => {
  const unstable = { ...metadata, prerelease: true };
  const list = [{ ...unstable, draft: true, tag_name: "ryoni-v0.1.12" }, { ...metadata, tag_name: "ryoni-v0.1.11" }, { ...unstable, tag_name: "ryoni-v0.1.9" }, unstable];
  t.mock.method(globalThis, "fetch", async (url: string) => Response.json(url.endsWith("/latest") ? metadata : list));
  assert.deepEqual(await latestRelease("user", true), release);
  assert.deepEqual(await latestRelease("user"), release);
  assert.throws(() => parseRelease(unstable, "user"));
  assert.throws(() => parseRelease(metadata, "user", true));
});

test("in-app updates require the active installer-owned release or the Hub path", async t => {
  const base = await mkdtemp(join(tmpdir(), "ryoni-owner-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "releases/0.1.1-1234567812345678");
  await mkdir(join(root, "release"), { recursive: true });
  await writeFile(join(root, "release/install.sh"), "");
  await symlink(root, join(base, "app"));
  assert.equal(installation(root, base, true), "manual");
  await writeFile(join(base, ".installed"), "");
  assert.equal(installation(root, base, true), "user");
  assert.equal(installation("/opt/ryoni", base, false), "package");
  assert.equal(installation("/opt/ryoni", base, true), "hub");
  await mkdir(join(root, "desktop/src"), { recursive: true });
  assert.equal(installation(root, base, true), "development");
  assert.equal(installation(join(base, "releases/0.1.0-1234567812345678"), base, true), "manual");
});

test("the staged download survives a restart and must still match the fresh release digest", async t => {
  const base = await mkdtemp(join(tmpdir(), "ryoni-update-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  t.mock.method(globalThis, "fetch", async () => new Response(content));
  let count = 0;
  const path = await downloadRelease(base, release, new AbortController().signal, value => { count = value; });
  assert.equal(count, content.length);
  assert.deepEqual(await readFile(path), content);
  assert.equal(await cachedRelease(base, release), path);
  await writeFile(path, Buffer.alloc(content.length));
  assert.equal(await cachedRelease(base, release), undefined);
  assert.deepEqual(await readdir(base), []);
});

test("bad downloads and cancellation never leave an installable file", async t => {
  const base = await mkdtemp(join(tmpdir(), "ryoni-invalid-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  let response: Response;
  t.mock.method(globalThis, "fetch", async () => response);
  for (response of [new Response("short"), new Response(Buffer.alloc(content.length)), new Response(Buffer.alloc(content.length + 1)),
    new Response(null, { status: 302, headers: { location: "https://example.com/not-github" } }), new Response(null, { status: 404 })]) {
    await assert.rejects(downloadRelease(base, release, new AbortController().signal, () => {}));
    assert.deepEqual(await readdir(base), []);
  }
  response = new Response(content);
  const abort = new AbortController();
  await assert.rejects(downloadRelease(base, release, abort.signal, () => abort.abort()));
  assert.deepEqual(await readdir(base), []);
});
