import { failureSummary } from "../task-flow-api";

export function RunFailure({ text = "" }: { text?: string }) {
  const summary = failureSummary(text);
  return <div className="run-failure">
    <p>{summary}</p>
    {text.trim() && text.trim() !== summary && <details>
      <summary>Technical details</summary>
      <code>{text}</code>
    </details>}
  </div>;
}
