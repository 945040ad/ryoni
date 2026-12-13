import { BracketsCurlyIcon, CaretRightIcon, MagnifyingGlassIcon, PlugsIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { BotAppRoute } from "../connector-app-api";
import { appCategoryNames, composioApps, connectorApps, googleApps } from "../connector-app-catalog";
import { connectorProviders, type ConnectorProvider } from "../bot-connectors-api";
import { SettingsDialog } from "../ui/settings-dialog";

const images = import.meta.glob<string>("../assets/connectors/*.{svg,png,webp}", { eager: true, query: "?url", import: "default" });
const logos = Object.fromEntries(Object.entries(images).map(([path, uri]) => [path.split("/").at(-1)!.replace(/\.[^.]+$/, ""), uri]));

export function ConnectorMark({ id, composio = false }: { id: string; composio?: boolean }) {
  const url = logos[id === "gmail-inbox" ? "gmail" : id === "calendar-events" ? "calendar" : id]
    ?? (composio && /^[a-z][a-z0-9_-]{0,72}$/.test(id) ? `https://logos.composio.dev/api/${encodeURIComponent(id)}` : undefined);
  return <span className="connector-mark" data-provider={id} aria-hidden="true">
    {url ? <img src={url} alt="" draggable={false} referrerPolicy="no-referrer" /> : id === "webhook" ? <BracketsCurlyIcon size={16} /> : <PlugsIcon size={16} />}
  </span>;
}

const eventInfo: Record<ConnectorProvider, string> = {
  github: "Issues, pull requests, reviews, and pushes",
  slack: "Mentions and messages from a channel",
  discord: "Mentions and messages from a channel or thread",
  telegram: "Messages and commands from a bot chat",
  lark: "Mentions and messages from a Lark or Feishu chat",
  linear: "Issue updates from a Linear team",
  "gmail-inbox": "Start a run when new mail matches a search",
  "calendar-events": "Start a run before a calendar event",
  webhook: "Signed events from an app or relay",
};
export type CatalogApp = { id: string; name: string; line: string; group: string; route: BotAppRoute | "event" };
const categories = ["Events", "Google", "Coding", "Monitoring", "Documents", "Mail", "Sales", "Composio", "Custom"];
const apps: CatalogApp[] = [
  ...Object.entries(connectorProviders).map(([id, item]): CatalogApp => ({ id, name: item.name, line: eventInfo[id as ConnectorProvider], group: "Events", route: "event" })),
  ...googleApps.map((app): CatalogApp => ({ ...app, group: "Google", route: "google" })),
  ...connectorApps.map((app): CatalogApp => ({ ...app, group: appCategoryNames[app.category], route: "vendor" })),
  ...composioApps.map((app): CatalogApp => ({ ...app, id: app.slug, group: "Composio", route: "composio" })),
  { id: "composio", name: "More Composio apps", line: "Connect another toolkit using its slug", group: "Composio", route: "composio" },
  { id: "custom", name: "Custom MCP server", line: "Connect a server by URL", group: "Custom", route: "custom" },
];

export function catalogConnector(id: string, route: BotAppRoute) {
  return apps.find(app => app.id === id && app.route === route);
}

export function ConnectorCatalog({ close, select, includeEvents = true }: { close: () => void; select: (app: CatalogApp) => void; includeEvents?: boolean }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const matching = apps.filter(app => (includeEvents || app.route !== "event") && (!filter || app.group === filter) &&
    `${app.name} ${app.id} ${app.line} ${app.group} ${app.group === "Google" ? "workspace" : ""}`.toLocaleLowerCase().includes(needle));
  return <SettingsDialog title="Add a connector" open close={close}>
    <div className="connector-catalog">
      <label className="connector-search"><MagnifyingGlassIcon size={15} /><input type="search" aria-label="Search connectors" placeholder="Search apps and event sources" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <nav className="connector-categories" aria-label="Connector categories">
        {["All", ...categories.filter(category => includeEvents || category !== "Events")].map(category => <button type="button" key={category} aria-pressed={(filter || "All") === category}
          onClick={() => setFilter(category === "All" ? "" : category)}>{category}</button>)}
      </nav>
      <div className="connector-catalog-results">
        {!matching.length && <p className="connector-note" role="status">No matching connectors.</p>}
        {categories.map(group => {
          const entries = matching.filter(app => app.group === group);
          if (!entries.length) return null;
          return <section key={group} aria-label={group} className="connector-category">
            <h3>{group}</h3>
            <div>{entries.map(app => <button type="button" className="connector-picker-option" key={app.id} onClick={() => select(app)}>
              <ConnectorMark id={app.id} /><span><strong>{app.name}</strong><small>{app.line}</small></span><CaretRightIcon size={13} />
            </button>)}</div>
          </section>;
        })}
      </div>
    </div>
  </SettingsDialog>;
}
