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

const GAP_S = 0.2; // a longer hole in the track (person not seen) splits it: no rep across it
const MIN_TILT = 20; // degrees: a travel axis flatter than this is not a squat machine's path

/**
 * points: [[t, x, y], ...] of one tracked point (picture pixels), in time order.
 * Returns { reps: [{ bottom, returnAt, pxSec }], range, axis, status, gaps }.
 * - bottom = time of the lowest point of the travel, pxSec = speed between 15% and 65%
 *   of the way back up (interpolated between frames).
 * - "Down" is down the PICTURE (picture y grows downwards), not the first movement: the
 *   axis is signed by picture y, so a set that starts at the bottom still works.
 * - status: "ok" | "short" (too few points) | "still" (travel under MIN_RANGE_PX) |
 *   "horizontal" (the travel axis is within MIN_TILT° of level: up and down are not
 *   defined, so nothing is counted).
 * - gaps: holes longer than GAP_S. The axis and range come from all points, but smoothing
 *   and the rep search restart after each hole, so a rep is never made up across one.
 * Smoothing is centred (uses 3 future frames): after-the-fact only, not for live use.
 * GPT review 5 counterexamples: a level back-and-forth gave 2 reps and a track whose whole
 * bottom was missing gave 1; both now give 0.
 */
export function rail(points) {
  const empty = { reps: [], range: 0, axis: null, status: "short", gaps: 0 };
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
  // the direction the point moves most along (principal axis), signed so that + = down the picture
  const a = Math.atan2(2 * xy, xx - yy) / 2;
  const sign = Math.sin(a) < 0 ? -1 : 1;
  const q = points.map(([, x, y]) => ((x - X) * Math.cos(a) + (y - Y) * Math.sin(a)) * sign);
  // parts between holes
  const parts = [];
  for (let i = 0; i < points.length; i++) {
    if (!i || points[i][0] - points[i - 1][0] > GAP_S || points[i][0] <= points[i - 1][0]) parts.push([]);
    parts.at(-1).push(i);
  }
  const s = new Array(q.length);
  for (const part of parts)
    part.forEach((i, k) => (s[i] = avg(part.slice(Math.max(0, k - SMOOTH), k + SMOOTH + 1).map((j) => q[j]))));
  const sorted = [...s].sort((u, v) => u - v);
  const pct = (p) => sorted[Math.floor(p * (s.length - 1))];
  const range = pct(0.95) - pct(0.05);
  const base = { reps: [], range, axis: a, gaps: parts.length - 1 };
  if (!(range >= MIN_RANGE_PX)) return { ...base, status: "still" };
  if (Math.abs(Math.sin(a)) < Math.sin((MIN_TILT * Math.PI) / 180)) return { ...base, status: "horizontal" };
  const t = (i) => points[i][0];
  const reps = [];
  for (const part of parts) {
    let down = true;
    let lo = part[0]; // highest point so far (smallest s) while going down
    let hi = part[0]; // lowest point (largest s) of the current rep
    for (const i of part.slice(1)) {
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
  }
  return { ...base, reps, status: "ok" };
}

const TIMING_S = 0.3; // knee bottom and hip bottom further apart than this: "review" (trial value)

/**
 * Does a knee-angle rep's bottom line up with the hip's bottom from rail()? (GPT review 5)
 * a: a counter attempt; base: the counter's time of the file's 0 s; railReps: rail().reps.
 * Returns { status: "aligned" | "review" | "unmatched", gap } — gap in seconds when matched.
 * Knee bottom = a.end − a.concentric (the counter measures concentric from the bottom).
 */
export function timingStatus(a, base, railReps) {
  if (!a?.full || a.check || !Number.isFinite(a.concentric)) return { status: "unmatched", gap: null };
  const lo = a.start - base;
  const hi = a.end - base;
  const hits = (railReps || []).filter((r) => r.bottom >= lo && r.bottom <= hi);
  if (hits.length !== 1) return { status: "unmatched", gap: null };
  const gap = hi - a.concentric - hits[0].bottom;
  return { status: Math.abs(gap) > TIMING_S ? "review" : "aligned", gap };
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
