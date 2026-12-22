import type { Routine } from "./model";

export interface UserTimer {
  unit: string;
  title: string;
  active: boolean;
  rule?: string;
  lastAt?: number;
  nextAt?: number;
  result?: string;
}

export type BotAutomationRequest =
  | { op: "bot-timer"; botId: string }
  | { op: "bot-timer-toggle"; botId: string; active: boolean }
  | { op: "automation-save"; automation: Routine; title?: string; prompt?: string }
  | { op: "automation-toggle"; id: string; paused: boolean }
  | { op: "automation-run"; id: string }
  // Without a choice this only puts the notice away.
  | { op: "start-at-sign-in"; on?: boolean };

/** What a new schedule did to Start at sign-in: turned it on, found it off by choice, or has no such service. */
export type StartNotice = "on" | "off" | "unavailable";
export const startNoticeText = (notice: StartNotice, remote = false) =>
  notice === "on" ? `Ryoni now starts when you sign in${remote ? " to that computer" : ""}, so scheduled bots keep running.`
    : `After a restart, scheduled bots wait until you open Ryoni.${notice === "off" ? "" : " This system cannot start it when you sign in."}`;

export interface BotAutomationReply {
  botTimer?: UserTimer;
  automationId?: string;
  startNotice?: StartNotice;
}
