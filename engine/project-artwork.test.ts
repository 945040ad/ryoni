import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { projectArtwork } from "./src/projects/artwork";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100"/></svg>';
async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "ryoni-artwork-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  async function put(path: string, data: string | Buffer = png) {
    const full = join(root, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, data);
    return full;
  }
  return { root, put };
}

function dimensions(data: string) {
  assert.match(data, /^data:image\/png;base64,/);
  const image = Buffer.from(data.split(",")[1], "base64");
  assert.deepEqual(image.subarray(0, 8), png.subarray(0, 8));
  return [image.readUInt32BE(16), image.readUInt32BE(20)];
}

test("project artwork favours packaged branding, renders safe PNGs and falls back to ordinary images", async t => {
  const { root, put } = await fixture(t);
  await put("app/home.png");
  await put("app/packaging/linux/dev.example.App.svg", logo);
  await put("plain/website/static/photos/landscape.PNG");
  await put("other/public/favicon.png", "broken");
  await put("other/assets/icons/256x256.png");
  await put("phone/app/src/main/res/drawable-nodpi/mark.png");
  await put("desktop/build/appicon.png");
  const paths = ["app", "plain", "other", "phone", "desktop"].map(name => join(root, name));
  const images = await projectArtwork([...paths, paths[0], "relative", "/"]);
  assert.equal(Object.keys(images).length, paths.length);
  const [width, height] = dimensions(images[paths[0]]);
  assert.equal(width, height * 2);
  assert.ok(width <= 96);
  for (const path of paths.slice(1)) assert.deepEqual(dimensions(images[path]), [width, width]);
});

test("project artwork stays in one checkout and skips links, generated trees, personal homes and bad input", async t => {
  const { root, put } = await fixture(t);
  const path = join(root, "app");
  const other = await put("outside/valid.png");
  await put("app/sub/.git", "gitdir: ../external");
  for (const folder of ["sub", ".hidden", "node_modules", "dist", "out", "build", "secrets"]) await put("app/" + folder + "/icon.png");
  await symlink(other, join(path, "icon.png"));
  await symlink(dirname(other), join(path, "assets"));
  await put("app/broken.png", "not an image");
  await put("app/not-a-logo.svg", '<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///private.png"/></svg>');
  await put("app/oversized.png", Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]));
  assert.deepEqual(await projectArtwork([path, "/", "relative", ""]), {});
  await put("app/icon-real.png");
  const home = process.env.HOME;
  try {
    process.env.HOME = path;
    assert.deepEqual(await projectArtwork([path]), {});
  } finally {
    if (home === undefined) delete process.env.HOME; else process.env.HOME = home;
  }
});
