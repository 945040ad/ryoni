import { Tooltip } from "@base-ui/react/tooltip";
import { CoinsIcon as Coins } from "@phosphor-icons/react";
import type { ChatUsage } from "../usage-api";
import "./chat-usage.css";

const tokens = new Intl.NumberFormat();

function price(value: number) {
  if (value > 0 && value < .0001) return "<$0.0001";
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: value < .01 ? 4 : 2 }).format(value);
}

export function ChatUsageBadge({ usage }: { usage?: ChatUsage }) {
  const totals = usage?.totals;
  const amount = totals ? price(totals.cost) : "—";
  const current = usage?.contextTokens === undefined ? "Unavailable" : `${tokens.format(usage.contextTokens)}${usage.contextLimit ? ` / ${tokens.format(usage.contextLimit)}` : ""}`;
  return <Tooltip.Root>
    <Tooltip.Trigger className="chat-usage-badge" aria-label={totals ? `Conversation usage. Recorded cost ${amount}` : "Conversation usage"}>
      <Coins size={13} /><span>{amount}</span>
    </Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Positioner className="chat-usage-positioner" side="bottom" align="start" sideOffset={6} collisionPadding={10}>
      <Tooltip.Popup className="chat-usage-popover">
        <strong>Conversation usage</strong>
        <dl>
          <div><dt>Recorded cost</dt><dd>{totals ? amount : "Unavailable"}</dd></div>
          <div><dt>Context tokens</dt><dd>{current}</dd></div>
          <div><dt>Before last compaction</dt><dd>{usage?.beforeCompaction === undefined ? "—" : tokens.format(usage.beforeCompaction)}</dd></div>
          <div className="chat-usage-total"><dt>Total tokens</dt><dd>{totals ? tokens.format(totals.tokens) : "Unavailable"}</dd></div>
          {totals && <>
            <div><dt>Input / output</dt><dd>{tokens.format(totals.input)} / {tokens.format(totals.output)}</dd></div>
            <div><dt>Cache read / write</dt><dd>{tokens.format(totals.cacheRead)} / {tokens.format(totals.cacheWrite)}</dd></div>
          </>}
        </dl>
      </Tooltip.Popup>
    </Tooltip.Positioner></Tooltip.Portal>
  </Tooltip.Root>;
}
