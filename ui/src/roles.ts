// Every colour of the app, worked out from one chosen colour the way Material 3 does it: tonal
// palettes in HCT, one tone for each role. Panes are glass, so their fills are see-through and the
// window's lights shine through them; what floats over moving content also has an opaque twin.
// Shared by the app and by design/, so the boards and the screens cannot drift apart.
import { argbFromHex, Hct, hexFromArgb, TonalPalette } from '@material/material-color-utilities';

/** The colours offered by name, with the hue of the light that answers each, of the third light, and of the lit accent. */
export const SEEDS: { hex: string; id: string; other: number; third: number; lit: number }[] = [
  { hex: '#2b6bff', id: 'daylight', other: 84, third: 352, lit: 84 },
  { hex: '#ffc53d', id: 'marigold', other: 18, third: 262, lit: 84 },
  { hex: '#5fe3be', id: 'jade', other: 96, third: 250, lit: 96 },
  { hex: '#ff9e84', id: 'coral', other: 330, third: 84, lit: 70 },
  { hex: '#96cbff', id: 'sky', other: 330, third: 180, lit: 340 },
  { hex: '#b3261e', id: 'chilli', other: 76, third: 320, lit: 80 },
  { hex: '#386a20', id: 'bamboo', other: 200, third: 96, lit: 110 },
  { hex: '#6750a4', id: 'taro', other: 40, third: 220, lit: 64 },
];
export const DEFAULT_SEED = SEEDS[0].hex;

export type Roles = Record<string, string>;
const mod = (n: number) => ((n % 360) + 360) % 360;
const alpha = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

export function rolesFor(seed: string, dark: boolean): Roles {
  const from = Hct.fromInt(argbFromHex(seed)), known = SEEDS.find((s) => s.hex === seed.toLowerCase());
  const hue = from.hue, other = known?.other ?? mod(hue + 150), third = known?.third ?? mod(hue - 90), grey = from.chroma < 12;
  const p = TonalPalette.fromHueAndChroma(hue, grey ? 6 : Math.max(52, Math.min(from.chroma, 84)));
  const s = TonalPalette.fromHueAndChroma(mod(hue - 24), grey ? 6 : 30), t = TonalPalette.fromHueAndChroma(other, 68);
  const e = TonalPalette.fromHueAndChroma(25, 84), g = TonalPalette.fromHueAndChroma(152, 56), r = TonalPalette.fromHueAndChroma(third, 64), x = TonalPalette.fromHueAndChroma(known?.lit ?? other, 76);
  const n = TonalPalette.fromHueAndChroma(hue, grey ? 2 : 10), v = TonalPalette.fromHueAndChroma(hue, grey ? 3 : 14);
  const c = (q: TonalPalette, tone: number) => hexFromArgb(q.tone(tone));
  const shared = {
    // The lit accent keeps one tone by day and by night: the one thing on a screen to press first.
    x: c(x, 85), onx: c(x, 12), x2: c(x, 77),
    c1: dark ? c(p, 66) : c(p, 50), c2: dark ? c(g, 66) : c(g, 46), c3: dark ? c(t, 74) : c(t, 56), c4: dark ? c(r, 68) : c(r, 52), c5: dark ? c(e, 68) : c(e, 52),
  };
  if (dark) return {
    bg: c(n, 6), on: c(n, 92), on2: c(v, 82), ln: alpha(c(v, 80), 0.16), ln2: c(v, 56),
    p: c(p, 80), onp: c(p, 18), pc: c(p, 32), onpc: c(p, 92), s: c(s, 80), sc: c(s, 30), onsc: c(s, 92), t: c(t, 80), tc: c(t, 30), ontc: c(t, 92), e: c(e, 80), ec: c(e, 28), onec: c(e, 92), g: c(g, 78),
    s0: alpha(c(n, 14), 0.52), s1: alpha(c(v, 90), 0.075), s2: alpha(c(v, 90), 0.075), s3: alpha(c(v, 88), 0.13), s4: alpha(c(v, 86), 0.22),
    pop: alpha(c(n, 15), 0.78), o0: c(n, 8), o1: c(n, 11), o2: c(n, 14), o3: c(n, 19), o4: c(n, 25),
    rim: alpha(c(v, 98), 0.34), rim2: alpha(c(v, 98), 0.07), gl: alpha(c(t, 70), 0.34), sh: `0 28px 64px -20px ${alpha(c(n, 1), 0.75)}`, sh2: `0 14px 36px -18px ${alpha(c(n, 1), 0.7)}`,
    l1: alpha(c(p, 36), 0.62), l2: alpha(c(TonalPalette.fromHueAndChroma((hue + 42) % 360, grey ? 6 : 64), 38), 0.5), l3: alpha(c(r, 42), 0.4), l4: alpha(c(p, 32), 0.6), ...shared,
  };
  return {
    bg: c(n, 95), on: c(n, 12), on2: c(v, 33), ln: alpha(c(v, 30), 0.13), ln2: c(v, 52),
    p: c(p, 42), onp: '#ffffff', pc: c(p, 89), onpc: c(p, 20), s: c(s, 36), sc: c(s, 90), onsc: c(s, 18), t: c(t, 36), tc: c(t, 89), ontc: c(t, 20), e: c(e, 42), ec: c(e, 91), onec: c(e, 22), g: c(g, 38),
    s0: 'rgba(255,255,255,0.5)', s1: 'rgba(255,255,255,0.6)', s2: alpha(c(p, 38), 0.065), s3: alpha(c(p, 32), 0.105), s4: alpha(c(p, 30), 0.17),
    pop: 'rgba(255,255,255,0.82)', o0: c(n, 97), o1: '#ffffff', o2: c(n, 96), o3: c(n, 92), o4: c(n, 88),
    rim: 'rgba(255,255,255,0.95)', rim2: 'rgba(255,255,255,0.42)', gl: alpha(c(t, 80), 0.6), sh: `0 28px 64px -22px ${alpha(c(v, 28), 0.42)}`, sh2: `0 14px 36px -20px ${alpha(c(v, 28), 0.38)}`,
    l1: alpha(c(p, 77), 0.9), l2: alpha(c(t, 87), 0.95), l3: alpha(c(r, 86), 0.85), l4: alpha(c(p, 85), 0.9), ...shared,
  };
}

/** The default look: Google's own Material 3. Every resting surface is a solid tone of its scale; only `pop`, for
 *  what floats over the page for a while, is a little see-through. No lights, no rims, and one accent: primary. */
export function calmRoles(seed: string, dark: boolean): Roles {
  const r = rolesFor(seed, dark), from = Hct.fromInt(argbFromHex(seed)), grey = from.chroma < 12, off = 'transparent';
  const n = TonalPalette.fromHueAndChroma(from.hue, grey ? 1 : 6), v = TonalPalette.fromHueAndChroma(from.hue, grey ? 2 : 8), q = TonalPalette.fromHueAndChroma(from.hue, grey ? 4 : 16);
  const p = TonalPalette.fromHueAndChroma(from.hue, grey ? 6 : Math.max(40, Math.min(from.chroma, 64)));
  const soft = TonalPalette.fromHueAndChroma(from.hue, grey ? 4 : 40); // containers stay calmer at night
  const c = (t: TonalPalette, tone: number) => hexFromArgb(t.tone(tone));
  const scale = dark ? [4, 10, 12, 17, 22] : [100, 96, 94, 92, 90], [o0, o1, o2, o3, o4] = scale.map((t) => c(n, t));
  const primary = dark ? { p: c(p, 80), onp: c(p, 20), pc: c(soft, 30), onpc: c(soft, 90) } : { p: c(p, 40), onp: '#ffffff', pc: c(p, 90), onpc: c(p, 10) };
  const second = dark ? { s: c(q, 80), sc: c(q, 30), onsc: c(q, 90) } : { s: c(q, 40), sc: c(q, 90), onsc: c(q, 10) };
  return {
    ...r, ...primary, ...second, bg: c(n, dark ? 6 : 98), on: c(n, dark ? 90 : 10), on2: c(v, dark ? 80 : 30), ln: c(v, dark ? 30 : 80), ln2: c(v, dark ? 60 : 50),
    o0, o1, o2, o3, o4, s0: o0, s1: dark ? o2 : o1, s2: o3, s3: dark ? o4 : o4, s4: c(n, dark ? 28 : 86), pop: alpha(o2, dark ? 0.8 : 0.76),
    x: primary.p, onx: primary.onp, x2: primary.p, rim: off, rim2: off, gl: off, l1: off, l2: off, l3: off, l4: off,
    sh: dark ? '0 2px 6px 2px rgba(0,0,0,.3), 0 1px 2px rgba(0,0,0,.4)' : '0 4px 8px 3px rgba(0,0,0,.12), 0 1px 3px rgba(0,0,0,.2)', sh2: 'none',
  };
}

/** The same colours under the names the Material components read. These are always opaque. */
export function materialFrom(r: Roles, dark: boolean): Roles {
  return {
    primary: r.p, onPrimary: r.onp, primaryContainer: r.pc, onPrimaryContainer: r.onpc, secondary: r.s, onSecondary: dark ? r.o0 : '#ffffff', secondaryContainer: r.sc, onSecondaryContainer: r.onsc,
    tertiary: r.t, onTertiary: dark ? r.o0 : '#ffffff', tertiaryContainer: r.tc, onTertiaryContainer: r.ontc, error: r.e, onError: dark ? '#410002' : '#ffffff', errorContainer: r.ec, onErrorContainer: r.onec,
    background: r.bg, onBackground: r.on, surface: r.bg, onSurface: r.on, surfaceVariant: r.o3, onSurfaceVariant: r.on2, outline: r.ln2, outlineVariant: r.ln, shadow: '#000000', scrim: '#000000',
    inverseSurface: r.on, inverseOnSurface: r.bg, inversePrimary: r.pc, surfaceDim: r.bg, surfaceBright: r.o4, surfaceContainerLowest: r.o0, surfaceContainerLow: r.o1, surfaceContainer: r.o2, surfaceContainerHigh: r.o3, surfaceContainerHighest: r.o4,
  };
}
