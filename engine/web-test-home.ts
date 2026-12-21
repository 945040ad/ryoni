import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { after } from "node:test";
import { testHomeProblem } from "./src/test-home";

let home: string | undefined;

export function webTestHome(existing?: string) {
  if (home) return home;
  // A bundle that started against the owner's home resolved its engine folders before this call, so
  // the fixtures have already written real chats and pictures there. Refuse to run it at all.
  const problem = testHomeProblem();
  if (problem) throw new Error(problem);
  const root = home = existing ?? fs.mkdtempSync(join(tmpdir(), "ryoni-web-"));
  process.env.RYONI_ENGINE_HOME = root;
  process.env.TMPDIR = root;

  // The web fixtures use injected responses. Only the harness's loopback model servers and local
  // sockets may connect; an accidentally discovered Obscura would run outside this Node guard.
  const connect = Socket.prototype.connect, access = fs.accessSync;
  Socket.prototype.connect = function (...args: unknown[]) {
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const opts = first && typeof first === "object" ? first :
      typeof first === "string" && !/^\d+$/u.test(first) ? { path: first } : { port: first, host: second };
    if (!opts.path && (![undefined, "localhost", "127.0.0.1", "::1"].includes(opts.host) || Number(opts.port) === 7741)) {
      throw new Error("Test outbound network is disabled.");
    }
    return Reflect.apply(connect, this, args);
  };
  fs.accessSync = (file, mode) => {
    if (typeof file === "string" && basename(file) === "obscura" && !resolve(file).startsWith(root + sep)) {
      throw new Error("Only a fixture Obscura is available in tests.");
    }
    access(file, mode);
  };
  syncBuiltinESMExports();
  after(() => {
    Socket.prototype.connect = connect;
    fs.accessSync = access;
    syncBuiltinESMExports();
    if (!existing) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  return root;
}
