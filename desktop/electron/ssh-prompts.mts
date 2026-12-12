import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { quote as shellQuote } from "./ssh-remote.mjs";
import { fileURLToPath } from "node:url";

export type SshPrompt = { id: string; text: string; confirm: boolean };
export type PromptForSsh = (text: Omit<SshPrompt, "id">) => Promise<string | null>;
const entry = fileURLToPath(new URL("./ssh-askpass.mjs", import.meta.url));

export function interactivePrompts(send: (prompt: SshPrompt) => void) {
  const pending = new Map<string, (answer: string | null) => void>();
  return {
    ask: (prompt: Omit<SshPrompt, "id">) => new Promise<string | null>(resolve => {
      const id = randomUUID();
      const timer = setTimeout(() => respond(null), 100_000);
      function respond(answer: string | null) {
        clearTimeout(timer);
        pending.delete(id);
        resolve(answer);
      }
      pending.set(id, respond);
      send({ id, ...prompt });
    }),
    answer(id: string, answer: string | null) { pending.get(id)?.(answer); },
    close() { for (const respond of pending.values()) respond(null); },
  };
}

export async function sessionAskpass(directory: string, ask: PromptForSsh, cancel: () => void) {
  const socket = join(directory, "prompt");
  const helper = join(directory, "askpass");
  const connections = new Set<Socket>();
  let promptActive = false;

  await writeFile(helper, "#!/bin/sh\nexec node " + shellQuote(entry) + ' "$@"\n', { mode: 0o700, flag: "wx" });
  const server = createServer(connection => {
    connections.add(connection);
    connection.setEncoding("utf8");
    connection.on("error", () => connection.destroy());
    connection.on("close", () => connections.delete(connection));
    let input = "";
    const receive = (chunk: string) => {
      input += chunk;
      if (input.length > 8192) { connection.end("null"); return; }
      if (!input.includes("\n")) return;
      connection.off("data", receive);
      try {
        const value = JSON.parse(input) as { text?: unknown; confirm?: unknown };
        if (promptActive || typeof value.text !== "string") { connection.end("null"); return; }
        promptActive = true;
        void ask({ text: value.text.slice(0, 3500), confirm: value.confirm === true }).then(
          answer => {
            if (answer === null) connection.end("null", cancel);
            else connection.end(JSON.stringify(answer));
          },
          () => connection.end("null", cancel),
        ).finally(() => { promptActive = false; });
      } catch { connection.end("null"); }
    };
    connection.on("data", receive);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socket, () => { server.off("error", reject); resolve(); });
  });
  return {
    env: { ...process.env, LC_ALL: "C", SSH_ASKPASS: helper, SSH_ASKPASS_REQUIRE: "force", RYONI_SSH_ASKPASS_SOCKET: socket, DISPLAY: process.env.DISPLAY || "ryoni" },
    close() { for (const connection of connections) connection.destroy(); server.close(); },
  };
}
