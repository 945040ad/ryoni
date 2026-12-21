import { GlobeHemisphereWestIcon as Globe2, StarIcon as Star } from "@phosphor-icons/react";
import { SourceLink } from "./message-link";
import { hostOf, money, useLocalImage, useLocalPicture } from "./transcript";
import type { OmpActivity, OmpPick } from "../../chat/transcript-api";
import "./picks.css";

/**
 * The picks are the answer, so they sit above it instead of behind a fold. A picture comes from the
 * engine cache only. Most listings have none, and those cards are short: a row with the site's mark and
 * host, not a tall empty well. A price the page never listed says so.
 */
function PickCard({ pick }: { pick: OmpPick }) {
  const shot = useLocalPicture(pick.image);
  // The shape comes from the reference the engine sent, so a pick with a picture is a well from the first paint.
  const well = !!pick.image && !shot.failed;
  const mark = useLocalImage(well ? undefined : pick.favicon);
  const cost = money(pick);
  const remembered = cost !== undefined && pick.priceSource === "model";
  const host = pick.url ? hostOf(pick.url) : "";
  const badge = pick.badge && <b className="omp-pick-badge">{pick.badge}</b>;
  const body = <>
    {well
      ? <span className="omp-pick-shot">{shot.source ? <img src={shot.source} alt="" decoding="async" />
        : <Globe2 size={20} aria-hidden="true" />}{badge}</span>
      : (host || badge) && <span className="omp-pick-top">
        {!!host && (mark ? <img className="omp-pick-mark" src={mark} alt="" decoding="async" />
          : <Globe2 className="omp-pick-mark" size={13} aria-hidden="true" />)}
        {!!host && <small>{host}</small>}
        {badge}
      </span>}
    <span className="omp-pick-text">
      <span className="omp-pick-name">{pick.name}</span>
      {(cost || pick.rating !== undefined) && <span className="omp-pick-facts">
        {cost && <strong className={remembered ? "omp-pick-guess" : undefined}
          title={remembered || !pick.priceSource ? undefined : `Listed on ${pick.priceSource}`}
        >{remembered ? `about ${cost}` : cost}</strong>}
        {remembered && <span className="omp-pick-note">not checked</span>}
        {pick.rating !== undefined && <span className="omp-pick-rating"><Star size={11} aria-hidden="true" />{pick.rating.toFixed(1)}</span>}
      </span>}
      <span className="omp-pick-why">{pick.why}</span>
      {!!host && well && <small>{host}</small>}
    </span>
  </>;
  return <li className={well ? "omp-pick" : "omp-pick omp-pick-compact"}>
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
