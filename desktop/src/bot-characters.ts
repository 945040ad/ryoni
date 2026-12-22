import { controllerBotId, type Bot } from "./model";

// These keys and their order are shared with saved workspaces and Ryoku Kit.
// The picker and Controller use the pet names, never the original object names.
export const botCharacters = {
  crown: { name: "Drop", kind: "Blue jelly" },
  cloud: { name: "Frost", kind: "Ice jelly" },
  brain: { name: "Gem", kind: "Cut violet jelly" },
  rocket: { name: "Slice", kind: "Orange jelly" },
  sprout: { name: "Block", kind: "Mint jelly" },
  chat: { name: "Puff", kind: "Pink cloud jelly" },
  barbell: { name: "Twin", kind: "Double blue jelly" },
  star: { name: "Star", kind: "Amber jelly" },
  bunny: { name: "Mochi", kind: "Sleepy pearl jelly" },
  magnifier: { name: "Cola", kind: "Cola bottle jelly" },
  mug: { name: "Flan", kind: "Custard with caramel" },
  "witch-hat": { name: "Cap", kind: "Cherry mushroom jelly" },
  book: { name: "Peak", kind: "One-eyed black jelly" },
  shield: { name: "Shell", kind: "Teal jelly" },
  ghost: { name: "Moon", kind: "Lilac jelly" },
  lightbulb: { name: "Bolt", kind: "Lemon jelly" },
  camera: { name: "Orb", kind: "Three-eyed peach jelly" },
  bull: { name: "Heart", kind: "Plum jelly" },
  "paint-brush": { name: "Cactus", kind: "Lime jelly" },
  controller: { name: "Clover", kind: "Green apple jelly" },
  palette: { name: "Tulip", kind: "Rose jelly" },
  cat: { name: "Burr", kind: "Midnight jelly" },
  egg: { name: "Egg", kind: "Coral jelly" },
  "watering-can": { name: "Dew", kind: "Aqua jelly" },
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
  return characterIds.find(id => botCharacters[id].name === value);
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
