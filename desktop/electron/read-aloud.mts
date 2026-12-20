import { execFile } from "node:child_process";
import { accessSync, constants } from "node:fs";

const program = "/usr/bin/espeak-ng";

export function canReadAloud() {
  try { accessSync(program, constants.X_OK); return true; }
  catch { return false; }
}

/** Synthesize one short passage, keeping the text out of command arguments, files and logs. */
export async function speechWave(text: string, language: string, speed: number, signal: AbortSignal) {
  if (typeof text !== "string" || !text.trim() || text.length > 700 || typeof language !== "string"
    || !/^[a-z]{2,3}(-[a-z]{2,4})?(\+[fm]3)?$/.test(language) || ![140, 165, 195, 220].includes(speed)) throw new Error("Invalid speech settings.");
  signal.throwIfAborted();
  const wav = await new Promise<Buffer>((resolve, reject) => {
    const child = execFile(program, ["--stdin", "--stdout", "-b", "1", "-v", language, "-s", String(speed)],
      { signal, encoding: "buffer", timeout: 12_000, maxBuffer: 10 * 1024 * 1024 }, (error, data) => {
        if (error) reject(new Error("Could not prepare local audio."));
        else resolve(data);
      });
    child.stdin?.on("error", () => {}).end(text.replace(/[\x00-\x08\x0b-\x1f]/g, " "));
  });
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 36, 40) !== "data")
    throw new Error("Could not read the synthesized audio.");
  // On a pipe eSpeak writes placeholder lengths. Give the player an exact duration.
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  return Uint8Array.from(wav).buffer;
}
