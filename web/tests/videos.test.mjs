// Real videos as regression cases: landmarks precomputed in Python with the same MediaPipe
// models the phone uses (full: live camera, heavy: video analysis) and with lite, saved as
// e2e/<video>_<model>_landmarks.json[.gz], replayed at 30 fps like the app's video analysis.
// What really happens in each video (checked by eye) is in TRUTH below, kept apart from what
// each model is expected to give today (GPT review 5): a test can pin today's output while
// still reporting how far it is from the truth (t.diagnostic, shown with --test-reporter=spec).
//   41948, 41946, 41949: Instagram screen recordings (real lifters, edited); 41951: AI video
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

// done = reps finished, unfinished = a rep the video cuts off, check = reps set aside
export const TRUTH = {
  41946: { done: 3 },
  41948: { done: 1, check: 1 }, // 2nd rep fails (bar dumped) right before a cut
  41949: { done: 4, unfinished: 1 }, // ends at 18.2 s with the 5th rep almost, not quite, up
  41951: { done: 2 },
  "42060hack": { done: 6 },
  "42066hack": { done: 8, unfinished: 1 }, // ends going down again: no 9th rep
  "42070hack": { done: 7 },
  // the user's own sets (2026-12-18), touch-and-go with soft knees at the top
  my27159: { done: 4, unfinished: 1 }, // back-diagonal; ends with the 5th rep almost up
  my42071: { done: 7 }, // front, pauses standing between some reps
  my29689: { done: 5, unfinished: 1 }, // front; ends with the 6th rep coming up
  my28993: { done: 8, unfinished: 1 }, // Smith machine, side-back; ends coming up
};
function vsTruth(t, video, c) {
  const diff = c.count - TRUTH[video].done;
  t.diagnostic(`${video}: ${c.count} counted vs ${TRUTH[video].done} by eye (${diff > 0 ? "+" : ""}${diff})`);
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
    test(`41949 (4 reps + the 5th cut off coming up), ${way}`, (t) => {
      const c = replay(load("41949", model), { pick });
      vsTruth(t, "41949", c);
      // today's output, NOT the truth: lite and full count the cut-off 5th rep as done (+1,
      // their knee angle reads it straight); heavy matches (4 + not finished). Before the hip
      // return (touch-and-go) lite merged 3.4-15.5 s into one rep and gave 2.
      const expected = { lite: 5, full: 5, heavy: 4 }[model];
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

for (const model of ["heavy", "full"]) test(`42066 hack squat (another lifter, front-diagonal, full lockout), ${model}: 8 reps`, (t) => {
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
  vsTruth(t, "42066hack", c);
  // the last move down (22.2 s) is cut off: heavy sees it as a not-finished rep, full not at all
  const half = c.attempts.filter((a) => !a.full);
  assert.equal(half.length, { heavy: 1, full: 0 }[model]);
  if (half.length) assert.ok(half[0].start - 100 > 22);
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

// The user's own squats: touch-and-go reps with soft knees at the top. From the front or back
// the knee angle there reads 113-141°, under the learned finish line, so before the hips were
// used (SquatCounter._hipBack) these gave 0 (29689), 2 (27159 heavy) and 6 (42071 full).
const MINE = {
  my27159: { W: 614, H: 672, heavy: [4, 1, 0], full: [5, 0, 1] }, // [counted, not finished, set aside]
  my42071: { W: 574, H: 578, heavy: [7, 0, 0], full: [7, 0, 0] },
  my29689: { W: 570, H: 598, heavy: [5, 1, 0], full: [5, 1, 0] },
  my28993: { W: 632, H: 914, heavy: [8, 1, 0], full: [8, 1, 0] },
};
for (const [video, v] of Object.entries(MINE)) for (const model of ["heavy", "full"]) {
  test(`${video} (user's own touch-and-go squats), ${model}`, (t) => {
    const c = replay(load(video, model), { pick: false, W: v.W, H: v.H });
    vsTruth(t, video, c);
    const [n, half, check] = v[model];
    assert.equal(c.count, n);
    assert.equal(c.attempts.filter((a) => !a.full).length, half);
    assert.equal(c.attempts.filter((a) => a.full && a.check).length, check);
  });
}
// 27159 full: +1 vs truth — the backlit stand-up at 15-16 s puts the hips at chest height
// (one rep set aside as "stand"), and the cut-off last rep reads 175° (counted as done).

// GPT review 6
test("no rep's lowering is timed from before the previous attempt ended (user's sets, both filters)", () => {
  for (const [video, v] of Object.entries(MINE)) for (const model of ["heavy", "full"]) for (const pick of [false, true]) {
    const A = replay(load(video, model), { pick, W: v.W, H: v.H }).attempts;
    A.forEach((a, i) => {
      if (!i || a.eccentric == null || a.fromBottom == null) return;
      const lowerFrom = a.end - a.fromBottom - a.eccentric;
      assert.ok(lowerFrom >= A[i - 1].end - 1e-6, `${video} ${model} ${pick ? "pick" : "base"} rep ${i + 1}: lowering from ${lowerFrom - 100} < previous end ${A[i - 1].end - 100}`);
    });
  }
});

test("hip-finished reps record how they finished and take speed from the top, not from the confirming frame", () => {
  const c = replay(load("my29689", "heavy"), { pick: false, W: 570, H: 598 });
  const done = c.attempts.filter((a) => a.full);
  assert.ok(done.every((a) => a.doneBy === "hip"));
  done.forEach((a) => assert.ok(a.confirmedAt - a.end > 0.1 && a.confirmedAt - a.end < 0.3));
  // 0.226 before (distance measured at the confirming frame, already lower again), 0.236 while
  // the moment spent at the bottom still counted as coming up
  assert.ok(done[0].meanVelocity > 0.24 && done[0].meanVelocity < 0.3, `${done[0].meanVelocity}`);
});

for (const [model, n] of [["heavy", 6], ["full", 7]]) test(`my42071 at 15 fps (a slow phone), ${model}: ${n} reps (was 3-4 before time-based smoothing)`, () => {
  const c = replay(load("my42071", model), { pick: false, W: 574, H: 578, fps: 15 });
  assert.equal(c.count, n);
});

test("both models agree how much slower the set got (a pause at the bottom is not a slow lift)", () => {
  // before: 20 % and 0 % for the very same video
  const [heavy, full] = ["heavy", "full"].map((m) => replay(load("my42071", m), { pick: false, W: 574, H: 578 }).summary().velocityLoss);
  assert.ok(Math.abs(heavy - full) < 6, `${heavy} vs ${full}`);
});
