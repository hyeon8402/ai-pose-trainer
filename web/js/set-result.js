/**
 * Set result, the parts that are not on the page: the numbers kept with a saved set, the
 * comparison with the last set measured the same way, and the rep-by-rep bars (SVG text).
 * No DOM here, so node can test it.
 */
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const nums = (v) => v.filter((x) => typeof x === "number" && Number.isFinite(x));
const r1 = (v) => (v === null ? undefined : Math.round(v * 10) / 10);

/**
 * What to keep of a set (`cam` in the log): averages of the counted reps.
 *   depth  squat only: knee -> hip height, 0 = parallel, negative = deeper
 *   bend   smallest joint angle, smaller = deeper
 *   lower  seconds going down
 *   fix    the first thing to fix ("depth" | "form" | "tempo" | "balance"), "none" if all fine
 *   via    how it was measured, e.g. "live-full". Another model or a gallery video reads the
 *          same squat up to 15 degrees differently, so only equal `via` are compared.
 */
export function setNumbers(summary, via) {
  const full = summary.attempts.filter((a) => a.full && !a.check);
  const depths = nums(full.map((a) => a.depth));
  const speeds = nums(full.map((a) => a.meanVelocity)).filter((v) => v > 0);
  const speed = mean(speeds);
  return {
    score: summary.avgScore != null ? Math.round(summary.avgScore) : undefined,
    velocityLoss: summary.velocityLoss != null ? Math.round(summary.velocityLoss) : undefined,
    meanVelocity: speed === null ? undefined : Math.round(speed * 100) / 100,
    depth: full.length && depths.length === full.length ? r1(mean(depths)) : undefined,
    bend: r1(mean(nums(full.map((a) => a.minAngle)))),
    lower: r1(mean(nums(full.map((a) => a.eccentric)))),
    fix: full.length ? summary.fixes[0]?.key ?? "none" : undefined,
    via,
  };
}

/** The newest saved set of this exercise finished before `before` and measured the same way. */
export function lastMeasured(workouts, exId, via, before = Infinity) {
  let best = null;
  for (const w of workouts) {
    for (const e of w.exercises) {
      if (e.exId !== exId) continue;
      for (const s of e.sets) {
        if (!s.done || s.cam?.via !== via) continue;
        const at = s.doneAt ?? w.end ?? w.start;
        if (at < before && (!best || at >= best.at)) best = { at, kg: s.kg, reps: s.reps, cam: s.cam };
      }
    }
  }
  return best;
}

// A smaller change than this is "about the same": the camera's own reading moves this much.
export const SAME = { depth: 8, lower: 0.3, loss: 8 };

/** Rows of the comparison: { key, name, was, now, word }. Only what both sets have. */
export function compareRows(was, now) {
  const rows = [];
  const add = (key, name, a, b, unit, same, up, down) => {
    if (a == null || b == null) return;
    const d = b - a;
    const word = Math.abs(d) < same ? "비슷해요" : d > 0 ? up : down;
    rows.push({ key, name, was: `${a}${unit}`, now: `${b}${unit}`, word });
  };
  const deg = "\u00b0";
  if (was.depth != null && now.depth != null) add("depth", "앉은 깊이", Math.round(was.depth), Math.round(now.depth), deg, SAME.depth, "덜 앉았어요", "더 깊어요");
  else add("depth", "굽힌 각도", was.bend == null ? null : Math.round(was.bend), now.bend == null ? null : Math.round(now.bend), deg, SAME.depth, "덜 내려갔어요", "더 깊어요");
  add("lower", "내려가는 시간", was.lower, now.lower, "초", SAME.lower, "더 천천히", "더 빨라요");
  add("loss", "속도 저하", was.velocityLoss, now.velocityLoss, "%", SAME.loss, "더 느려졌어요", "덜 느려졌어요");
  return rows;
}

/** The last set's first thing to fix, when this set has it on target; else null. */
export function fixedSince(was, summary) {
  if (!was?.fix || was.fix === "none") return null;
  const full = summary.attempts.filter((a) => a.full && !a.check);
  const scores = nums(full.map((a) => a.parts?.[was.fix]?.score));
  // measured in every rep and on target on average (the same 0.8 as in exercises.js)
  return full.length && scores.length === full.length && mean(scores) >= 0.8 ? was.fix : null;
}

/** Each rep's speed coming up as % of the faster of the first two counted reps. */
export function speedPercents(attempts) {
  const v = attempts.map((a) => (a.full && !a.check && a.meanVelocity > 0 ? a.meanVelocity : null));
  const best = Math.max(0, ...v.filter((x) => x !== null).slice(0, 2));
  return v.map((x) => (x === null || !best ? null : Math.round((100 * x) / best)));
}

/**
 * Bar rows for the set: [{ key, title, note, target, max, bars: [{ v, label, status }] }].
 * `v` is the bar's length. A rep that was not counted has v null and status "half" or "check".
 */
export function repBars(attempts) {
  const kind = (a) => (!a.full ? "half" : a.check ? "check" : null);
  const full = attempts.filter((a) => a.full && !a.check);
  if (!full.length) return [];
  const rows = [];
  const push = (key, title, note, target, value, label, status) => {
    const bars = attempts.map((a, i) => {
      const k = kind(a);
      const v = k ? null : value(a, i);
      return v == null ? { v: null, label: "", status: k ?? "none" } : { v, label: label(a, i), status: status(a) };
    });
    if (!bars.some((b) => b.v !== null)) return;
    const max = Math.max(target ?? 0, ...bars.map((b) => b.v ?? 0)) * 1.05;
    rows.push({ key, title, note, target, max, bars });
  };
  const part = (key) => (a) => a.parts?.[key]?.status ?? "none";
  const hips = full.every((a) => a.depth != null); // squats: 90 = standing, 0 = parallel
  if (hips) push("depth", "앉은 깊이", "점선 = 패럴렐, 막대가 길수록 깊어요", 90, (a) => Math.max(0, 90 - a.depth), (a) => `${Math.round(a.depth)}\u00b0`, part("depth"));
  else push("depth", "굽힌 깊이", "막대가 길수록 깊어요", null, (a) => Math.max(0, 180 - a.minAngle), (a) => `${Math.round(a.minAngle)}\u00b0`, part("depth"));
  push("lower", "내려가는 시간", "점선 = 목표 1초", 1, (a) => a.eccentric, (a) => `${Math.round(a.eccentric * 10) / 10}`, part("tempo"));
  const pct = speedPercents(attempts);
  push("speed", "올라오는 빠르기", "점선 = 처음 두 번 중 빠른 쪽 (100%)", 100, (_a, i) => pct[i], (_a, i) => `${pct[i]}`, () => "plain");
  return rows;
}

/** One row of bars as SVG. `jump`: bars can be pressed (video review). */
export function barsSvg(row, { jump = false } = {}) {
  const W = 340;
  const H = 92;
  const top = 16;
  const base = H - 16;
  const n = row.bars.length;
  const step = W / Math.max(n, 5); // a short set keeps normal bar widths
  const left = (W - step * n) / 2;
  const w = Math.min(34, step * 0.68);
  const y = (v) => base - (v / row.max) * (base - top);
  const f = (v) => v.toFixed(1);
  const every = n > 14 ? 2 : 1; // labels would touch
  const bars = row.bars
    .map((b, i) => {
      const cx = left + step * (i + 0.5);
      const hit = jump ? ` data-rep="${i}" class="jump"` : "";
      const no = i % every === 0 ? `<text class="n" x="${f(cx)}" y="${H - 3}">${i + 1}</text>` : "";
      if (b.v === null) {
        const t = { half: "덜", check: "?" }[b.status] ?? "-";
        return `<g${hit}><rect class="hit" x="${f(cx - step / 2)}" y="0" width="${f(step)}" height="${H}"/><text class="skip" x="${f(cx)}" y="${base - 4}">${t}</text>${no}</g>`;
      }
      const yy = y(b.v);
      const label = i % every === 0 ? `<text class="val${base - yy > 18 ? " in" : ""}" x="${f(cx)}" y="${f(base - yy > 18 ? yy + 12 : yy - 4)}">${b.label}</text>` : "";
      return `<g${hit}><rect class="hit" x="${f(cx - step / 2)}" y="0" width="${f(step)}" height="${H}"/><rect class="bar b-${b.status}" x="${f(cx - w / 2)}" y="${f(yy)}" width="${f(w)}" height="${f(Math.max(2, base - yy))}" rx="3"/>${label}${no}</g>`;
    })
    .join("");
  const line = row.target ? `<line class="target" x1="0" x2="${W}" y1="${f(y(row.target))}" y2="${f(y(row.target))}"/>` : "";
  const said = row.bars.map((b, i) => `${i + 1}회 ${b.v === null ? "제외" : b.label}`).join(", ");
  return `<svg class="bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${row.title}: ${said}">${line}${bars}</svg>`;
}
