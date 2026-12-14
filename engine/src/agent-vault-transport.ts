import { randomUUID, X509Certificate } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { ProxyAgent } from "undici";
import type { VaultInput, VaultSource } from "../../desktop/src/agent-vault-api";
import { OmpError } from "./harness/omp/client";
import { projectPolicy } from "./project-policy";

export type SecretSource = VaultSource & { secret: string; ca?: string; userId: string; inputSchema?: Record<string, unknown> };

export function expiry(value?: number) {
  if (value === undefined) return;
  if (!Number.isSafeInteger(value) || value <= Date.now() || value > 8.64e15) {
    throw new OmpError("Choose a future expiry for this Infisical session.");
  }
  return value;
}

export function sessionSignal(source: SecretSource, signal: AbortSignal) {
  if (!source.sessionExpiresAt) return signal;
  const remaining = source.sessionExpiresAt - Date.now();
  if (remaining <= 0) throw new OmpError("Session expired. Renew it in Agent Vault.");
  return remaining > 2_147_483_647 ? signal : AbortSignal.any([signal, AbortSignal.timeout(remaining)]);
}

export function checkedSecret(value: string) {
  if (typeof value !== "string" || !/^[!-~]{1,8000}$/.test(value)) throw new OmpError("Enter a token without spaces or line breaks.");
  return value;
}

function address(raw: string | undefined, proxy = false) {
  try {
    if (!raw || raw.length > 2048 || /[?#\\\s]/.test(raw)) throw new Error();
    const url = new URL(raw);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || proxy && url.pathname !== "/" ||
      url.protocol !== "https:" && !(proxy && loopback && url.protocol === "http:")) throw new Error();
    return url.href;
  } catch {
    throw new OmpError(proxy ? "Use an HTTPS proxy address or an HTTP proxy on localhost." :
      "Enter a fixed HTTPS URL without a query, credentials or fragment.");
  }
}

export function newSource(input: VaultInput): SecretSource {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 72 || /[\p{Cc}\p{Cf}]/u.test(name)) throw new OmpError("Give this credential a short, recognizable name.");
  const { kind, storage, method, auth } = input;
  if ((kind !== "api" && kind !== "composio" && kind !== "project") || (storage !== "local" && storage !== "infisical")) throw new OmpError("Choose a credential type.");
  const source: SecretSource = { id: randomUUID(), userId: "ryoni_" + randomUUID(), name, kind, storage, secret: checkedSecret(input.secret) };
  if (kind === "api" || kind === "project") {
    if ((method !== "GET" && method !== "POST") || (auth !== "bearer" && auth !== "x-api-key")) throw new OmpError("Choose a method and authentication header.");
    source.endpoint = address(input.endpoint);
    source.method = method;
    source.auth = auth;
    if (kind === "project") {
      if (storage !== "local") throw new OmpError("Project tools use a local key.");
      source.project = projectPolicy(input.project, source.endpoint);
      if (source.project.command.includes(source.secret)) throw new OmpError("Remove the key from the command. Ryoni supplies it through the proxy.");
    }
  }
  if (storage === "infisical") {
    source.proxy = address(input.proxy, true);
    source.sessionExpiresAt = expiry(input.sessionExpiresAt);
    try {
      if (typeof input.ca !== "string" || input.ca.length > 16384) throw new Error();
      const certificate = new X509Certificate(input.ca);
      if (!certificate.ca) throw new Error();
      source.ca = certificate.toString();
    } catch { throw new OmpError("Paste the PEM certificate of your Agent Vault proxy CA."); }
  }
  return source;
}

function proxyToken(source: SecretSource) {
  return "Basic " + Buffer.from("x-agent-vault:" + source.secret).toString("base64");
}

function proxyAgent(source: SecretSource) {
  if (!source.ca || !source.proxy) throw new Error();
  return new ProxyAgent({ uri: source.proxy, requestTls: { ca: source.ca, rejectUnauthorized: true }, token: proxyToken(source) });
}

// Follow Infisical's discovery handshake. The outer CONNECT claim is trusted
// only after a matching, CA-verified reply from its session endpoint.
export async function checkSession(source: SecretSource, parent: AbortSignal) {
  const signal = sessionSignal(source, parent);
  const proxy = new URL(source.proxy!);
  const dispatcher = proxyAgent(source);
  try {
    const advertised = await new Promise<string>((resolve, reject) => {
      const send = proxy.protocol === "https:" ? httpsRequest : httpRequest;
      const req = send(proxy, { method: "CONNECT", path: "app.infisical.com:443", signal, agent: false,
        headers: { host: "app.infisical.com:443", "proxy-authorization": proxyToken(source) } });
      req.once("error", reject);
      req.once("connect", (reply, socket) => {
        socket.destroy();
        const url = reply.headers["x-agent-vault-api-url"];
        if (reply.statusCode === 200 && typeof url === "string") resolve(url.replace(/\/$/, ""));
        else reject(new Error());
      });
      req.end();
    });
    const api = new URL(advertised);
    if (!["http:", "https:"].includes(api.protocol) || api.username || api.password || api.search || api.hash || !api.pathname.endsWith("/api")) throw new Error();
    const port = api.port || (api.protocol === "http:" ? "80" : "443");
    const endpoint = "https://" + api.hostname + ":" + port + api.pathname + "/v1/agent-vault/session/services";
    const options = { dispatcher, method: "HEAD", redirect: "error" as const, signal };
    const response = await fetch(endpoint, options);
    if (!response.ok || response.headers.get("x-agent-vault-decision") !== "discovery" ||
        response.headers.get("x-agent-vault-api-url")?.replace(/\/$/, "") !== advertised) throw new Error();
  } catch {
    throw new OmpError("Could not verify the session. Check the proxy address, CA, token and support for session discovery.");
  } finally { await dispatcher.destroy().catch(() => undefined); }
}

// Only the owner chooses an API endpoint. Composio routes stay on the provider's
// origin even when a route argument or a provider response looks like a URL.
export async function vaultRequest<T>(source: SecretSource, path: string, signal: AbortSignal,
  method: "GET" | "POST" | "DELETE" = "GET", body?: Record<string, unknown>) {
  signal = sessionSignal(source, signal);
  signal.throwIfAborted();
  const composio = source.kind === "composio";
  const target = composio ? new URL("https://backend.composio.dev/api/v3.1/" + path) : new URL(source.endpoint!);
  if (!composio && (path || method !== source.method)) throw new OmpError("This API operation is unavailable.");
  const proxied = source.storage === "infisical";
  const token = proxied ? "agent-vault" : source.secret;
  const auth: Record<string, string> = composio || source.auth === "x-api-key" ? { "x-api-key": token } : { authorization: "Bearer " + token };
  let dispatcher: ProxyAgent | undefined;
  try {
    if (proxied) dispatcher = proxyAgent(source);
    const options = { dispatcher, method, redirect: "error" as const, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      headers: { ...auth, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body && JSON.stringify(body) };
    const response = await fetch(target, options);
    if (!response.ok) {
      await response.body?.cancel();
      if ([401, 403, 407].includes(response.status)) throw new OmpError("Access was refused. Check the saved credential, account and permissions.");
      throw new OmpError("The service could not complete this request (HTTP " + response.status + ").");
    }
    if (!response.body || method === "DELETE") { await response.body?.cancel(); return {} as T; }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 6_000_000) { await reader.cancel(); throw new OmpError("The service response is too large."); }
      chunks.push(value);
    }
    return (size ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}) as T;
  } catch (error) {
    if (error instanceof OmpError) throw error;
    throw new OmpError(proxied ? "Check the Infisical proxy, CA certificate, session and access bundle." :
      "The service did not return a usable response. Check the connection before retrying.");
  } finally { await dispatcher?.destroy().catch(() => undefined); }
}

function secretForms(source: SecretSource) {
  return [JSON.stringify(source.secret).slice(1, -1), encodeURIComponent(source.secret),
    Buffer.from(source.secret).toString("base64"), Buffer.from("x-agent-vault:" + source.secret).toString("base64")];
}

export function checkedMetadata<T>(value: T, source: SecretSource) {
  const text = JSON.stringify(value);
  if (secretForms(source).some(secret => text.includes(secret))) {
    throw new OmpError("The service returned credential material instead of an app catalog.");
  }
  return value;
}

export function safeOutput(value: unknown, source: SecretSource) {
  const hidden = /^(?:authorization|cookie|set-cookie|proxy-authorization|password|(?:access|refresh|id|session|link)[_-]?token|token|secret|client[_-]?secret|(?:x-)?api[_-]?key)$/i;
  const text = JSON.stringify(value, (key, field) => hidden.test(key) ? "[hidden]" : field) ?? "null";
  return secretForms(source).reduce((result, secret) => result.replaceAll(secret, "[hidden]"), text);
}

export function boundedResult(text: string) {
  if (text.length <= 28_000) return text;
  let length = 26_000;
  for (;;) {
    const summary = JSON.stringify({ truncated: true, preview: text.slice(0, length) });
    if (summary.length <= 28_000) return summary;
    length = Math.floor(length * 0.8);
  }
}
