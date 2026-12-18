// Real videos as regression cases: landmarks precomputed with the LITE pose model in Python
// (e2e/*_lite_landmarks.json[.gz]) and replayed at 30 fps like the app's video analysis.
// Lite counts fewer reps than the phone's full/heavy model (41949 has 5 real reps, lite
// finds 2), so these check "no change for the worse", not true accuracy.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../js/filter.js";
import { SquatCounter } from "../js/exercises.js";

const dir = new URL("../../e2e/", import.meta.url);
function load(name) {
  const plain = new URL(`${name}_lite_landmarks.json`, dir);
  if (fs.existsSync(plain)) return JSON.parse(fs.readFileSync(plain, "utf8"));
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`${name}_lite_landmarks.json.gz`, dir))).toString("utf8"));
}

function replay(frames, { pick, W = 540, H = 1170, fps = 30 }) {
  const f = new LandmarkFilter({ pick, estimate: pick });
  const c = new SquatCounter();
  c.setUp(null);
  const dur = frames.at(-1).t;
  let j = 0;
  for (let i = 0; i <= Math.floor(dur * fps); i++) {
    const t = i / fps;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * W, y * H, v, ...fr.w[k]]) : null;
    c.update(f.apply(raw, 100 + t), 100 + t);
  }
  c.finish(100 + dur);
  return c;
}

for (const pick of [false, true]) {
  const way = pick ? "body-profile way" : "old way";
  test(`41948 (failed rep + edited cut), ${way}: 1 good rep, the failed one set aside`, () => {
    const c = replay(load("41948"), { pick });
    const full = c.attempts.filter((a) => a.full);
    assert.equal(c.count, 1);
    assert.equal(full.length, 2);
    assert.equal(full[0].check, null);
    assert.ok(["cut", "stand"].includes(full[1].check), `second rep: ${full[1].check}`);
  });
  test(`41946 (3 reps, back view, cuts), ${way}: 3 reps, none set aside`, () => {
    const c = replay(load("41946"), { pick });
    assert.equal(c.count, 3);
    assert.ok(c.attempts.every((a) => !a.check));
  });
  test(`41949 (5 reps; lite finds 2), ${way}: no fewer than before`, () => {
    const c = replay(load("41949"), { pick });
    assert.ok(c.count >= 2, `count ${c.count}`);
  });
  test(`41951 (AI video, 2 reps), ${way}: 2 reps`, () => {
    const c = replay(load("41951"), { pick, H: 810 });
    assert.equal(c.count, 2);
  });
}
