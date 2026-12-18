/**
 * Machine exercises (hack squat first): count from how far a tracked point travels along
 * the machine's path, as a CROSS-CHECK of the knee-angle counter. Experimental and
 * after-the-fact only (it needs the whole set: the path direction and the travel range
 * come from all frames), so it is used in video analysis, never live, and it never
 * changes the count — it only shows its own count and bottoms next to the normal ones.
 *
 * Proposed by ChatGPT (collab/reviews/2026-12-18_4_GPT_핵스쿼트검토.md, `rail`), reproduced
 * here on e2e/42060hack_* (heavy and full: 6 reps, bottoms within 0.03 s of each other,
 * while the knee-angle bottoms differ by up to 1.3 s on the first rep). Thresholds were
 * set on that one video. (Added for the Korean fork.)
 */

const SMOOTH = 3; // frames on each side for the moving average (7 in total)
const TURN = 0.65; // a direction change needs this share of the set's travel range
const MIN_RANGE_PX = 20; // a still video's jitter is not a set
const MIN_REP_S = 0.4; // a down-and-up shorter than this is noise

/**
 * points: [[t, x, y], ...] of one tracked point (picture pixels), in time order.
 * Returns { reps: [{ bottom, returnAt, pxSec }], range, axis } — bottom = time of the
 * lowest point of the travel, pxSec = speed between 15% and 65% of the way back up
 * (interpolated between frames). "Down" = the direction the point moves in first.
 */
export function rail(points) {
  const empty = { reps: [], range: 0, axis: null };
  if (!Array.isArray(points) || points.length < 30) return empty;
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const X = avg(points.map((p) => p[1]));
  const Y = avg(points.map((p) => p[2]));
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const [, x, y] of points) {
    xx += (x - X) ** 2;
    xy += (x - X) * (y - Y);
    yy += (y - Y) ** 2;
  }
  // the direction the point moves most along (principal axis), signed so that + = down the
  // picture (picture y grows downwards): a squat goes down first
  const a = Math.atan2(2 * xy, xx - yy) / 2;
  const sign = Math.sin(a) < 0 ? -1 : 1;
  const q = points.map(([, x, y]) => ((x - X) * Math.cos(a) + (y - Y) * Math.sin(a)) * sign);
  const s = q.map((_, i) => avg(q.slice(Math.max(0, i - SMOOTH), i + SMOOTH + 1)));
  const sorted = [...s].sort((u, v) => u - v);
  const pct = (p) => sorted[Math.floor(p * (s.length - 1))];
  const range = pct(0.95) - pct(0.05);
  if (!(range >= MIN_RANGE_PX)) return { ...empty, range };
  const t = (i) => points[i][0];
  const reps = [];
  let down = true;
  let lo = 0; // highest point so far (smallest s) while going down
  let hi = 0; // lowest point (largest s) of the current rep
  for (let i = 1; i < s.length; i++) {
    if (down) {
      if (s[i] < s[lo]) lo = i;
      if (s[i] - s[lo] > TURN * range) {
        hi = i;
        down = false;
      }
    } else {
      if (s[i] > s[hi]) hi = i;
      if (s[hi] - s[i] > TURN * range) {
        if (t(i) - t(lo) >= MIN_REP_S) {
          // time when the point has come back p of the range from the bottom (interpolated)
          const cross = (p) => {
            for (let j = hi + 1; j <= i; j++) {
              const back = s[hi] - s[j];
              if (back >= p * range) {
                const prev = s[hi] - s[j - 1];
                const f = back > prev ? (p * range - prev) / (back - prev) : 0;
                return t(j - 1) + f * (t(j) - t(j - 1));
              }
            }
            return null;
          };
          const [a15, a65] = [cross(0.15), cross(0.65)];
          reps.push({ bottom: t(hi), returnAt: t(i), pxSec: a15 !== null && a65 !== null && a65 > a15 ? (0.5 * range) / (a65 - a15) : null });
        }
        lo = i;
        down = true;
      }
    }
  }
  return { reps, range, axis: a };
}

/** The hip (23 left / 24 right) that is seen better over the whole video. */
export function betterHip(frames) {
  const med = (xs) => {
    const v = [...xs].sort((p, q) => p - q);
    return v.length ? v[Math.floor(v.length / 2)] : 0;
  };
  const vis = (i) => med(frames.filter(Boolean).map((lm) => lm[i]?.[2] ?? 0));
  return vis(24) >= vis(23) ? 24 : 23;
}
