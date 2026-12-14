import { createContext } from "react";
import type { OmpSubagent } from "../../chat/chat-api";

export const AgentContext = createContext<{
  agents: OmpSubagent[];
  open: (id: string) => void;
  provider?: string;
  busy: boolean;
} | undefined>(undefined);

export function agentLabel(id: string) {
  return id.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
}

export function runningAgent(status: string) {
  return ["running", "started", "pending", "queued"].includes(status);
}
