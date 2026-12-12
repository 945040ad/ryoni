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
  | { op: "automation-run"; id: string };

export interface BotAutomationReply {
  botTimer?: UserTimer;
  automationId?: string;
}
