export const connectorProviders = {
  github: { name: "GitHub", target: "Repository (owner/name)", events: [
    ["IssuesEvent", "Issues"], ["PullRequestEvent", "Pull requests"], ["IssueCommentEvent", "Comments"],
    ["PullRequestReviewEvent", "Reviews"], ["PushEvent", "Pushes"],
  ] },
  slack: { name: "Slack", target: "Channel ID", events: [["mention", "Mentions"], ["message", "Messages"]] },
  discord: { name: "Discord", target: "Channel or thread ID", events: [["mention", "Mentions"], ["message", "Messages"]] },
  telegram: { name: "Telegram", target: "Chat ID", events: [["mention", "Mentions and commands"], ["message", "Messages"]] },
  lark: { name: "Lark / Feishu", target: "Chat ID", events: [["mention", "Mentions"], ["message", "Messages"]] },
  linear: { name: "Linear", target: "Team key", events: [["issue", "Issue updates"]] },
  "gmail-inbox": { name: "Gmail automation", target: "Gmail search", events: [["mail", "New mail"]] },
  "calendar-events": { name: "Calendar automation", target: "Calendar ID", events: [["upcoming", "Upcoming events"]] },
  webhook: { name: "Webhook", target: "Event name", events: [["delivery", "Signed deliveries"]] },
} as const;

export type ConnectorProvider = keyof typeof connectorProviders;
export interface ConnectorConfig {
  provider: ConnectorProvider;
  target: string;
  events: string[];
  prompt: string;
  /** GitHub only. Poll newly opened items instead of the general event feed. */
  watchMinutes?: number;
}

/** A suggestion for the owner to review. A purpose alone never enables polling. */
export function githubWatchFor(purpose: string): ConnectorConfig | undefined {
  if (!/\bgithub\b/i.test(purpose)) return;
  const targets = [...purpose.matchAll(/(?:^|[\s(`])(?:https?:\/\/(?:www\.)?github\.com\/)?([a-z\d][a-z\d-]{0,38}\/[\w.-]{1,90})(?:\/(?:issues|pulls)?)?(?=$|[\s,;:!?)`])/gi)];
  const intervals = [...purpose.matchAll(/\bevery\s+(\d{1,4})\s*(?:m|min(?:ute)?s?)\b/gi)];
  if (targets.length !== 1 || intervals.length !== 1) return;
  const target = targets[0][1].replace(/\.$/, "").replace(/\.git$/i, "");
  const watchMinutes = Number(intervals[0][1]);
  if (!/[\w-]/.test(target.split("/")[1]) || watchMinutes < 1 || watchMinutes > 1440) return;
  const events = [];
  if (/\bissues?\b/i.test(purpose)) events.push("IssuesEvent");
  if (/\b(?:PRs?|pull requests?)\b/i.test(purpose)) events.push("PullRequestEvent");
  if (!events.length) return;
  return { provider: "github", target, watchMinutes, events,
    prompt: "Summarize each new item with its number, title and link. Explain the reported problem or proposed change. Include links to attached screenshots when available." };
}
export interface BotConnector extends ConnectorConfig {
  id: string;
  paused: boolean;
  account?: string;
  checkedAt?: number;
  error?: string;
  endpoint?: string;
  deliveries: { id: string; title: string; at: number; threadId?: string; error?: string }[];
}
export type BotConnectorRequest =
  | { op: "bot-connectors"; botId: string }
  | { op: "bot-connector-connect"; botId: string; config: ConnectorConfig; token?: string; clientId?: string; region?: string }
  | { op: "bot-connector-update"; botId: string; connectorId: string; prompt: string; events: string[]; watchMinutes?: number }
  | { op: "bot-connector-pause"; botId: string; connectorId: string; paused: boolean }
  | { op: "bot-connector-check" | "bot-connector-remove" | "bot-connector-secret"; botId: string; connectorId: string };
export interface BotConnectorReply {
  botConnectors?: BotConnector[];
  botConnectorId?: string;
  connectorSecret?: string;
  connectorError?: string;
}
