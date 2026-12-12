import { connectorProviders, type ConnectorConfig } from "../../desktop/src/bot-connectors-api";
import { githubRequest } from "./source-control";
import { connectChannel, readChannelEvents } from "./bot-channel-sources";

type Row = Record<string, unknown>;
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown) => Array.isArray(value) ? value.map(row) : [];
const text = (value: unknown, max = 2500) => typeof value === "string" ? value.slice(0, max) : "";
export interface ConnectorEvent {
  id: string;
  title: string;
  at: number;
  body: Record<string, unknown>;
}

export function connectorEvents(config: Pick<ConnectorConfig, "provider" | "events">) {
  const allowed = connectorProviders[config.provider].events.map(([value]) => value) as readonly string[];
  if (!Array.isArray(config.events) || !config.events.length || config.events.some(event => !allowed.includes(event))) {
    throw new Error("Select at least one event to handle.");
  }
  return [...new Set(config.events)];
}

export function connectorTarget(config: ConnectorConfig) {
  const target = config.target.trim();
  const valid = {
    github: /^[a-z\d_-]+\/[a-z\d_.-]+$/i,
    slack: /^[CGD][A-Z\d]{3,}$/,
    discord: /^\d{15,22}$/,
    telegram: /^-?\d{3,20}$/,
    lark: /^oc_[a-z0-9]{8,}$/i,
    linear: /^[a-z\d_-]+$/i,
    "gmail-inbox": /^[^\r\n\0]+$/,
    "calendar-events": /^[a-z\d_@.-]+$/i,
    webhook: /^[a-z\d][a-z\d._-]*$/i,
  }[config.provider];
  if (!target || target.length > 130 || !valid.test(target) || config.provider === "github" && target.split("/").some(part => part === "." || part === "..")) {
    throw new Error(`Enter a valid ${connectorProviders[config.provider].target.toLowerCase()}.`);
  }
  return config.provider === "linear" ? target.toUpperCase() : target;
}

async function slack(method: string, token: string, fields: Record<string, string> = {}) {
  const response = await fetch(`https://slack.com/api/${method}`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
  const data = row(await response.json());
  if (!response.ok || data.ok !== true) {
    throw new Error("Slack could not access this channel. Check the token permissions and invite the Slack app to the channel.");
  }
  return data;
}

async function linear(token: string, query: string, variables?: Record<string, string>) {
  const response = await fetch("https://api.linear.app/graphql", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: { authorization: token, "content-type": "application/json" }, body: JSON.stringify({ query, variables }),
  });
  const payload = row(await response.json());
  if (!response.ok || rows(payload.errors).length) throw new Error("Linear could not read this team. Check the read-only API key and team access.");
  return row(payload.data);
}

export async function connectSource(config: ConnectorConfig, token: string) {
  switch (config.provider) {
    case "github": {
      const [account, repo] = await Promise.all([githubRequest("user"), githubRequest(`repos/${config.target}`)]);
      return { account: text(row(account).login), target: text(row(repo).full_name) || config.target };
    }
    case "slack": {
      if (!/^xox[bp]-\S+$/i.test(token)) throw new Error("Enter a Slack bot or user token.");
      const [account] = await Promise.all([
        slack("auth.test", token),
        slack("conversations.history", token, { channel: config.target, limit: "1" }),
      ]);
      return { account: text(account.team), identity: text(account.user_id) };
    }
    case "linear": {
      if (!token) throw new Error("Enter a Linear API key.");
      const data = await linear(token, "query($team:String!){viewer{name} teams(filter:{key:{eq:$team}},first:1){nodes{key}}}", { team: config.target });
      if (!rows(row(data.teams).nodes).length) throw new Error("This team is unavailable to the Linear account.");
      return { account: text(row(data.viewer).name) };
    }
    case "webhook": case "gmail-inbox": case "calendar-events": return {};
    case "discord": case "telegram": case "lark": return connectChannel(config.provider, config.target, token);
  }
}

export async function readConnectorEvents(config: ConnectorConfig, token: string, identity: string, since: number): Promise<ConnectorEvent[]> {
  switch (config.provider) {
    case "webhook": case "gmail-inbox": case "calendar-events": return [];
    case "discord": case "telegram": case "lark": return readChannelEvents(config.provider, config.target, token, identity, config.events.includes("message"), since);
    case "github": {
      const data = await githubRequest(`repos/${config.target}/events?per_page=100`);
      return rows(data).filter(event => config.events.includes(text(event.type))).map(event => {
        const payload = row(event.payload), issue = row(payload.issue ?? payload.pull_request), comment = row(payload.comment ?? payload.review);
        return {
          id: text(event.id), at: Date.parse(text(event.created_at)),
          title: text(issue.title) || `${text(event.type).replace(/Event$/, "")} in ${config.target}`,
          body: { event: event.type, action: text(payload.action), actor: text(row(event.actor).login), repository: config.target,
            item: issue.number, title: text(issue.title), url: text(comment.html_url ?? issue.html_url),
            text: text(comment.body ?? issue.body), branch: text(payload.ref) },
        };
      });
    }
    case "slack": {
      const data = await slack("conversations.history", token, { channel: config.target, oldest: (since / 1000).toFixed(6), limit: "15" });
      return rows(data.messages).filter(message => message.type === "message" && !message.subtype && !message.bot_id && message.user !== identity)
        .filter(message => config.events.includes("message") || text(message.text).includes(`<@${identity}>`)).map(message => ({
          id: text(message.ts), at: Number(message.ts) * 1000, title: config.events.includes("message") ? "Slack message" : "Slack mention",
          body: { channel: config.target, sender: text(message.user), text: text(message.text) },
        }));
    }
    case "linear": {
      const data = await linear(token, "query($team:String!,$since:DateTime!){issues(filter:{team:{key:{eq:$team}},updatedAt:{gte:$since}},first:50){nodes{id identifier title description url updatedAt state{name}}}}",
        { team: config.target, since: new Date(since).toISOString() });
      return rows(row(data.issues).nodes).map(issue => ({
        id: `${text(issue.id)}:${text(issue.updatedAt)}`, at: Date.parse(text(issue.updatedAt)), title: `${text(issue.identifier)} ${text(issue.title, 180)}`.trim(),
        body: { team: config.target, identifier: text(issue.identifier), title: text(issue.title), text: text(issue.description), url: text(issue.url),
          status: text(row(issue.state).name) },
      }));
    }
  }
}
