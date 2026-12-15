import { controllerBotId, type Bot } from "./model";

// These keys and their order are shared with saved workspaces and Ryoku Kit.
// The picker and Controller use the pet names, never the original object names.
export const botCharacters = {
  crown: { name: "Aka Oni", kind: "Red demon" },
  cloud: { name: "Yuki-onna", kind: "Snow spirit" },
  brain: { name: "Baku", kind: "Dream eater" },
  rocket: { name: "Kitsune", kind: "Fox spirit" },
  sprout: { name: "Kodama", kind: "Tree spirit" },
  chat: { name: "Sakura Obake", kind: "Cherry blossom ghost" },
  barbell: { name: "Ao Oni", kind: "Blue demon" },
  star: { name: "Hitodama", kind: "Spirit flame" },
  bunny: { name: "Moon Rabbit", kind: "Mochi maker" },
  magnifier: { name: "Tanuki", kind: "Leaf trickster" },
  mug: { name: "Bunbuku", kind: "Tea kettle spirit" },
  "witch-hat": { name: "Kasa-obake", kind: "Umbrella ghost" },
  book: { name: "Tengu", kind: "Crow spirit" },
  shield: { name: "Komainu", kind: "Guardian lion-dog" },
  ghost: { name: "Yūrei", kind: "Wandering ghost" },
  lightbulb: { name: "Chōchin-obake", kind: "Lantern ghost" },
  camera: { name: "Hitotsume-kozō", kind: "One-eyed monk" },
  bull: { name: "Ushi-oni", kind: "Ox demon" },
  "paint-brush": { name: "Kamaitachi", kind: "Wind weasel" },
  controller: { name: "Kappa", kind: "Water imp" },
  palette: { name: "Amabie", kind: "Sea spirit" },
  cat: { name: "Nekomata", kind: "Two-tailed cat" },
  egg: { name: "Daruma", kind: "Wishing doll" },
  "watering-can": { name: "Ryū", kind: "Water dragon" },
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
