import { GlobeHemisphereWestIcon as Globe2, StarIcon as Star } from "@phosphor-icons/react";
import { SourceLink } from "./message-link";
import { hostOf, money, useLocalImage } from "./transcript";
import type { OmpActivity, OmpPick } from "../../chat/transcript-api";
import "./picks.css";

/**
 * The picks are the answer, so they sit above it instead of behind a fold. A picture comes from the
 * engine cache only; a pick without one keeps its card, and so does one whose page the chat may not
 * open, which then reads as a card rather than a link.
 */
function PickCard({ pick }: { pick: OmpPick }) {
  const thumb = useLocalImage(pick.image);
  const cost = money(pick);
  const body = <>
    <span className="omp-pick-shot">
      {thumb ? <img src={thumb} alt="" decoding="async" /> : <Globe2 size={20} aria-hidden="true" />}
      {pick.badge && <b className="omp-pick-badge">{pick.badge}</b>}
    </span>
    <span className="omp-pick-text">
      <span className="omp-pick-name">{pick.name}</span>
      {(cost || pick.rating !== undefined) && <span className="omp-pick-facts">
        {cost && <strong>{cost}</strong>}
        {pick.rating !== undefined && <span className="omp-pick-rating"><Star size={11} aria-hidden="true" />{pick.rating.toFixed(1)}</span>}
      </span>}
      <span className="omp-pick-why">{pick.why}</span>
      {pick.url && <small>{hostOf(pick.url)}</small>}
    </span>
  </>;
  return <li className="omp-pick">
    {pick.url ? <SourceLink url={pick.url} title={pick.name}>{body}</SourceLink>
      : <div className="omp-source-button">{body}</div>}
  </li>;
}

export function PickCards({ row }: { row: OmpActivity }) {
  const picks = row.picks ?? [];
  if (!picks.length) return null;
  const title = row.summary ?? "Picks";
  return <li className="omp-activity-item omp-picks-item">
    <div className="omp-picks">
      <div className="omp-picks-head">
        <strong title={title}>{title}</strong>
        <small>{picks.length} {picks.length === 1 ? "option" : "options"}</small>
      </div>
      <ul className="omp-picks-grid" aria-label={title}>
        {picks.map((pick, index) => <PickCard key={pick.url ?? `${pick.name}:${index}`} pick={pick} />)}
      </ul>
    </div>
  </li>;
}
