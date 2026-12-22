import type { BotCharacter } from "../../bot-characters";
import { cast, random, type Horn, type Move, type Oni, type Palette } from "./cast";
import { curve, mix, shapes, TAU, type Point } from "./shapes";

const { sin, cos, abs, exp, PI } = Math;
type Canvas = CanvasRenderingContext2D;
type Stop = [at: number, colour: string];
/** The drawing is made on a square this wide, with the ground at 528. */
const field = 600, ground = 528;
/** The frame used for still pictures: standing, eyes open. */
export const stillFrame = .02;

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const pulse = (loop: number, at: number, width: number) => {
  let away = abs(loop - at); away = Math.min(away, 1 - away);
  const t = 1 - away / width;
  return t > 0 ? t * t * (3 - 2 * t) : 0;
};
const stops = (gradient: CanvasGradient, list: Stop[]) => { for (const [at, colour] of list) gradient.addColorStop(at, colour); return gradient; };
const linear = (x: Canvas, a: number, b: number, c: number, d: number, ...list: Stop[]) => stops(x.createLinearGradient(a, b, c, d), list);
const radial = (x: Canvas, a: number, b: number, from: number, to: number, ...list: Stop[]) => stops(x.createRadialGradient(a, b, from, a, b, to), list);

/** Light along one edge: everything outside the shape, pushed inwards and blurred. */
function rim(x: Canvas, path: Path2D, dx: number, dy: number, colour: string, blur: number, alpha: number) {
  const outside = new Path2D();
  outside.rect(-400, -400, field + 800, field + 800); outside.addPath(path, new DOMMatrix([1, 0, 0, 1, dx, dy]));
  x.save(); x.clip(path); x.globalAlpha = alpha; x.filter = `blur(${blur * x.getTransform().a}px)`; x.fillStyle = colour; x.fill(outside, "evenodd"); x.restore();
}

// Fine speckle that makes the light look airbrushed.
const specks = new Map<string, HTMLCanvasElement>();
const sheet = (width: number, height = width) => Object.assign(document.createElement("canvas"), { width, height });
function speck(colour: string) {
  let tile = specks.get(colour);
  if (tile) return tile;
  tile = sheet(256);
  const x = tile.getContext("2d")!, data = x.createImageData(256, 256), [r, g, b] = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16));
  for (let i = 0, seed = 7; i < data.data.length; i += 4) {
    seed = seed * 16807 % 2147483647;
    data.data.set([r, g, b, Math.max(0, seed / 2147483647 - .52) * 520], i);
  }
  x.putImageData(data, 0, 0); specks.set(colour, tile);
  return tile;
}
let layer: Canvas | undefined;
function grain(x: Canvas, path: Path2D, colour: string, cx: number, cy: number, r: number) {
  const { width, height } = x.canvas;
  layer ??= sheet(1).getContext("2d")!;
  if (layer.canvas.width < width || layer.canvas.height < height) Object.assign(layer.canvas, { width, height });
  layer.setTransform(1, 0, 0, 1, 0, 0); layer.globalCompositeOperation = "source-over"; layer.clearRect(0, 0, width, height);
  layer.setTransform(x.getTransform()); layer.save(); layer.clip(path);
  layer.fillStyle = layer.createPattern(speck(colour), "repeat")!; layer.fillRect(-400, -400, field + 800, field + 800); layer.restore();
  layer.globalCompositeOperation = "destination-in"; layer.fillStyle = radial(layer, cx, cy, 0, r, [0, "#000"], [1, "#0000"]); layer.fillRect(-400, -400, field + 800, field + 800);
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = .4; x.drawImage(layer.canvas, 0, 0, width, height, 0, 0, width, height); x.restore();
}

/** Where the oni is at this point of the loop. */
function pose(oni: Oni, loop: number, busy: boolean) {
  const p = loop * TAU;
  let stretch = .022 * sin(p * 2), up = oni.feet ? 14 : 0, jiggle = 0, air = 0, settle = 0;
  if (oni.hop) {
    const flight = clamp((loop - .3) / .22), since = loop < .52 ? loop + .48 : loop - .52;
    air = loop > .3 && loop < .52 ? sin(PI * flight) : 0;
    settle = exp(-since * 9) * cos(since * TAU * 7.5) * clamp(since * 60);
    stretch += -.2 * pulse(loop, .27, .075) - .16 * settle + .09 * air * cos(PI * flight) ** 2;
    jiggle = exp(-since * 7) * sin(since * TAU * 8) * 9; up += air * 105;
  }
  if (oni.sway) { jiggle += 10 * sin(p * 3) * oni.sway * (.6 + .4 * sin(p)); stretch += .018 * sin(p * 4) * oni.sway; }
  if (oni.float) up += 16 + 13 * sin(p * 2 - .8);
  // a working bot bounces, whatever it does at rest
  if (busy) { up += 44 * abs(sin(p * 2)); stretch += .07 * abs(sin(p * 2)) - .035; }
  const lean = .03 * sin(p), turn = (oni.rock ?? 0) * sin(p * 2) + (oni.tip ?? 0) * sin(p);
  if (oni.rock) up += 20 * abs(sin(p * 2));
  const pivot = oni.rock ? -165 : -140, base = ground - up - (oni.rock || oni.float ? 6 : 0);
  const move = (u: number, v: number): Point => {
    const height = clamp(-v / 300, 0, 1.15);
    const x = u * (1 - stretch * .75) + sin(p * 2 - height * 2.2) * 4 * height + jiggle * sin(height * 2.3) + lean * height * height * 150;
    const y = v * (1 + stretch) - pivot;
    return [field / 2 + x * cos(turn) - y * sin(turn), base + pivot + x * sin(turn) + y * cos(turn)];
  };
  return { p, air, settle, turn, lean, move, up };
}
type Pose = ReturnType<typeof pose>;

/** Both edges of a curved horn from root to tip. */
function hornEdges([u, v, length, width, open, curl, side]: Horn, { move, turn, lean, p, settle, air }: Pose) {
  const left: Point[] = [], right: Point[] = [], steps = 12;
  let [x, y] = move(u, v), angle = -TAU / 4 + side * open + turn + lean + .06 * sin(p * 2 - 1) + settle * .3 - air * .1;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps, half = width * (1 - k) ** .72 * .5 + 2.6;
    left.push([x - sin(angle) * half, y + cos(angle) * half]); right.push([x + sin(angle) * half, y - cos(angle) * half]);
    if (i < steps) { x += cos(angle) * length / steps; y += sin(angle) * length / steps; angle -= curl * side / steps * (.35 + k * 1.3); }
  }
  return { left, right, tip: [x, y] as Point, end: [x + cos(angle) * 3, y + sin(angle) * 3] as Point };
}
function drawHorn(x: Canvas, horn: Horn, at: Pose) {
  const { left, right, tip, end } = hornEdges(horn, at), side = horn[6], path = curve([...left, end, ...[...right].reverse()]);
  x.fillStyle = linear(x, ...left[0], ...tip, [0, "#a80f45"], [.45, "#ff3450"], [1, "#ffa07c"]); x.fill(path);
  rim(x, path, side * 9, 3, "#7d0a45", 7, .7); rim(x, path, -side * 4, -3, "#ffe9df", 2.5, .8);
  x.save(); x.clip(path); x.strokeStyle = "#fff"; x.globalAlpha = .65; x.lineWidth = horn[3] * .1; x.lineCap = "round"; x.beginPath();
  for (let i = 3; i < 8; i++) { const far = right[12 - i]; x.lineTo(mix(left[i][0], far[0], .32), mix(left[i][1], far[1], .32)); }
  x.stroke(); x.restore();
}

function drawFoot(x: Canvas, u: number, up: number, palette: Palette) {
  const w = 34, foot = curve(([[-w, -34], [-w * 1.02, -4], [-w * .55, 7], [w * .55, 7], [w * 1.02, -4], [w, -34]] as Point[]).map(([a, b]): Point => [field / 2 + u + a, ground - up + b]));
  x.fillStyle = palette.body[2]; x.fill(foot); rim(x, foot, 0, -9, palette.body[0], 7, .9); rim(x, foot, 0, -2.5, "#fffdf4", 2, .8);
}

function drawIris(x: Canvas, cx: number, cy: number, r: number, phase: number) {
  const k = r / 34, iris = new Path2D(); iris.arc(cx, cy, r, 0, TAU);
  x.fillStyle = radial(x, cx, cy, 6 * k, r, [0, "#ffd25a"], [.45, "#ff5f7d"], [1, "#7a2bd8"]); x.fill(iris);
  for (let i = 0; i < 32; i++) {
    const a = i / 32 * TAU, to = (24 + random(i) * 9) * k;
    x.strokeStyle = i % 2 ? "#fff3b077" : "#4a0f8a55"; x.lineWidth = 2 * k; x.beginPath();
    x.moveTo(cx + cos(a) * 15 * k, cy + sin(a) * 15 * k); x.lineTo(cx + cos(a) * to, cy + sin(a) * to); x.stroke();
  }
  for (const [dx, dy, size, colour] of [[0, 0, 15 + 2 * sin(phase * 2), "#0b0811"], [-12, -13, 8, "#fff"], [11, 12, 3.5, "#fff"]] as const) {
    x.fillStyle = colour; x.beginPath(); x.arc(cx + dx * k, cy + dy * k, size * k, 0, TAU); x.fill();
  }
}

function drawFace(x: Canvas, oni: Oni, at: Pose, loop: number) {
  const { p, air, settle, turn, move } = at, { palette } = oni, look = clamp(11 * sin(p + .6), -24, 24), down = -air * 12;
  const blink = Math.max(pulse(loop, .12, .018), pulse(loop, .7, .018), clamp(settle * .35));
  if (oni.cheeks) for (const side of [-1, 1]) {
    const [cx, cy] = move(side * oni.cheeks + look * .5, oni.mouth[1] - 6 + down);
    x.fillStyle = radial(x, cx, cy, 0, 26, [0, `${palette.cheeks}aa`], [1, `${palette.cheeks}00`]); x.fillRect(cx - 28, cy - 28, 56, 56);
  }
  oni.eyes.forEach(([u, v], i) => {
    const iris = oni.look === "iris", ease = iris ? .5 : 1, [cx, cy] = move(u + look * ease, v + down * ease), [w, h] = oni.eye;
    if (oni.look === "asleep") {
      x.save(); x.translate(cx, cy); x.rotate(turn); x.strokeStyle = palette.eyes; x.lineWidth = 8; x.lineCap = "round"; x.beginPath();
      x.moveTo(-w / 2, 0); x.quadraticCurveTo(0, h * 1.5, w / 2, 0); x.stroke(); x.restore();
      return;
    }
    const white = new Path2D(), grow = 1 + .14 * air, tilt = turn + (oni.slant ? (i ? 1 : -1) * oni.slant : 4) * PI / 180;
    const height = iris ? Math.max(h * 2 * (1 - blink * .95), 8) : Math.max(h * grow * (1 - blink * .93), 6);
    if (iris) white.ellipse(cx, cy, w, height / 2, turn, 0, TAU);
    else { const pill = new Path2D(); pill.roundRect(-w * grow / 2, -height / 2, w * grow, height, Math.min(w * grow, height) / 2); white.addPath(pill, new DOMMatrix().translate(cx, cy).rotate(tilt * 180 / PI)); }
    x.save(); x.shadowColor = palette.eyes; x.shadowBlur = 20 * x.getTransform().a; x.fillStyle = "#fffefb"; x.fill(white); x.restore();
    x.save(); x.clip(white); x.fillStyle = linear(x, cx - 8, cy - height / 2, cx + 8, cy + height / 2, [.45, "#fff0"], [1, palette.eyes]); x.fillRect(cx - 90, cy - 90, 180, 180);
    if (iris) drawIris(x, cx + look * 1.1 * w / 58, cy + down * 1.3, 34 * w / 58, p);
    x.restore();
  });
  drawMouth(x, oni, move(oni.mouth[0] + look * .9, oni.mouth[1] + down), turn, air, p);
}

function drawMouth(x: Canvas, oni: Oni, [cx, cy]: Point, turn: number, air: number, p: number) {
  const white = oni.look === "asleep" ? oni.palette.eyes : "#fffefb";
  x.save(); x.translate(cx, cy); x.rotate(turn); x.strokeStyle = x.fillStyle = white; x.lineWidth = 6; x.lineCap = x.lineJoin = "round"; x.beginPath();
  if (air > .05) {
    x.fillStyle = oni.palette.body[2]; x.ellipse(0, 0, 10 + 8 * air, 8 + 14 * air, 0, 0, TAU); x.fill(); x.clip();
    x.fillStyle = "#ff5c78"; x.beginPath(); x.ellipse(0, 13 * air + 7, 14, 9, 0, 0, TAU); x.fill();
  } else if (oni.smile === "smile") { x.moveTo(-14, -2); x.quadraticCurveTo(0, 13, 14, -2); x.stroke(); }
  else if (oni.smile === "grin") {
    x.fillStyle = oni.palette.body[2]; x.moveTo(-23, -7); x.quadraticCurveTo(0, -1, 23, -7); x.quadraticCurveTo(20, 22, 0, 22); x.quadraticCurveTo(-20, 22, -23, -7); x.fill(); x.clip();
    x.fillStyle = "#ff4f6d"; x.beginPath(); x.ellipse(0, 21, 14, 9, 0, 0, TAU); x.fill(); x.fillStyle = white;
    for (const s of [-13, 13]) { x.beginPath(); x.moveTo(s - 6, -8); x.lineTo(s + 6, -8); x.lineTo(s, 8); x.fill(); }
  } else if (oni.smile === "fang") { x.moveTo(-20, 0); x.lineTo(20, 0); x.stroke(); x.beginPath(); x.moveTo(4, 1); x.lineTo(17, 1); x.lineTo(10.5, 15); x.fill(); }
  else { x.fillStyle = oni.palette.body[2]; x.ellipse(0, 2, 8 + 1.5 * sin(p * 2), 10 + 2 * sin(p * 2), 0, 0, TAU); x.fill(); }
  x.restore();
}

interface Fit { x: number; y: number; size: number; gloss: [number, number] }
const fits = new Map<BotCharacter, Fit>();
/** The square that holds a standing oni, horns and all, so every one fills its picture. */
function fitOf(id: BotCharacter): Fit {
  let fit = fits.get(id);
  if (fit) return fit;
  const oni = cast[id], at = pose(oni, stillFrame, false), outline = shapes[oni.shape](0);
  const points = [...outline.map(p => at.move(...p)), ...oni.horns.flatMap(h => { const { left, right, end } = hornEdges(h, at); return [...left, ...right, end]; })];
  if (oni.feet) points.push([field / 2, ground + 14 - at.up + 7]);
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]), left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const nearest = ([u, v]: Point) => outline.reduce((best, [a, b], i) => Math.hypot(a - u, b - v) < Math.hypot(outline[best][0] - u, outline[best][1] - v) ? i : best, 0);
  const size = Math.max(right - left, bottom - top) * 1.05;
  let [from, to] = oni.gloss.map(nearest); const n = outline.length;
  if (to - from > n / 2) from += n; else if (from - to > n / 2) to += n;
  fit = { x: (left + right - size) / 2, y: bottom + size * .02 - size, size, gloss: [from, to] };
  fits.set(id, fit);
  return fit;
}

/**
 * Draws one frame. `loop` runs from 0 to 1 and joins up with itself. The standing oni fills a square of
 * `box` pixels, and `margin` pixels around that square leave room to jump.
 */
export function paintOni(x: Canvas, id: BotCharacter, loop: number, box: number, margin = 0, busy = false) {
  const oni = cast[id], fit = fitOf(id), at = pose(oni, loop, busy), { move, p } = at, { palette, radius: r } = oni, [warm, left, right, top] = palette.light;
  const scale = box / fit.size;
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, x.canvas.width, x.canvas.height);
  x.setTransform(scale, 0, 0, scale, margin - fit.x * scale, margin - fit.y * scale);
  if (oni.feet) for (const side of [-1, 1]) drawFoot(x, side * oni.feet, at.up - 14, palette);
  for (const horn of oni.horns) drawHorn(x, horn, at);
  const outline = shapes[oni.shape](p), body = curve(outline.map(q => move(...q))), [cx, cy] = move(...oni.middle);
  x.fillStyle = linear(x, cx - r * .8, cy - r, cx + r * .7, cy + r, [0, palette.body[0]], [.42, palette.body[1]], [.78, palette.body[2]], [1, palette.body[3]]); x.fill(body);
  x.save(); x.clip(body); oni.inside?.(x, move, loop, p); x.globalAlpha = 1;
  x.fillStyle = radial(x, cx, cy + r * .85, 0, r * 1.05, [0, `${warm}cc`], [.5, `${warm}55`], [1, `${warm}00`]); x.fillRect(-100, -100, field + 200, field + 200); x.restore();
  rim(x, body, 22, 12, left, 22, .85); rim(x, body, -22, 8, right, 24, .8); rim(x, body, 0, -20, top, 18, .85);
  rim(x, body, -5, -4, "#f4fcff", 2, .85); rim(x, body, 5, 4, "#fff4ea", 2, .95);
  grain(x, body, left, cx - r * .6, cy - r * .75, r * 1.1); grain(x, body, right, cx + r * .95, cy + r * .2, r * .95);
  drawGloss(x, oni, fit.gloss, outline, body, move);
  drawFace(x, oni, at, loop);
}

/** A highlight that follows the shape's own upper left edge, with a dot at its start. */
function drawGloss(x: Canvas, { middle }: Oni, [from, to]: [number, number], outline: Point[], body: Path2D, move: Move) {
  const n = outline.length;
  let points = Array.from({ length: 15 }, (_, i) => {
    const at = mix(from, to, i / 14), whole = Math.floor(at), a = outline[((whole % n) + n) % n], b = outline[((whole + 1) % n + n) % n];
    const u = mix(a[0], b[0], at - whole), v = mix(a[1], b[1], at - whole), inwards = 30 / Math.hypot(middle[0] - u, middle[1] - v);
    return move(mix(u, middle[0], inwards), mix(v, middle[1], inwards));
  });
  // ride over the bumps of a wavy edge
  for (let pass = 0; pass < 6; pass++) points = points.map((q, i) => i % 14 ? [0, 1].map(k => (points[i - 1][k] + q[k] + points[i + 1][k]) / 3) as Point : q);
  x.save(); x.clip(body); x.lineCap = x.lineJoin = "round"; x.lineWidth = 17;
  x.strokeStyle = linear(x, ...points[14], ...points[0], [0, "#ffffffee"], [1, "#ffffff66"]); x.stroke(curve(points.slice(4), false));
  x.fillStyle = "#ffffffcc"; x.beginPath(); x.arc(...points[0], 7, 0, TAU); x.fill(); x.restore();
}
