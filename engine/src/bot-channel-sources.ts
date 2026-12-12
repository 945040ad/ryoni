import type { ConnectorEvent } from "./bot-connector-sources";

type ChannelProvider = "discord" | "telegram" | "lark";
type Row = Record<string, unknown>;
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown) => Array.isArray(value) ? value.map(row) : [];
const text = (value: unknown) => typeof value === "string" ? value.slice(0, 2500) : "";
const request = (url: string, options?: RequestInit) => fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(8000) });

async function discord(path: string, token: string) {
  if (!/^[\w.-]{25,200}$/.test(token)) throw new Error("Enter a Discord bot token.");
  const response = await request(`https://discord.com/api/v10/${path}`, { headers: { authorization: `Bot ${token}` } });
  if (!response.ok) throw new Error("Discord could not read this channel. Check the bot token and channel permissions.");
  return response.json() as Promise<unknown>;
}

async function telegram(method: string, token: string, body: Row = {}) {
  if (!/^\d{5,16}:[\w-]{20,100}$/.test(token)) throw new Error("Enter the bot token from Telegram’s BotFather.");
  try {
    const response = await request(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const data = row(await response.json());
    if (!response.ok || data.ok !== true) throw new Error();
    return data.result;
  } catch { throw new Error("Telegram could not read this chat. Check the token, chat ID, and whether another app is using this bot’s updates."); }
}

async function larkApi(credentials: string) {
  const { appId, secret, region } = JSON.parse(credentials) as { appId: string; secret: string; region: string };
  const origin = region === "feishu" ? "https://open.feishu.cn" : "https://open.larksuite.com";
  const message = "Lark could not read this chat. Check the app credentials and message-history permissions.";
  const auth = await request(`${origin}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app_id: appId, app_secret: secret }),
  });
  const access = row(await auth.json());
  if (!auth.ok || access.code !== 0 || typeof access.tenant_access_token !== "string") throw new Error(message);
  return async (path: string) => {
    const response = await request(`${origin}/open-apis/${path}`, { headers: { authorization: `Bearer ${access.tenant_access_token}` } });
    const payload = row(await response.json());
    if (!response.ok || payload.code !== 0) throw new Error(message);
    return payload;
  };
}

function larkMessages(target: string, since?: number) {
  const query = new URLSearchParams({ container_id_type: "chat", container_id: target, page_size: since ? "50" : "1" });
  if (since) query.set("start_time", String(Math.floor(since / 1000)));
  return `im/v1/messages?${query}`;
}

export async function connectChannel(provider: ChannelProvider, target: string, token: string) {
  if (provider === "discord") {
    const [account] = await Promise.all([discord("users/@me", token), discord(`channels/${target}/messages?limit=1`, token)]);
    return { account: text(row(account).username), identity: text(row(account).id) };
  }
  if (provider === "telegram") {
    const [account] = await Promise.all([telegram("getMe", token), telegram("getChat", token, { chat_id: target })]);
    const identity = text(row(account).username);
    return { account: identity, identity };
  }
  const lark = await larkApi(token);
  const [account] = await Promise.all([lark("bot/v3/info"), lark(larkMessages(target))]);
  return { account: text(row(account.bot).app_name), identity: text(row(account.bot).open_id) };
}

export async function readChannelEvents(provider: ChannelProvider, target: string, token: string, identity: string,
  allMessages: boolean, since: number): Promise<ConnectorEvent[]> {
  if (provider === "discord") {
    const data = await discord(`channels/${target}/messages?limit=50`, token);
    return rows(data).filter(message => !row(message.author).bot && (allMessages || rows(message.mentions).some(person => person.id === identity)))
      .filter(message => text(message.content)).map(message => ({ id: text(message.id), at: Date.parse(text(message.timestamp)), title: "Discord message",
        body: { channel: target, sender: text(row(message.author).username), text: text(message.content) } }));
  }
  if (provider === "telegram") {
    const updates = await telegram("getUpdates", token, { offset: -100, limit: 100, timeout: 0, allowed_updates: ["message", "channel_post"] });
    return rows(updates).flatMap(update => {
      const message = row(update.message ?? update.channel_post);
      const content = text(message.text ?? message.caption);
      const command = content.split(/\s/, 1)[0].toLowerCase();
      const mentions = rows(message.entities ?? message.caption_entities).some(entity => entity.type === "mention" &&
        content.slice(Number(entity.offset), Number(entity.offset) + Number(entity.length)).toLowerCase() === `@${identity.toLowerCase()}`);
      if (String(row(message.chat).id) !== target || row(message.from).is_bot || !content ||
        !(allMessages || row(message.chat).type === "private" || mentions || command.startsWith("/") && (!command.includes("@") || command.endsWith(`@${identity.toLowerCase()}`)))) return [];
      return [{ id: String(update.update_id), at: Number(message.date) * 1000, title: "Telegram message",
        body: { chat: target, sender: text(row(message.from).username), text: content } }];
    });
  }
  const lark = await larkApi(token);
  const payload = await lark(larkMessages(target, since));
  return rows(row(payload.data).items).flatMap(message => {
    const sender = row(message.sender);
    if (sender.sender_type !== "user" || message.msg_type !== "text" ||
      !allMessages && !rows(message.mentions).some(mention => mention.id === identity || row(mention.id).open_id === identity)) return [];
    let content = "";
    try { content = text(row(JSON.parse(String(row(message.body).content))).text); } catch { return []; }
    return [{ id: text(message.message_id), at: Number(message.create_time), title: "Lark message", body: { chat: target, sender: text(sender.id), text: content } }];
  });
}
