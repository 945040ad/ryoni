import { useEffect, useState } from "react";

type Highlighter = typeof import("./highlight");
let loaded: Highlighter | undefined;

/** Loads the highlighter on first use. Code shows as plain text until then. */
export function useHighlighter() {
  const [module, setModule] = useState(loaded);
  useEffect(() => {
    if (loaded) return;
    let active = true;
    void import("./highlight").then(value => { loaded = value; if (active) setModule(value); });
    return () => { active = false; };
  }, []);
  return module;
}
