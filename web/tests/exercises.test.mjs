// Tests for the counting logic using simulated body landmarks (no camera needed).
// Run from the web/ folder:   node --test
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BenchPressCounter,
  ChestPressCounter,
  PushUpCounter,
  SquatCounter,
  calculateAngle,
} from "../js/exercises.js";

const FPS = 30;

/** Side view: knee angle in degrees; `lean` shifts the shoulder forward (pixels). */
function squatLandmarks(kneeAngle, { lean = 0 } = {}) {
  const lm = Array.from({ length: 33 }, () => [0, 0, 0]);
  const t = (kneeAngle * Math.PI) / 180;
  const knee = [300, 300];
  const ankle = [300, 400];
  const hip = [300 + 100 * Math.sin(t), 300 + 100 * Math.cos(t)];
  const shoulder = [hip[0] + lean, hip[1] - 120];
  [[11, shoulder], [23, hip], [25, knee], [27, ankle]].forEach(([i, p]) => {
    lm[i] = [p[0], p[1], 0.99];
  });
  return lm;
}

/** Side view of a person in the push-up position (or standing). */
function pushupLandmarks(elbowAngle, { hipY = 310, standing = false } = {}) {
  const lm = Array.from({ length: 33 }, () => [0, 0, 0]);
  let points;
  if (standing) {
    points = { 11: [100, 100], 13: [100, 150], 15: [100, 200], 23: [100, 250], 25: [100, 350], 27: [100, 450] };
  } else {
    const offset = elbowAngle < 180 ? 40 / Math.tan((elbowAngle / 2) * (Math.PI / 180)) : 0;
    points = { 11: [100, 300], 13: [100 - offset, 340], 15: [100, 380], 23: [260, hipY], 25: [400, 320], 27: [540, 330] };
  }
  for (const [i, p] of Object.entries(points)) lm[i] = [p[0], p[1], 0.99];
  return lm;
}

function ramp(start, end, step = 5) {
  const n = Math.max(1, Math.trunc(Math.abs(end - start) / step));
  return Array.from({ length: n }, (_, i) => start + ((end - start) * (i + 1)) / n);
}

/** Feeds frames to a counter with video-style timestamps. */
class Clock {
  constructor(counter, makeLandmarks) {
    Object.assign(this, { counter, make: makeLandmarks, t: 0 });
  }
  frame(angle, options) {
    const state = this.counter.update(this.make(angle, options), this.t);
    this.t += 1 / FPS;
    return state;
  }
  rep(top, depth, options) {
    for (const angle of [...ramp(top, depth), ...ramp(depth, top)]) this.frame(angle, options);
  }
  idle(top, frames = 10) {
    for (let i = 0; i < frames; i++) this.frame(top);
  }
}

test("calculateAngle", () => {
  assert.equal(Math.round(calculateAngle([0, -1], [0, 0], [0, 1])), 180);
  assert.equal(Math.round(calculateAngle([1, 0], [0, 0], [0, 1])), 90);
});

test("squat counts deep reps only", () => {
  const c = new SquatCounter();
  const clock = new Clock(c, squatLandmarks);
  for (let i = 0; i < 3; i++) {
    clock.rep(175, 80);
    clock.idle(175);
  }
  assert.equal(c.count, 3);
  clock.rep(175, 118); // clear attempt, not deep enough
  assert.equal(c.count, 3);
  assert.equal(c.halfReps, 1);
});

test("a tiny wobble is not a half rep", () => {
  const c = new SquatCounter();
  new Clock(c, squatLandmarks).rep(175, 146);
  assert.equal(c.count, 0);
  assert.equal(c.halfReps, 0);
});

test("an unfinished movement becomes a half rep on finish()", () => {
  const c = new SquatCounter();
  const clock = new Clock(c, squatLandmarks);
  for (const angle of ramp(175, 110)) clock.frame(angle);
  c.finish(clock.t);
  assert.equal(c.count, 0);
  assert.equal(c.halfReps, 1);
});

test("squat form warning and statistics", () => {
  const c = new SquatCounter();
  const clock = new Clock(c, squatLandmarks);
  clock.rep(175, 80); // good rep
  clock.idle(175);
  clock.rep(175, 80, { lean: 400 }); // torso leans far forward (> 70 degrees)
  const s = c.summary();
  assert.equal(s.reps, 2);
  assert.equal(s.formIssueReps, 1);
  assert.equal(s.goodFormReps, 1);
  assert.ok(s.avgRepTime > 0.5 && s.avgRepTime < 3.0); // seconds, about 1.0 here
  assert.ok(s.bestDepth < 90);
});

test("push-ups count and ignore standing", () => {
  const c = new PushUpCounter();
  const clock = new Clock(c, pushupLandmarks);
  for (let i = 0; i < 3; i++) {
    clock.rep(175, 70);
    clock.idle(175);
  }
  assert.equal(c.count, 3);
  for (const angle of [...ramp(175, 50), ...ramp(50, 175)]) clock.frame(angle, { standing: true });
  assert.equal(c.count, 3);
});

test("push-up alignment warning", () => {
  const c = new PushUpCounter();
  new Clock(c, pushupLandmarks).rep(175, 70, { hipY: 200 }); // hips piked high
  const s = c.summary();
  assert.equal(s.reps, 1);
  assert.equal(s.formIssueReps, 1);
});

test("reset and restartMotion", () => {
  const c = new SquatCounter();
  new Clock(c, squatLandmarks).rep(175, 80);
  c.restartMotion();
  assert.equal(c.count, 1); // restart keeps the count and statistics
  c.reset();
  assert.equal(c.count, 0);
  assert.deepEqual(c.attempts, []);
});

test("missing person and hidden legs", () => {
  const c = new SquatCounter();
  assert.equal(c.update(null, 0).feedback, "No person detected");
  const hidden = Array.from({ length: 33 }, () => [0, 0, 0]);
  assert.match(c.update(hidden, 0.1).feedback, /Step back/);
});
/**
 * Side view of a press. `torso` is the shoulder->hip direction in degrees (0 = to the
 * right, 90 = straight down); `arm` is the hip-shoulder-wrist angle (90 = arms at a right
 * angle to the torso). Elbows bend toward the hips, as in a real press.
 */
function pressLandmarks(elbowAngle, { torso = 0, arm = 90 } = {}) {
  const lm = Array.from({ length: 33 }, () => [0, 0, 0]);
  const rad = (deg) => (deg * Math.PI) / 180;
  const shoulder = [300, 300];
  const d = [Math.cos(rad(torso)), Math.sin(rad(torso))]; // toward the hip
  const p = [Math.cos(rad(torso - arm)), Math.sin(rad(torso - arm))]; // toward the wrist
  const reach = 2 * 80 * Math.sin(rad(elbowAngle) / 2); // upper arm = forearm = 80
  const bend = Math.sqrt(Math.max(0, 80 ** 2 - (reach / 2) ** 2));
  const wrist = [shoulder[0] + reach * p[0], shoulder[1] + reach * p[1]];
  const mid = [(shoulder[0] + wrist[0]) / 2, (shoulder[1] + wrist[1]) / 2];
  // push the elbow sideways (perpendicular to the arm) toward the hips
  const n = [p[1], -p[0]];
  const sign = n[0] * d[0] + n[1] * d[1] >= 0 ? 1 : -1;
  const elbow = [mid[0] + sign * bend * n[0], mid[1] + sign * bend * n[1]];
  const hip = [shoulder[0] + 150 * d[0], shoulder[1] + 150 * d[1]];
  [[11, shoulder], [13, elbow], [15, wrist], [23, hip]].forEach(([i, q]) => {
    lm[i] = [q[0], q[1], 0.99];
  });
  return lm;
}

/** Standing biceps curl: upper arm hangs by the side, forearm swings up. */
function curlLandmarks(elbowAngle) {
  const lm = Array.from({ length: 33 }, () => [0, 0, 0]);
  const t = (elbowAngle * Math.PI) / 180;
  const shoulder = [300, 300];
  const elbow = [300, 380];
  const wrist = [300 + 80 * Math.sin(t), 380 - 80 * Math.cos(t)];
  [[11, shoulder], [13, elbow], [15, wrist], [23, [300, 450]]].forEach(([i, q]) => {
    lm[i] = [q[0], q[1], 0.99];
  });
  return lm;
}

test("press helper builds the requested angles", () => {
  const lm = pressLandmarks(120, { torso: 30, arm: 100 });
  assert.equal(Math.round(calculateAngle(lm[11], lm[13], lm[15])), 120);
  assert.equal(Math.round(calculateAngle(lm[23], lm[11], lm[15])), 100);
});

for (const [name, options] of [
  ["flat bench", { torso: 0 }],
  ["incline bench", { torso: 40, arm: 125 }],
]) {
  test(`bench press counts on a ${name}`, () => {
    const c = new BenchPressCounter();
    const clock = new Clock(c, pressLandmarks);
    for (let i = 0; i < 3; i++) {
      clock.rep(175, 80, options);
      for (let k = 0; k < 10; k++) clock.frame(175, options);
    }
    assert.equal(c.count, 3);
    clock.rep(175, 115, options); // stopped well above the chest
    assert.equal(c.count, 3);
    assert.equal(c.halfReps, 1);
  });
}

test("chest press counts sitting upright", () => {
  const c = new ChestPressCounter();
  const clock = new Clock(c, pressLandmarks);
  const upright = { torso: 90 };
  for (let i = 0; i < 3; i++) clock.rep(170, 80, upright);
  assert.equal(c.count, 3);
});

test("presses ignore curls, hanging arms and overhead presses", () => {
  for (const Counter of [BenchPressCounter, ChestPressCounter]) {
    const c = new Counter();
    const curl = new Clock(c, curlLandmarks);
    curl.rep(178, 40); // curl up and down
    curl.rep(40, 178); // and the other way round
    const state = curl.frame(178);
    assert.match(state.feedback, /^Hold /);
    assert.equal(c.count, 0);
    new Clock(c, pressLandmarks).rep(175, 80, { torso: 90, arm: 175 }); // overhead
    assert.equal(c.count, 0);
  }
});
