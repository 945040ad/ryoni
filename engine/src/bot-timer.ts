import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { UserTimer } from "../../desktop/src/bot-automation-api";
import type { Bot } from "../../desktop/src/model";
import { OmpError } from "./harness/omp/client";

const exec = promisify(execFile);
const stamp = /^\w{3} (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.\d+)?(?: .*)?$/;

function timestamp(value?: string) {
  const parts = value?.match(stamp);
  const at = parts && new Date(`${parts[1]}T${parts[2]}`).getTime();
  return typeof at === "number" && Number.isFinite(at) ? at : undefined;
}

async function properties(unit: string, keys: string[]) {
  const { stdout } = await exec("systemctl", ["--user", "--no-pager", "show", ...keys.flatMap(key => ["--property", key]), "--", unit],
    { timeout: 1800, maxBuffer: 32768, env: { ...process.env, LC_ALL: "C" } });
  return Object.fromEntries(stdout.split("\n").flatMap(line => {
    const split = line.indexOf("=");
    return split > 0 ? [[line.slice(0, split), line.slice(split + 1)]] : [];
  }));
}

export async function readBotTimer(bot?: Bot): Promise<UserTimer | undefined> {
  if (!bot || !/^[a-z][a-z0-9-]{0,47}$/.test(bot.id) || !/^[a-z][a-z0-9 _-]{0,47}$/i.test(bot.name)) return;
  const unit = `${bot.id}.timer`;
  try {
    const timer = await properties(unit, ["Id", "LoadState", "ActiveState", "Description", "FragmentPath", "TimersCalendar", "Triggers", "LastTriggerUSec", "NextElapseUSecRealtime"]);
    const config = process.env.XDG_CONFIG_HOME && isAbsolute(process.env.XDG_CONFIG_HOME) ? process.env.XDG_CONFIG_HOME : join(homedir(), ".config");
    // Pair only bot-named local user units whose description names this bot.
    if (timer.Id !== unit || timer.LoadState !== "loaded" || timer.FragmentPath !== join(config, "systemd", "user", unit)
      || !timer.Description?.toLowerCase().split(/[^a-z0-9_-]+/).includes(bot.name.toLowerCase()) || timer.Triggers !== `${bot.id}.service`) return;
    const service = await properties(`${bot.id}.service`, ["Description", "Result", "ExecMainExitTimestamp"]).catch(() => ({} as Record<string, string>));
    return { unit, title: service.Description || timer.Description, active: timer.ActiveState === "active",
      rule: timer.TimersCalendar?.match(/OnCalendar=(.+?)\s*;/)?.[1], nextAt: timestamp(timer.NextElapseUSecRealtime),
      lastAt: timestamp(timer.LastTriggerUSec) ?? timestamp(service.ExecMainExitTimestamp), result: service.Result };
  } catch { return undefined; }
}

export async function setBotTimer(bot: Bot | undefined, active: boolean) {
  const timer = await readBotTimer(bot);
  if (!timer) throw new OmpError("This bot’s user timer is unavailable.");
  try {
    await exec("systemctl", ["--user", "--no-pager", active ? "enable" : "disable", "--now", "--", timer.unit],
      { timeout: 8000, maxBuffer: 32768 });
  } catch { throw new OmpError(`Could not ${active ? "resume" : "pause"} the user timer.`); }
  return await readBotTimer(bot);
}
