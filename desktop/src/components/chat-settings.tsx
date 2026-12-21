import type { ChatReading } from "../model";
import { ChoiceSelect } from "../ui/choice-select";
import { SettingsGroup } from "../ui/settings-group";
import { Switch } from "../ui/switch";
import { ReadingContext } from "./chat-reading";
import { MessageCode } from "./chat/message-code";
import { WorkedFor } from "./chat/transcript";
import { PromptText } from "./prompt-actions";

const activity = [{ id: "example", name: "read", kind: "tool", state: "complete" }] as const;

export function ChatSettings({ reading = {}, change }: { reading?: ChatReading; change: (value: ChatReading) => void }) {
  const size = reading.size ?? "standard";
  return <>
    <SettingsGroup>
      <div className="field settings-row" data-setting="chat-text">
        <span>Text and spacing<small>Applies to messages and your composer.</small></span>
        <div className="reading-sizes" role="group" aria-label="Text and spacing">
          {(["compact", "standard", "large"] as const).map(value => <button key={value} type="button" aria-pressed={size === value}
            onClick={() => change({ size: value })}>{value[0].toUpperCase() + value.slice(1)}</button>)}
        </div>
      </div>
      <label className="field settings-row" data-setting="completed-work"><span>Completed work<small>Errors, approvals and results stay visible.</small></span>
        <ChoiceSelect aria-label="Completed work" value={reading.activity ?? "summary"} onValueChange={value => change({ activity: value as ChatReading["activity"] })}>
          <option value="summary">Show summary</option>
          <option value="expanded">Expand steps</option>
          <option value="quiet">Hide routine steps</option>
        </ChoiceSelect>
      </label>
      <div className="field settings-row" data-setting="wrap-code">
        <label htmlFor="chat-wrap">Wrap code lines<small>Override this on any code block.</small></label>
        <Switch id="chat-wrap" checked={!!reading.wrapCode} onCheckedChange={wrapCode => change({ wrapCode })} />
      </div>
    </SettingsGroup>
    <h2 className="settings-subtitle">Preview</h2>
    <ReadingContext value={reading}>
      <section className="reading-thread reading-preview" aria-label="Chat preview" data-chat-size={size}>
        <div className="user-message"><div className="user-bubble"><PromptText text="How do I keep keyboard focus in the menu?" /></div></div>
        {reading.activity !== "quiet" && <WorkedFor ms={6000} items={activity}><small>Read Menu.tsx</small></WorkedFor>}
        <div className="bot-message"><div className="message-body"><div className="message-content omp-native-response">
          <p>Return focus to the <strong>menu button</strong> when the menu closes.</p>
          <MessageCode key={String(!!reading.wrapCode)} language="ts" text={'document.querySelector<HTMLButtonElement>("[data-menu-trigger]")?.focus();'} />
        </div></div></div>
      </section>
    </ReadingContext>
  </>;
}
