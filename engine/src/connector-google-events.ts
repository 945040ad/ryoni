import type { ConnectorProvider } from "../../desktop/src/bot-connectors-api";
import type { ConnectorEvent } from "./bot-connector-sources";
import { OmpError } from "./harness/omp/client";

export type GoogleEventService = "gmail" | "calendar";
export const googleEventService = (provider: ConnectorProvider): GoogleEventService | undefined =>
  provider === "gmail-inbox" ? "gmail" : provider === "calendar-events" ? "calendar" : undefined;

const api = async <Result>(path: string, access: string) => {
  const response = await fetch(`https://www.googleapis.com/${path}`, { redirect: "error", signal: AbortSignal.timeout(7000),
    headers: { authorization: `Bearer ${access}` } });
  if (!response.ok) throw new OmpError("Google could not read these events. Check the account and calendar or Gmail API permissions.");
  return response.json() as Promise<Result>;
};

type CalendarEvent = { id: string; summary?: string; htmlLink?: string; start?: { dateTime?: string }; status?: string; organizer?: { email?: string } };
const eventsPath = (target: string, query: Record<string, string>) => `calendar/v3/calendars/${encodeURIComponent(target)}/events?${new URLSearchParams(query)}`;

export async function verifyGoogleEvents(service: GoogleEventService, target: string, access: string) {
  if (service === "calendar") {
    const result = await api<{ summary?: string }>(eventsPath(target, { maxResults: "1" }), access);
    return result.summary ?? target;
  }
  const profile = await api<{ emailAddress?: string }>("gmail/v1/users/me/profile", access);
  return profile.emailAddress ?? "Gmail";
}

export async function readGoogleEvents(service: GoogleEventService, target: string, access: string, since: number): Promise<ConnectorEvent[]> {
  if (service === "calendar") {
    const now = Date.now();
    const { items = [] } = await api<{ items?: CalendarEvent[] }>(eventsPath(target, { singleEvents: "true", orderBy: "startTime",
      timeMin: new Date(now).toISOString(), timeMax: new Date(now + 15 * 60_000).toISOString(), maxResults: "50" }), access);
    return items.flatMap(event => {
      const start = event.start?.dateTime;
      if (!event.id || !start || event.status === "cancelled" || Date.parse(start) < now) return [];
      return [{ id: `${event.id}:${start}`, at: now, title: event.summary?.slice(0, 150) || "Calendar event", body: {
        title: event.summary?.slice(0, 150), start, url: event.htmlLink, organizer: event.organizer?.email, calendar: target,
      } }];
    });
  }
  const query = new URLSearchParams({ q: `${target} after:${Math.floor(since / 1000)}`, maxResults: "30" });
  const found = await api<{ messages?: { id: string }[] }>(`gmail/v1/users/me/messages?${query}`, access);
  return Promise.all((found.messages ?? []).map(async ({ id }) => {
    const mail = await api<{ internalDate?: string; snippet?: string; payload?: { headers?: { name: string; value: string }[] } }>(
      `gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`, access);
    const headers = mail.payload?.headers ?? [];
    const subject = headers.find(header => header.name.toLowerCase() === "subject")?.value.slice(0, 150);
    const sender = headers.find(header => header.name.toLowerCase() === "from")?.value.slice(0, 250);
    return { id, at: Number(mail.internalDate), title: subject || "New Gmail message", body: { subject, sender, snippet: mail.snippet?.slice(0, 1000) } };
  }));
}
