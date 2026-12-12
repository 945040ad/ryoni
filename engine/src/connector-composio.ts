import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { OmpError } from "./omp";

async function api<T>(key: string, path: string, signal: AbortSignal, body?: Record<string, unknown>) {
  const response = await fetch(`https://backend.composio.dev/api/v3.1/${path}`, { method: body ? "POST" : "GET",
    redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    headers: { "x-api-key": key, ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
  if (!response.ok) throw new OmpError(response.status === 401 || response.status === 403
    ? "Composio rejected this key. Check its project and permissions." : "Composio could not connect this toolkit. Check which auth configurations your project offers.");
  return response.json() as Promise<T>;
}

export async function searchComposio(key: string, query: string) {
  if (!key || key.length > 8000 || /[\r\n]/.test(key)) throw new OmpError("Enter your Composio project API key.");
  const params = new URLSearchParams({ limit: "25", search: query.slice(0, 100), sort_by: "usage" });
  const page = await api<{ items?: { slug: string; name: string }[] }>(key, `toolkits?${params}`, AbortSignal.timeout(8000));
  return (page.items ?? []).filter(item => /^[a-z][a-z0-9_-]{0,72}$/.test(item.slug) && typeof item.name === "string")
    .slice(0, 25).map(item => ({ slug: item.slug, name: item.name.slice(0, 80) }));
}

export async function connectComposio(key: string, toolkit: string, owner: string, browser: (url: URL) => void, signal: AbortSignal) {
  const userId = `ryoni_${createHash("sha256").update(owner).digest("hex").slice(0, 28)}`;
  const session = await api<{ session_id?: string; mcp?: { url?: string } }>(key, "tool_router/session", signal, {
    user_id: userId, toolkits: [toolkit], manage_connections: { enable: false }, workbench: { enable: false },
  });
  const host = new URL(session.mcp?.url ?? "");
  if (!session.session_id || !["backend.composio.dev", "app.composio.dev", "connect.composio.dev"].includes(host.hostname) ||
    host.protocol !== "https:" || host.username || host.password) throw new OmpError("Composio did not return a usable MCP session.");
  const link = await api<{ redirect_url?: string; connected_account_id?: string }>(key,
    `tool_router/session/${encodeURIComponent(session.session_id)}/link`, signal, { toolkit });
  if (!link.redirect_url || !link.connected_account_id) throw new OmpError("Composio did not return an account sign-in link.");
  browser(new URL(link.redirect_url));
  const accountPath = `connected_accounts/${encodeURIComponent(link.connected_account_id)}`;
  while (!signal.aborted) {
    await wait(1600, undefined, { signal });
    const account = await api<{ status?: string }>(key, accountPath, signal);
    if (account.status === "ACTIVE") return host;
    if (account.status === "FAILED" || account.status === "EXPIRED") throw new OmpError("Composio sign-in did not finish. Try connecting again.");
  }
  throw new OmpError("Composio sign-in expired.");
}
