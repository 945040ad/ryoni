import { ArrowRightIcon as ArrowRight, GitForkIcon as GitFork } from "@phosphor-icons/react";
import { displayOmpTitle, type OmpChat } from "../../chat/chat-api";
import { Tooltip } from "../../ui/tooltip";
import "./fork-origin.css";

export function OmpForkOrigin({ origin, open }: { origin?: OmpChat["forkedFrom"]; open?: (id: string) => void }) {
  if (!origin) return null;
  const source = displayOmpTitle(origin.title);
  const content = <>
    <GitFork size={13} aria-hidden="true" />
    <span>Forked from</span>
    <strong className="omp-fork-source">{source}</strong>
    {open && <ArrowRight size={12} aria-hidden="true" />}
  </>;
  return <div className="omp-fork-origin">
    {open ? <Tooltip label={source} target={<button type="button" className="omp-fork-label"
      aria-label={`Open source conversation ${source}`} onClick={() => open(origin.id)}>{content}</button>} />
      : <span className="omp-fork-label">{content}</span>}
  </div>;
}
