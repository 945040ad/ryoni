import { FolderSimpleIcon, GitBranchIcon, RectangleDashedIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

type Receive = (image?: string) => void;
const waiting = new Map<string, Set<Receive>>();
const cache = new Map<string, { until: number; image?: string }>();
let working = false;

// Environment switches reload the renderer. Never persist project artwork with the workspace.
async function loadVisible() {
  const engine = window.ryoni?.engine;
  while (waiting.size) {
    const paths = [...waiting.keys()].slice(0, 12);
    const host = window.ryoni?.currentEnvironment?.()?.id ?? "";
    const key = (path: string) => host + "\0" + path;
    const missing = paths.filter(path => (cache.get(key(path))?.until ?? 0) <= Date.now());
    if (missing.length && engine) {
      const reply = await engine({ op: "omp-project-artwork", paths: missing }).catch(() => undefined);
      for (const path of missing) {
        const data = reply?.ompProjectArtwork?.[path];
        const image = typeof data === "string" && data.startsWith("data:image/png;base64,") ? data : undefined;
        cache.set(key(path), { image, until: Date.now() + (image ? 300_000 : 30_000) });
        if (cache.size > 256) cache.delete(cache.keys().next().value!);
      }
    }
    for (const path of paths) {
      waiting.get(path)?.forEach(receive => receive(cache.get(key(path))?.image));
      waiting.delete(path);
    }
  }
  working = false;
}

function Artwork({ path, size, repository }: { path: string; size: number; repository: boolean }) {
  const Fallback = repository ? GitBranchIcon : FolderSimpleIcon;
  const [image, setImage] = useState<string>();
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!window.ryoni?.engine) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      const listeners = waiting.get(path) ?? new Set<Receive>();
      listeners.add(setImage);
      waiting.set(path, listeners);
      if (!working) {
        working = true;
        window.setTimeout(loadVisible, 10);
      }
    });
    observer.observe(mark.current!);
    return () => {
      observer.disconnect();
      const listeners = waiting.get(path);
      listeners?.delete(setImage);
      if (!listeners?.size) waiting.delete(path);
    };
  }, [path]);
  return <span ref={mark} aria-hidden="true" className="omp-project-mark omp-project-icon" style={{ width: size, height: size, flex: "none" }}>
    {image ? <img src={image} alt="" draggable={false} onError={() => setImage(undefined)} /> : <Fallback size={size} />}
  </span>;
}

export function ProjectIcon({ path, size = 16, repository = false }: { path: string | null; size?: number; repository?: boolean }) {
  return path === null ? <RectangleDashedIcon size={15} aria-hidden="true" /> : <Artwork key={path} path={path} size={size} repository={repository} />;
}
