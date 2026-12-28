// Reproduce GPT review 5 (collab/reviews/2026-12-18_5_GPT_핵스쿼트2차3차검토.md).
// node e2e/review5.mjs
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../web/js/filter.js";
import { HackSquatCounter } from "../web/js/exercises.js";
import { rail, betterHip, timingStatus } from "../web/tests/machine-motion.js";
const SIZE = { "42060hack": [1080, 620], "42066hack": [890, 1268], "42070hack": [812, 946] };
const load = (v, m) => JSON.parse(zlib.gunzipSync(fs.readFileSync(`e2e/${v}_${m}_landmarks.json.gz`)).toString());
function replay(v, m, patch) {
  const [W, H] = SIZE[v];
  const frames = load(v, m);
  const c = new HackSquatCounter();
  c.setUp(null);
  if (patch) patch(c);
  const f = new LandmarkFilter();
  const dur = frames.at(-1).t;
  const log = [];
  let j = 0;
  for (let i = 0; i <= Math.floor(dur * 30); i++) {
    const t = i / 30;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    const raw = fr.l ? fr.l.map(([x, y, z, vv], k) => [x * W, y * H, vv, ...fr.w[k]]) : null;
    const lm = f.apply(raw, 100 + t);
    log.push({ t, lm });
    c.update(lm, 100 + t);
  }
  c.finish(100 + dur);
  return { c, log };
}
const railOf = (log) => {
  const hip = betterHip(log.map((x) => x.lm));
  return { hip, r: rail(log.filter((x) => x.lm && x.lm[hip][2] >= 0.4).map((x) => [x.t, x.lm[x.hip ?? hip][0], x.lm[hip][1]])) };
};

console.log("== 1. rail counterexamples (GPT: lateral 2, gap 1)");
const lateral = Array.from({ length: 181 }, (_, i) => [i / 30, 100 * Math.cos((2 * Math.PI * i) / 60), 0]);
const gap = Array.from({ length: 121 }, (_, i) => [i / 30, 0, i < 60 ? i * 2 : (120 - i) * 2]).filter(([t]) => t < 1 || t > 3);
const L = rail(lateral), G = rail(gap);
console.log("lateral", L.reps.length, L.status ?? "", "| gap", G.reps.length, G.status ?? "");

console.log("== 2. one side forced into the knee counter (GPT table 4)");
for (const v of Object.keys(SIZE)) for (const m of ["heavy", "full"]) {
  const res = [23, 24].map((hipId) => {
    const { c } = replay(v, m, (c) => { const o = c._visibleSides.bind(c); c._visibleSides = (lm) => o(lm).filter((s) => s.side[1] === hipId); });
    return `${c.count}(+확인 ${c.attempts.filter((a) => a.full && a.check).length})`;
  });
  const { log } = replay(v, m);
  console.log(v, m, "left/right", res.join(" / "), "betterHip", betterHip(log.map((x) => x.lm)) === 24 ? "right" : "left");
}

console.log("== 3. _isFrontal on every frame (GPT: 42066 663/670 heavy, 670/670 full; 42070 42 and 15/952)");
for (const v of ["42066hack", "42070hack"]) for (const m of ["heavy", "full"]) {
  const { c, log } = replay(v, m);
  const seen = log.filter((x) => x.lm);
  console.log(v, m, `${seen.filter((x) => c._isFrontal(x.lm)).length}/${seen.length}`);
}

console.log("== 4. knee bottom vs hip bottom timing (GPT: 42066 full rep 8 off by 0.433 s)");
for (const v of Object.keys(SIZE)) for (const m of ["heavy", "full"]) {
  const { c, log } = replay(v, m);
  const { r } = railOf(log);
  const st = c.attempts.filter((a) => a.full).map((a) => timingStatus(a, 100, r.reps));
  console.log(v, m, st.map((s) => (s.status === "aligned" ? "·" : `${s.status}${s.gap != null ? "(" + s.gap.toFixed(2) + ")" : ""}`)).join(" "));
  for (const a of c.attempts.filter((a) => a.full)) if (a.meanVelocity > 0.7) console.log("   fast", (a.end - 100).toFixed(1), a.meanVelocity.toFixed(2), "m/s");
}
