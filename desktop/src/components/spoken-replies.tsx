import { useEffect } from "react";
import { speechProfile, voices } from "../lib/read-aloud";
import type { SpeechProfile } from "../model";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import { SettingsGroup } from "../ui/settings-group";
import { Switch } from "../ui/switch";
import { updateVoicePreferences, useVoicePreferences } from "../voice-input";
import { useSpeech } from "./read-aloud";

export function SpokenReplies({ voice, change }: { voice?: SpeechProfile; change?: (voice?: SpeechProfile) => void }) {
  const speech = useSpeech();
  const defaults = useVoicePreferences();
  const selected = speechProfile(voice ?? defaults);
  const { speakerLanguage, speakerSpeed, speakerVoice } = selected;
  const playing = speech.active === "voice-preview";
  const stop = speech.stop;
  useEffect(() => () => stop(), [stop]);

  function update(patch: Partial<SpeechProfile>) {
    stop();
    if (change) change({ ...selected, ...patch });
    else updateVoicePreferences(patch);
  }

  return <section className="voice-settings-section" aria-labelledby="voice-output-heading">
    <h3 id="voice-output-heading">Spoken replies</h3>
    <SettingsGroup>
      {change && <div className="field settings-row">
        <label htmlFor="custom-bot-voice">Use a custom voice<small>When off, this bot follows Settings › Voice.</small></label>
        <Switch id="custom-bot-voice" checked={!!voice} onCheckedChange={on => { stop(); change(on ? selected : undefined); }} />
      </div>}
      <div className="field settings-row">
        <span>Read aloud<small>{speech.available
          ? "eSpeak NG reads replies on this computer. Choose the headphones in a bot chat to hear new answers."
          : "Install eSpeak NG on this computer to read replies aloud. No cloud voice account is required."}</small></span>
        {speech.available && <Button size="sm" variant="outline" onClick={() => playing ? stop()
          : speech.read("voice-preview", (voices.find(([id]) => id === speakerLanguage) ?? voices[0])[2], selected)}>{playing ? "Stop" : "Preview voice"}</Button>}
      </div>
      {speech.available && (!change || voice) && <>
        <label className="field settings-row"><span>Voice language</span>
          <ChoiceSelect aria-label="Voice language" value={speakerLanguage} onValueChange={speakerLanguage => update({ speakerLanguage })}>
            {voices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </ChoiceSelect>
        </label>
        <label className="field settings-row"><span>Speaker</span>
          <ChoiceSelect aria-label="Speaker" value={speakerVoice} onValueChange={value => update({ speakerVoice: value as SpeechProfile["speakerVoice"] })}>
            <option value="standard">Original</option><option value="f3">Bright</option><option value="m3">Deep</option>
          </ChoiceSelect>
        </label>
        <label className="field settings-row"><span>Reading speed</span>
          <ChoiceSelect aria-label="Reading speed" value={String(speakerSpeed)} onValueChange={value => update({ speakerSpeed: Number(value) })}>
            <option value="140">Slow</option><option value="165">Normal</option><option value="195">Fast</option><option value="220">Faster</option>
          </ChoiceSelect>
        </label>
      </>}
    </SettingsGroup>
  </section>;
}
