import { GlobeHemisphereWestIcon as Globe2, StarIcon as Star } from "@phosphor-icons/react";
import { useId } from "react";
import { readWhen } from "../../lib/relative-time";
import { SourceLink } from "./message-link";
import { hostOf, money, sourceLetter, SourceMark, useLocalPicture } from "./transcript";
import type { OmpActivity, OmpPick } from "../../chat/transcript-api";
import "./picks.css";

/**
 * The picks are the answer, so they sit above it instead of behind a fold. A picture comes from the
 * engine cache only. Most listings have none, and those cards are short: a row with the site's mark and
 * host, not a tall empty well. A price the page never listed says so.
 */
function PickCard({ pick }: { pick: OmpPick }) {
  const id = useId();
  const shot = useLocalPicture(pick.image);
  // The shape comes from the reference the engine sent, so a pick with a picture is a well from the first paint.
  const well = !!pick.image && !shot.failed;
  const cost = money(pick);
  const remembered = cost !== undefined && pick.priceSource === "model";
  const host = pick.url ? hostOf(pick.url) : "";
  const badge = pick.badge && <b className="omp-pick-badge">{pick.badge}</b>;
  const checked = !remembered && pick.priceSource ? `Listed on ${pick.priceSource}` : "";
  const since = readWhen(pick.readAt);
  const listed = [checked, since].filter(Boolean).join(" · ");
  const hasFacts = !!cost || pick.rating !== undefined;
  const describedBy = [hasFacts && `${id}-facts`, listed && `${id}-listed`, `${id}-why`].filter(Boolean).join(" ");
  const body = <>
    {well
      ? <span className="omp-pick-shot">{shot.source ? <img src={shot.source} alt="" decoding="async" />
        : <Globe2 size={20} aria-hidden="true" />}{badge}</span>
      : (host || badge) && <span className="omp-pick-top">
        {!!host && <SourceMark image={pick.favicon} letter={sourceLetter(host)} />}
        {!!host && <small>{host}</small>}
        {badge}
      </span>}
    <span className="omp-pick-text">
      <span className="omp-pick-name">{pick.name}</span>
      {hasFacts && <span className="omp-pick-facts" id={`${id}-facts`}>
        {cost && <strong className={remembered ? "omp-pick-guess" : undefined}>{remembered ? `about ${cost}` : cost}</strong>}
        {remembered && <span className="omp-pick-note">not checked</span>}
        {pick.rating !== undefined && <span className="omp-pick-rating"><Star size={11} aria-hidden="true" />{pick.rating.toFixed(1)}</span>}
      </span>}
      {listed && <small className="omp-pick-listed" id={`${id}-listed`}>{listed}</small>}
      <span className="omp-pick-why" id={`${id}-why`}>{pick.why}</span>
      {!!host && well && <small>{host}</small>}
    </span>
  </>;
  return <li className={well ? "omp-pick" : "omp-pick omp-pick-compact"}>
    {pick.url ? <SourceLink url={pick.url} title={pick.name} describedBy={describedBy}>{body}</SourceLink>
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
        {picks.map((pick, index) => <PickCard key={`${pick.url ?? pick.name}:${index}`} pick={pick} />)}
      </ul>
    </div>
  </li>;
}
