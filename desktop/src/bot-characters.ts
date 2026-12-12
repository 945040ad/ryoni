import { controllerBotId, type Bot } from "./model";

export const botCharacters = {
  crown: ["Crown", "#ffb021"], cloud: ["Cloud", "#48c9fa"], brain: ["Brain", "#ff82ac"],
  rocket: ["Rocket", "#ff7258"], sprout: ["Sprout", "#90d54c"], chat: ["Chat", "#ff7393"],
  barbell: ["Barbell", "#78bbf8"], star: ["Star", "#ffad3c"], bunny: ["Bunny", "#f79cdf"],
  magnifier: ["Magnifier", "#68a3ff"], mug: ["Mug", "#ff8764"], "witch-hat": ["Witch hat", "#a268ff"],
  book: ["Book", "#52b3f7"], shield: ["Shield", "#40c2b1"], ghost: ["Ghost", "#ac98ff"],
  lightbulb: ["Light bulb", "#ffcf42"], camera: ["Camera", "#a69cfa"], bull: ["Bull", "#fa6062"],
  "paint-brush": ["Paintbrush", "#7bd694"], controller: ["Gamepad", "#ff935d"], palette: ["Palette", "#d18eee"],
  cat: ["Cat", "#37cfaa"], egg: ["Egg", "#ffdfa5"], "watering-can": ["Watering can", "#58d1ca"],
} as const;

export type BotCharacter = keyof typeof botCharacters;
export const characterIds = Object.keys(botCharacters) as BotCharacter[];

// Older workspaces stored the name of a sprite palette.
const legacy: Record<string, BotCharacter> = {
  "golden-hour": "crown", "arctic-blue": "cloud", "coral-mint": "sprout", "orchid-peach": "bunny",
  "deep-tide": "magnifier", "flamingo-jade": "chat", "bubblegum-sky": "camera", "pink-lemonade": "brain",
  "lime-lagoon": "paint-brush", "solar-flare": "star", "violet-ember": "witch-hat", "coral-current": "rocket",
  "tangerine-cobalt": "controller", "electric-grove": "shield", "cherry-pop": "bull",
  "turquoise-cherry": "cat", "ultraviolet-tide": "ghost",
};

export function readCharacter(value: unknown): BotCharacter | undefined {
  if (typeof value !== "string") return;
  if (Object.hasOwn(botCharacters, value)) return value as BotCharacter;
  if (Object.hasOwn(legacy, value)) return legacy[value];
}

const defaults: Record<string, BotCharacter> = {
  [controllerBotId]: "crown", "demo:disk": "cloud", "demo:memory": "brain", "demo:updates": "rocket", "demo:focus": "sprout",
};
type Identity = Pick<Bot, "id" | "character">;

export function characterOf(bot: Identity): BotCharacter {
  const saved = readCharacter(bot.character);
  if (saved) return saved;
  if (Object.hasOwn(defaults, bot.id)) return defaults[bot.id];
  // Existing workers without a saved portrait keep their identity through renames and reordering.
  let hash = 0;
  for (const letter of bot.id) hash = (Math.imul(hash, 31) + letter.charCodeAt(0)) >>> 0;
  return characterIds[1 + hash % (characterIds.length - 1)];
}

export function nextCharacters(bots: Identity[], count = 1) {
  const uses = new Map<BotCharacter, number>();
  for (const bot of bots) {
    const id = characterOf(bot);
    uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  return characterIds.filter(id => id !== "crown")
    .sort((a, b) => (uses.get(a) ?? 0) - (uses.get(b) ?? 0)).slice(0, count);
}
