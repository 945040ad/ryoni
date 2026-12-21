import { Fragment } from "react";
import { modelLabel, routeParts } from "../harness/pool-api";

/** The route that answered: provider, model and cost. A narrow line cuts the model, never the cost word. */
export function RouteLabel({ provider, id }: { provider: string; id: string }) {
  const route = routeParts(id);
  if (!route) return <>{modelLabel(provider, id)}</>;
  const parts = [route.provider, route.model, route.cost].filter(Boolean) as string[];
  return <span className="route-label" title={parts.join(" · ")}>
    {parts.map((part, index) => <Fragment key={`${index}-${part}`}>
      {index > 0 && <i aria-hidden="true">·</i>}
      <span data-cut={index === (route.model ? 1 : 0) || undefined}>{part}</span>
    </Fragment>)}
  </span>;
}
