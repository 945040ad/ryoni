import { PlayIcon } from "@phosphor-icons/react";
import { Button } from "../ui/button";
import { failureSummary } from "../task-flow-api";

/** Why a run stopped, in one plain sentence, and the way back on. */
export function RunFailure({ text = "", paused, retry, resume, doctor }: {
  text?: string;
  /** The bot is held, which is the reason nothing ran. */
  paused?: boolean;
  retry?: () => void;
  resume?: () => void;
  doctor?: () => void;
}) {
  const summary = failureSummary(text);
  return <div className="run-failure">
    <p>{paused ? "This bot is paused." : summary}</p>
    {(paused ? resume : retry || doctor) && <span className="run-failure-actions">
      {paused ? <Button size="compact" variant="outline" onClick={resume}><PlayIcon weight="fill" /> Resume</Button>
        : <>
          {retry && <Button size="compact" variant="outline" onClick={retry}>Try again</Button>}
          {doctor && <Button size="compact" variant="outline" onClick={doctor}>Open Doctor</Button>}
        </>}
    </span>}
    {text.trim() && text.trim() !== summary && <details>
      <summary>Technical details</summary>
      <code>{text}</code>
    </details>}
  </div>;
}
