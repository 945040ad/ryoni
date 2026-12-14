import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { ReadBuffer, serializeMessage } from "@modelcontextprotocol/sdk/shared/stdio.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { SecretSource } from "./agent-vault-transport";
import { OmpError } from "./harness/omp/client";
import { commandArguments, projectPolicy, projectSchema } from "./project-policy";

const failure = () => new OmpError("Could not run this project tool. Check its command, proxy support and allowed route in Agent Vault.");

// Varlock's own stream filter leaves a short prefix on masked strings. Strip
// the whole marker before forwarding any text to a conversation.
function cleanOutput(text: string, mark: string) {
  return text.replaceAll(mark, "[hidden]").replace(/(?:[^\s"'\\]{2})?▒{3,}/gu, "[hidden]");
}

async function varlockPath() {
  const engine = dirname(process.argv[1]);
  const dir = join(engine, engine.endsWith("/node_modules/.cache") ? "../varlock" : "varlock");
  const manifest = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  if (manifest.name !== "varlock" || manifest.version !== "1.26.0") throw new OmpError("Reinstall Ryoni to restore the supported Varlock runtime.");
  return join(dir, "bin/cli.js");
}

// Fail closed if the proxy ever starts a child without substituting the
// placeholder. Drop Varlock's control metadata before entering the project.
const enterProject = [
  'const [key, mark, directory, ...args] = process.argv.slice(1);',
  'const env = process.env;',
  'if (env[key] !== mark || !env.HTTPS_PROXY || !env.NODE_EXTRA_CA_CERTS) process.exit(125);',
  'for (const k of Object.keys(env)) if (k.startsWith("__VARLOCK")) delete env[k];',
  'process.chdir(directory);',
  'if (process.execve) process.execve("/usr/bin/env", ["env", "--", ...args], env);',
  'const child = require("node:child_process").spawn(args[0], args.slice(1), {stdio:"inherit", env});',
  'child.on("error", () => process.exit(126)).on("exit", code => process.exit(code ?? 1));',
].join("\n");

function mcpTransport(child: ChildProcessWithoutNullStreams) {
  const buffer = new ReadBuffer({ maxBufferSize: 2_000_000 });
  const transport: Transport = {
    async start() {
      child.stdout.on("data", chunk => {
        try {
          buffer.append(chunk);
          for (let message = buffer.readMessage(); message; message = buffer.readMessage()) transport.onmessage?.(message);
        } catch { transport.onerror?.(failure()); child.kill(); }
      });
      child.once("close", () => transport.onclose?.());
    },
    async send(message) {
      if (!child.stdin.writable) throw failure();
      child.stdin.write(serializeMessage(message));
    },
    async close() { child.stdin.end(); },
  };
  return transport;
}

export async function runProjectTool(source: SecretSource, args: Record<string, unknown> | undefined, parent: AbortSignal, discover = false) {
  const policy = projectPolicy(source.project, source.endpoint!);
  if (policy.directory !== source.project?.directory) throw new OmpError("The project folder changed. Review the tool in Agent Vault.");
  const signal = AbortSignal.any([parent, AbortSignal.timeout(60_000)]);
  const directory = await mkdtemp(join(tmpdir(), "ryoni-tool-"));
  const mark = "ryoni-" + randomUUID();
  let child: ChildProcessWithoutNullStreams | undefined;
  let ended: Promise<number | null> | undefined;
  const stop = () => {
    if (!child?.pid || child.killed || child.exitCode !== null || child.signalCode !== null) return;
    // The proxy owns a separate process group for its command. Give it time
    // to forward termination and reap that group before removing its files.
    child.kill("SIGTERM");
    const fallback = setTimeout(() => child?.kill("SIGKILL"), 2500).unref();
    child.once("close", () => clearTimeout(fallback));
  };
  try {
    const cli = await varlockPath();
    const schema = projectSchema(policy, source.endpoint!, source.method!, source.auth!, mark);
    await writeFile(join(directory, ".env.schema"), schema, { flag: "wx", mode: 0o600 });
    signal.throwIfAborted();
    child = spawn(process.execPath, [cli, "proxy", "run", "--new", "--no-allow-reload", "--path", directory, "--",
      process.execPath, "-e", enterProject, "--", policy.variable, mark, policy.directory, ...commandArguments(policy.command)],
    { cwd: directory, detached: true, stdio: "pipe", env: {
      HOME: directory, TMPDIR: directory, PATH: dirname(process.execPath) + ":/usr/bin:/bin", LANG: "C.UTF-8",
      VARLOCK_TELEMETRY_DISABLED: "1", _VARLOCK_FORCE_KILL_TIMEOUT_MS: "400", NO_COLOR: "1", CI: "true", [policy.variable]: source.secret,
    } });
    signal.addEventListener("abort", stop, { once: true });
    child.stdin.on("error", () => {});
    child.stderr.resume();
    ended = new Promise<number | null>(resolve => {
      child!.once("error", () => resolve(null));
      child!.once("close", resolve);
    });
    if (policy.mcpTool) {
      const client = new Client({ name: "ryoni", version: "1" });
      try {
        await client.connect(mcpTransport(child), { signal });
        if (!args) {
          const names = new Set<string>();
          let cursor: string | undefined;
          for (let page = 0; page < 10; page++) {
            const listing = await client.listTools({ cursor }, { signal });
            for (const tool of listing.tools) {
              if (!discover && tool.name === policy.mcpTool) return { inputSchema: tool.inputSchema };
              if (/^[\w.-]{1,128}$/.test(tool.name) && names.size < 250) names.add(tool.name);
            }
            if (!listing.nextCursor || listing.nextCursor === cursor) break;
            cursor = listing.nextCursor;
          }
          if (discover) return [...names].sort();
          throw new OmpError("This server did not list that MCP tool. Check the exact tool name.");
        }
        const response = await client.callTool({ name: policy.mcpTool, arguments: args }, undefined, { signal });
        if (response.isError) throw new OmpError("The selected MCP tool reported an error. Check its arguments and permitted route.");
        return JSON.parse(JSON.stringify(response, (_key, value) => typeof value === "string" ? cleanOutput(value, mark) : value));
      } finally { await client.close().catch(() => {}); }
    }
    child.stdin.end();
    let output = "";
    child.stdout.setEncoding("utf8").on("data", chunk => {
      if (output.length < 1_000_000) output += chunk;
      if (output.length > 1_000_000) stop();
    });
    if (await ended !== 0 || output.length > 1_000_000) throw failure();
    signal.throwIfAborted();
    const text = cleanOutput(output.trim(), mark);
    try { return { output: JSON.parse(text) }; } catch { return { output: text }; }
  } catch (error) {
    if (signal.aborted) throw new OmpError(parent.aborted ? "Project access was cancelled." : "Project tool timed out after one minute.");
    if (error instanceof OmpError) throw error;
    throw failure();
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
    await ended;
    await rm(directory, { force: true, recursive: true });
  }
}
