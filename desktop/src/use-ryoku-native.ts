import { createContext, useContext, useEffect, useState } from "react";
import { followsDesktop, nativePollMs, type RyokuNativeStatus, type RyokuPreferences } from "./ryoku-native-api";
import "./ryoku-native.css";

export const RyokuHost = createContext<{ status?: RyokuNativeStatus; machines: boolean }>({ machines: false });
export const useRyokuHost = () => useContext(RyokuHost);

export function useRyokuNative(preferences: RyokuPreferences | undefined, theme: "light" | "dark") {
  const [status, setStatus] = useState<RyokuNativeStatus>();
  const follow = followsDesktop(preferences);
  const shell = !!status?.shell;
  useEffect(() => {
    let canceled = false;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await window.ryoni?.engine({ op: "ryoku-native", look: follow });
        if (!canceled) setStatus(previous => JSON.stringify(previous) === JSON.stringify(result?.ryokuNative) ? previous : result?.ryokuNative);
      } catch { if (!canceled) setStatus(undefined); }
      finally { pending = false; }
    }
    void refresh();
    // following is the default, so only a machine that runs the shell asks often
    const timer = window.setInterval(() => void refresh(), nativePollMs({ shell, follow, machines: !!preferences?.machines }));
    document.addEventListener("visibilitychange", refresh);
    return () => { canceled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [follow, shell, preferences?.machines]);

  const look = follow && status?.shell ? status.look : undefined;
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", look?.dark ?? theme === "dark");
    if (!look) return;
    root.dataset.ryokuLook = look.design;
    if (look.reduceMotion) root.dataset.ryokuReducedMotion = "true";
    const applied: string[] = [];
    for (const [key, value] of Object.entries(look.variables)) {
      if (!/^--[a-z0-9-]+$/.test(key) || !/^(#[0-9a-f]{8}|[0-9.]+(px|%|ms)|cubic-bezier\((-?[0-9.]+, ){3}-?[0-9.]+\))$/.test(value)) continue;
      root.style.setProperty(key, value);
      applied.push(key);
    }
    return () => {
      for (const key of applied) root.style.removeProperty(key);
      delete root.dataset.ryokuLook;
      delete root.dataset.ryokuReducedMotion;
    };
  }, [look, theme]);
  return { status, machines: !!(preferences?.machines && status?.shell && status.ryoport) };
}
