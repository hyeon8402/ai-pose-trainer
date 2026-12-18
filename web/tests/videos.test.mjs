// Real videos as regression cases: landmarks precomputed in Python with the same MediaPipe
// models the phone uses (full: live camera, heavy: video analysis) and with lite, saved as
// e2e/<video>_<model>_landmarks.json[.gz], replayed at 30 fps like the app's video analysis.
// What really happens in each video (checked by eye):
//   41948: 1 good rep, then a failed rep (bar dumped) right before an edited cut
//   41946: 3 reps (back view, edited), 41951: 2 reps (AI video, 540x810)
//   41949: 5 reps, the video ends while the 5th rep is still coming up
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../js/filter.js";
import { HackSquatCounter, SquatCounter } from "../js/exercises.js";

const dir = new URL("../../e2e/", import.meta.url);
function load(name, model = "lite") {
  const plain = new URL(`${name}_${model}_landmarks.json`, dir);
  if (fs.existsSync(plain)) return JSON.parse(fs.readFileSync(plain, "utf8"));
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`${name}_${model}_landmarks.json.gz`, dir))).toString("utf8"));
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

for (const model of ["lite", "full", "heavy"]) {
  for (const pick of [false, true]) {
    const way = `${model}, ${pick ? "body-profile way" : "old way"}`;
    test(`41948 (failed rep + edited cut), ${way}: 1 good rep, the failed one set aside`, () => {
      const c = replay(load("41948", model), { pick });
      const full = c.attempts.filter((a) => a.full);
      assert.equal(c.count, 1);
      assert.equal(full.length, 2);
      assert.equal(full[0].check, null);
      assert.ok(["cut", "stand"].includes(full[1].check), `second rep: ${full[1].check}`);
    });
    test(`41946 (3 reps, back view, cuts), ${way}: 3 reps, none set aside`, () => {
      const c = replay(load("41946", model), { pick });
      assert.equal(c.count, 3);
      assert.ok(c.attempts.every((a) => !a.check));
    });
    test(`41949 (5 reps, video ends mid-rep), ${way}`, () => {
      const c = replay(load("41949", model), { pick });
      // lite misses reps; full sees the 5th rep reach the top just before the end; heavy
      // sees it still coming up when the video stops (counted as not finished)
      const expected = { lite: 2, full: 5, heavy: 4 }[model];
      assert.equal(c.count, expected);
      assert.ok(c.attempts.every((a) => !a.check));
    });
    test(`41951 (AI video, 2 reps), ${way}: 2 reps`, () => {
      const c = replay(load("41951", model), { pick, H: 810 });
      assert.equal(c.count, 2);
    });
  }
}

for (const model of ["heavy", "full"]) test(`42060 hack squat (side view, machine, soft knees at the top), ${model}: 6 reps`, () => {
  // the video part of an Instagram screen recording (cropped to 1080x620). The two models
  // see very different knee angles here (heavy bottom ~58°, full ~72°): both must count 6
  const frames = load("42060hack", model);
  for (const pick of [false, true]) {
    const f = new LandmarkFilter({ pick, estimate: pick });
    const c = new HackSquatCounter();
    c.setUp(null);
    const dur = frames.at(-1).t;
    let j = 0;
    for (let i = 0; i <= Math.floor(dur * 30); i++) {
      const t = i / 30;
      while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
      const fr = frames[j];
      const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * 1080, y * 620, v, ...fr.w[k]]) : null;
      c.update(f.apply(raw, 100 + t), 100 + t);
    }
    c.finish(100 + dur);
    assert.equal(c.count, 6);
    assert.ok(c.attempts.every((a) => a.full && !a.check));
    // the plain squat rules never see a "standing" top here (knees stay around 110°)
    assert.ok(c.attempts.every((a) => a.minAngle < 80));
  }
});

test("the plain squat counter does not count these hack squats (needs its own rules)", () => {
  const frames = load("42060hack", "heavy");
  const c = replay(frames, { pick: false, W: 1080, H: 620 });
  assert.equal(c.count, 0);
});

for (const model of ["heavy", "full"]) test(`42066 hack squat (another lifter, front-diagonal, full lockout), ${model}: 8 reps`, () => {
  // Instagram screen recording 890x1268. 8 bottoms at about 1.6, 4.0, 6.2, 9.1, 12.1, 14.8,
  // 17.7, 20.7 s (knee angles and hip travel agree); the video ends going down again.
  const frames = load("42066hack", model);
  const c = new HackSquatCounter();
  c.setUp(null);
  const f = new LandmarkFilter();
  const dur = frames.at(-1).t;
  let j = 0;
  for (let i = 0; i <= Math.floor(dur * 30); i++) {
    const t = i / 30;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * 890, y * 1268, v, ...fr.w[k]]) : null;
    c.update(f.apply(raw, 100 + t), 100 + t);
  }
  c.finish(100 + dur);
  assert.equal(c.count, 8);
  const full = c.attempts.filter((a) => a.full);
  assert.ok(full.every((a) => !a.check));
  // left-right is not measured on this machine (the full model used to read 19-30° here)
  assert.ok(full.every((a) => a.asym === null));
});

for (const model of ["heavy", "full"]) test(`42070 hack squat (third lifter, side-front diagonal, deep), ${model}: 7 reps`, () => {
  // 812x946 at 120 fps, resampled to 30. 7 bottoms at about 2.6, 6.0, 10.2, 14.8, 20.2, 25.1, 29.2 s
  // (counted by eye from the hip's travel); both models read the bottom knee angle at 46-53°.
  const frames = load("42070hack", model);
  const c = new HackSquatCounter();
  c.setUp(null);
  const f = new LandmarkFilter();
  const dur = frames.at(-1).t;
  let j = 0;
  for (let i = 0; i <= Math.floor(dur * 30); i++) {
    const t = i / 30;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * 812, y * 946, v, ...fr.w[k]]) : null;
    c.update(f.apply(raw, 100 + t), 100 + t);
  }
  c.finish(100 + dur);
  assert.equal(c.count, 7);
  assert.ok(c.attempts.filter((a) => a.full).every((a) => !a.check && a.asym === null));
});
