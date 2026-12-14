import { constants, realpathSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { ProjectTool } from "../../desktop/src/agent-vault-api";
import { OmpError } from "./harness/omp/client";

const variableName = /^[A-Z][A-Z0-9_]{0,79}_(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)$/;
const allowedName = (name: string) => variableName.test(name) && !/^(?:VARLOCK|NODE|LD|BASH|DYLD|XDG|RYONI)_/.test(name);
const visible = (value: string) => typeof value === "string" && !!value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value);

function folder(path: string) {
  try {
    if (visible(path) && path.length < 2048 && isAbsolute(path) && statSync(path).isDirectory()) return realpathSync(path);
  } catch { /* The directory may have moved. */ }
  throw new OmpError("Choose an existing project folder on the machine running Ryoni.");
}

export function matchesProject(cwd: string | undefined, directory: string) {
  try { return !!cwd && folder(cwd) === directory; } catch { return false; }
}

// This is a name picker. A repository may define plugins and resolvers, so the
// owner's approval never depends on executing or evaluating its schema.
export async function projectVariables(directory: string) {
  const path = join(folder(directory), ".env.schema");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
    if (error.code !== "ENOENT") throw new OmpError("Could not read this schema. Enter the variable name manually.");
  });
  if (!file) return [];
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 256 * 1024) throw new OmpError("Choose a regular .env.schema file up to 256 KB.");
    const bytes = Buffer.alloc(256 * 1024);
    const { bytesRead } = await file.read(bytes);
    const names = Array.from(bytes.toString("utf8", 0, bytesRead).matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z][A-Z0-9_]*)[ \t]*=/gm), m => m[1]);
    return [...new Set(names.filter(allowedName))].slice(0, 100);
  } finally { await file.close(); }
}

// Quotes only group arguments. No shell, expansions, redirection or pipelines.
export function commandArguments(command: string) {
  const parts: string[] = [];
  if (visible(command) && command.length <= 1024) {
    const tokens = /(?:[^\s"']+|"[^"]*"|'[^']*')+/g;
    let end = 0;
    for (const match of command.matchAll(tokens)) {
      if (command.slice(end, match.index).trim()) throw new OmpError("Close the quotes in the command.");
      parts.push(match[0].replace(/"([^"]*)"|'([^']*)'/g, (_, a, b) => a ?? b));
      end = match.index! + match[0].length;
    }
    if (command.slice(end).trim()) throw new OmpError("Close the quotes in the command.");
  }
  if (!parts[0] || /^[=-]/.test(parts[0]) || parts[0].includes("=") || parts.length > 65) {
    throw new OmpError("Enter an executable followed by up to 64 arguments. Put credentials in the key field only.");
  }
  return parts;
}

export function projectPolicy(input: ProjectTool | undefined, endpoint: string) {
  if (!input || typeof input.variable !== "string" || !allowedName(input.variable)) {
    throw new OmpError("Use an uppercase name ending in _KEY, _TOKEN, _SECRET, _PASSWORD or _CREDENTIAL.");
  }
  const url = new URL(endpoint);
  // Limit the generated decorator to literal DNS names and paths. Patterns and
  // expressions would let one reviewed destination cover additional routes.
  if (url.port || !/^(?:[a-z\d][a-z\d-]*\.)+[a-z]{2,63}$/.test(url.hostname) ||
      /\.(?:local|localhost|internal)$/.test(url.hostname) || !/^\/[A-Za-z0-9_./~-]*$/.test(url.pathname)) {
    throw new OmpError("Use a public HTTPS domain and a fixed path without wildcards, encoded characters or a custom port.");
  }
  if (input.mcpTool !== undefined && (typeof input.mcpTool !== "string" || !/^[\w.-]{1,128}$/.test(input.mcpTool))) {
    throw new OmpError("Enter the exact name of one MCP tool.");
  }
  commandArguments(input.command);
  return { directory: folder(input.directory), command: input.command.trim(), variable: input.variable, mcpTool: input.mcpTool };
}

export function projectSchema(project: ProjectTool, endpoint: string, method: "GET" | "POST", auth: "bearer" | "x-api-key", placeholder: string) {
  const url = new URL(endpoint);
  const header = auth === "bearer" ? "authorization" : "x-api-key";
  return [
    '# @proxyConfig={egress="strict"}',
    "# ---",
    "# @sensitive",
    '# @proxy(domain="' + url.hostname + '", path="' + url.pathname + '", method=' + method + ', substituteIn=["header:' + header + '"])',
    "# @placeholder=" + placeholder,
    project.variable + "=",
    "",
  ].join("\n");
}
