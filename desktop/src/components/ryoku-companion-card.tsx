import { useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import type { Workspace } from "../model";
import { patchRyokuPreferences, ryokuChangeConsent, ryokuCompanionOffer, ryokuDesktopConsent, ryoportConsent } from "../ryoku-native-api";
import { useRyokuHost } from "../use-ryoku-native";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";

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

  return <SettingsGroup role="region" aria-label="Connect chats to Ryoku" divided={false} className="mx-auto my-3 w-[min(calc(100%-24px),720px)] shrink-0 px-4 py-3">
    <h2 className="text-sm font-semibold">Connect chats to Ryoku</h2>
    <p className="mt-1 text-sm text-muted-foreground">Turn on {offered}. {consent}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => answer(true)}>Turn on</Button>
      <Button type="button" size="sm" variant="ghost-muted" onClick={() => answer(false)}>Not now</Button>
    </div>
  </SettingsGroup>;
}
