import type { Workspace } from "../model";
import { followsDesktop } from "../ryoku-native-api";
import { useRyokuHost } from "../use-ryoku-native";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";

export function RyokuCompanionCard({ workspace, change }: {
  workspace: Workspace;
  change: (edit: (state: Workspace) => Workspace) => void;
}) {
  const { status } = useRyokuHost();
  const ryoku = workspace.preferences.ryoku;
  if (!status?.shell || workspace.ryokuInvite === 1 || (ryoku?.agentDesktop === true && ryoku.machines === true)) return null;

  function answer(enable: boolean) {
    change(state => {
      if (state.ryokuInvite === 1) return state;
      const ryoku = state.preferences.ryoku;
      return { ...state, ryokuDefaults: 1, ryokuInvite: 1, preferences: { ...state.preferences, ryoku: {
        ...ryoku, native: followsDesktop(ryoku), agentDesktop: enable || ryoku?.agentDesktop === true, machines: enable || ryoku?.machines === true,
      } } };
    });
  }

  return <SettingsGroup role="region" aria-label="Connect chats to Ryoku" divided={false} className="mx-auto my-3 w-[min(calc(100%-24px),720px)] shrink-0 px-4 py-3">
    <h2 className="text-sm font-semibold">Connect chats to Ryoku</h2>
    <p className="mt-1 text-sm text-muted-foreground">Turn on desktop control and Ryoport. Chats can see your look, displays, active workspace number and focused app. Every change asks first.</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => answer(true)}>Turn on</Button>
      <Button type="button" size="sm" variant="ghost-muted" onClick={() => answer(false)}>Not now</Button>
    </div>
  </SettingsGroup>;
}
