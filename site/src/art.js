// Pictures of files, drawn, and the noise that a storage place gets instead.
export const ART = {
  hill: (a = '#8fb7ff', b = '#2155cd', c = '#ffdb98') => `<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="130" fill="${a}"></rect><circle cx="148" cy="38" r="17" fill="${c}"></circle><path d="M0 104 48 56l34 32 30-26 88 58v10H0z" fill="${b}"></path><path d="M0 118c50-18 120-14 200 0v12H0z" fill="#0b2a6b"></path></svg>`,
  page: () => `<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M28 0h144v130H28z" fill="#fff"></path><path d="M44 20h70" stroke="#2155cd" stroke-width="7"></path><path d="M44 40h112M44 53h112M44 66h84M44 88h112M44 101h96M44 114h112" stroke="#c6c6d0" stroke-width="4"></path></svg>`,
  cells: () => `<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M0 0h200v130H0z" fill="#fff"></path><path d="M0 0h200v22H0z" fill="#bfe8cb"></path><path d="M0 22h200M0 44h200M0 66h200M0 88h200M0 110h200M50 0v130M100 0v130M150 0v130" stroke="#c6c6d0" stroke-width="1.5"></path><path d="M60 33h28M110 55h30M60 77h24M160 33h26M110 99h22" stroke="#00682e" stroke-width="5"></path></svg>`,
  wave: () => `<svg viewBox="0 0 200 130" aria-hidden="true"><path d="${[18, 40, 62, 34, 76, 50, 88, 44, 66, 30, 52, 20].map((h, i) => `M${10 + i * 16} ${65 - h / 2}v${h}`).join('')}" stroke="var(--f4)" stroke-width="7" stroke-linecap="round"></path></svg>`,
  film: () => `<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="130" fill="#241f3d"></rect><path d="M0 92c40-30 70 8 110-14s60-10 90-26v78H0z" fill="#ca4f91"></path><circle cx="100" cy="65" r="22" fill="#fff"></circle><path d="M94 54l18 11-18 11z" fill="#241f3d"></path></svg>`,
  pack: () => `<svg viewBox="0 0 200 130" aria-hidden="true"><path d="M58 34h84v66H58z" fill="var(--f3)"></path><path d="M94 34h12v66H94z" fill="#fff" opacity=".7"></path><path d="M96 58h8v12h-8z" fill="#402d00"></path></svg>`,
};
export const FILES = [['hill', 'image', '--f1'], ['page', 'file', '--p'], ['cells', 'grid', '--f2'], ['wave', 'audio', '--f4'], ['film', 'video', '--f5'], ['page', 'file', '--p'], ['dusk', 'image', '--f1'], ['pack', 'box', '--f3']];
export const drawn = (k) => (k === 'dusk' ? ART.hill('#ffc2a8', '#a03c2a', '#fff1d0') : ART[k]());
const random = (n) => { let s = n * 7919 + 13; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
/** Noise in three strengths, from a number, so the build and the browser draw the same. */
export function noise(n, w = 22, h = 14) {
  const r = random(n + 1), p = ['', '', '']; for (let i = 0; i < 5; i++) r();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = Math.floor(r() * 4); if (v) p[v - 1] += `M${x} ${y}h1v1h-1z`; }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">${p.map((d, i) => `<path d="${d}" opacity="${[.28, .6, 1][i]}"></path>`).join('')}</svg>`;
}
export const blockName = (n) => { const r = random(n + 77), a = 'abcdefghijklmnopqrstuvwxyz234567'; r(); return 'p' + Array.from({ length: 26 }, () => a[Math.floor(r() * 32)]).join(''); };
export const SIZES = ['16 MiB', '64 KiB', '256 KiB', '16 MiB', '64 MiB', '1 MiB', '16 MiB', '64 MiB'];
