import { useId, useState } from "react";
import { ChoiceSelect } from "../ui/choice-select";
import { useVoiceProjectDictionary, voiceDictionaryMaxLength } from "../voice-project-dictionary";

function projectName(path: string) { return path.split("/").filter(Boolean).at(-1) ?? path; }

export function VoiceProjectDictionary({ project, projects = [] }: { project?: string; projects?: string[] }) {
  const id = useId();
  const choices = [...new Set([...(project ? [project] : []), ...projects])];
  const [selected, setSelected] = useState<string>();
  const path = selected && choices.includes(selected) ? selected : choices[0];
  const { dictionary, update } = useVoiceProjectDictionary(path);
  if (!path) return null;

  return <div className="field voice-dictionary settings-row">
    <label htmlFor={id}>Project dictionary<small>Corrections for this project take priority over your device dictionary.</small></label>
    <div className="voice-project-dictionary">
      <ChoiceSelect compact aria-label="Dictionary project" value={path} onValueChange={setSelected}>
        {choices.map(choice => {
          const name = projectName(choice);
          const label = choices.some(other => other !== choice && projectName(other) === name) ? choice : name;
          return <option value={choice} key={choice}>{label}</option>;
        })}
      </ChoiceSelect>
      <textarea id={id} rows={2} maxLength={voiceDictionaryMaxLength} value={dictionary}
        placeholder="spoken phrase = preferred spelling" onChange={event => update(event.target.value)} />
    </div>
  </div>;
}
