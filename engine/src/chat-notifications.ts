import { execFile } from "node:child_process";
import { parseRyoniChatLink, ryoniChatLink, type RyoniChatLink } from "../../desktop/src/chat-links-api";
import type { AlertMode } from "../../desktop/src/model";
import { openDesktopApp } from "./ryoku-native";

export function chatNotifications(enabled: boolean, mode: () => AlertMode | undefined) {
  const pending = new Map<string, ReturnType<typeof execFile>>();
  let viewed: { id: string; until: number } | undefined;
  return {
    view(id?: string) {
      viewed = id && /^[a-z0-9:-]{1,90}$/i.test(id) ? { id, until: Date.now() + 35_000 } : undefined;
    },
    send(link: RyoniChatLink, kind: "finished" | "attention" | "failed") {
      const setting = mode();
      if (!enabled || setting === "off" || setting === "sound" || pending.size >= 8
        || viewed?.id === link.id && viewed.until > Date.now()) return;
      const url = ryoniChatLink(link);
      if (!parseRyoniChatLink(url)) return;
      const key = `${kind}:${url}`;
      if (pending.has(key)) return;
      const title = kind === "attention" ? "A chat needs you" : kind === "failed" ? "A chat could not finish" : "A chat finished";
      const args = ["--app-name=Ryoni", "--expire-time=30000", "-A", "open=Open chat"];
      if (setting === "both") args.push("--hint=boolean:suppress-sound:true");
      // Titles are fixed. Never put a prompt, file path or approval details on the lock screen.
      const child = execFile("notify-send", [...args, "--", title], { timeout: 60_000, maxBuffer: 4096, killSignal: "SIGKILL" }, (error, stdout) => {
        if (pending.get(key) !== child) return;
        pending.delete(key);
        if (!error && stdout.trim() === "open") void openDesktopApp("ryoku-ryoni", [url]).catch(() => undefined);
      });
      pending.set(key, child);
    },
    close() {
      for (const child of pending.values()) child.kill("SIGKILL");
      pending.clear();
    },
  };
}
