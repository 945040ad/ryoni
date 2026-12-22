import { memo, useEffect, useRef } from "react";
import { botCharacters, characterIds, type BotCharacter } from "../bot-characters";
import type { IconName } from "../model";
import { Tooltip } from "./tooltip";
import { Avatar } from "./avatar";
import { play } from "./jelly/live";
import "./bot-portrait.css";

export { characterOf } from "../bot-characters";

const portraits = import.meta.glob<string>("../assets/team/portraits/*.webp", { eager: true, query: "?url", import: "default" });

function LivePortrait({ character, working }: { character: BotCharacter; working: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => play(canvas.current!, character, working), [character, working]);
  return <canvas ref={canvas} />;
}

export const BotPortrait = memo(function BotPortrait({ character, icon, animate = false, working = false }: {
  character: BotCharacter; icon?: IconName; animate?: boolean; working?: boolean;
}) {
  return <span className="bot-portrait" data-character={character} data-animate={animate || undefined}
    data-working={working || undefined} aria-hidden="true">
    <img src={portraits[`../assets/team/portraits/${character}.webp`]} alt="" draggable={false} />
    {(animate || working) && <LivePortrait character={character} working={working} />}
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
