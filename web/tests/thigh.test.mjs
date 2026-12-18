// Thigh mode (web/js/thigh.js) and "no hold-still step" checks for the wrist mode, on a
// simulated body: the sensor is strapped on in a random orientation, the person walks,
// braces for a fraction of a second and squats (touch-and-go too). Accelerometer =
// gravity + the sensor's real acceleration (from its path), gyroscope = its real rotation,
// both with noise and a gyro offset, at 100 Hz.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ThighProcessor, depthWord } from "../js/thigh.js";
import { ImuProcessor } from "../js/imu.js";

const D2R = Math.PI / 180;
const mul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const T = (A) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[j][i]));
const mv = (A, v) => A.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const rotX = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
function rotAxis([x, y, z], a) {
  const n = Math.hypot(x, y, z);
  [x, y, z] = [x / n, y / n, z / n];
  const c = Math.cos(a), s = Math.sin(a), C = 1 - c;
  return [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]];
}
function rng(seed) {
  let r = seed;
  return () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
}

/** R(t): world-from-sensor rotation, p(t): sensor position (m). World z = up. */
function simulate(R, p, dur, { seed = 1, noise = 0.01, gyroNoise = 0.8, gyroBias = [1.5, -1, 0.7] } = {}) {
  const rand = rng(seed);
  const h = 0.01;
  const out = [];
  for (let k = 0; k * h <= dur; k++) {
    const t = k * h;
    const acc = [0, 1, 2].map((i) => (p(t + h)[i] - 2 * p(t)[i] + p(t - h)[i]) / (h * h));
    const f = [acc[0] / 9.80665, acc[1] / 9.80665, 1 + acc[2] / 9.80665]; // what an accelerometer feels, g
    const Rt = R(t);
    const a = mv(T(Rt), f).map((x) => x + rand() * noise);
    // gyro: the small rotation from t to t+h, in sensor coordinates
    const dR = mul(T(Rt), R(t + h));
    const w = [(dR[2][1] - dR[1][2]) / 2 / h, (dR[0][2] - dR[2][0]) / 2 / h, (dR[1][0] - dR[0][1]) / 2 / h];
    const g = w.map((x, i) => x / D2R + gyroBias[i] + rand() * gyroNoise);
    out.push({ t, a, g });
  }
  return out;
}

/**
 * Thigh angle from vertical over time: walking (±swing) for `walk` s, a short brace, then
 * reps [{ depth°, down s, pause s, up s, top s }]. Returns { theta(t) in rad, dur, bottoms }.
 */
function squatPlan({ walk = 3, swing = 25, brace = 0.4, reps, sit = 0, stand = 0 }) {
  const segs = [];
  if (sit) {
    segs.push({ len: sit, f: () => 90 });
    segs.push({ len: 1.2, f: (u) => 90 * (1 - u) });
    segs.push({ len: stand, f: () => 0 });
  }
  segs.push({ len: walk, f: (u) => swing * Math.sin(2 * Math.PI * u * walk) });
  segs.push({ len: brace, f: () => 0 });
  const bottoms = [];
  let t0 = segs.reduce((s, x) => s + x.len, 0);
  for (const r of reps) {
    segs.push({ len: r.down, f: (u) => (r.depth * (1 - Math.cos(Math.PI * u))) / 2 });
    segs.push({ len: r.pause, f: () => r.depth });
    segs.push({ len: r.up, f: (u) => (r.depth * (1 + Math.cos(Math.PI * u))) / 2 });
    segs.push({ len: r.top, f: () => 0 });
    bottoms.push({ start: t0 + r.down, end: t0 + r.down + r.pause });
    t0 += r.down + r.pause + r.up + r.top;
  }
  segs.push({ len: 1.5, f: () => 0 });
  const dur = segs.reduce((s, x) => s + x.len, 0);
  const theta = (t) => {
    let s0 = 0;
    for (const sg of segs) {
      if (t < s0 + sg.len) return sg.f((t - s0) / sg.len) * D2R;
      s0 += sg.len;
    }
    return 0;
  };
  return { theta, dur, bottoms };
}

/** A thigh sensor strapped on with a random orientation (mount), 0.3 m below the hip. */
function thighSamples(plan, seed = 1) {
  const r = rng(seed * 7 + 3);
  const mount = rotAxis([r(), r(), r() + 0.1], Math.PI * r());
  const R = (t) => mul(rotX(plan.theta(t)), mount);
  // the hip drops and goes back as the thigh tilts; the sensor sits on the thigh
  const p = (t) => {
    const th = plan.theta(t);
    const hip = [0, -0.25 * Math.sin(th), -0.45 * (1 - Math.cos(th))];
    return [hip[0], hip[1] + 0.3 * Math.sin(th), hip[2] - 0.3 * Math.cos(th)];
  };
  return simulate(R, p, plan.dur, { seed });
}

const run = (samples, proc = new ThighProcessor()) => {
  const events = [];
  for (const s of samples) {
    const e = proc.push(s);
    if (e) events.push([s.t, e]);
  }
  proc.finish();
  return { proc, events };
};

const fiveReps = [0, 1, 2, 3, 4].map((i) => ({ depth: 95 - i, down: 1.5, pause: 0.2, up: 0.9 + 0.15 * i, top: 0 }));

for (const seed of [1, 2, 3]) test(`thigh: 5 touch-and-go squats after walking, no hold-still step, random mount ${seed}`, () => {
  const plan = squatPlan({ reps: fiveReps });
  const { proc } = run(thighSamples(plan, seed));
  assert.equal(proc.reps.length, 5);
  proc.reps.forEach((r, i) => {
    assert.ok(Math.abs(r.depth - (95 - i)) < 6, `rep ${i + 1} depth ${r.depth.toFixed(1)}`);
    // timed from 3° off the top to 3° off the bottom: 1.16 s of the 1.5 s cosine move
    assert.ok(Math.abs(r.eccentric - 1.16) < 0.2, `rep ${i + 1} lowering ${r.eccentric.toFixed(2)} s`);
    // standing up: 3° off the bottom to 3° off the top (touch-and-go: the next rep starts there)
    const up = 0.9 + 0.15 * i;
    assert.ok(Math.abs(r.concentric - 0.77 * up) < 0.2, `rep ${i + 1} standing up ${r.concentric.toFixed(2)} s vs ~${(0.77 * up).toFixed(2)}`);
    assert.equal(depthWord(r.depth), "평행 이상");
  });
  const s = proc.summary();
  assert.ok(s.speedLoss > 25, `standing-up speed loss ${s.speedLoss}%`);
  assert.equal(s.halfReps, 0);
});

test("thigh: depth words, and quarter squats are shown as shallow attempts, not counted", () => {
  const reps = [60, 60, 35, 35].map((depth) => ({ depth, down: 1.2, pause: 0, up: 1, top: 0.5 }));
  const { proc } = run(thighSamples(squatPlan({ reps }), 4));
  assert.equal(proc.reps.length, 2);
  assert.equal(proc.summary().halfReps, 2);
  assert.equal(depthWord(proc.reps[0].depth), "얕음");
});

test("thigh: walking around is not squatting", () => {
  const { proc } = run(thighSamples(squatPlan({ walk: 12, reps: [] }), 5));
  assert.equal(proc.reps.length, 0);
  assert.equal(proc.attempts.length, 0);
});

test("thigh: connected while sitting on a bench, then stood up for the set: the reference moves to the stance", () => {
  const reps = [0, 1, 2].map(() => ({ depth: 90, down: 1.4, pause: 0.3, up: 1, top: 0.6 }));
  const { proc, events } = run(thighSamples(squatPlan({ sit: 6, stand: 5, walk: 1, reps }), 6));
  assert.ok(events.some(([, e]) => e === "reref"));
  assert.equal(proc.reps.length, 3);
  proc.reps.forEach((r) => assert.ok(Math.abs(r.depth - 90) < 6, `depth ${r.depth.toFixed(1)}`));
});

test("thigh: a long pause squat (2.5 s at the bottom) stays one rep and its pause is timed", () => {
  const reps = [{ depth: 100, down: 1.5, pause: 2.5, up: 1, top: 0.5 }];
  const { proc } = run(thighSamples(squatPlan({ reps }), 7));
  assert.equal(proc.reps.length, 1);
  assert.ok(Math.abs(proc.reps[0].pause - 2.5) < 0.5, `pause ${proc.reps[0].pause.toFixed(2)} s`);
});

// ---- wrist mode: what "hold still" is really needed ----------------------------------
function wristSet(brace) {
  const r = rng(11);
  const mount = rotAxis([r(), r(), r() + 0.1], Math.PI * r());
  const wave = 3; // s of moving the arm around while strapping on (rotating ±60° and shaking)
  const reps = 5, depth = 0.45, down = 1.4, up = 0.9; // touch-and-go: no pause at the top
  const cycle = down + up;
  const dur = wave + brace + reps * cycle + 1.5;
  const R = (t) => (t < wave ? mul(rotAxis([1, 0.4, 0.2], 1.05 * Math.sin(2.3 * t) * (1 - t / wave)), mount) : mount);
  const z = (t) => {
    if (t < wave) return 0.08 * Math.sin(5 * t) * (1 - t / wave);
    const u = t - wave - brace;
    if (u < 0 || u >= reps * cycle) return 0;
    const k = u % cycle;
    return k < down ? (-depth * (1 - Math.cos((Math.PI * k) / down))) / 2 : (-depth * (1 + Math.cos((Math.PI * (k - down)) / up))) / 2;
  };
  const p = new ImuProcessor();
  let readyAtStart = null;
  for (const s of simulate(R, (t) => [0, 0, z(t)], dur, { seed: 12 })) {
    p.push(s);
    if (readyAtStart === null && s.t >= wave + brace) readyAtStart = p.ready;
  }
  return { p, truth: depth / up, readyAtStart };
}

test("wrist: after swinging the arm, a ~1 s brace before touch-and-go reps is enough — speeds right, shown as ready", () => {
  const { p, truth, readyAtStart } = wristSet(1.0);
  assert.equal(p.reps.length, 5);
  assert.ok(readyAtStart);
  for (const rep of p.reps) assert.ok(Math.abs(rep.meanVelocity - truth) / truth < 0.12, `speed ${rep.meanVelocity.toFixed(3)} vs ${truth.toFixed(3)}`);
});

test("wrist: only a 0.4 s brace: the reps are still counted, the app shows it was not ready (first speeds read low)", () => {
  const { p, readyAtStart } = wristSet(0.4);
  assert.equal(p.reps.length, 5);
  assert.equal(readyAtStart, false);
});

// ---- chip errors (MPU6886-class: accelerometer offset up to ~±0.06 g per axis, scale ±3 %,
// gyro offset a few °/s). Before 2026-12-19 an offset over 0.03 g along "up" meant the wrist
// mode never saw a rest, never learned the offset and counted nothing.
const CHIPS = {
  typical: { ab: [0.03, -0.02, 0.04], sc: [1.01, 0.99, 1.02], gb: [1.5, -1, 0.7] },
  bad: { ab: [0.06, -0.06, 0.08], sc: [1.03, 0.97, 1.04], gb: [4, -3, 2.5] },
};
export const distort = (S, c) => S.map((s) => ({ t: s.t, a: s.a.map((x, i) => x * c.sc[i] + c.ab[i]), g: s.g.map((x, i) => x + c.gb[i]) }));
function wristPlain(seed) {
  const r = rng(seed);
  const mount = rotAxis([r(), r(), r() + 0.1], Math.PI * r());
  const reps = 5, depth = 0.45, down = 1.4, up = 0.9, cycle = down + up + 0.3, brace = 1.5;
  const z = (t) => {
    const u = t - brace;
    if (u < 0 || u >= reps * cycle) return 0;
    const k = u % cycle;
    if (k < down) return (-depth * (1 - Math.cos((Math.PI * k) / down))) / 2;
    if (k < down + up) return (-depth * (1 + Math.cos((Math.PI * (k - down)) / up))) / 2;
    return 0;
  };
  return { samples: simulate(() => mount, (t) => [0, 0, z(t)], brace + reps * cycle + 1.5, { seed, gyroBias: [0, 0, 0] }), truth: depth / up };
}
for (const [name, chip] of Object.entries(CHIPS)) test(`wrist: a ${name} chip's offsets still give 5 reps (3 mounts)`, () => {
  for (const seed of [11, 12, 13]) {
    const { samples, truth } = wristPlain(seed);
    const p = new ImuProcessor();
    for (const s of distort(samples, chip)) p.push(s);
    assert.equal(p.reps.length, 5, `mount ${seed}`);
    if (name === "typical") for (const rep of p.reps) assert.ok(Math.abs(rep.meanVelocity - truth) / truth < 0.1, `mount ${seed}: ${rep.meanVelocity.toFixed(3)}`);
  }
});
