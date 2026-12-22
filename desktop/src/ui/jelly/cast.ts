import type { BotCharacter } from "../../bot-characters";
import { mix, TAU, type Point } from "./shapes";

const { sin, cos, PI } = Math;
type Canvas = CanvasRenderingContext2D;
/** Moves a point of the resting oni to where it is in this frame. */
export type Move = (x: number, y: number) => Point;
export type Horn = [x: number, y: number, length: number, width: number, open: number, curl: number, side: number];
export interface Palette {
  /** Jelly from its lit corner to its far one. */ body: [string, string, string, string];
  /** Light inside, then light from the left, the right and above. */ light: [string, string, string, string];
  cheeks: string; eyes: string;
}
export interface Oni {
  shape: string; palette: Palette; middle: Point; radius: number; horns: Horn[];
  eyes: Point[]; eye: [width: number, height: number]; look?: "iris" | "asleep"; slant?: number;
  mouth: Point; smile: "smile" | "grin" | "fang" | "oh"; cheeks?: number;
  /** Where the highlight starts and ends, near the outline's upper left. */ gloss: [Point, Point];
  inside?: (x: Canvas, move: Move, loop: number, phase: number) => void;
  hop?: true; rock?: number; sway?: number; float?: true; tip?: number; feet?: number;
}

const colours = (body: string, light: string, cheeks: string, eyes: string) =>
  ({ body: body.split(" "), light: light.split(" "), cheeks, eyes }) as Palette;
const pair = (x: number, y: number, length: number, width: number, open: number, curl: number): Horn[] =>
  [[-x, y, length, width, open, curl, -1], [x, y, length, width, open, curl, 1]];
const both = (x: number, y: number): Point[] => [[-x, y], [x, y]];
export const random = (n: number) => { const v = sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

// What floats or sits in the jelly. Every one of these repeats exactly when the loop does.
const line = (x: Canvas, move: Move, points: Point[]) => { x.beginPath(); points.forEach((p, i) => i ? x.lineTo(...move(...p)) : x.moveTo(...move(...p))); };
const fill = (x: Canvas, move: Move, points: Point[], colour: string, alpha: number) => { x.globalAlpha = alpha; x.fillStyle = colour; line(x, move, points); x.fill(); };
const stroke = (x: Canvas, move: Move, points: Point[], colour: string, width: number, alpha: number) => {
  x.globalAlpha = alpha; x.strokeStyle = colour; x.lineWidth = width; x.lineCap = x.lineJoin = "round"; line(x, move, points); x.stroke();
};
const disc = (x: Canvas, [px, py]: Point, r: number, colour: string, alpha: number) => { x.globalAlpha = alpha; x.fillStyle = colour; x.beginPath(); x.arc(px, py, Math.max(r, .1), 0, TAU); x.fill(); };
const blob = (x: Canvas, [px, py]: Point, r: number, colour: string, alpha: number) => {
  const glow = x.createRadialGradient(px, py, 0, px, py, Math.max(r, .5));
  glow.addColorStop(0, colour); glow.addColorStop(1, `${colour}00`); x.globalAlpha = alpha; x.fillStyle = glow; x.fillRect(px - r, py - r, r * 2, r * 2);
};
const bubbles = (colour: string, count = 8, spread = 230, rise = 200): Oni["inside"] => (x, move, loop, phase) => {
  for (let i = 0; i < count; i++) {
    const u = (loop * (1 + i % 2) + random(i + 20)) % 1, [px, py] = move((random(i + 45) - .5) * spread + sin(phase * 2 + i) * 8, -14 - u * rise);
    x.globalAlpha = .6 * sin(PI * u); x.strokeStyle = colour; x.lineWidth = 2.5; x.beginPath();
    x.arc(px, py, Math.max((5 + random(i + 9) * 10) * Math.min(1, sin(PI * u) * 1.6), .1), 0, TAU); x.stroke();
  }
};
const glitter = (colour: string, points: number, count = 22, spread: Point = [260, 210]): Oni["inside"] => (x, move, _, phase) => {
  for (let i = 0; i < count; i++) {
    const u = (random(i + 3) - .5) * spread[0], v = -60 - random(i + 31) * spread[1], [px, py] = move(u, v), r = 8 + random(i + 8) * 10;
    if (Math.abs(u) < 78 && v > -222 && v < -92) continue;
    x.globalAlpha = .75 * (.5 + .5 * sin(phase * (1 + i % 3) + i * 2.1)) ** 2; x.fillStyle = colour; x.beginPath();
    for (let k = 0; k < points * 2; k++) { const a = k / points / 2 * TAU, size = k % 2 ? r * .28 : r; x.lineTo(px + cos(a) * size, py + sin(a) * size); }
    x.fill();
  }
};
/** A layer of liquid with a surface that rolls. */
const layers = (...levels: [y: number, colour: string, alpha: number][]): Oni["inside"] => (x, move, _, phase) => {
  for (const [y, colour, alpha] of levels)
    fill(x, move, [...Array.from({ length: 21 }, (_, i): Point => [-210 + i * 21, y + sin(phase * 2 + i * .48) * 5]), [230, 40], [-230, 40]], colour, alpha);
};
const oil = (...tints: string[]): Oni["inside"] => (x, move, loop, phase) => tints.forEach((tint, i) => {
  const u = (loop + i / tints.length) % 1;
  blob(x, move(-100 + i * 50 + sin(phase + i * 2) * 22, 20 - u * 260), (28 + random(i) * 31) * sin(PI * u) + .5, tint, .5);
});

const cut: Oni["inside"] = (x, move, _, phase) => {
  const [A, B, R, D, L]: Point[] = [[-104, -296], [104, -296], [184, -200], [0, 6], [-184, -200]];
  const [a, b, l, q, d]: Point[] = [[-56, -222], [56, -222], [-96, -196], [96, -196], [0, -52]];
  const one = .5 + .5 * sin(phase * 2), two = .5 + .5 * sin(phase * 2 + 2);
  fill(x, move, [A, B, b, a], "#fff", .34 + .16 * one); fill(x, move, [A, a, l, L], "#fff", .14 + .2 * two);
  fill(x, move, [B, R, q, b], "#fff", .05 + .2 * one); fill(x, move, [L, l, d, D], "#ffb3ec", .05 + .1 * one); fill(x, move, [R, D, d, q], "#4a0f9a", .3 - .12 * two);
  for (const edge of [[A, a, l, d, q, b, B], [a, b], [l, L], [q, R], [d, D]]) stroke(x, move, edge, "#fff", 2, .55);
};
const segments: Oni["inside"] = (x, move, _, phase) => {
  const at = (a: number, r: number): Point => [cos(a) * r, -236 + sin(a) * r];
  fill(x, move, Array.from({ length: 25 }, (_, i) => at(i / 24 * PI, 176)), "#ffe2a0", .5);
  for (let i = 0; i < 5; i++) {
    const from = i / 5 * PI + .05, to = (i + 1) / 5 * PI - .05;
    fill(x, move, [at((from + to) / 2, 20), ...Array.from({ length: 9 }, (_, k) => at(mix(from, to, k / 8), 160))], "#ff7a12", .62 + .16 * sin(phase * 2 + i * 1.3));
  }
};
const spots: Oni["inside"] = (x, move) => {
  fill(x, move, [[-110, -138], [110, -138], [130, 20], [-130, 20]], "#ffe9d2", .8);
  ([[-122, -214, 24], [-30, -290, 19], [58, -268, 27], [142, -200, 22], [-84, -272, 13], [112, -258, 11]] as const).forEach(([u, v, r]) => disc(x, move(u, v), r, "#fff3e6", .88));
};
const caramel: Oni["inside"] = (x, move, _, phase) => fill(x, move, [[-230, -320], [230, -320],
  ...Array.from({ length: 33 }, (_, i): Point => [230 - i * 14.4, -216 + 13 * sin(i * .82 + .5) + 3 * sin(phase * 2 + i * .5)])], "#7a2c06", .86);
// a cola gummy is clear at the neck and dark below
const neck: Oni["inside"] = (x, move, _, phase) => fill(x, move, [[-160, -360], [160, -360],
  ...Array.from({ length: 21 }, (_, i): Point => [160 - i * 16, -232 + 5 * sin(phase * 2 + i * .7)])], "#ffe9bd", .72);
const fizz = bubbles("#ffd9a8", 12, 190, 210);
const ribs: Oni["inside"] = (x, move, _, phase) => {
  for (let i = 0; i < 8; i++) {
    const a = PI * (1.06 - i / 7 * 1.12);
    stroke(x, move, [[cos(a) * 30, -30 - sin(a) * 20], [cos(a) * 118, -78 - sin(a) * 118], [cos(a) * 200, -96 - sin(a) * 200]], "#dffcff", 5, .26 + .16 * sin(phase * 2 + i * .8));
  }
};
const craters: Oni["inside"] = (x, move, loop, phase) => {
  ([[-128, -196, 20], [-8, -26, 17], [94, -64, 22], [-104, -46, 12]] as const).forEach(([u, v, r]) => { disc(x, move(u, v), r, "#8d7fd6", .4); disc(x, move(u + 3, v + 4), r * .74, "#cfc6ff", .5); });
  glitter("#fff", 4, 10, [300, 230])!(x, move, loop, phase);
};
const pores: Oni["inside"] = (x, move) => {
  for (const u of [-46, 0, 46]) stroke(x, move, [[u, -318], [u * 1.12, -160], [u * 1.05, -6]], "#2f7d10", 5, .24);
  for (let i = 0; i < 16; i++) { const p = move(-66 + random(i + 2) * 132, -28 - random(i + 60) * 270); if (Math.abs(p[1] - move(0, -170)[1]) > 56) stroke(x, (a, b) => [a, b], [[p[0] - 5, p[1] - 6], [p[0], p[1]], [p[0] + 5, p[1] - 6]], "#fbffd8", 3, .75); }
};
const petals: Oni["inside"] = (x, move, _, phase) => {
  for (const side of [-1, 1]) fill(x, move, [[side * 66, -226], [side * 142, -330], [side * 200, -250], [side * 200, -60], [side * 100, 10], [side * 30, 10], [side * 92, -70], [side * 100, -150]], "#8f0a3c", .3 + .06 * sin(phase * 2 + side));
};
const shellCrack: Oni["inside"] = (x, move) => {
  const crack: Point[] = [[-190, -78], [-128, -62], [-96, -88], [-58, -52], [-20, -80], [20, -50], [58, -82], [96, -54], [130, -80], [190, -66]];
  fill(x, move, [...crack, [200, 30], [-200, 30]], "#fff1e2", .92); stroke(x, move, crack, "#fff", 5, .95);
  ([[-70, -26, 10], [10, -18, 8], [78, -32, 12]] as const).forEach(([u, v, r]) => disc(x, move(u, v), r, "#ffb79e", .8));
};
const veins: Oni["inside"] = (x, move, _, phase) => {
  for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4; stroke(x, move, [[cos(a) * 44, -160 + sin(a) * 44], [cos(a) * 150, -160 + sin(a) * 150]], "#d8ffc2", 6, .32 + .14 * sin(phase * 2 + i)); }
};

// The first six are the ones every other oni was measured against.
export const cast: Record<BotCharacter, Oni> = {
  crown: { // Drop hops, then jiggles
    shape: "drop", palette: colours("#4a45ea #231b9c #150f63 #3029b8", "#6f8dff #ff7fd0 #4fe6ff #8d97ff", "#ff6fbd", "#c4b8ff"), middle: [0, -140], radius: 155,
    horns: pair(92, -238, 98, 56, .62, 1.15), eyes: both(42, -152), eye: [38, 70], mouth: [0, -100], smile: "smile", cheeks: 94, gloss: [[-163, -122], [-75, -270]], inside: bubbles("#bfe4ff"), hop: true,
  },
  star: { // Star rocks from foot to foot
    shape: "star", palette: colours("#ffc63d #f08a0c #c95a00 #ffab24", "#ffe873 #fff4a8 #ff6f7d #ffe06a", "#ff4f5e", "#ffd9a0"), middle: [0, -158], radius: 150,
    horns: pair(66, -262, 84, 48, .5, 1.25), eyes: both(35, -176), eye: [33, 58], mouth: [0, -128], smile: "grin", cheeks: 78, gloss: [[-184, -218], [-82, -262]], inside: glitter("#fffbd6", 4), rock: .13,
  },
  sprout: { // Block sways, layers and all
    shape: "block", palette: colours("#3fe0a4 #0c9a7c #04675f #25c795", "#a4ffc0 #dcff8c #48dcff #86ffd2", "#ff7a9a", "#b4f0dc"), middle: [0, -142], radius: 165,
    horns: pair(92, -256, 112, 64, .42, 1), eyes: both(62, -166), eye: [40, 52], mouth: [0, -122], smile: "fang", cheeks: 112, gloss: [[-156, -190], [-104, -276]], inside: layers([-84, "#c8ff9e", .32], [-42, "#eaffb8", .38]), sway: 1, feet: 74,
  },
  book: { // Peak has one big eye and colours like oil on water
    shape: "peak", palette: colours("#3b3648 #17141f #09070d #262131", "#5b4b86 #ff5fa8 #3fe9d8 #8f6bff", "#ff4f8a", "#cbbcf0"), middle: [0, -120], radius: 165,
    horns: pair(62, -226, 112, 58, .86, 1.5), eyes: [[0, -140]], eye: [58, 58], look: "iris", mouth: [0, -52], smile: "smile", gloss: [[-118, -130], [-54, -250]], inside: oil("#ff5fa8", "#8f6bff", "#3fe9d8", "#ffb35c", "#5f8dff"), sway: .7,
  },
  brain: { // Gem tips and glints
    shape: "gem", palette: colours("#d3a0ff #9a4cf0 #6420b8 #b777ff", "#ecc9ff #ffb3ec #7fd0ff #e2bcff", "#ff5fa8", "#dcc0ff"), middle: [0, -150], radius: 160,
    horns: pair(62, -262, 132, 54, .5, -.5), eyes: both(44, -170), eye: [36, 62], slant: 10, mouth: [0, -112], smile: "grin", cheeks: 98, gloss: [[-166, -220], [-116, -286]], inside: cut, float: true, tip: .09,
  },
  chat: { // Puff breathes lobe by lobe
    shape: "puff", palette: colours("#ff8ecb #e83c9a #ad1b7c #ff6bb5", "#ffc9e2 #ffd9b0 #b58cff #ffb7de", "#ff2f6e", "#ffc6e4"), middle: [0, -130], radius: 170,
    horns: pair(62, -262, 112, 58, .66, 1.7), eyes: both(42, -146), eye: [36, 64], mouth: [0, -90], smile: "oh", cheeks: 96, gloss: [[-158, -200], [-96, -260]], float: true,
  },
  cloud: { // Frost
    shape: "frost", palette: colours("#c9f2ff #6cc4ee #3587c4 #9fe2fb", "#f0feff #ffffff #b9a4ff #e6fbff", "#ff8fc0", "#a9dcf6"), middle: [0, -166], radius: 165,
    horns: pair(62, -290, 92, 50, .5, 1.1), eyes: both(44, -176), eye: [34, 58], mouth: [0, -128], smile: "smile", cheeks: 92, gloss: [[-164, -240], [-108, -262]], inside: glitter("#ffffff", 6, 20, [300, 240]), float: true, tip: .12,
  },
  rocket: { // Slice
    shape: "slice", palette: colours("#ffb04a #ff7a12 #cf4300 #ff9326", "#ffd27a #ffe59a #ff5f6e #ffcf70", "#ff3d3d", "#ffd2a0"), middle: [0, -170], radius: 170,
    horns: pair(104, -246, 112, 58, .3, 1), eyes: both(50, -178), eye: [38, 58], mouth: [0, -128], smile: "grin", cheeks: 108, gloss: [[-172, -170], [-120, -60]], inside: segments, rock: .15,
  },
  barbell: { // Twin
    shape: "twin", palette: colours("#3f8cff #1557dc #0a2f96 #2f74f2", "#7fc4ff #a7f0ff #b07bff #86baff", "#ff6fae", "#b6d0ff"), middle: [0, -118], radius: 185,
    horns: pair(118, -212, 108, 58, .4, 1.1), eyes: both(82, -132), eye: [42, 42], look: "iris", mouth: [0, -70], smile: "fang", gloss: [[-194, -140], [-122, -222]], inside: bubbles("#d5f0ff", 10, 340, 180), sway: .9,
  },
  bunny: { // Mochi sleeps
    shape: "mochi", palette: colours("#ffffff #f3e3ea #cfb2c6 #fdf2f3", "#fffaf0 #ffe9c4 #c7b6ff #ffffff", "#ff86a8", "#5b3d55"), middle: [0, -110], radius: 180,
    horns: pair(82, -196, 78, 52, .42, 1.1), eyes: both(62, -118), eye: [44, 16], look: "asleep", mouth: [0, -84], smile: "smile", cheeks: 112, gloss: [[-178, -130], [-100, -210]], sway: .5,
  },
  magnifier: { // Cola
    shape: "cola", palette: colours("#a4552a #6a2b12 #36110a #8b431f", "#e39a55 #ffc37a #ff7f5c #d08a55", "#ff5a4a", "#e6bd9a"), middle: [0, -150], radius: 165,
    horns: pair(92, -196, 88, 50, 1, 1.5), eyes: both(44, -150), eye: [36, 60], mouth: [0, -100], smile: "smile", cheeks: 88, gloss: [[-124, -160], [-66, -246]], inside: (x, move, loop, phase) => { neck!(x, move, loop, phase); fizz!(x, move, loop, phase); }, hop: true,
  },
  mug: { // Flan
    shape: "flan", palette: colours("#ffe9a0 #f7c545 #d58c12 #ffdc7a", "#fff6cf #fffbe6 #ff9d6b #fff0b8", "#ff6a4d", "#f0cd84"), middle: [0, -120], radius: 170,
    horns: pair(76, -244, 104, 58, .44, 1), eyes: both(54, -146), eye: [36, 54], mouth: [0, -100], smile: "oh", cheeks: 104, gloss: [[-138, -170], [-92, -258]], inside: caramel, sway: 1.1, feet: 82,
  },
  "witch-hat": { // Cap
    shape: "cap", palette: colours("#ff5a52 #d81a2b #8b0620 #f43b3d", "#ff9d86 #ffc9a0 #ff6fc4 #ff9b8c", "#ff5872", "#e9b9a8"), middle: [0, -190], radius: 180,
    horns: pair(98, -280, 104, 54, .58, 1.1), eyes: both(42, -80), eye: [32, 54], mouth: [0, -38], smile: "smile", cheeks: 80, gloss: [[-184, -200], [-100, -296]], inside: spots, hop: true,
  },
  shield: { // Shell
    shape: "shell", palette: colours("#4fd6d2 #0f95a3 #065a72 #35bcc2", "#a8fff2 #ffe2b8 #ff9fcf #9af4ee", "#ff7f96", "#b0ecea"), middle: [0, -130], radius: 190,
    horns: pair(100, -258, 100, 56, .5, 1.2), eyes: both(48, -140), eye: [38, 62], mouth: [0, -86], smile: "fang", cheeks: 104, gloss: [[-180, -180], [-120, -260]], inside: ribs, rock: .08,
  },
  ghost: { // Moon
    shape: "moon", palette: colours("#ece6ff #bcaef2 #7f6cc8 #d8cdfd", "#f8f4ff #fff3c9 #8fd8ff #f3eeff", "#ff8fc2", "#c9bdf2"), middle: [-40, -120], radius: 170,
    horns: [[-136, -228, 92, 52, .75, 1.1, -1], [-62, -302, 92, 50, .12, 1.2, -1]], eyes: [[-82, -136], [-10, -118]], eye: [32, 54], mouth: [-46, -78], smile: "smile", gloss: [[-164, -150], [-140, -240]], inside: craters, float: true, tip: .14,
  },
  lightbulb: { // Bolt
    shape: "bolt", palette: colours("#fff68a #f4d90c #c79a00 #ffee4c", "#fffcc4 #ffffff #8cf06a #fffbb0", "#ff7a3d", "#eadf7c"), middle: [10, -200], radius: 175,
    horns: [[-10, -308, 88, 48, .5, 1.1, -1], [84, -308, 88, 48, .5, 1.1, 1]], eyes: [[-34, -202], [42, -202]], eye: [30, 50], mouth: [4, -160], smile: "grin", gloss: [[-124, -150], [-64, -290]], inside: glitter("#ffffff", 4, 14, [240, 250]), hop: true,
  },
  camera: { // Orb has three eyes
    shape: "orb", palette: colours("#ffc9a3 #ff9468 #d9583f #ffb088", "#ffe6cc #fff0c0 #ff7fb8 #ffdcc0", "#ff4f6e", "#ffd0bb"), middle: [0, -170], radius: 160,
    horns: pair(84, -292, 96, 54, .56, 1.2), eyes: [[-74, -158], [0, -214], [74, -158]], eye: [30, 30], look: "iris", mouth: [0, -110], smile: "oh", cheeks: 104, gloss: [[-160, -190], [-92, -304]], inside: bubbles("#fff0dc", 7), float: true,
  },
  bull: { // Heart
    shape: "heart", palette: colours("#b0489a #7a1f72 #43093f #97368a", "#e98ad8 #ff9fb4 #8fa0ff #d480c8", "#ff5f98", "#e2b4dc"), middle: [0, -180], radius: 180,
    horns: pair(96, -298, 128, 62, .92, 2.1), eyes: both(48, -196), eye: [38, 60], slant: 10, mouth: [0, -140], smile: "fang", cheeks: 104, gloss: [[-176, -210], [-122, -304]], inside: oil("#ff7fb6", "#ff9f6b", "#ffffff", "#c17bff", "#ff5f8d"), sway: .7,
  },
  "paint-brush": { // Cactus
    shape: "cactus", palette: colours("#c8f04a #82c414 #447e06 #abe02c", "#ecff9e #fbffb0 #45e0a0 #e0ff86", "#ff7a7a", "#d7f0a0"), middle: [0, -165], radius: 165,
    horns: pair(48, -304, 88, 50, .55, 1.2), eyes: both(38, -184), eye: [32, 54], mouth: [0, -138], smile: "smile", cheeks: 70, gloss: [[-84, -240], [-44, -318]], inside: pores, sway: .9,
  },
  controller: { // Clover
    shape: "clover", palette: colours("#4fc860 #1a8a3c #075226 #35b04e", "#a6ff9a #eaff9c #4fdcff #96f59a", "#ff8a7a", "#b8eabf"), middle: [0, -160], radius: 170,
    horns: pair(92, -282, 88, 50, .62, 1.2), eyes: both(42, -170), eye: [34, 60], mouth: [0, -118], smile: "grin", cheeks: 92, gloss: [[-170, -230], [-90, -302]], inside: veins, float: true, tip: .13,
  },
  palette: { // Tulip
    shape: "tulip", palette: colours("#ff7f9c #ea2f5c #9f0d3c #ff5a7e", "#ffc0c8 #ffd9a0 #c98aff #ffa9ba", "#ff2f4f", "#ffc4d0"), middle: [0, -130], radius: 170,
    horns: pair(66, -196, 128, 52, .16, .5), eyes: both(46, -126), eye: [36, 60], mouth: [0, -78], smile: "smile", cheeks: 98, gloss: [[-172, -130], [-152, -290]], inside: petals, rock: .1,
  },
  cat: { // Burr
    shape: "burr", palette: colours("#3f4a9a #1d2459 #0b0f33 #323c84", "#6f86e8 #ff8fd8 #5fe8ff #7f92ff", "#ff6fae", "#b9c4ff"), middle: [0, -168], radius: 160,
    horns: pair(74, -286, 104, 56, .52, 1.2), eyes: both(44, -178), eye: [38, 66], mouth: [0, -126], smile: "fang", cheeks: 94, gloss: [[-140, -210], [-84, -290]], inside: glitter("#fff6c9", 4, 24, [300, 260]), hop: true,
  },
  egg: { // Egg
    shape: "egg", palette: colours("#ff9a86 #f4604f #ae2a2f #ff8270", "#ffd0bd #fff0c4 #ff86c8 #ffc2ae", "#ff3d5a", "#ffccc0"), middle: [0, -160], radius: 160,
    horns: pair(66, -288, 96, 52, .5, 1.2), eyes: both(42, -178), eye: [36, 62], mouth: [0, -128], smile: "oh", cheeks: 90, gloss: [[-142, -170], [-72, -302]], inside: shellCrack, rock: .16,
  },
  "watering-can": { // Dew
    shape: "dew", palette: colours("#6fe8f7 #17b4dd #06709f #45d3ee", "#c4fbff #ffffff #7f9cff #b0f6ff", "#ff86b4", "#b4ecfa"), middle: [0, -130], radius: 160,
    horns: pair(66, -226, 100, 54, .82, 1.4), eyes: both(44, -132), eye: [36, 64], mouth: [0, -82], smile: "grin", cheeks: 92, gloss: [[-132, -140], [-62, -240]], inside: bubbles("#ffffff", 9, 200, 220), sway: .8,
  },
};
