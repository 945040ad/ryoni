import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { callback, refreshGoogle, type ConnectorSignIn, type GoogleCredentials } from "./connector-browser-auth";
import { OmpError } from "./harness/omp/client";

export interface ConnectorCredentials {
  header?: { name: "authorization" | "x-api-key"; value: string };
  oauth?: { registered?: OAuthClientInformationMixed; tokens?: OAuthTokens; redirect?: string };
  google?: GoogleCredentials;
}

export function connectorUrl(value: string) {
  const url = new URL(value);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) || url.username || url.password || url.hash) {
    throw new OmpError("Enter an HTTPS server URL or an HTTP loopback address without credentials.");
  }
  return url;
}

export async function useConnectorMcp<T>(url: URL, credentials: ConnectorCredentials, signal: AbortSignal,
  work: (client: Client) => Promise<T>, signIn?: ConnectorSignIn, suppliedClient?: OAuthClientInformationMixed) {
  const freshClient = () => new Client({ name: "Ryoni", version: "0.1.0" });
  const login = signIn && !credentials.header && !credentials.google ? await callback(signal, signIn.name, signIn.app) : undefined;
  if (credentials.google) credentials.google = await refreshGoogle(credentials.google, signal);
  const auth = credentials.oauth ??= {};
  if (login) auth.redirect = login.redirect;
  let verifier = "";
  let asked = false;
  const authProvider: OAuthClientProvider | undefined = credentials.header || credentials.google ? undefined : {
    redirectUrl: auth.redirect,
    clientMetadata: { client_name: "Ryoni", redirect_uris: auth.redirect ? [auth.redirect] : [], grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"], token_endpoint_auth_method: "none" },
    state: () => login?.state ?? "",
    clientInformation: () => auth.registered ?? suppliedClient,
    saveClientInformation: value => { auth.registered = value; },
    tokens: () => auth.tokens,
    saveTokens: value => { auth.tokens = value; },
    saveCodeVerifier: value => { verifier = value; },
    codeVerifier: () => verifier,
    redirectToAuthorization: target => {
      if (!login || !signIn || target.protocol !== "https:" || target.username || target.password) throw new OmpError("Reconnect this app to continue.");
      asked = true;
      signIn.open(target);
    },
  };
  const header = credentials.google ? { name: "authorization", value: `Bearer ${credentials.google.tokens.access_token}` } : credentials.header;
  const freshTransport = () => new StreamableHTTPClientTransport(url, {
    authProvider,
    requestInit: header ? { headers: { [header.name]: header.value } } : undefined,
    fetch: (input, init) => fetch(input, { ...init, redirect: "error", credentials: "omit",
      signal: AbortSignal.any([signal, AbortSignal.timeout(40_000), ...(init?.signal ? [init.signal] : [])]) }),
  });
  let client = freshClient();
  let transport = freshTransport();
  try {
    const options = { timeout: 9000, signal };
    try { await client.connect(transport, options); }
    catch (error) {
      if (!asked || !login || !(error instanceof UnauthorizedError)) throw error;
      const code = await login.code;
      signIn?.received();
      await transport.finishAuth(code);
      await client.close().catch(() => undefined);
      client = freshClient();
      transport = freshTransport();
      await client.connect(transport, options);
    }
    return await work(client);
  } finally {
    login?.close();
    if (!signal.aborted) await transport.terminateSession().catch(() => undefined);
    await client.close().catch(() => undefined);
  }
}
