// The expressive shapes of Material 3, each drawn with the same number of points, so any of them can
// turn into any other one with an ordinary CSS transition on clip-path.
const N = 120;
type Radius = (t: number) => number;
/** A regular polygon seen from its middle, with its corners softened. */
const sides = (n: number, r: number, turn = 0, soft = 0.24): Radius => (t) => {
  const step = (Math.PI * 2) / n, at = (((t - turn) % step) + step) % step - step / 2;
  const edge = (r * Math.cos(step / 2)) / Math.cos(at);
  return edge * (1 - soft) + r * 0.9 * soft;
};
const box = (r: number, power: number): Radius => (t) => r / (Math.abs(Math.cos(t)) ** power + Math.abs(Math.sin(t)) ** power) ** (1 / power);
const FORMS = {
  circle: () => 47,
  squircle: box(45, 4.2),
  cookie: (t) => 43.5 + 3.8 * Math.cos(9 * t),
  clover: (t) => 39.5 + 8 * Math.cos(4 * t + Math.PI),
  flower: (t) => 40 + 7.5 * Math.cos(6 * t),
  sunny: (t) => 43 + 4.6 * Math.cos(8 * t),
  burst: (t) => 42 + 5.4 * Math.cos(12 * t),
  puffy: (t) => 41.5 + 6 * Math.cos(5 * t - Math.PI / 2),
  gem: sides(6, 49, Math.PI / 6),
  tri: (t) => 40.5 + 7 * Math.cos(3 * t + Math.PI / 2),
  leaf: (t) => 42 + 6 * Math.cos(2 * t - Math.PI / 2),
  oval: (t) => 41 + 6 * Math.cos(2 * t),
} satisfies Record<string, Radius>;
export type Shape = keyof typeof FORMS;
export const SHAPES = Object.keys(FORMS) as Shape[];

const points = (s: Shape): [number, number][] => Array.from({ length: N }, (_, i) => { const t = (i / N) * Math.PI * 2, r = (FORMS[s] as Radius)(t); return [50 + r * Math.cos(t), 50 + r * Math.sin(t)]; });
export const shapePath = (s: Shape): string => `M${points(s).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}z`;
export const shapeClip = (s: Shape): string => `polygon(${points(s).map(([x, y]) => `${x.toFixed(1)}% ${y.toFixed(1)}%`).join(',')})`;
/** One wave, for the bars and rings of work that is under way. It repeats sideways without a seam. */
export const wave = (width: number, height: number, thick: number): string => {
  const m = height / 2, a = m - thick / 2, k = width * 0.18;
  return `M0 ${m}C${k} ${m - a * 1.3} ${width / 2 - k} ${m - a * 1.3} ${width / 2} ${m}S${width - k} ${m + a * 1.3} ${width} ${m}`;
};

/** What the stylesheet needs of the above, as style values on the page. */
export const shapeVars = (): Record<string, string> => ({
  ...Object.fromEntries(SHAPES.map((s) => [`--shape-${s}`, shapeClip(s)])),
  '--wave': `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 26 12' preserveAspectRatio='none'><path d='${wave(26, 12, 4)}' fill='none' stroke='#000' stroke-width='4'/></svg>`)}")`,
  '--tide': `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 120' preserveAspectRatio='none'><path d='M0 16C50 -6 100 -6 150 16S250 38 300 16V120H0z'/></svg>")}")`,
});
