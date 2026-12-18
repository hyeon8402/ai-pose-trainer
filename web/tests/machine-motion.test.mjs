// Experimental machine-path cross-check (web/js/machine-motion.js). Display only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../js/filter.js";
import { rail, betterHip, timingStatus } from "../js/machine-motion.js";

const dir = new URL("../../e2e/", import.meta.url);
const load = (model, video = "42060hack") => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`${video}_${model}_landmarks.json.gz`, dir))).toString());

function hipTrack(model, video = "42060hack", W = 1080, H = 620, keep = null) {
  const frames = load(model, video);
  const f = new LandmarkFilter();
  const out = [];
  let j = 0;
  for (let i = 0; i <= Math.floor(frames.at(-1).t * 30); i++) {
    const t = i / 30;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    out.push({ t, lm: f.apply(fr.l ? fr.l.map(([x, y, z, v], k) => [W * x, H * y, v, ...fr.w[k]]) : null, 100 + t) });
  }
  const hip = betterHip(out.map((o) => o.lm));
  if (keep) keep.push(...out);
  return out.filter((o) => o.lm && o.lm[hip][2] >= 0.4).map((o) => [o.t, o.lm[hip][0], o.lm[hip][1]]);
}

test("hack squat 42060: the hip's travel finds the same 6 bottoms with heavy and full", () => {
  const [h, f] = [rail(hipTrack("heavy")), rail(hipTrack("full"))];
  assert.equal(h.reps.length, 6);
  assert.equal(f.reps.length, 6);
  h.reps.forEach((r, i) => assert.ok(Math.abs(r.bottom - f.reps[i].bottom) <= 0.05, `rep ${i + 1}: ${r.bottom} vs ${f.reps[i].bottom}`));
  // by eye, the first rep sits at the bottom from about 3.4 s to 4.3 s and rises from ~4.4 s
  assert.ok(h.reps[0].bottom > 3.3 && h.reps[0].bottom < 4.4);
});

test("a still video (small jitter only) gives no reps", () => {
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const pts = Array.from({ length: 300 }, (_, i) => [i / 30, 500 + rnd() * 4, 300 + rnd() * 4]);
  assert.equal(rail(pts).reps.length, 0);
});

test("a clean diagonal back-and-forth: every rep, at its bottom, with a speed", () => {
  const pts = [];
  for (let i = 0; i < 30 * 12; i++) {
    const t = i / 30;
    const d = 100 * (1 - Math.cos((2 * Math.PI * t) / 3)); // 0..200 px along the rail, 3 s per rep
    pts.push([t, 400 + 0.7 * d, 300 + 0.7 * d]);
  }
  const r = rail(pts);
  assert.equal(r.reps.length, 4);
  r.reps.forEach((rep, i) => assert.ok(Math.abs(rep.bottom - (1.5 + 3 * i)) < 0.1, `bottom ${rep.bottom}`));
  assert.ok(r.reps.every((rep) => rep.pxSec > 0));
});

test("too few points or bad input: no reps, no crash", () => {
  assert.deepEqual(rail([]).reps, []);
  assert.deepEqual(rail(null).reps, []);
  assert.deepEqual(rail([[0, 1, 1]]).reps, []);
});

test("hack squat 42066 (another lifter, front-diagonal): the hip's travel finds 8 reps with both models", () => {
  const [h, f] = [rail(hipTrack("heavy", "42066hack", 890, 1268)), rail(hipTrack("full", "42066hack", 890, 1268))];
  assert.equal(h.reps.length, 8);
  assert.equal(f.reps.length, 8);
  h.reps.forEach((r, i) => assert.ok(Math.abs(r.bottom - f.reps[i].bottom) <= 0.2, `rep ${i + 1}: ${r.bottom} vs ${f.reps[i].bottom}`));
});

test("hack squat 42070 (third lifter): the hip's travel finds 7 reps with both models", () => {
  const [h, f] = [rail(hipTrack("heavy", "42070hack", 812, 946)), rail(hipTrack("full", "42070hack", 812, 946))];
  assert.equal(h.reps.length, 7);
  assert.equal(f.reps.length, 7);
  h.reps.forEach((r, i) => assert.ok(Math.abs(r.bottom - f.reps[i].bottom) <= 0.2, `rep ${i + 1}: ${r.bottom} vs ${f.reps[i].bottom}`));
});

// GPT review 5 counterexamples
test("rail: a level back-and-forth is not counted (axis too flat to tell up from down)", () => {
  const lateral = Array.from({ length: 181 }, (_, i) => [i / 30, 100 * Math.cos((2 * Math.PI * i) / 60), 0]);
  const r = rail(lateral);
  assert.equal(r.reps.length, 0);
  assert.equal(r.status, "horizontal");
});

test("rail: no rep is made up across a hole in the track (the whole bottom missing)", () => {
  const gap = Array.from({ length: 121 }, (_, i) => [i / 30, 0, i < 60 ? i * 2 : (120 - i) * 2]).filter(([t]) => t < 1 || t > 3);
  const r = rail(gap);
  assert.equal(r.reps.length, 0);
  assert.equal(r.gaps, 1);
});

test("rail: short holes (under 0.2 s) do not split a rep", () => {
  const pts = Array.from({ length: 241 }, (_, i) => [i / 30, 0, 50 - 50 * Math.cos((2 * Math.PI * i) / 60)]).filter(([t]) => !(t > 0.9 && t < 1.05));
  const r = rail(pts);
  assert.equal(r.gaps, 0);
  assert.equal(r.reps.length, 4);
});

test("rail: a set that starts at the bottom still counts by picture down, not first move", () => {
  // starts low (y large), goes up, then 3 full down-and-ups
  const pts = Array.from({ length: 241 }, (_, i) => [i / 30, 0, 50 + 50 * Math.cos((2 * Math.PI * i) / 60)]);
  const r = rail(pts);
  assert.equal(r.reps.length, 3);
  r.reps.forEach((x, k) => assert.ok(Math.abs(x.bottom - 2 * (k + 1)) < 0.1, `bottom ${x.bottom}`));
});

test("timingStatus: knee bottom vs hip bottom", () => {
  const a = { full: true, check: null, start: 101, end: 104, concentric: 2 }; // knee bottom 104 - 100 - 2 = 2.0 s
  assert.equal(timingStatus(a, 100, [{ bottom: 2.1 }]).status, "aligned");
  assert.equal(timingStatus(a, 100, [{ bottom: 2.5 }]).status, "review");
  assert.equal(timingStatus(a, 100, []).status, "unmatched");
  assert.equal(timingStatus(a, 100, [{ bottom: 1.5 }, { bottom: 2.5 }]).status, "unmatched");
  assert.equal(timingStatus({ ...a, check: "stand" }, 100, [{ bottom: 2 }]).status, "unmatched");
});

test("42066 full: rep 8's knee bottom is 0.43 s after the hip's (GPT review 5), the rest line up", async () => {
  const { HackSquatCounter } = await import("../js/exercises.js");
  const log = [];
  const r = rail(hipTrack("full", "42066hack", 890, 1268, log));
  const c = new HackSquatCounter();
  c.setUp(null);
  for (const o of log) c.update(o.lm, 100 + o.t);
  c.finish(100 + log.at(-1).t);
  const st = c.attempts.filter((a) => a.full).map((a) => timingStatus(a, 100, r.reps));
  assert.deepEqual(st.map((x) => x.status), [...Array(7).fill("aligned"), "review"]);
  assert.ok(Math.abs(st[7].gap - 0.433) < 0.05, `gap ${st[7].gap}`);
});
