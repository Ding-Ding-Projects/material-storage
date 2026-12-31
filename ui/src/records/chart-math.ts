export interface Point { at: number; v: number }
export const WINDOWS: [string, number][] = [['1m', 60_000], ['5m', 300_000], ['1h', 3_600_000], ['all', Infinity]];
export const inWindow = (points: Point[], ms: number, now: number) => points.filter((p) => now - p.at <= ms);

/** A smooth curve through the readings. Its slopes are held back where they would carry the line past
 *  a reading (Fritsch and Carlson), so it never goes above or below a value that was not measured. */
export function smoothPath(pts: [number, number][]): string {
  const n = pts.length, f = (v: number) => v.toFixed(1);
  if (!n) return '';
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]), rise = dx.map((w, i) => (w ? (pts[i + 1][1] - pts[i][1]) / w : 0));
  const slope = pts.map((_p, i) => {
    if (i === 0) return rise[0] ?? 0;
    if (i === n - 1) return rise[n - 2];
    const a = rise[i - 1], b = rise[i];
    if (a * b <= 0) return 0;
    const p = dx[i - 1], q = dx[i];
    return (3 * (p + q)) / ((2 * q + p) / a + (q + 2 * p) / b);
  });
  return pts.map(([x, y], i) => (i ? `C${f(pts[i - 1][0] + dx[i - 1] / 3)},${f(pts[i - 1][1] + (slope[i - 1] * dx[i - 1]) / 3)} ${f(x - dx[i - 1] / 3)},${f(y - (slope[i] * dx[i - 1]) / 3)} ${f(x)},${f(y)}` : `M${f(x)},${f(y)}`)).join(' ');
}
