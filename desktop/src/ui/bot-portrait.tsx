import { memo } from "react";
import { botCharacters, characterIds, type BotCharacter } from "../bot-characters";
import type { IconName } from "../model";
import { Tooltip } from "./tooltip";
import { Avatar } from "./avatar";
import "./bot-portrait.css";

export { characterOf } from "../bot-characters";

const portraits = import.meta.glob<string>("../assets/team/portraits/*.webp", { eager: true, query: "?url", import: "default" });

export const BotPortrait = memo(function BotPortrait({ character, icon, animate = false, working = false }: {
  character: BotCharacter; icon?: IconName; animate?: boolean; working?: boolean;
}) {
  return <span className="bot-portrait" data-character={character} data-animate={animate || undefined}
    data-working={working || undefined} aria-hidden="true">
    <img src={portraits[`../assets/team/portraits/${character}.webp`]} alt="" draggable={false} />
    {icon && <Avatar icon={icon} size="small" />}
  </span>;
});

export function CharacterPicker({ value, choose }: { value: BotCharacter; choose: (value: BotCharacter) => void }) {
  const selected = botCharacters[value];
  return <fieldset className="character-picker">
    <legend>Pet <span>{selected.name} · {selected.kind}</span></legend>
    <div className="character-grid">
      {characterIds.map(id => {
        const pet = botCharacters[id];
        return <Tooltip key={id} label={`${pet.name} · ${pet.kind}`} target={<label className="character-option">
          <input type="radio" name="bot-character" value={id} aria-label={pet.name} aria-description={pet.kind}
            checked={value === id} onChange={() => choose(id)} />
          <BotPortrait character={id} />
        </label>} />;
      })}
    </div>
  </fieldset>;
}
