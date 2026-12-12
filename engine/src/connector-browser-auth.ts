import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { sendConnectorSignInPage } from "./connector-sign-in-page";

export interface ConnectorSignIn {
  name: string;
  app?: string;
  open: (url: URL) => void;
  received: () => void;
}

export async function callback(signal: AbortSignal, name?: string, app?: string) {
  const state = randomBytes(24).toString("base64url");
  let receive!: (value: string) => void;
  let reject!: (error: Error) => void;
  const code = new Promise<string>((resolve, fail) => { receive = resolve; reject = fail; });
  void code.catch(() => undefined);
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method !== "GET" || url.pathname !== "/oauth/callback") { response.writeHead(404).end(); return; }
    if (url.searchParams.get("state") !== state) { sendConnectorSignInPage(response, "invalid"); return; }
    const value = url.searchParams.get("code");
    sendConnectorSignInPage(response, value ? "received" : "canceled", name, app);
    if (value) receive(value);
    else reject(new Error("Sign-in was declined."));
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const close = () => { server.close(); server.closeAllConnections(); signal.removeEventListener("abort", abort); };
  const abort = () => { reject(new Error("Sign-in expired or was canceled.")); close(); };
  const address = server.address();
  if (!address || typeof address === "string") { close(); throw new Error("Could not open a sign-in callback."); }
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  return { redirect: `http://127.0.0.1:${address.port}/oauth/callback`, state, code, close };
}

export type GoogleCredentials = { clientId: string; secret: string; tokens: OAuthTokens; expiresAt: number };

async function googleTokenFields(clientId: string, secret: string, fields: Record<string, string>, signal: AbortSignal) {
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]), body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...fields }) });
  const tokens = await response.json() as OAuthTokens;
  if (!response.ok || !tokens.access_token) throw new Error("Google could not authorize this app. Check the desktop OAuth client and enabled APIs.");
  return tokens;
}

export async function connectGoogle(clientId: string, secret: string, scopes: readonly string[], signIn: ConnectorSignIn, signal: AbortSignal) {
  const login = await callback(signal, signIn.name, signIn.app);
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id: clientId, response_type: "code", redirect_uri: login.redirect, state: login.state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", prompt: "consent",
    access_type: "offline", scope: scopes.map(scope => `https://www.googleapis.com/auth/${scope}`).join(" ") }).toString();
  try {
    signIn.open(url);
    const code = await login.code;
    signIn.received();
    const tokens = await googleTokenFields(clientId, secret, { code, code_verifier: verifier, redirect_uri: login.redirect, grant_type: "authorization_code" }, signal);
    return { clientId, secret, tokens, expiresAt: expiresAt(tokens) };
  } finally { login.close(); }
}

const expiresAt = (tokens: OAuthTokens) => Date.now() + (tokens.expires_in ?? 3500) * 1000;

export async function refreshGoogle(credential: GoogleCredentials, signal: AbortSignal) {
  if (credential.expiresAt > Date.now() + 30_000) return credential;
  const token = credential.tokens.refresh_token;
  if (!token) throw new Error("Google sign-in expired. Reconnect this app.");
  const tokens = await googleTokenFields(credential.clientId, credential.secret, { grant_type: "refresh_token", refresh_token: token }, signal);
  return { ...credential, tokens: { ...tokens, refresh_token: tokens.refresh_token ?? token }, expiresAt: expiresAt(tokens) };
}
