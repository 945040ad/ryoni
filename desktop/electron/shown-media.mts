import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { request, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { app, dialog, ipcMain, protocol, type BrowserWindow } from "electron";
import { shownScheme, shownType, shownUrl } from "./shown-media-api.mjs";
import { missingPage, shownPage } from "./shown-page.mjs";

protocol.registerSchemesAsPrivileged([{ scheme: shownScheme, privileges: { standard: true, secure: true, stream: true } }]);
// A content policy cannot stop WebRTC, preconnect or DNS lookups, so the window reaches only the image hosts in index.html and
// Chromium's spelling dictionaries. Everything else Ryoni downloads goes through Node.
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND, EXCLUDE avatars.githubusercontent.com, EXCLUDE logos.composio.dev, EXCLUDE *.gvt1.com");

// What an agent shows may hold private data and code nobody reviewed. It can draw and run, and nothing else.
const pagePolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; "
  + "connect-src 'none'; worker-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; sandbox allow-scripts";

function read(socketPath: string | undefined, id: string, range?: string | null) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    if (!socketPath) { reject(new Error("Ryoni is unavailable.")); return; }
    request({ socketPath, path: `/shown/${id}`, headers: range ? { range } : {} }, resolve).on("error", reject).end();
  });
}

/** Serves shown files to the window under their own scheme, and saves copies of them. */
export function registerShownMedia(rendererUrl: string, socket: () => Promise<string | undefined>, window: () => BrowserWindow | null) {
  protocol.handle(shownScheme, async call => {
    const id = new URL(call.url).pathname.slice(1), type = shownType(id);
    const page = type?.kind === "html";
    const headers = new Headers({ "x-content-type-options": "nosniff", "cache-control": "no-store", "x-dns-prefetch-control": "off",
      "content-type": type?.mimeType ?? "text/plain" });
    if (type?.kind !== "pdf") headers.set("content-security-policy", page ? pagePolicy : "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    if (call.method !== "GET" || !type) return new Response(null, { status: 404, headers });
    const reply = await read(await socket().catch(() => undefined), id, page ? undefined : call.headers.get("range")).catch(() => undefined);
    if (!reply || reply.statusCode === 404) { reply?.resume(); return new Response(page ? missingPage : null, { status: 404, headers }); }
    if (page) return new Response(shownPage(await text(reply)), { headers });
    for (const name of ["content-length", "content-range", "accept-ranges"]) if (reply.headers[name]) headers.set(name, String(reply.headers[name]));
    return new Response(Readable.toWeb(reply) as ReadableStream, { status: reply.statusCode, headers });
  });

  ipcMain.handle("ryoni:save-shown", async (event, id: unknown, title: unknown) => {
    const type = shownType(id), owner = window();
    if (event.senderFrame?.url !== rendererUrl || !owner || !type || typeof title !== "string") return false;
    const source = await socket();
    const name = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/^[.\s]+/, "").trim().slice(0, 100) || "Shown file";
    const file = name.toLowerCase().endsWith(`.${type.extension}`) ? name : `${name}.${type.extension}`;
    const result = await dialog.showSaveDialog(owner, { title: "Save a copy", defaultPath: join(app.getPath("downloads"), file) });
    if (result.canceled || !result.filePath) return;
    const reply = await read(source, id as string);
    if (reply.statusCode !== 200) { reply.resume(); throw new Error("This file is no longer available."); }
    // The save dialog already asked before replacing a file.
    try { await pipeline(reply, createWriteStream(result.filePath)); }
    catch (error) { await rm(result.filePath, { force: true }); throw error; }
    return true;
  });
}

const pdfViewer = "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/";

/** A frame may only hold something shown, whatever the page or PDF inside it tries to open or send. */
export function keepShownFrames(window: BrowserWindow) {
  window.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  window.webContents.on("will-frame-navigate", event => {
    if (event.isMainFrame || event.url.startsWith(shownUrl(""))) return;
    // Chromium's PDF viewer loads the document into its own inner frame.
    if (event.url.startsWith(pdfViewer) && event.frame?.parent?.url.startsWith(pdfViewer)) return;
    event.preventDefault();
  });
}
