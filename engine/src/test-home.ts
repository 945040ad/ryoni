import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";

/**
 * Engine folders are created when `paths.ts` loads, so a test bundle that starts without its own
 * home writes chats and pictures straight into the owner's running Ryoni state. A test says so.
 */
export const ownerEngineHome = (env: NodeJS.ProcessEnv = process.env) =>
  join(env.XDG_STATE_HOME || join(env.HOME || homedir(), ".local/state"), "ryoku", "ryoni-engine");

/** node --test marks its children; the engine suites also run as a bundle named `<something>.test.*`. */
export function runUnderTest(env: NodeJS.ProcessEnv = process.env, entry = process.argv[1] ?? "") {
  return !!env.NODE_TEST_CONTEXT || /\.test\.[cm]?[jt]s$/u.test(entry);
}

/** The reason this process must not use `home`, or undefined when the folder is safe to use. */
export function testHomeProblem(env: NodeJS.ProcessEnv = process.env, entry = process.argv[1] ?? "",
  home = env.RYONI_ENGINE_HOME || ownerEngineHome(env)) {
  if (!runUnderTest(env, entry)) return undefined;
  const target = resolve(home);
  const roots = [ownerEngineHome(env), ownerEngineHome({ ...env, XDG_STATE_HOME: undefined })];
  const real = roots.map(root => resolve(root)).find(root => target === root || target.startsWith(root + sep));
  if (!real) return undefined;
  return `Tests must not run against the owner's Ryoni state folder (${real}). `
    + "Set RYONI_ENGINE_HOME and XDG_STATE_HOME to a temporary folder.";
}
