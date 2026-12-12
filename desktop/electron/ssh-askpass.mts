import { createConnection } from "node:net";

const socket = process.env.RYONI_SSH_ASKPASS_SOCKET;
if (!socket) process.exit(1);
const text = process.argv[2] ?? "SSH authentication";
const hostCheck = /^The authenticity of host /m.test(text) && /key fingerprint is:/i.test(text) &&
  /Are you sure you want to continue connecting \(yes\/no/i.test(text);
const connect = createConnection(socket);
connect.on("error", () => process.exit(1));
connect.once("connect", () => connect.write(JSON.stringify({
  text,
  confirm: hostCheck || process.env.SSH_ASKPASS_PROMPT === "confirm",
}) + "\n"));

let response = "";
connect.setEncoding("utf8");
connect.on("data", chunk => {
  response += chunk;
  if (response.length > 8192) process.exit(1);
});
connect.on("end", () => {
  try {
    const answer: unknown = JSON.parse(response);
    if (typeof answer !== "string" || /[\r\n\0]/.test(answer)) process.exit(1);
    process.stdout.write(answer + "\n");
    connect.end();
  } catch { process.exit(1); }
});
