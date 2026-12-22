import { createContext, useContext, useEffect, useState } from "react";
import { followsDesktop, nativePollMs, type RyokuNativeStatus, type RyokuPreferences } from "./ryoku-native-api";
import "./ryoku-native.css";

export const RyokuHost = createContext<{ status?: RyokuNativeStatus; machines: boolean }>({ machines: false });
export const useRyokuHost = () => useContext(RyokuHost);

export function useRyokuNative(preferences: RyokuPreferences | undefined, theme: "light" | "dark") {
  const [status, setStatus] = useState<RyokuNativeStatus>();
  const [ready, setReady] = useState(false);
  const follow = followsDesktop(preferences);
  useEffect(() => {
    let canceled = false;
    let pending = false;
    let streaming = false;
    let timer: number | undefined;
    function update(next?: RyokuNativeStatus) {
      if (!canceled) {
        setStatus(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
        setReady(true);
      }
    }
    async function refresh() {
      if (pending || streaming || document.hidden) return;
      pending = true;
      try {
        const result = await window.ryoni?.engine({ op: "ryoku-native", look: follow });
        if (!streaming) update(result?.ryokuNative);
      } catch { if (!streaming) update(undefined); }
      finally { pending = false; }
    }
    const fallback = () => {
      if (canceled || timer !== undefined) return;
      void refresh();
      timer = window.setInterval(() => void refresh(), nativePollMs);
    };
    fallback();
    const unwatch = follow ? window.ryoni?.watchRyokuLook?.(next => {
      if (canceled) return;
      streaming = !!next;
      if (!next) { fallback(); return; }
      window.clearInterval(timer);
      timer = undefined;
      update(next);
    }) : undefined;
    document.addEventListener("visibilitychange", refresh);
    return () => { canceled = true; unwatch?.(); window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [follow]);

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
  return { status, ready, machines: !!(preferences?.machines && status?.shell && status.ryoport) };
}
