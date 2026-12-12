import { useSyncExternalStore } from "react";
import { environmentStorageKey } from "./ssh-environment-api";

export const voiceDictionaryMaxLength = 4000;
const maxEntries = 100;
const dictionaries = new Map<string, string>();
const subscribers = new Set<() => void>();

function snapshot(key: string) {
  if (!key) return "";
  if (!dictionaries.has(key)) {
    let saved = "";
    try { saved = localStorage.getItem(key)?.slice(0, voiceDictionaryMaxLength) ?? ""; } catch { /* Keep the window's dictionary available. */ }
    dictionaries.set(key, saved);
  }
  return dictionaries.get(key) ?? "";
}

function subscribe(notify: () => void) { subscribers.add(notify); return () => { subscribers.delete(notify); }; }

export function useVoiceProjectDictionary(project?: string) {
  const key = project ? `${environmentStorageKey("ryoni.voice.project.v1")}:${encodeURIComponent(project)}` : "";
  const dictionary = useSyncExternalStore(subscribe, () => snapshot(key), () => "");

  function update(text: string) {
    if (!key) return;
    const value = text.slice(0, voiceDictionaryMaxLength);
    dictionaries.set(key, value);
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch { /* Keep the window's dictionary available. */ }
    for (const notify of subscribers) notify();
  }

  return { dictionary, update };
}

export function applyVoiceDictionary(text: string, device?: string, project?: string) {
  const terms = new Map<string, { alias: string; preferred: string }>();
  for (const dictionary of [project, device]) {
    for (const line of (dictionary ?? "").slice(0, voiceDictionaryMaxLength).split("\n")) {
      if (terms.size >= maxEntries) break;
      const separator = line.indexOf("=");
      if (separator < 1) continue;
      const alias = line.slice(0, separator).trim().replace(/\s+/g, " ");
      const preferred = line.slice(separator + 1).trim();
      if (alias && preferred && !terms.has(alias.toLowerCase())) terms.set(alias.toLowerCase(), { alias, preferred });
    }
  }
  if (!terms.size) return text;
  const ordered = [...terms.values()].sort((a, b) => b.alias.length - a.alias.length);
  const alternatives = ordered.map(({ alias }, index) => `(?<a${index}>${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+")})`).join("|");
  const expression = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "giu");
  return text.replace(expression, (match: string, ...parts: unknown[]) => {
    const captures = parts.at(-1) as Record<string, string | undefined>;
    const key = Object.keys(captures).find(name => captures[name] !== undefined);
    return key === undefined ? match : ordered[Number(key.slice(1))].preferred;
  });
}
