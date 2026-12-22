import { useEffect, useState } from "react";
import type { EngineCall } from "../../engine-api";
import type { Workspace } from "../../model";
import { patchRyokuPreferences, ryokuChangeConsent, ryokuCompanionOffer, ryokuDesktopConsent, ryoportConsent } from "./ryoku-native-api";
import { useRyokuHost } from "./use-ryoku-native";
import { Button } from "../../ui/button";
import "./ryoku-companion-card.css";

export function RyokuCompanionCard({ workspace, change, call }: {
  workspace: Workspace;
  change: (edit: (state: Workspace) => Workspace) => void;
  call: EngineCall;
}) {
  const { status } = useRyokuHost();
  const [desktop, setDesktop] = useState<boolean>();
  const checkDesktop = !!status?.shell && workspace.ryokuInvite !== 1 && workspace.preferences.ryoku?.agentDesktop !== true;
  useEffect(() => {
    setDesktop(undefined);
    if (!checkDesktop) return;
    let current = true;
    void call({ op: "ryoku-agent-info" }).then(reply => {
      if (current) setDesktop(reply?.ryokuAgentInfo?.manifest.live === true);
    }, () => { if (current) setDesktop(false); });
    return () => { current = false; };
  }, [call, checkDesktop]);
  const { agentDesktop, machines } = ryokuCompanionOffer(workspace, { ...status, desktop });
  if ((checkDesktop && desktop === undefined) || (!agentDesktop && !machines)) return null;

  function answer(enable: boolean) {
    change(state => state.ryokuInvite === 1 ? state : patchRyokuPreferences({ ...state, ryokuInvite: 1 }, enable ? {
      ...(agentDesktop ? { agentDesktop: true } : {}), ...(machines ? { machines: true } : {}),
    } : {}));
  }
  const offered = [agentDesktop && "desktop control", machines && "Ryoport"].filter(Boolean).join(" and ");
  const consent = [agentDesktop && ryokuDesktopConsent, machines && ryoportConsent, ryokuChangeConsent].filter(Boolean).join(" ");

  // One line, so the transcript keeps its height. Everything a chat may look at waits in the disclosure.
  return <section className="companion-offer" role="region" aria-label="Connect chats to Ryoku">
    <p className="companion-offer-line">Turn on {offered}.</p>
    <span className="companion-offer-actions">
      <Button type="button" size="xs" variant="outline" onClick={() => answer(true)}>Turn on</Button>
      <Button type="button" size="xs" variant="ghost-muted" onClick={() => answer(false)}>Not now</Button>
    </span>
    <details className="companion-offer-more"><summary>What does it see?</summary><p>{consent}</p></details>
  </section>;
}
