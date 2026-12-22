import type { Bot } from "../../desktop/src/model";

export type ScreenUse = "allow" | "ask" | "off";

type BotRun = "chat" | "asked" | "unattended" | "connector" | "team" | "controller";
type Kit = {
  ompTools?: string; approval?: "always-ask" | "yolo"; approvalUi: boolean;
  builtins: "all" | "web" | "none"; access: "full" | "ask"; web: boolean; shell: boolean; screen: ScreenUse; changes: boolean;
};

const unattendedShell = true;
const reads = "read,grep,glob";
const writes = ",edit,write,bash";

export function botRun(manager: boolean, inbound: boolean, direct: boolean, team: boolean, asked = false): BotRun {
  return manager ? "controller" : team ? "team" : inbound ? "connector" : direct ? "chat" : asked ? "asked" : "unattended";
}

export function botKit(run: BotRun, permission: Bot["permission"], desktopForBots = false,
  { direct = false, interactiveHost = false, automation = false, teamWeb = false } = {}): Kit {
  const full = permission === "full";
  const approval = full ? "yolo" : "always-ask";
  if (run === "chat" || run === "asked" || run === "unattended") {
    // A voice or bot-to-bot turn comes from the owner but shows no card of its own.
    const watched = run === "chat";
    const shell = watched ? permission !== "read-only" : full && unattendedShell;
    const approvalUi = watched && (shell || interactiveHost);
    return {
      ompTools: reads + (shell ? writes : "") + ",web_search" + (watched && shell && desktopForBots ? ",eval" : ""),
      // With no card to answer, an approval would wait for nobody: the reads run and a change is
      // still refused by the desktop tool's own read-only rule and its per-change approval.
      approval: watched && approvalUi ? approval : "yolo", approvalUi,
      builtins: shell ? "all" : "web", web: true, shell,
      // Nobody can answer a harness approval in a run with no card, so it must never raise one. A change
      // is still guarded by the desktop tool's own read-only rule and its per-change approval.
      access: !approvalUi || full ? "full" : "ask",
      // The owner asked out loud, so a voice turn may look at the screen once they allow it, but it
      // cannot change anything: nobody is there to undo it.
      screen: run === "unattended" ? "off" : "ask", changes: watched,
    };
  }
  const shell = run === "team" && direct && permission !== "read-only";
  const research = run === "team" && teamWeb;
  const approvalUi = shell || (run !== "connector" && direct && interactiveHost);
  return {
    ompTools: shell ? reads + writes + (desktopForBots ? ",eval" : "") : research ? "web_search" : undefined,
    approval: shell || !research && approvalUi ? approval : !research && automation ? "yolo" : undefined, approvalUi,
    builtins: shell ? "all" : research ? "web" : "none", web: teamWeb, shell,
    access: !approvalUi || full ? "full" : "ask", screen: "off", changes: false,
  };
}

/** How a bot without desktop tools should go about a task. */
export const plainLadder = (kit: Pick<Kit, "shell" | "web">) =>
  [kit.shell && "Use bash and file reads for system facts and files.", kit.web && "Use web tools for the web."].filter(Boolean).join(" ");
