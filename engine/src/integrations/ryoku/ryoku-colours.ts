import { watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { RyokuColours } from "../../../../desktop/src/integrations/ryoku/ryoku-native-api";
import { record } from "../../harness/adapter";

const folders = () => [join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "ryoku"),
  join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ryoku")] as const;
const read = async (file: string) => record(await readFile(file, "utf8").then(text => JSON.parse(text) as unknown).catch(() => undefined));
const hex = (value: unknown) => typeof value === "string" ? /^#[0-9a-f]{6}/i.exec(value)?.[0].toLowerCase() : undefined;
const light = (colour: string) => [.299, .587, .114].reduce((sum, part, i) => sum + part * parseInt(colour.slice(1 + i * 2, 3 + i * 2), 16), 0) > 127.5;

// Ryoku's own colours, and the accent of the editions that replace the sun with one of theirs.
const signature = { dark: "#161514", light: "#f0eeec", accent: "#ce5e32" };
const editions: Record<string, string> = { fedora: "#6ea5cf", nixos: "#9299d3", void: "#6daf8c" };
async function edition() {
  const release = await readFile("/etc/os-release", "utf8").catch(() => "");
  const ids = ["ID", "ID_LIKE"].flatMap(key => new RegExp(`^${key}=["']?([^"'\\n]*)`, "m").exec(release)?.[1].toLowerCase().split(" ") ?? []);
  return ids.map(id => editions[id]).find(Boolean);
}

/** What Ryoni takes from the desktop, out of the files the Ryoku shell keeps its theme in. */
export async function ryokuColours(): Promise<RyokuColours> {
  const [config, cache] = folders();
  const [shell, theme, matugen, wallpaper] = await Promise.all([join(config, "shell.json"), join(config, "theme.json"),
    join(config, "matugen.json"), join(cache, "colors.json")].map(read));
  const look = record(shell.theme), named = record(shell.themePalette);
  const design = typeof look.design === "string" ? look.design : "lithic";
  const reduceMotion = record(look.motion).reduce === true;
  if (look.colours === "wallpaper") {
    const role = (name: string) => hex(named[name]) ?? (theme.followWallpaper === false ? undefined : hex(wallpaper[name]));
    const surface = role("surface");
    if (surface) return { design, reduceMotion, dark: !light(surface), surface, accent: role("primary") ?? signature.accent };
  }
  const desk = hex(wallpaper.surface);
  const dark = look.colours === "wallpaper" || (matugen.mode === "dark" || matugen.mode === "light" ? matugen.mode === "dark" : !desk || !light(desk));
  return { design, reduceMotion, dark, surface: dark ? signature.dark : signature.light, accent: await edition() ?? signature.accent };
}

/** Calls back soon after the desktop writes one of its theme files. */
export function onRyokuColours(changed: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watchers = folders().flatMap(folder => {
    try {
      return [watch(folder, { persistent: false }, (_event, name) => {
        if (name && !["shell.json", "theme.json", "matugen.json", "colors.json"].includes(name)) return;
        clearTimeout(timer);
        timer = setTimeout(changed, 80);
      }).on("error", () => { /* The slow check carries on alone. */ })];
    } catch { return []; }
  });
  return () => { clearTimeout(timer); for (const watcher of watchers) watcher.close(); };
}
