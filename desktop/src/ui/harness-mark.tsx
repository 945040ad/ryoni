// The OpenCode and Pi glyphs come from Orca, MIT. See licenses/orca-MIT.txt.
import { PlugsConnectedIcon } from "@phosphor-icons/react";
import type { HarnessId } from "../harness/harness-api";
import { OmpMark } from "./omp-mark";
import { ProviderMark } from "./provider-mark";

export function HarnessMark({ harness = "omp", size = 14 }: { harness?: HarnessId; size?: number }) {
  if (harness === "omp") return <OmpMark size={size} />;
  if (harness === "ryoni") return <span className="ryoni-mark" aria-hidden="true" style={{ width: size, height: size }} />;
  if (harness === "claude" || harness === "codex") return <ProviderMark provider={harness === "claude" ? "anthropic" : "openai"} size={size} />;
  if (harness === "acp") return <PlugsConnectedIcon aria-hidden="true" size={size} />;
  // little-coder has no logo of its own.
  if (harness === "little-coder") return <span className="provider-initial" aria-hidden="true" style={{ width: size, height: size, fontSize: size * .62 }}>lc</span>;
  return harness === "pi" ? <svg aria-hidden="true" width={size} height={size} viewBox="110 110 580 580" fill="currentColor">
    <path fillRule="evenodd" d="M165.29 165.29H517.36V400H400V517.36H282.65V634.72H165.29ZM282.65 282.65V400H400V282.65Z" /><path d="M517.36 400H634.72V634.72H517.36Z" />
  </svg> : <svg aria-hidden="true" width={size} height={size} viewBox="76 76 360 360" fill="currentColor">
    <path d="M320 224V352H192V224H320Z" fillOpacity=".28" /><path fillRule="evenodd" d="M384 416H128V96H384V416ZM320 160H192V352H320V160Z" />
  </svg>;
}
