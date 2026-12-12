// OpenRouter PKCE exchange adapted from T3 Code, MIT. See licenses/t3code-MIT.txt.
import { createHash, randomBytes } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { shell } from "electron";
import { responseJson } from "./cloud-voice.mjs";
import { setCloudVoiceCredential, type CloudVoiceCredential } from "./voice-credentials.mjs";

function donePage(response: ServerResponse, success: boolean) {
  const title = success ? "OpenRouter is connected" : "OpenRouter sign-in failed";
  const description = success ? "Your speech key is ready in Ryoni. You can close this tab." : "Return to Voice settings and try again.";
  response.writeHead(success ? 200 : 400, {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  });
  response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:light dark}body{font:16px system-ui;margin:12vh auto;padding:0 24px;max-width:29rem}h1{font-size:25px;letter-spacing:-.02em}p{line-height:1.5}</style>
<main><h1>${title}</h1><p>${description}</p></main></html>`);
}

export async function signInToOpenRouter(persist: boolean, signal: AbortSignal) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const path = `/voice/openrouter/${state}`;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(600_000)]);
  const server = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => { server.removeListener("error", reject); resolve(); });
    });
    deadline.throwIfAborted();
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not open the OpenRouter sign-in callback.");
    const authority = `127.0.0.1:${address.port}`;
    const authorization = new URL("https://openrouter.ai/auth");
    authorization.search = new URLSearchParams({
      callback_url: `http://${authority}${path}?state=${state}`, state, code_challenge: challenge,
      code_challenge_method: "S256", key_label: "Ryoni Voice",
    }).toString();
    return await new Promise<CloudVoiceCredential>((resolve, reject) => {
      let consumed = false;
      const abort = () => reject(new Error("OpenRouter sign-in expired or was cancelled."));
      deadline.addEventListener("abort", abort, { once: true });
      server.once("close", () => deadline.removeEventListener("abort", abort));
      server.on("request", async (request, response) => {
        let url: URL | undefined;
        try { url = new URL(request.url ?? "", `http://${authority}`); } catch { /* Invalid callback. */ }
        const code = url?.searchParams.get("code");
        if (consumed || request.method !== "GET" || request.headers.host !== authority || url?.origin !== `http://${authority}` ||
          url.pathname !== path || url.searchParams.get("state") !== state || !code || !/^[\x21-\x7e]{1,4096}$/.test(code)) {
          response.writeHead(404).end();
          return;
        }
        consumed = true;
        try {
          const exchanged = await fetch("https://openrouter.ai/api/v1/auth/keys", {
            method: "POST", redirect: "error", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
            signal: AbortSignal.any([deadline, AbortSignal.timeout(20_000)]),
          });
          if (!exchanged.ok) {
            await exchanged.body?.cancel().catch(() => undefined);
            throw new Error("OpenRouter could not complete authorization.");
          }
          const data = await responseJson(exchanged, 16 * 1024) as { key?: unknown } | undefined;
          deadline.throwIfAborted();
          if (typeof data?.key !== "string") throw new Error("OpenRouter did not issue a speech API key.");
          const credential = await setCloudVoiceCredential("openrouter", data.key, persist);
          donePage(response, true);
          resolve(credential);
        } catch {
          donePage(response, false);
          reject(new Error("OpenRouter sign-in failed. Try again in Voice settings."));
        }
      });
      void shell.openExternal(authorization.toString()).catch(() => reject(new Error("Could not open OpenRouter in the browser.")));
    });
  } finally { server.close(); }
}
