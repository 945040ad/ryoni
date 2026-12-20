import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { connectorProviders, type BotConnector, type BotConnectorReply, type BotConnectorRequest } from "../../desktop/src/bot-connectors-api";
import { connectSource, connectorEvents, connectorTarget, readConnectorEvents, type ConnectorEvent } from "./bot-connector-sources";
import { googleEventService, readGoogleEvents, verifyGoogleEvents, type GoogleEventService } from "./connector-google-events";
import { engineHome } from "./paths";

interface Receipt extends ConnectorEvent { threadId?: string; error?: string }
interface Connection extends Omit<BotConnector, "deliveries"> {
  botId: string;
  token: string;
  identity?: string;
  since: number;
  receipts: Receipt[];
}

const file = join(engineHome, "bot-connectors.json");
const cadence = 65_000;
const maxPayload = 64 * 1024;
const connectionError = (error: unknown) => error instanceof Error ? error.message : "Ryoni could not access this connector.";

export async function openBotConnectors(botExists: (botId: string) => boolean,
  deliver: (source: Connection, event: ConnectorEvent) => Promise<string | undefined>, running: (threadId: string) => boolean,
  googleAccess: (botId: string, service: GoogleEventService) => Promise<string>, canRun = botExists) {
  let data = { connections: [] as Connection[], port: 0 };
  try { data = JSON.parse(await readFile(file, "utf8")) as typeof data; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  let queue = Promise.resolve();
  const checking = new Set<string>();
  const draining = new Set<string>();
  const server = createServer(async (request, response) => {
    const match = /^\/events\/([a-f\d-]{36})$/i.exec(request.url ?? "");
    const source = data.connections.find(item => item.id === match?.[1] && item.provider === "webhook" && !item.paused && botExists(item.botId));
    if (!source || request.method !== "POST") { response.writeHead(404).end(); return; }
    try {
      const signature = request.headers["x-ryoni-signature"];
      const id = request.headers["x-ryoni-delivery"];
      const eventName = request.headers["x-ryoni-event"];
      if (typeof signature !== "string" || !/^sha256=[a-f\d]{64}$/i.test(signature)
        || typeof id !== "string" || !/^[a-z\d._:-]{1,160}$/i.test(id) || eventName !== source.target) {
        response.writeHead(401).end(); return;
      }
      let length = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        length += chunk.length;
        if (length > maxPayload) { response.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      const digest = createHmac("sha256", source.token).update(`${eventName}\n${id}\n`).update(raw).digest();
      if (!timingSafeEqual(digest, Buffer.from(signature.slice(7), "hex"))) { response.writeHead(401).end(); return; }
      const value: unknown = JSON.parse(raw.toString("utf8"));
      if (!value || Array.isArray(value) || typeof value !== "object") { response.writeHead(400).end(); return; }
      const event = { id, title: source.target, at: Date.now(), body: value as Record<string, unknown> };
      const accepted = await add(source.id, [event]);
      response.writeHead(accepted ? 202 : 200).end();
      void drain(source.id).catch(() => console.error("Ryoni could not start a connector delivery."));
    } catch {
      if (!response.headersSent) response.writeHead(400).end();
    }
  });
  server.requestTimeout = 10_000;

  function transact<T>(change: (next: typeof data) => T) {
    const work = queue.then(async () => {
      const next = structuredClone(data);
      const result = change(next);
      const temp = file + ".new";
      try {
        await writeFile(temp, JSON.stringify(next), { mode: 0o600, flush: true });
        await rename(temp, file);
        data = next;
      } finally { await rm(temp, { force: true }); }
      return result;
    });
    queue = work.then(() => undefined, () => undefined);
    return work;
  }

  async function listen() {
    if (server.listening) return;
    await new Promise<void>((resolve, reject) => {
      const fail = (error: Error) => { server.off("listening", ready); reject(error); };
      const ready = () => { server.off("error", fail); resolve(); };
      server.once("error", fail);
      server.once("listening", ready);
      server.listen(data.port, "127.0.0.1");
    }).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || !data.port) throw error;
      return new Promise<void>((resolve, reject) => {
        const fail = (cause: Error) => { server.off("listening", ready); reject(cause); };
        const ready = () => { server.off("error", fail); resolve(); };
        server.once("error", fail);
        server.once("listening", ready);
        server.listen(0, "127.0.0.1");
      });
    });
    const address = server.address();
    if (address && typeof address !== "string" && address.port !== data.port) await transact(next => { next.port = address.port; });
  }
  let listener: Promise<void> | undefined;
  const ensureListener = () => listener ??= listen().catch(error => { listener = undefined; throw error; });

  function add(id: string, events: ConnectorEvent[]) {
    return transact(next => {
      const source = next.connections.find(item => item.id === id);
      if (!source || source.paused) return false;
      const ids = new Set(source.receipts.map(item => item.id));
      const fresh = events.sort((a, b) => a.at - b.at).filter(event => {
        if (!event.id || ids.has(event.id) || !Number.isFinite(event.at) || event.at < source.since) return false;
        ids.add(event.id);
        return true;
      });
      const queued = source.receipts.filter(event => !event.threadId && !event.error).length;
      const accepted = fresh.slice(0, Math.max(0, 100 - queued));
      source.receipts = [...source.receipts, ...accepted].slice(-500);
      if (source.provider !== "webhook" && accepted.length) source.since = accepted.at(-1)!.at;
      return !!accepted.length;
    });
  }

  async function drain(id: string) {
    const source = data.connections.find(item => item.id === id);
    if (!source || source.paused || draining.has(source.botId) || !canRun(source.botId)) return;
    if (data.connections.some(item => item.botId === source.botId && item.receipts.some(receipt => receipt.threadId && running(receipt.threadId)))) return;
    const queued = source.receipts.filter(item => !item.threadId && !item.error);
    const event = queued[0];
    if (!event) return;
    const batch = [event];
    // Keep each item’s receipt for deduplication, but group a burst of new
    // GitHub items into one conversation within the inbound prompt limit.
    if (source.watchMinutes) {
      let length = JSON.stringify(event.body).length;
      for (const item of queued.slice(1)) {
        length += JSON.stringify(item.body).length + 1;
        if (length > 7900) break;
        batch.push(item);
      }
    }
    const delivery = batch.length === 1 ? event : { ...event, title: `${batch.length} new items in ${source.target}`, body: { items: batch.map(item => item.body) } };
    const ids = new Set(batch.map(item => item.id));
    draining.add(source.botId);
    try {
      const threadId = await deliver(source, delivery);
      if (!threadId) return;
      await transact(next => {
        const receipts = next.connections.find(item => item.id === id)?.receipts ?? [];
        for (const receipt of receipts) if (ids.has(receipt.id)) { receipt.threadId = threadId; receipt.body = {}; }
      });
    } catch {
      await transact(next => {
        const receipts = next.connections.find(item => item.id === id)?.receipts ?? [];
        for (const receipt of receipts) if (ids.has(receipt.id)) receipt.error = "Could not start the bot conversation.";
      });
    } finally { draining.delete(source.botId); }
  }

  async function check(id: string) {
    const source = data.connections.find(item => item.id === id);
    if (!source || checking.has(id) || source.paused || !canRun(source.botId)) return;
    if (source.provider === "webhook") { await ensureListener(); return; }
    checking.add(id);
    let error: string | undefined;
    try {
      const google = googleEventService(source.provider);
      const events = google ? await readGoogleEvents(google, source.target, await googleAccess(source.botId, google), source.since)
        : await readConnectorEvents(source, source.token, source.identity ?? "", source.since);
      if (events.length) await add(id, events);
    } catch (cause) { error = connectionError(cause); }
    try {
      await transact(next => {
        const connector = next.connections.find(item => item.id === id);
        if (connector) { connector.checkedAt = Date.now(); connector.error = error; }
      });
    } finally { checking.delete(id); }
    void drain(id).catch(() => console.error("Ryoni could not start a connector delivery."));
  }

  function list(botId: string): BotConnector[] {
    return data.connections.filter(item => item.botId === botId).map(item => ({
      id: item.id, provider: item.provider, target: item.target, events: item.events, prompt: item.prompt, account: item.account,
      paused: item.paused, checkedAt: item.checkedAt, error: item.error, watchMinutes: item.watchMinutes,
      endpoint: item.provider === "webhook" && server.listening ? `http://127.0.0.1:${data.port}/events/${item.id}` : undefined,
      deliveries: item.receipts.slice(-8).reverse().map(({ id, title, at, threadId, error }) => ({ id, title, at, threadId, error })),
    }));
  }

  async function handle(request: BotConnectorRequest): Promise<BotConnectorReply> {
    const botId = request.botId;
    if (!botExists(botId)) return { connectorError: "This bot is no longer available." };
    try {
      if (request.op === "bot-connectors") return { botConnectors: list(botId) };
      const prompt = (value: unknown) => {
        if (typeof value !== "string" || !value.trim() || value.length > 4500) throw new Error("Enter instructions for the bot, up to 4,500 characters.");
        return value.trim();
      };
      if (request.op === "bot-connector-connect") {
        const config = request.config;
        if (!config || !Object.hasOwn(connectorProviders, config.provider) || typeof config.target !== "string") throw new Error("Choose a connector.");
        const validated = { ...config, target: connectorTarget(config), events: connectorEvents(config), prompt: prompt(config.prompt) };
        let token = request.token?.trim() ?? "";
        if (token.length > 2000 || /[\r\n]/.test(token)) throw new Error("Enter a valid access token.");
        if (config.provider === "lark") {
          if (!/^cli_[a-z\d]+$/i.test(request.clientId ?? "") || !token) throw new Error("Enter the Lark or Feishu app ID and secret.");
          token = JSON.stringify({ appId: request.clientId, secret: token, region: request.region === "feishu" ? "feishu" : "lark" });
        }
        const google = googleEventService(config.provider);
        const account = google ? { account: await verifyGoogleEvents(google, validated.target, await googleAccess(botId, google)) } : await connectSource(validated, token);
        if (config.provider === "webhook") await ensureListener();
        const connectorId = randomUUID();
        await transact(next => {
          if (!botExists(botId) || next.connections.filter(item => item.botId === botId).length >= 12) throw new Error("This bot cannot add another connector.");
          if (next.connections.some(item => item.botId === botId && item.provider === config.provider && item.target.toLowerCase() === validated.target.toLowerCase())) {
            throw new Error("This bot already has a connector for that source.");
          }
          if (config.provider === "telegram" && next.connections.some(item => item.provider === "telegram" && item.token === token)) {
            throw new Error("This Telegram bot already has a connector. Use a separate token for another chat.");
          }
          const storedToken = config.provider === "webhook" ? randomBytes(32).toString("hex") : config.provider === "github" ? "" : token;
          next.connections.push({ ...validated, ...account, id: connectorId, botId, token: storedToken, paused: false, since: Date.now(), receipts: [] });
        });
        return { botConnectors: list(botId), botConnectorId: connectorId };
      } else {
        const source = data.connections.find(item => item.id === request.connectorId && item.botId === botId);
        if (!source) throw new Error("This connector is no longer available.");
        if (request.op === "bot-connector-secret") return source.provider === "webhook" ? { connectorSecret: source.token } : {};
        if (request.op === "bot-connector-check") await check(source.id);
        else await transact(next => {
          const item = next.connections.find(value => value.id === source.id);
          if (!item) return;
          if (request.op === "bot-connector-remove") next.connections = next.connections.filter(value => value.id !== source.id);
          if (request.op === "bot-connector-update") {
            item.prompt = prompt(request.prompt);
            item.watchMinutes = request.watchMinutes ?? item.watchMinutes;
            item.events = connectorEvents({ provider: item.provider, events: request.events, watchMinutes: item.watchMinutes });
          }
          if (request.op === "bot-connector-pause") {
            item.paused = request.paused === true;
            if (!item.paused) { item.since = Date.now(); item.checkedAt = undefined; }
          }
        });
      }
      return { botConnectors: list(botId) };
    } catch (error) { return { connectorError: connectionError(error) }; }
  }

  if (data.connections.some(item => item.provider === "webhook" && botExists(item.botId))) {
    void ensureListener().catch(() => console.error("Ryoni could not start the connector listener."));
  }
  const timer = setInterval(() => {
    for (const item of data.connections) {
      if (item.paused || !canRun(item.botId)) continue;
      const interval = item.watchMinutes ? item.watchMinutes * 60_000 : cadence;
      if (item.provider !== "webhook" && Date.now() - (item.checkedAt ?? item.since) >= interval) {
        void check(item.id).catch(() => console.error("Ryoni could not update a connector."));
      }
      void drain(item.id).catch(() => console.error("Ryoni could not save a connector delivery."));
    }
  }, 5000);
  return { handle, close: () => { clearInterval(timer); server.close(); server.closeAllConnections(); } };
}
