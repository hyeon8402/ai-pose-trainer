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
  depthLabel,
  elevation,
  linScore,
  torsoAngle,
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
  // the face (nose, eyes) is seen: the person faces the camera
  [0, 2, 5].forEach((i) => (lm[i] = [shoulder[0] + 10, shoulder[1] - 40, 0.99]));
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

// ---- recorded MP4 duration fix -------------------------------------------------
import { fixMp4Duration } from "../js/mp4fix.js";

function box(type, ...parts) {
  const body = parts.flatMap((p) => [...p]);
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  out.set(body, 8);
  return out;
}
const u32 = (...values) => {
  const a = new Uint8Array(values.length * 4);
  values.forEach((v, i) => new DataView(a.buffer).setUint32(i * 4, v));
  return a;
};
const u64 = (v) => u32(Math.floor(v / 2 ** 32), v >>> 0);

/** A fragmented MP4 like Chrome makes: duration 0 in the header, 2 fragments of 3 s. */
function chromeLikeMp4() {
  const mvhd = box("mvhd", u32(0x01000000), u64(0), u64(0), u32(1000), u64(0), new Uint8Array(80));
  const tkhd = box("tkhd", u32(0x01000003), u64(0), u64(0), u32(1, 0), u64(0), new Uint8Array(60));
  const mdhd = box("mdhd", u32(0x01000000), u64(0), u64(0), u32(30000), u64(0), u32(0));
  const moov = box("moov", mvhd, box("trak", tkhd, box("mdia", mdhd)),
    box("mvex", box("trex", u32(0, 1, 1, 0, 0, 0))));
  const fragment = (start) => {
    const durations = Array.from({ length: 30 }, () => 3000); // 30 frames x 0.1 s
    const trun = box("trun", u32(0x01000101, 30, 0), u32(...durations));
    const traf = box("traf", box("tfhd", u32(0x020000, 1)), box("tfdt", u32(0x01000000), u64(start)), trun);
    return [box("moof", traf), box("mdat", new Uint8Array(4))];
  };
  const parts = [box("ftyp", u32(0x69736f6d)), moov, ...fragment(0), ...fragment(90000)];
  const file = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    file.set(p, o);
    o += p.length;
  }
  return file;
}

function headerDurations(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = String.fromCharCode(...bytes);
  const at = (type) => text.indexOf(type) + 4; // start of the box body
  return {
    mvhd: Number(v.getBigUint64(at("mvhd") + 24)),
    tkhd: Number(v.getBigUint64(at("tkhd") + 28)),
    mdhd: Number(v.getBigUint64(at("mdhd") + 24)),
    mehd: text.includes("mehd") ? Number(v.getBigUint64(at("mehd") + 4)) : null,
    moovSize: v.getUint32(text.indexOf("moov") - 4),
  };
}

test("recorded mp4 gets its full duration in the header", () => {
  const original = chromeLikeMp4();
  assert.equal(headerDurations(original).mvhd, 0);
  const fixed = fixMp4Duration(original.buffer);
  const d = headerDurations(fixed);
  assert.equal(d.mvhd, 6000); // 6 s in a 1000 timescale
  assert.equal(d.tkhd, 6000);
  assert.equal(d.mdhd, 180000); // 6 s in a 30000 timescale
  assert.equal(d.mehd, 6000);
  assert.equal(fixed.length, original.length + 20);
  assert.equal(d.moovSize, headerDurations(original).moovSize + 20);
  // the media after the header is untouched
  assert.deepEqual(fixed.subarray(fixed.length - 200), original.subarray(original.length - 200));
});

test("mp4 fix leaves other files alone", () => {
  const junk = new Uint8Array([1, 2, 3, 4, 5]);
  assert.deepEqual(fixMp4Duration(junk.buffer), junk);
});

// ---- per-rep information --------------------------------------------------------
test("torso angle: picture, phone tilt and 3D front view", () => {
  const rad = (d) => (d * Math.PI) / 180;
  // upright torso in the picture, phone upright
  assert.equal(Math.round(torsoAngle([100, 100, 1], [100, 300, 1])), 0);
  // the same picture taken with the phone rolled 10 degrees: really leaning 10 degrees
  const rolled = [Math.sin(rad(10)), -Math.cos(rad(10)), 0];
  assert.equal(Math.round(torsoAngle([100, 100, 1], [100, 300, 1], rolled)), 10);
  // front view: leaning back 20 degrees away from the camera (only visible in 3D)
  const sh = [100, 100, 1, 0, -0.5 * Math.cos(rad(20)), 0.5 * Math.sin(rad(20))];
  const hip = [100, 300, 1, 0, 0, 0];
  assert.equal(Math.round(torsoAngle(sh, hip)), 20);
  // ...and the phone itself leans back 20 degrees, looking up: torso really upright
  const lookingUp = [0, -Math.cos(rad(20)), Math.sin(rad(20))];
  assert.equal(Math.round(torsoAngle(sh, hip, lookingUp)), 0);
});

test("each rep records its range of motion and torso movement", () => {
  const c = new ChestPressCounter();
  const clock = new Clock(c, pressLandmarks);
  for (let k = 0; k < 10; k++) clock.frame(170, { torso: 100 }); // leaning back 10 deg
  clock.rep(170, 80, { torso: 100 });
  const rep = c.lastRep;
  assert.equal(rep.full, true);
  assert.ok(Math.abs(rep.topAngle - 170) < 2, `top ${rep.topAngle}`);
  assert.ok(rep.minAngle > 78 && rep.minAngle < 92, `bottom ${rep.minAngle}`);
  assert.ok(Math.abs(rep.range - (rep.topAngle - rep.minAngle)) < 1e-9);
  assert.ok(Math.abs(rep.torso - 10) < 1, `torso ${rep.torso}`);
  assert.ok(rep.torsoSway < 1, `sway ${rep.torsoSway}`);

  // second rep rocking the torso back and forth
  const angles = [...ramp(170, 80), ...ramp(80, 170)];
  angles.forEach((a, i) => clock.frame(a, { torso: i < angles.length / 2 ? 100 : 120 }));
  assert.equal(c.count, 2);
  assert.ok(c.lastRep.torsoSway > 10, `sway ${c.lastRep.torsoSway}`);
  const s = c.summary();
  assert.ok(s.avgRange > 70);
  assert.ok(s.maxTorsoSway > 10);
});

test("bench angle is shown from horizontal", () => {
  const c = new BenchPressCounter();
  const clock = new Clock(c, pressLandmarks);
  clock.rep(175, 80, { torso: 0 }); // flat
  assert.ok(c.lastRep.torso < 2, `flat ${c.lastRep.torso}`);
  for (let k = 0; k < 10; k++) clock.frame(175, { torso: 30, arm: 115 });
  clock.rep(175, 80, { torso: 30, arm: 115 }); // 30 degree incline
  assert.ok(Math.abs(c.lastRep.torso - 30) < 2, `incline ${c.lastRep.torso}`);
});

// ---- recognition clean-up -------------------------------------------------------
import { LandmarkFilter, OneEuro } from "../js/filter.js";

test("both arms are averaged when they agree, the better one wins otherwise", () => {
  const both = (left, right, leftVis = 0.99, rightVis = 0.99) => {
    const lm = pressLandmarks(left, { torso: 90 });
    const r = pressLandmarks(right, { torso: 90 });
    [[11, 12], [13, 14], [15, 16], [23, 24]].forEach(([l, rr]) => {
      lm[rr] = [...r[l]];
    });
    [13, 15].forEach((i) => (lm[i][2] = leftVis));
    [14, 16].forEach((i) => (lm[i][2] = rightVis));
    return lm;
  };
  const c = new ChestPressCounter();
  assert.equal(Math.round(c.update(both(120, 140), 0).angle), 130); // agree: average
  const d = new ChestPressCounter();
  // the right forearm is misread (60 deg off) and less visible: ignore it
  assert.equal(Math.round(d.update(both(120, 60, 0.95, 0.6), 0).angle), 120);
});

test("a frame with an impossible arm length is dropped", () => {
  const f = new LandmarkFilter({ smooth: false });
  const lm = () => pressLandmarks(150, { torso: 90 });
  for (let i = 0; i < 10; i++) f.apply(lm(), i / 30);
  const broken = lm();
  broken[15] = [broken[15][0] + 400, broken[15][1], 0.9]; // wrist jumps across the room
  const out = f.apply(broken, 10 / 30);
  assert.equal(out[15][2], 0); // marked invisible for this frame
  assert.ok(Math.abs(out[15][0] - lm()[15][0]) < 1e-6); // keeps the last good position
  assert.ok(out[11][2] > 0.5); // the shoulder is not involved
  // a normal frame afterwards is accepted again
  assert.ok(f.apply(lm(), 11 / 30)[15][2] > 0.5);
});

test("a bone that really changes is accepted after a while", () => {
  const f = new LandmarkFilter({ smooth: false, recover: 5 });
  const lm = (scale) => {
    const p = pressLandmarks(150, { torso: 90 });
    p[15] = [300 + (p[15][0] - 300) * scale, 300 + (p[15][1] - 300) * scale, 0.99];
    return p;
  };
  for (let i = 0; i < 10; i++) f.apply(lm(1), i / 30);
  let out;
  for (let i = 0; i < 8; i++) out = f.apply(lm(2.5), (10 + i) / 30);
  assert.ok(out[15][2] > 0.5);
});

test("one euro filter: calm when still, quick when moving", () => {
  const f = new OneEuro({ beta: 0.01 });
  let v;
  for (let i = 0; i < 30; i++) v = f.filter(100 + (i % 2 ? 3 : -3), i / 30); // jitter of 6 px
  assert.ok(Math.abs(v - 100) < 2, `still ${v}`);
  for (let i = 30; i < 45; i++) v = f.filter(100 + (i - 29) * 30, i / 30); // fast move
  assert.ok(v > 100 + 15 * 30 - 120, `moving ${v}`); // stays close behind
});

test("push-ups still count with the phone on its side (screen rotation locked)", () => {
  // the picture arrives turned by 90 degrees: (x, y) -> (600 - y, x); true up then points right
  const turned = (angle, opts) =>
    pushupLandmarks(angle, opts).map(([x, y, v]) => (v ? [600 - y, x, v] : [x, y, v]));
  const withSensor = new PushUpCounter();
  withSensor.setUp([1, 0, 0]);
  const clock = new Clock(withSensor, turned);
  for (let i = 0; i < 3; i++) {
    clock.rep(175, 70);
    clock.idle(175);
  }
  assert.equal(withSensor.count, 3);
  // standing up (also turned) still never counts
  for (const angle of [...ramp(175, 50), ...ramp(50, 175)]) clock.frame(angle, { standing: true });
  assert.equal(withSensor.count, 3);

  // without the sensor the turned picture looks like someone standing: no reps
  const noSensor = new PushUpCounter();
  const s = new Clock(noSensor, turned).rep(175, 70);
  assert.equal(noSensor.count, 0);
});

test("a person whose lockout reads low (about 148 degrees) still gets every push-up", () => {
  // arms never read straighter than 148: the old fixed 150-degree line missed every rep
  const c = new PushUpCounter();
  const clock = new Clock(c, pushupLandmarks);
  for (let k = 0; k < 8; k++) clock.frame(148); // starting plank
  for (let i = 0; i < 5; i++) {
    clock.rep(148, 65);
    for (let k = 0; k < 4; k++) clock.frame(148);
  }
  assert.equal(c.count, 5);
  assert.ok(c.thresholds().up < 140, `${JSON.stringify(c.thresholds())}`);
  // a wobble at the top is still not a rep
  for (const a of [148, 135, 125, 135, 148]) clock.frame(a);
  assert.equal(c.count, 5);
});

test("thresholds never go above the defaults for straight-armed people", () => {
  const c = new PushUpCounter();
  const clock = new Clock(c, pushupLandmarks);
  for (let i = 0; i < 3; i++) clock.rep(178, 70);
  assert.equal(c.count, 3);
  assert.deepEqual(c.thresholds(), { up: c.UP_ANGLE, start: c.START_ANGLE });
});

test("squat depth: hip height against the knee, labelled", () => {
  // the helper keeps the shin vertical, so knee angle 90 puts the hip level with the knee
  const at = (k) => squatLandmarks(k);
  assert.equal(Math.round(elevation(at(90)[25], at(90)[23])), 0);
  assert.equal(Math.round(elevation(at(70)[25], at(70)[23])), -20);
  assert.equal(Math.round(elevation(at(180)[25], at(180)[23])), 90);
  assert.equal(depthLabel(-20), "below parallel");
  assert.equal(depthLabel(3), "parallel");
  assert.equal(depthLabel(25), "half");
  assert.equal(depthLabel(50), "quarter");

  const c = new SquatCounter();
  const clock = new Clock(c, squatLandmarks);
  clock.rep(175, 70); // deep
  clock.rep(175, 100); // just past the counting line: hip still well above the knee
  const [deep, shallow] = c.attempts;
  assert.ok(deep.depth < -10, `deep ${deep.depth}`);
  assert.ok(shallow.depth > 5, `shallow ${shallow.depth}`);
  assert.equal(c.summary().deepestSquat, deep.depth);
  // a rolled phone is corrected by the tilt sensor: up rotated 10 degrees
  const r = (10 * Math.PI) / 180;
  const p = squatLandmarks(90);
  assert.equal(Math.round(elevation(p[25], p[23], [Math.sin(r), -Math.cos(r), 0])), 10);
});

// ---- per-rep measurements and scores -----------------------------------------------
/** A rep with separate speeds: `down` and `up` frames per 5 degrees step. */
function timedRep(clock, top, bottom, { downStep = 5, upStep = 5, options } = {}) {
  for (const a of ramp(top, bottom, downStep)) clock.frame(a, options);
  for (const a of ramp(bottom, top, upStep)) clock.frame(a, options);
}

test("linScore and statuses", () => {
  assert.equal(linScore(0, 0, 35), 1);
  assert.equal(linScore(35, 0, 35), 0);
  assert.equal(linScore(17.5, 0, 35), 0.5);
  assert.equal(linScore(170, 165, 145), 1);
  assert.equal(linScore(null, 0, 1), null);
});

test("each squat rep gets tempo, travel, speed and a score", () => {
  const c = new SquatCounter();
  c.setBodyHeight(175);
  const clock = new Clock(c, squatLandmarks);
  clock.idle(175);
  timedRep(clock, 175, 70, { downStep: 3, upStep: 6 }); // slow down, faster up
  const a = c.lastRep;
  assert.equal(a.full, true);
  assert.ok(a.eccentric > a.concentric, `${a.eccentric} vs ${a.concentric}`);
  assert.ok(a.travelCm > 30 && a.travelCm < 100, `travel ${a.travelCm}`);
  assert.ok(a.meanVelocity > 0.2 && a.meanVelocity < 3, `v ${a.meanVelocity}`);
  assert.ok(a.peakVelocity >= a.meanVelocity * 0.8, `peak ${a.peakVelocity}`);
  assert.ok(a.score >= 0 && a.score <= 100);
  assert.equal(a.parts.depth.status, "good"); // below parallel
  assert.equal(a.parts.balance.score, null); // only one side visible: left out
});

test("a deep controlled squat beats a shallow dropped one", () => {
  const c = new SquatCounter();
  const clock = new Clock(c, squatLandmarks);
  clock.idle(175);
  timedRep(clock, 175, 70, { downStep: 3 });
  const good = c.lastRep.score;
  clock.idle(175);
  // only to a 100 degree knee (hips well above the knees), dropped fast
  for (const a of [155, 130, 105, 100, 100, 100]) clock.frame(a);
  for (const a of ramp(100, 175, 5)) clock.frame(a);
  const poor = c.lastRep;
  assert.equal(poor.full, true);
  assert.ok(good - poor.score >= 25, `${good} vs ${poor.score}`);
  assert.notEqual(poor.parts.depth.status, "good");
  assert.notEqual(poor.parts.tempo.status, "good");
  // over the set, depth averages out above the line (one deep, one shallow); tempo does not
  const fixes = c.summary().fixes.map((f) => f.key);
  assert.deepEqual(fixes, ["tempo"]);
});

test("slowing down over a set shows as velocity loss", () => {
  const c = new SquatCounter();
  const clock = new Clock(c, squatLandmarks);
  clock.idle(175);
  for (const up of [10, 10, 8, 6, 4, 3]) {
    timedRep(clock, 175, 70, { upStep: up });
    clock.idle(175, 3);
  }
  const s = c.summary();
  assert.equal(s.reps, 6);
  assert.ok(s.velocityLoss > 40, `loss ${s.velocityLoss}`);
  assert.ok(s.avgScore > 0);
});

test("left-right difference lowers the balance part", () => {
  // two legs: the right knee bends 20 degrees less than the left; seen from the front
  const both = (k) => {
    const lm = squatLandmarks(k);
    const r = squatLandmarks(Math.min(180, k + 20));
    [[11, 12], [23, 24], [25, 26], [27, 28]].forEach(([l, rr]) => (lm[rr] = [...r[l]]));
    lm[11][0] += 50; // left shoulder on the right of the picture: facing the camera
    lm[12][0] -= 50;
    return lm;
  };
  const c = new SquatCounter();
  const clock = new Clock(c, both);
  clock.idle(175);
  timedRep(clock, 175, 70, { downStep: 3 });
  const a = c.lastRep;
  assert.ok(a.asym > 12, `asym ${a.asym}`);
  assert.notEqual(a.parts.balance.status, "good");
});

test("seen from behind: left-right difference is not measured", () => {
  const both = (k) => {
    const lm = squatLandmarks(k);
    const r = squatLandmarks(Math.min(180, k + 20));
    [[11, 12], [23, 24], [25, 26], [27, 28]].forEach(([l, rr]) => (lm[rr] = [...r[l]]));
    [0, 2, 5].forEach((i) => (lm[i][2] = 0.1)); // no face: back to the camera
    return lm;
  };
  const c = new SquatCounter();
  const clock = new Clock(c, both);
  clock.idle(175);
  timedRep(clock, 175, 70, { downStep: 3 });
  assert.equal(c.lastRep.asym, null);
  assert.ok(c.summary().backView);
});

test("a rep that takes over 6 s to come up is set aside, not counted", () => {
  const c = new SquatCounter();
  const clock = new Clock(c, (k) => squatLandmarks(k));
  clock.idle(175);
  timedRep(clock, 175, 70, { downStep: 3 });
  assert.equal(c.count, 1);
  // stuck at the bottom for 7 s, then standing again (e.g. a failed rep, edited video)
  for (const k of ramp(175, 70, 3)) clock.frame(k);
  for (let i = 0; i < 7 * FPS; i++) clock.frame(70);
  for (const k of ramp(70, 175, 3)) clock.frame(k);
  clock.idle(175);
  assert.equal(c.count, 1);
  assert.equal(c.lastRep.check, "stuck");
  assert.equal(c.summary().reps, 1);
  assert.equal(c.summary().checkReps, 1);
});

test("a sudden jump of the body mid-rep (edited video) is set aside", () => {
  const c = new SquatCounter();
  let shift = 0;
  const clock = new Clock(c, (k) => squatLandmarks(k).map((p) => (p[2] ? [p[0] + shift, p[1], p[2]] : p)));
  clock.idle(175);
  for (const k of ramp(175, 70, 3)) clock.frame(k);
  shift = 400; // scene cut: the person is somewhere else in the picture
  for (const k of ramp(70, 175, 3)) clock.frame(k);
  clock.idle(175);
  assert.equal(c.count, 0);
  assert.equal(c.lastRep.check, "cut");
});

test("back view with a few face-like frames: left-right difference still dropped", () => {
  let n = 0;
  const both = (k) => {
    const lm = squatLandmarks(k);
    const r = squatLandmarks(Math.min(180, k + 20));
    [[11, 12], [23, 24], [25, 26], [27, 28]].forEach(([l, rr]) => (lm[rr] = [...r[l]]));
    n += 1;
    if (n % 3) [0, 2, 5].forEach((i) => (lm[i][2] = 0.1)); // face seen in only 1 frame of 3
    return lm;
  };
  const c = new SquatCounter();
  const clock = new Clock(c, both);
  clock.idle(175);
  timedRep(clock, 175, 70, { downStep: 3 });
  assert.equal(c.lastRep.asym, null);
});

test("side or 45-degree view: left-right difference is not measured", () => {
  const both = (k) => {
    const lm = squatLandmarks(k);
    const r = squatLandmarks(Math.min(180, k + 20));
    [[11, 12], [23, 24], [25, 26], [27, 28]].forEach(([l, rr]) => (lm[rr] = [...r[l]]));
    lm[11][0] += 15; // shoulders close together: seen from the side, face visible
    lm[12][0] -= 15;
    return lm;
  };
  const c = new SquatCounter();
  const clock = new Clock(c, both);
  clock.idle(175);
  timedRep(clock, 175, 70, { downStep: 3 });
  assert.equal(c.lastRep.asym, null);
});

test("resting at the top with the knees a little softer is not counted as lowering", async () => {
  // real set (my42071): locked out at 153 degrees, then stood about 5 s at 148 before rep 7
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const { LandmarkFilter } = await import("../js/filter.js");
  const frames = JSON.parse(gunzipSync(readFileSync(new URL("../../e2e/my42071_heavy_landmarks.json.gz", import.meta.url))));
  const [c, f] = [new SquatCounter(), new LandmarkFilter()];
  c.setUp(null);
  for (const r of frames) c.update(f.apply(r.l ? r.l.map(([x, y, , v], k) => [x * 540, y * 960, v, ...r.w[k]]) : null, 100 + r.t), 100 + r.t);
  const lower = c.attempts.filter((a) => a.full).map((a) => a.eccentric);
  assert.equal(lower.length, 7);
  assert.ok(lower.every((v) => v > 1.5 && v < 3), lower.map((v) => v.toFixed(1)).join());
});

test("a pause at the bottom does not make the way up look slow", () => {
  const c = new SquatCounter();
  c.setBodyHeight(175);
  const clock = new Clock(c, squatLandmarks);
  clock.idle(175);
  timedRep(clock, 175, 70);
  timedRep(clock, 175, 70);
  const [plain] = c.attempts;
  for (let a = 175; a >= 70; a -= 5) clock.idle(a, 1);
  clock.idle(70, 60); // 2 s down there
  for (let a = 70; a <= 175; a += 5) clock.idle(a, 1);
  clock.idle(175);
  const paused = c.attempts.at(-1);
  assert.ok(Math.abs(paused.concentric - plain.concentric) < 0.2, `${paused.concentric} vs ${plain.concentric}`);
});
