import type { Bot } from "../../desktop/src/model";
import type { ScreenUse } from "./ryoku-agent";

type BotRun = "chat" | "unattended" | "connector" | "team" | "controller";
type Kit = {
  ompTools?: string; approval?: "always-ask" | "yolo"; approvalUi: boolean;
  builtins: "all" | "web" | "none"; access: "full" | "ask"; web: boolean; shell: boolean; screen: ScreenUse;
};

const unattendedShell = true;
const reads = "read,grep,glob";
const writes = ",edit,write,bash";

export function botRun(manager: boolean, inbound: boolean, direct: boolean, team: boolean): BotRun {
  return manager ? "controller" : team ? "team" : inbound ? "connector" : direct ? "chat" : "unattended";
}

export function botKit(run: BotRun, permission: Bot["permission"], desktopForBots = false,
  { direct = false, interactiveHost = false, automation = false, teamWeb = false } = {}): Kit {
  const full = permission === "full";
  const approval = full ? "yolo" : "always-ask";
  if (run === "chat" || run === "unattended") {
    const unattended = run === "unattended";
    const shell = unattended ? full && unattendedShell : permission !== "read-only";
    return {
      ompTools: reads + (shell ? writes : "") + ",web_search" + (!unattended && shell && desktopForBots ? ",eval" : ""),
      approval: unattended ? "yolo" : approval, approvalUi: !unattended && (shell || interactiveHost),
      builtins: shell ? "all" : "web", access: unattended || full ? "full" : "ask", web: true, shell,
      screen: unattended ? "off" : "ask",
    };
  }
  const shell = run === "team" && direct && permission !== "read-only";
  const research = run === "team" && teamWeb;
  const approvalUi = shell || (run !== "connector" && direct && interactiveHost);
  return {
    ompTools: shell ? reads + writes + (desktopForBots ? ",eval" : "") : research ? "web_search" : undefined,
    approval: shell || !research && approvalUi ? approval : !research && automation ? "yolo" : undefined, approvalUi,
    builtins: shell ? "all" : research ? "web" : "none", access: automation || full ? "full" : "ask",
    web: teamWeb, shell, screen: "off",
  };
}
