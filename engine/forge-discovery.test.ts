import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { discoverRepositories } from "./src/forge-discovery";
import { sourceControl } from "./src/source-control";

async function fixture(t: TestContext) {
  const path = await mkdtemp(join(tmpdir(), "ryoni-discovery-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

async function checkout(path: string, origin: string) {
  await mkdir(path, { recursive: true });
  const git = (...args: string[]) => execFileSync("git", ["-C", path, "-c", "core.hooksPath=/dev/null", ...args]);
  git("init", "--quiet", "--template=", "-b", "unstable-dev");
  git("remote", "add", "origin", origin);
  return git;
}

test("a GitHub home repo includes ignored child checkouts, with folder selection scoped to descendants", async t => {
  const root = await fixture(t);
  const backend = join(root, "backend");
  await checkout(root, "https://github.com/example/home.git");
  await writeFile(join(root, ".gitignore"), "backend/\nfrontend/\n");
  await checkout(join(backend, "api"), "git@github.com:example/api.git");
  await checkout(join(backend, "api", "shared"), "ssh://git@github.com/example/shared.git");
  await checkout(join(backend, "data plane", "service"), "https://fixture:private-value@github.com/example/service.git");
  await checkout(join(root, "frontend"), "https://github.com/example/frontend");
  await mkdir(join(backend, "broken checkout", ".git"), { recursive: true });
  const { forgeDiscovery: all, forgeError } = await sourceControl({ op: "forge-discover", cwd: root });
  assert.ok(all, forgeError);
  assert.equal(all.root, root);
  assert.equal(all.incomplete, false);
  assert.deepEqual(all.repositories.map(item => item.repository.name), ["home", "api", "shared", "service", "frontend"]);
  assert.doesNotMatch(JSON.stringify(all), /private-value/);
  const group = await discoverRepositories(backend);
  assert.deepEqual(group.repositories.map(item => item.repository.name), ["api", "shared", "service"]);
  const subfolder = join(backend, "api", "src");
  await mkdir(subfolder);
  const single = await discoverRepositories(subfolder);
  assert.deepEqual(single.repositories.map(item => [item.cwd, item.repository.name]), [[subfolder, "api"]]);
});

test("a plain directory can include multiple worktrees of the same remote without following symlinks or generated trees", async t => {
  const dir = await fixture(t), root = join(dir, "workspace");
  const git = await checkout(join(root, "first"), "https://github.com/example/app.git");
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "--no-gpg-sign", "-qm", "Start");
  git("worktree", "add", "--quiet", "--detach", join(root, "second"));
  await checkout(join(root, "different"), "https://example.invalid/example/unrelated.git");
  const outside = join(dir, "outside");
  await checkout(outside, "https://github.com/example/outside.git");
  await symlink(outside, join(root, "alias"));
  await symlink(root, join(root, "loop"));
  await mkdir(join(root, "foreign"));
  await symlink(join(outside, ".git"), join(root, "foreign", ".git"));
  for (const path of ["node_modules", ".ssh", "target", "secrets"]) {
    await mkdir(join(root, path));
    await writeFile(join(root, path, ".git"), "gitdir: " + join(outside, ".git") + "\n");
  }
  const result = await discoverRepositories(root);
  assert.deepEqual(result.repositories.map(repo => [repo.cwd, repo.repository.name]), [
    [join(root, "first"), "app"], [join(root, "second"), "app"],
  ]);
  assert.equal(result.incomplete, false);
});

test("discovery does not recursively inspect the home directory or filesystem root", async t => {
  const home = await fixture(t), previous = process.env.HOME;
  t.after(() => { if (previous) process.env.HOME = previous; else delete process.env.HOME; });
  process.env.HOME = home;
  await checkout(join(home, "personal"), "https://github.com/example/personal.git");
  for (const root of [home, "/"]) {
    const result = await discoverRepositories(root);
    assert.equal(result.incomplete, true);
    assert.deepEqual(result.repositories, []);
  }
  await assert.rejects(discoverRepositories("relative"));
});
