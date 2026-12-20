import { connectorProviders, type ConnectorConfig } from "../../desktop/src/bot-connectors-api";
import { githubRequest } from "./source-control";
import type { HostTool } from "./chat/host-tools";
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

export function connectorEvents(config: Pick<ConnectorConfig, "provider" | "events" | "watchMinutes">) {
  const allowed = connectorProviders[config.provider].events.map(([value]) => value) as readonly string[];
  if (!Array.isArray(config.events) || !config.events.length || config.events.some(event => !allowed.includes(event))) {
    throw new Error("Select at least one event to handle.");
  }
  if (config.watchMinutes !== undefined) {
    if (config.provider !== "github" || config.events.some(event => !["IssuesEvent", "PullRequestEvent"].includes(event)))
      throw new Error("A GitHub watch can check issues and pull requests only.");
    if (!Number.isInteger(config.watchMinutes) || config.watchMinutes < 1 || config.watchMinutes > 1440)
      throw new Error("Choose an interval from 1 to 1,440 minutes.");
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

const attachmentUrl = /https:\/\/(?:github\.com\/user-attachments\/assets\/|user-images\.githubusercontent\.com\/)[\w./-]+/gi;

// The provider may leave out an attachment in a summary. Preserve links from
// this lookup only, without repeating those the model already included.
export function withGitHubAttachments(answer: string, evidence?: Row) {
  if (!evidence || !answer.trim() || /^(?:\*\*)?QUESTION\s*:/i.test(answer.trimStart())) return answer;
  const linked = new Set(answer.match(attachmentUrl));
  const lines = [];
  for (const item of evidence.items ? rows(evidence.items) : [evidence]) {
    if (!Number.isSafeInteger(item.number) || !Array.isArray(item.attachments)) continue;
    const links = item.attachments.flatMap((url, index) => {
      if (typeof url !== "string" || url.match(attachmentUrl)?.[0] !== url || linked.has(url)) return [];
      linked.add(url);
      return [`[Screenshot ${index + 1}](${url})`];
    });
    if (links.length) lines.push(`#${item.number} · ${links.join(" · ")}`);
  }
  return [answer, ...lines].join("\n\n");
}

// Use creation time and the repository's item numbers. Comments, edits and
// reopens must not re-deliver work that has already been reported.
async function readGitHubWatch(config: ConnectorConfig, since: number, signal?: AbortSignal) {
  const events: ConnectorEvent[] = [];
  for (let page = 1; page <= 10; page++) {
    signal?.throwIfAborted();
    const data = await githubRequest(`repos/${config.target}/issues?state=open&sort=created&direction=desc&per_page=100&page=${page}`);
    signal?.throwIfAborted();
    if (!Array.isArray(data)) throw new Error("GitHub returned an incomplete list of open items.");
    for (const item of rows(data)) {
      const at = Date.parse(text(item.created_at));
      if (at < since) return events;
      const pull = !!item.pull_request;
      if (!config.events.includes(pull ? "PullRequestEvent" : "IssuesEvent")) continue;
      if (!Number.isSafeInteger(item.number) || !Number.isFinite(at)) throw new Error("GitHub returned an incomplete item.");
      const id = String(item.number), title = text(item.title, 240), body = text(item.body, 65_536);
      const attachments = [...new Set(body.match(attachmentUrl))]
        .slice(0, 5).filter(url => url.length <= 300);
      events.push({ id, at, title: `#${id} · ${title}`, body: {
        type: pull ? "pull request" : "issue", number: item.number, title, author: text(row(item.user).login, 80),
        url: `https://github.com/${config.target}/${pull ? "pull" : "issues"}/${id}`, attachments, description: body.slice(0, 2500),
      } });
    }
    if (data.length < 100) return events;
  }
  throw new Error("More than 1,000 items may be new. Review the repository before restarting this watch.");
}

/** A one-time, read-only snapshot. The owner chose the repository in the bot's
 * purpose. Neither the model nor repository text can redirect this tool. */
export function githubOpenTool(config: ConnectorConfig, onRead: (data: Row) => void): HostTool {
  const repository = connectorTarget(config);
  return {
    name: "ryoni_github_open", label: "Check open issues and pull requests",
    description: `Read current open counts and recent items for ${repository} from GitHub. This does not start a watch.`,
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async run(_, signal) {
      const events = await readGitHubWatch({ ...config, target: repository, events: ["IssuesEvent", "PullRequestEvent"] }, 0, signal);
      const issues = events.filter(event => event.body.type === "issue").length;
      const items = events.slice(0, 10).map(event => ({ ...event.body, description: text(event.body.description, 700) }));
      onRead({ items });
      return JSON.stringify({ repository, checkedAt: new Date().toISOString(), counts: { issues, pullRequests: events.length - issues },
        omitted: events.length - items.length, items });
    },
  };
}

export async function readConnectorEvents(config: ConnectorConfig, token: string, identity: string, since: number): Promise<ConnectorEvent[]> {
  switch (config.provider) {
    case "webhook": case "gmail-inbox": case "calendar-events": return [];
    case "discord": case "telegram": case "lark": return readChannelEvents(config.provider, config.target, token, identity, config.events.includes("message"), since);
    case "github": {
      if (config.watchMinutes) return readGitHubWatch(config, since);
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
