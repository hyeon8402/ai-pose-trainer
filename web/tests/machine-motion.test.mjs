// Experimental machine-path cross-check (web/js/machine-motion.js). Display only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../js/filter.js";
import { rail, betterHip } from "../js/machine-motion.js";

const dir = new URL("../../e2e/", import.meta.url);
const load = (model, video = "42060hack") => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`${video}_${model}_landmarks.json.gz`, dir))).toString());

function hipTrack(model, video = "42060hack", W = 1080, H = 620) {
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
