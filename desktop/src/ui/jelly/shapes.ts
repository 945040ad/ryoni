// Outlines for the jelly onis. x runs right, y runs down, and an oni stands on y = 0 with its middle at x = 0.
export type Point = [number, number];
export const TAU = Math.PI * 2;
const { sin, cos, abs, hypot } = Math;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A closed or open curve through every point. */
export function curve(points: Point[], closed = true) {
  const path = new Path2D(), n = points.length;
  const at = (i: number) => closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))];
  path.moveTo(...points[0]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    path.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
  }
  if (closed) path.closePath();
  return path;
}

/** The right half from top to bottom; the left half mirrors it. */
const mirrored = (half: Point[]): Point[] => [...half, ...half.filter(([x]) => x !== 0).reverse().map(([x, y]): Point => [-x, y])];
const around = (at: (angle: number) => Point, count = 72) => Array.from({ length: count }, (_, i) => at(i / count * TAU - TAU / 4));

/** A polygon with soft corners and slightly swollen sides. */
function soft(corners: Point[], radii: number | number[], swell = 0) {
  const n = corners.length, out: Point[] = [], radius = (i: number) => typeof radii === "number" ? radii : radii[i % n];
  const toward = (from: Point, to: Point, by: number): Point => {
    const length = hypot(to[0] - from[0], to[1] - from[1]);
    return [mix(from[0], to[0], by / length), mix(from[1], to[1], by / length)];
  };
  for (let i = 0; i < n; i++) {
    const before = corners[(i + n - 1) % n], corner = corners[i], after = corners[(i + 1) % n];
    const start = toward(corner, before, radius(i)), end = toward(corner, after, radius(i)), next = toward(after, corner, radius(i + 1));
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, one = (axis: 0 | 1) => (1 - t) ** 2 * start[axis] + 2 * t * (1 - t) * corner[axis] + t * t * end[axis];
      out.push([one(0), one(1)]);
    }
    const length = hypot(after[0] - corner[0], after[1] - corner[1]);
    for (const t of [.25, .5, .75]) {
      const bulge = swell * 4 * t * (1 - t) / length;
      out.push([mix(end[0], next[0], t) + (after[1] - corner[1]) * bulge, mix(end[1], next[1], t) - (after[0] - corner[0]) * bulge]);
    }
  }
  return out;
}

const star = (tips: number, outer: number, inner: number, y: number, radii: [number, number]) =>
  soft(Array.from({ length: tips * 2 }, (_, i): Point => {
    const angle = i * TAU / tips / 2 - TAU / 4, r = i % 2 ? inner : outer;
    return [cos(angle) * r, y + sin(angle) * r];
  }), Array.from({ length: tips * 2 }, (_, i) => radii[i % 2]));

/** The outer edge of overlapping circles, seen from (0, y), cut flat at the ground. */
function lobes(circles: [x: number, y: number, r: number][], y: number, count = 120, breath = 0) {
  return around(a => {
    let reach = 0;
    circles.forEach(([cx, cy, r], i) => {
      const size = r + 3.5 * sin(breath * 2 + i * 1.4), along = cx * cos(a) + (cy - y) * sin(a);
      const inside = size ** 2 - (cx ** 2 + (cy - y) ** 2 - along ** 2);
      if (inside > 0) reach = Math.max(reach, along + Math.sqrt(inside));
    });
    return [cos(a) * reach, Math.min(-2, y + sin(a) * reach)];
  }, count);
}

const arc = (x: number, y: number, r: number, from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, i): Point => { const a = mix(from, to, i / (count - 1)); return [x + cos(a) * r, y + sin(a) * r]; });

export const shapes: Record<string, (phase: number) => Point[]> = {
  drop: () => mirrored([[0, -286], [70, -274], [124, -232], [154, -168], [166, -102], [176, -48], [182, -18], [158, 0], [108, -5], [58, 3], [0, -2]]),
  frost: () => star(6, 200, 122, -172, [62, 26]),
  gem: () => soft([[-104, -296], [104, -296], [184, -200], [0, 6], [-184, -200]], [30, 30, 34, 46, 34], 2),
  slice: () => [[-160, -258], [-80, -262], [0, -263], [80, -262], [160, -258], [186, -240],
    ...Array.from({ length: 19 }, (_, i): Point => { const a = .06 + i / 18 * (Math.PI - .12); return [cos(a) * 192, -222 + sin(a) * 222]; }), [-186, -240]],
  block: () => soft([[-150, -276], [150, -276], [166, -8], [-166, -8]], [62, 62, 50, 50], 7),
  puff: phase => lobes([[-124, -78, 78], [-84, -172, 86], [18, -214, 98], [106, -152, 82], [124, -74, 74], [-62, -58, 64], [0, -58, 64], [62, -58, 64]], -120, 120, phase),
  twin: phase => lobes([[-88, -118, 114], [88, -118, 114]], -118, 96, phase),
  star: () => star(5, 212, 118, -172, [62, 34]),
  mochi: () => mirrored([[0, -226], [84, -218], [152, -182], [192, -118], [202, -50], [180, -8], [96, 2], [0, 0]]),
  cola: () => mirrored([[0, -334], [42, -330], [58, -310], [56, -272], [74, -238], [116, -200], [134, -146], [122, -98], [128, -50], [120, -12], [82, 0], [0, 0]]),
  flan: () => soft([[-116, -262], [116, -262], [176, -4], [-176, -4]], [50, 50, 40, 40], 6),
  cap: () => mirrored([[0, -318], [88, -306], [160, -256], [198, -186], [194, -148], [154, -130], [122, -128], [110, -112], [112, -60], [120, -16], [92, 0], [0, 2]]),
  peak: () => soft([[0, -338], [196, 0], [-196, 0]], [112, 74, 74], 15),
  shell: () => [...Array.from({ length: 57 }, (_, i): Point => {
    const a = Math.PI * (1.06 - i / 56 * 1.12), r = 196 + 17 * Math.pow(abs(sin(i / 56 * Math.PI * 7)), .7);
    return [cos(a) * r, -96 - sin(a) * r];
  }), [150, -52], [96, -22], [66, 0], [0, 4], [-66, 0], [-96, -22], [-150, -52]],
  // a circle with a second circle bitten out of its upper right
  moon: () => [...arc(0, -166, 168, .13, 4.84, 44), ...arc(112, -252, 104, 3.85, 1.12, 26)],
  bolt: () => soft([[-46, -334], [116, -334], [72, -222], [168, -222], [-46, 8], [-14, -124], [-146, -124]], [34, 34, 22, 40, 34, 22, 40], 2),
  orb: () => around(a => [cos(a) * 164, -170 + sin(a) * 160]),
  heart: () => around(a => {
    const t = a + TAU / 4;
    return [11.6 * 16 * sin(t) ** 3, -186 - 11.4 * (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t))];
  }, 48),
  cactus: () => [[0, -330], [52, -318], [82, -276], [86, -196], [92, -168], [110, -168], [120, -184], [122, -222], [146, -242], [170, -222], [172, -156], [150, -116], [96, -106], [88, -80], [88, -28], [70, -2], [0, 0],
    [-70, -2], [-88, -24], [-90, -52], [-104, -62], [-154, -76], [-174, -114], [-172, -166], [-148, -186], [-124, -166], [-122, -136], [-110, -122], [-92, -128], [-86, -160], [-82, -276], [-52, -318]],
  clover: () => around(a => { const r = 118 + 66 * Math.pow(abs(sin(2 * a)), .85); return [cos(a) * r, -160 + sin(a) * r]; }, 96),
  tulip: () => mirrored([[0, -300], [30, -280], [54, -240], [74, -228], [92, -246], [112, -288], [136, -306], [156, -286], [172, -226], [178, -156], [162, -76], [108, -16], [40, 0], [0, 0]]),
  burr: phase => Array.from({ length: 26 }, (_, i): Point => {
    const a = i / 26 * TAU - .2 + .1 * sin(phase * 2), r = (i % 2 ? 142 : 172) + 6 * sin(phase * 3 + a * 4);
    return [cos(a) * r, -168 + sin(a) * r];
  }),
  egg: () => around(a => [cos(a) * 150 * (1 + .13 * sin(a)), -160 + sin(a) * 164]),
  dew: () => mirrored([[0, -346], [18, -318], [52, -256], [106, -184], [142, -110], [128, -42], [74, -4], [0, 2]]),
};
