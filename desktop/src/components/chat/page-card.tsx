import { BrowserIcon, CaretRightIcon as ChevronRight, GlobeHemisphereWestIcon as Globe2 } from "@phosphor-icons/react";
import { useContext } from "react";
import { pageLabel } from "../../lib/page-cards";
import { readWhen } from "../../lib/relative-time";
import { ompSourceUrl, type OmpActivity, type OmpPage } from "../../chat/transcript-api";
import { ShownContext } from "../shown-media";
import { SourceLink } from "./message-link";
import { hostOf, money, sourceLetter, SourceMark, useLocalPicture } from "./transcript";
import "./page-card.css";

/** One page an agent read, shown in the chat as a card. The picture comes from the engine cache, never from the host. */
function PageBody({ page }: { page: OmpPage }) {
  const image = page.blocked ? undefined : page.image;
  const picture = useLocalPicture(image);
  const host = hostOf(page.url), site = page.site && page.site !== host ? `${page.site} · ` : "";
  const cost = page.blocked ? undefined : money(page), when = page.blocked ? undefined : readWhen(page.readAt);
  return <>
    {image && !picture.failed && <span className="omp-page-shot">{picture.source
      ? <img src={picture.source} alt="" decoding="async" /> : <Globe2 size={20} aria-hidden="true" />}</span>}
    <span className="omp-page-text">
      <span className="omp-page-title">{page.blocked ? "Blocked" : page.title}</span>
      <small className="omp-page-host"><SourceMark image={page.favicon} letter={sourceLetter(page.url)} />
        <span>{site}{host}</span></small>
      {page.description && <span className="omp-page-why">{page.description}</span>}
      {(cost || when) && <span className="omp-page-facts">
        {cost && <strong>{cost}</strong>}
        {when && <small>{when}</small>}
      </span>}
    </span>
  </>;
}

/** A page the agent read. The picture comes from the engine cache, never from the host. */
export function PageCard({ row }: { row: OmpActivity }) {
  const page = row.page, context = useContext(ShownContext);
  if (!page) return null;
  const url = ompSourceUrl(page.url);
  // A blocked site needs the owner, so the card says so and offers the browser instead of a link.
  if (page.blocked) return <li className="omp-activity-item omp-page-item" data-state={row.state} data-blocked>
    <div className="omp-page omp-page-stopped">
      <PageBody page={{ ...page, description: undefined }} />
      <p className="omp-page-blocked">{page.blockedReason ? `This site blocked automated reading (${page.blockedReason}).` : "This site blocked automated reading."}
        {context?.browse && <button type="button" className="omp-page-open" onClick={() => context.browse?.(page.url)}>
          <BrowserIcon size={13} aria-hidden="true" />Open in browser</button>}
      </p>
    </div>
  </li>;
  const body = <PageBody page={page} />;
  return <li className="omp-activity-item omp-page-item" data-state={row.state}>
    {url ? <SourceLink url={url} title={page.title}>{body}</SourceLink> : <div className="omp-page">{body}</div>}
  </li>;
}

export function PageCards({ rows, open }: { rows: readonly OmpActivity[]; open?: boolean }) {
  if (!rows.length) return null;
  if (rows.length === 1 && open !== false) return <PageCard row={rows[0]} />;
  const label = pageLabel(rows.length);
  return <li className="omp-activity-item omp-pages-item">
    <details className="omp-activity-group omp-pages" open={open || undefined}>
      <summary><ChevronRight size={13} /><Globe2 size={13} /><span>{label}</span></summary>
      <div className="omp-activity-group-body">
        <ul className="omp-pages-grid" aria-label={label}>{rows.map(row => <PageCard row={row} key={row.id} />)}</ul>
      </div>
    </details>
  </li>;
}
