import { examples, validateAvatar, type AvatarDefinition } from "open-bot-avatar";
import { mountAvatar, type AvatarOptions } from "open-bot-avatar/dom";
import { fluffy } from "open-bot-avatar/materials/fluffy";
import gallery from "../assets/team/gallery.json";
import { botCharacters, type BotCharacter } from "../bot-characters";

const crown: AvatarDefinition = {
  version: 1, id: "crown", name: "Crown",
  body: { path: "M12 35Q10 22 20 27L31 34Q35 37 38 31L44 19Q50 9 56 19L62 31Q65 37 69 34L80 27Q90 22 88 35L82 71Q80 82 68 82H32Q20 82 18 71Z" },
  eyes: { x: 50, y: 53, spacing: 17, scale: 1.15 },
};
const definitions = new Map([crown, ...examples, ...gallery].map(input => {
  const result = validateAvatar(input);
  if (!result.ok) throw new Error(`Invalid bot portrait ${input.id}: ${result.errors.join(", ")}`);
  return [input.id, result.value];
}));

export function renderPortrait(host: HTMLElement, character: BotCharacter, options: Pick<AvatarOptions, "state" | "still" | "followPointer">) {
  const definition = definitions.get(character);
  if (!definition) throw new Error(`Missing bot portrait: ${character}`);
  return mountAvatar(host, { definition, color: botCharacters[character][1], material: fluffy, label: "", ...options });
}
