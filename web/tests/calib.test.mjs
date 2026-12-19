// Six-face calibration and the automatic gyro offset (web/js/calib.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Corrector, FACES, FaceCalibrator, checkCalibration, clearCal, loadCal, saveCal, solveCalibration } from "../js/calib.js";
import { shallowTest } from "../js/imu.js";
import { ImuProcessor } from "../js/imu.js";
import { ThighProcessor } from "../js/thigh.js";
import { D2R, mul, rotAxis, rng, simulate } from "./sim.mjs";

const BAD = { ab: [0.06, -0.06, 0.08], sc: [1.03, 0.97, 1.04], gb: [4, -3, 2.5] };
const TYPICAL = { ab: [0.03, -0.02, 0.04], sc: [1.01, 0.99, 1.02], gb: [1.5, -1, 0.7] };
const distort = (S, c, t0 = 0) => S.map((s) => ({ t: s.t + t0, a: s.a.map((x, i) => x * c.sc[i] + c.ab[i]), g: s.g.map((x, i) => x + c.gb[i]) }));
// world-from-sensor rotation that lays the sensor on each face (that axis pointing up)
const FACE_R = { "+z": [[1, 0, 0], 0], "-z": [[1, 0, 0], 180], "+x": [[0, 1, 0], -90], "-x": [[0, 1, 0], 90], "+y": [[1, 0, 0], 90], "-y": [[1, 0, 0], -90] };

/** Lay the sensor on each face for `hold` s (on a table tilted `tilt`°), picking it up in between. */
function sixFaces(chip, { hold = 2, tilt = 2, order = FACES.map((f) => f.key), seed = 1 } = {}) {
  const table = rotAxis([0.3, 1, 0], tilt * D2R);
  const out = [];
  let t0 = 0;
  for (const key of order) {
    const [axis, deg] = FACE_R[key];
    const R = mul(table, rotAxis(axis, deg * D2R));
    out.push(...distort(simulate(() => R, () => [0, 0, 0], hold, { seed: seed++, gyroBias: [0, 0, 0] }), chip, t0));
    t0 += hold + 0.01;
    // picking it up and turning it over: shaky and rotating
    const turn = simulate((t) => mul(R, rotAxis([1, 1, 0], 2 * t)), (t) => [0, 0, 0.05 * Math.sin(8 * t)], 0.8, { seed: seed++, gyroBias: [0, 0, 0] });
    out.push(...distort(turn, chip, t0));
    t0 += 0.81;
  }
  return out;
}

test("six faces of a bad chip: offsets, scales and gyro offset come back (table tilted 2°)", () => {
  const c = new FaceCalibrator();
  const events = [];
  for (const s of sixFaces(BAD)) {
    const e = c.push(s);
    if (e === "captured") events.push(c.current);
  }
  assert.deepEqual(events.sort(), FACES.map((f) => f.key).sort());
  const cal = c.result();
  cal.offset.forEach((x, i) => assert.ok(Math.abs(x - BAD.ab[i]) < 0.006, `offset ${i}: ${x.toFixed(4)} vs ${BAD.ab[i]}`));
  cal.scale.forEach((x, i) => assert.ok(Math.abs(x - BAD.sc[i]) < 0.006, `scale ${i}: ${x.toFixed(4)} vs ${BAD.sc[i]}`));
  cal.gyroBias.forEach((x, i) => assert.ok(Math.abs(x - BAD.gb[i]) < 0.4, `gyro ${i}: ${x.toFixed(2)} vs ${BAD.gb[i]}`));
});

test("calibration: any face order, a face twice is 'same', not done until all six, too short a hold is not captured", () => {
  const c = new FaceCalibrator();
  const order = ["-y", "+x", "+x", "-z", "+z", "+y"];
  let same = 0;
  for (const s of sixFaces(TYPICAL, { order })) if (c.push(s) === "same") same++;
  assert.ok(same > 0);
  assert.equal(c.done, false); // -x missing
  assert.equal(c.result(), null);
  const short = new FaceCalibrator();
  for (const s of sixFaces(TYPICAL, { hold: 0.8 })) short.push(s);
  assert.equal(Object.keys(short.faces).length, 0);
});

test("calibration: a sensor that kept moving is not captured, and wild values are refused", () => {
  const c = new FaceCalibrator();
  const shaky = simulate((t) => rotAxis([1, 0, 0], 0.2 * Math.sin(6 * t)), (t) => [0, 0, 0.01 * Math.sin(20 * t)], 4, { seed: 3 });
  for (const s of shaky) c.push(s);
  assert.equal(Object.keys(c.faces).length, 0);
  assert.match(checkCalibration({ offset: [0.3, 0, 0], scale: [1, 1, 1], gyroBias: [0, 0, 0] }), /오차가 너무 커요/);
  assert.match(checkCalibration({ offset: [0, 0, 0], scale: [1.2, 1, 1], gyroBias: [0, 0, 0] }), /배율/);
  assert.equal(checkCalibration({ offset: [0.02, 0, 0], scale: [1.01, 1, 1], gyroBias: [1, 0, 0] }), null);
  const faces = Object.fromEntries(FACES.map((f) => [f.key, { a: [0, 1, 2].map((i) => (i === f.axis ? f.sign * 1.5 : 0)), g: [0, 0, 0] }]));
  assert.throws(() => solveCalibration(faces), /배율/);
});

test("the gyro offset is learned by itself while the sensor rests (no calibration)", () => {
  const corr = new Corrector(null);
  const still = distort(simulate(() => rotAxis([1, 2, 3], 1), () => [0, 0, 0], 8, { seed: 4, gyroBias: [0, 0, 0] }), TYPICAL);
  let last;
  for (const s of still) last = corr.apply(s);
  corr.gyroBias.forEach((x, i) => assert.ok(Math.abs(x - TYPICAL.gb[i]) < 0.3, `gyro ${i}: ${x.toFixed(2)}`));
  assert.ok(Math.hypot(...last.g) < 2);
});

test("bad chip, wrist: calibration brings the speed back (−26 % at worst without it)", () => {
  const cal = (() => {
    const c = new FaceCalibrator();
    for (const s of sixFaces(BAD)) c.push(s);
    return c.result();
  })();
  for (const seed of [11, 12, 13]) {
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
    const S = distort(simulate(() => mount, (t) => [0, 0, z(t)], brace + reps * cycle + 1.5, { seed, gyroBias: [0, 0, 0] }), BAD);
    const corr = new Corrector(cal);
    const p = new ImuProcessor();
    for (const s of S) p.push(corr.apply(s));
    assert.equal(p.reps.length, 5);
    for (const rep of p.reps) assert.ok(Math.abs(rep.meanVelocity - depth / up) / (depth / up) < 0.08, `mount ${seed}: ${rep.meanVelocity.toFixed(3)}`);
  }
});

test("typical chip, thigh: calibration brings the depth within 2.5° (3–6° off without it)", () => {
  const cal = (() => {
    const c = new FaceCalibrator();
    for (const s of sixFaces(TYPICAL)) c.push(s);
    return c.result();
  })();
  for (const seed of [1, 2, 3]) {
    const r = rng(seed * 7 + 3);
    const mount = rotAxis([r(), r(), r() + 0.1], Math.PI * r());
    const depth = (k) => 95 - 3 * k;
    const theta = (t) => {
      const u = t - 1;
      if (u < 0 || u >= 5 * 2.9) return 0;
      const k = Math.floor(u / 2.9), w = u % 2.9;
      const d = depth(k) * D2R;
      if (w < 1.5) return (d * (1 - Math.cos((Math.PI * w) / 1.5))) / 2;
      if (w < 1.7) return d;
      if (w < 2.7) return (d * (1 + Math.cos((Math.PI * (w - 1.7)) / 1))) / 2;
      return 0;
    };
    const R = (t) => mul([[1, 0, 0], [0, Math.cos(theta(t)), -Math.sin(theta(t))], [0, Math.sin(theta(t)), Math.cos(theta(t))]], mount);
    const p = (t) => [0, 0.05 * Math.sin(theta(t)), -0.45 * (1 - Math.cos(theta(t))) - 0.3 * Math.cos(theta(t))];
    const S = distort(simulate(R, p, 17, { seed, gyroBias: [0, 0, 0] }), TYPICAL);
    const corr = new Corrector(cal);
    const tp = new ThighProcessor();
    for (const s of S) tp.push(corr.apply(s));
    assert.equal(tp.reps.length, 5, `mount ${seed}`);
    tp.reps.forEach((x, k) => assert.ok(Math.abs(x.depth - depth(k)) < 2.5, `mount ${seed} rep ${k + 1}: ${x.depth.toFixed(1)} vs ${depth(k)}`));
  }
});

test("calibration is kept per sensor", () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const cal = { offset: [0.01, 0, -0.02], scale: [1, 1.01, 0.99], gyroBias: [1, 0, 0], at: 1 };
  assert.ok(saveCal("dev-A", cal, storage));
  assert.deepEqual(loadCal("dev-A", storage), cal);
  assert.equal(loadCal("dev-B", storage), null);
  storage.setItem("ai-pose-trainer.sensorCal.dev-C", JSON.stringify({ offset: [1, 1, 1], scale: [1, 1, 1], gyroBias: [0, 0, 0] }));
  assert.equal(loadCal("dev-C", storage), null); // implausible: ignored
  clearCal("dev-A", storage);
  assert.equal(loadCal("dev-A", storage), null);
});

test("after calibrating, strapping the sensor on (a big turn) needs ~2 s of rest: shown as 'ready', then speeds are right", () => {
  const cal = (() => {
    const c = new FaceCalibrator();
    for (const s of sixFaces(TYPICAL)) c.push(s);
    return c.result();
  })();
  const r = rng(12);
  const mount = rotAxis([r(), r(), r() + 0.1], Math.PI * r());
  const lastR = mul(rotAxis([0.3, 1, 0], 2 * D2R), rotAxis([1, 0, 0], -90 * D2R));
  const M = mul(mount, [0, 1, 2].map((i) => [0, 1, 2].map((j) => lastR[j][i])));
  const ang = Math.acos(Math.max(-1, Math.min(1, (M[0][0] + M[1][1] + M[2][2] - 1) / 2)));
  const ax = [M[2][1] - M[1][2], M[0][2] - M[2][0], M[1][0] - M[0][1]];
  const strapR = (t) => mul(rotAxis(ax, ang * Math.min(1, Math.max(0, t / 1.5))), lastR);
  const reps = 5, depth = 0.45, down = 1.4, up = 0.9, cycle = down + up + 0.3;
  const run = (brace) => {
    const z = (t) => {
      const u = t - brace;
      if (u < 0 || u >= reps * cycle) return 0;
      const k = u % cycle;
      if (k < down) return (-depth * (1 - Math.cos((Math.PI * k) / down))) / 2;
      if (k < down + up) return (-depth * (1 + Math.cos((Math.PI * (k - down)) / up))) / 2;
      return 0;
    };
    const flips = sixFaces(TYPICAL);
    const t1 = flips.at(-1).t + 0.01;
    const strap = distort(simulate(strapR, (t) => [0, 0.1 * Math.sin(Math.PI * Math.min(1, t / 1.5)), 0], 1.5, { seed: 98, gyroBias: [0, 0, 0] }), TYPICAL, t1);
    const t2 = t1 + 1.51;
    const set = distort(simulate(() => mount, (t) => [0, 0, z(t)], brace + reps * cycle + 1.5, { seed: 99, gyroBias: [0, 0, 0] }), TYPICAL, t2);
    const corr = new Corrector(cal);
    const p = new ImuProcessor();
    for (const s of flips) p.push(corr.apply(s));
    p.startSet();
    let readyAtStart = null;
    for (const s of [...strap, ...set]) {
      p.push(corr.apply(s));
      if (readyAtStart === null && s.t >= t2 + brace) readyAtStart = p.ready;
    }
    return { p, readyAtStart };
  };
  const ok = run(2.5);
  assert.ok(ok.readyAtStart);
  assert.equal(ok.p.reps.length, 5);
  for (const rep of ok.p.reps) assert.ok(Math.abs(rep.meanVelocity - depth / up) / (depth / up) < 0.08, `${rep.meanVelocity.toFixed(3)}`);
  // started 1 s after strapping on: not ready yet — the screen says so
  assert.equal(run(1).readyAtStart, false);
});

test("on a table with no calibration and a big gyro offset (16 °/s), it still finds the rest and gets ready", () => {
  // user report 2026-12-19: in the app (no calibration there yet) the sensor lying on a table
  // read as "moving" forever — the offset was only learned while the gyro already read < 8 °/s
  for (const gb of [[12, -9, 6], [-20, 5, 3], [4, 4, -25]]) {
    const corr = new Corrector(null);
    const proc = new ImuProcessor();
    const table = simulate(() => rotAxis([0.2, 1, 0.1], 0.4), () => [0, 0, 0], 6, { seed: 9, gyroBias: gb });
    let stillAt = null;
    for (const s of table) {
      proc.push(corr.apply(s));
      if (proc.still && proc.ready && stillAt === null) stillAt = s.t;
    }
    assert.ok(stillAt !== null && stillAt < 3.5, `offset ${gb}: still+ready at ${stillAt}`);
    assert.ok(proc.still && proc.ready);
    corr.gyroBias.forEach((x, i) => assert.ok(Math.abs(x - gb[i]) < 1, `gyro ${i}: ${x.toFixed(2)} vs ${gb[i]}`));
  }
});

test("real sensor on a table (2026-12-19): gyro reads 106/50/-28 °/s at rest, still ready within ~3 s", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_table_gyro_offset.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const corr = new Corrector(null), proc = new ImuProcessor();
  let readyAt = null;
  for (const r of rows) {
    const t = r[0] - rows[0][0];
    proc.push(corr.apply({ t, a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
    if (readyAt === null && proc.still && proc.ready) readyAt = t;
  }
  assert.ok(readyAt !== null && readyAt < 3.5, `ready at ${readyAt}`);
  assert.ok(proc.still && Math.abs(proc.v) < 0.01, "and stays still to the end");
  assert.ok(Math.abs(corr.gyroBias[0] - 106.4) < 1);
});

test("real touch-and-go bench (2026-12-19, wrist, no calibration): the live count keeps up — 9 reps with no rest between", async () => {
  // before: the speed crept away from 0 during the non-stop set, the lift never read as a
  // lift and the live count stayed at 2 (the reps only appeared after a rest at the end)
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_touchgo.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const corr = new Corrector(null), proc = new ImuProcessor();
  let atSetStart = null;
  for (const r of rows) {
    const t = r[0] - rows[0][0];
    proc.push(corr.apply({ t, a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
    if (t >= 18 && atSetStart === null) atSetStart = proc.reps.length; // the strapping-on wobble is gone by the rest at 17.5 s
  }
  assert.equal(atSetStart, 0);
  assert.equal(proc.reps.length, 9, `live reps at the end: ${proc.reps.length}`);
  for (const r of proc.reps) assert.ok(r.travelCm > 8 && r.travelCm < 60, `travel ${r.travelCm}`); // live numbers are rough until the rest redoes them
});

// GPT review 10 §13: ending the set by hand at any moment must not rewrite the reps before it
async function replayCut(file, start, cut, cal = null) {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL(`./data/${file}`, import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const corr = new Corrector(cal), p = new ImuProcessor();
  let started = false;
  for (const r of rows) {
    const t = Math.round((r[0] - rows[0][0]) * 1e4) / 1e4;
    if (t > cut) break;
    if (!started && t >= start) {
      p.startSet();
      started = true;
    }
    p.push(corr.apply({ t, a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
  }
  const live = p.reps.length;
  p.finish();
  return { live, reps: p.reps };
}

test("touch-and-go bench ended by hand anywhere (38.3–40.4 s): the count stays and every rep keeps a sane travel", async () => {
  // before: ending at 38.3 s turned 8 live reps into 5; at 39.4 s rep 8 read 90 cm
  for (const cut of [38.3, 39.0, 39.4, 39.9, 40.44]) {
    const { live, reps } = await replayCut("sensor_bench_touchgo.csv.gz", 18, cut);
    assert.equal(reps.length, live, `cut ${cut}: ${live} live → ${reps.length}`);
    assert.ok(reps.length >= 8);
    for (const r of reps) assert.ok(r.travelCm > 18 && r.travelCm < 45, `cut ${cut}: travel ${r.travelCm.toFixed(0)} cm`);
  }
});

test("real 10-rep bench, firmware 4 (2026-12-19 04:30): 10 reps whether the set ends before, during or after the rack", async () => {
  // the app's calibration at the time (made before firmware 4)
  const cal = { offset: [0.001, -0.017, -0.062], scale: [1.001, 1.001, 1.001], gyroBias: [-4.8, -4.6, 1.7] };
  for (const cut of [23.8, 24.5, 26]) {
    const { reps } = await replayCut("sensor_bench_v4.csv.gz", 0, cut, cal);
    assert.equal(reps.length, 10, `cut ${cut}`);
    for (const r of reps) assert.ok(r.travelCm > 18 && r.travelCm < 40, `cut ${cut}: travel ${r.travelCm.toFixed(0)}`);
  }
  // left running past the rack and the rest (before: 10 → 7): the 10 stay, the rack lift
  // shows as an 11th short one (the user can take the last rep off)
  const { reps } = await replayCut("sensor_bench_v4.csv.gz", 0, 28, cal);
  assert.equal(reps.length, 11);
  assert.ok(reps[10].travelCm < 15);
});

// 2026-12-19 07:41 — 19 fast touch-and-go bench reps (1.75 s each, 35 s, no rest), firmware 4, calibrated.
// The user counted 19; the graph showed the raw speed creeping down to -2.4 m/s.
test("19 fast bench reps: counted 19 live and after the end; the shown speed does not creep", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_fast19.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const cal = { offset: [0.0012347826086958058, -0.017142616191904325, -0.062369565217391454], scale: [1.0011826086956521, 1.000944340329835, 1.0005869565217391], gyroBias: [-4.785257371314343, -4.602487506246881, 1.671319340329833] };
  const corr = new Corrector(cal), p = new ImuProcessor();
  let started = false, sum = 0, n = 0, worst = 0;
  for (const r of rows) {
    if (r[0] > 65.553) break;
    if (!started && r[0] >= 30.303) {
      assert.equal(p.ready, true);
      p.startSet();
      started = true;
    }
    p.push(corr.apply({ t: r[0], a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
    if (started && r[0] > 34 && r[0] < 64) {
      sum += p.vShown; n++;
      worst = Math.max(worst, Math.abs(p.vShown));
    }
  }
  assert.equal(p.reps.length, 19, `live ${p.reps.length}`);
  assert.ok(Math.abs(p.v) > 1.5, "the raw speed does creep in this file"); // what the graph used to draw
  assert.ok(Math.abs(sum / n) < 0.2, `shown speed mean ${sum / n}`);
  assert.ok(worst < 1, `shown speed peak ${worst}`);
  p.finish();
  assert.equal(p.reps.length, 19);
  for (const r of p.reps) assert.ok(r.travelCm > 15 && r.travelCm < 30, `travel ${r.travelCm}`);
});

// 2026-12-19 08:36 — 15 bench reps shown as 8. Two things were wrong in this recording:
// (1) the page had two data listeners after a reconnect, so every packet arrived twice (time steps
//     back 0.04 s every 5 samples) — the page now drops a packet it has already seen;
// (2) the raw speed crept past the 4 m/s runaway guard mid-set, which threw away the 6 reps counted
//     so far — the guard now looks at the speed with the creep taken out. This is what lost the reps.
test("15 bench reps recorded with every packet doubled: 15 once repeats are dropped", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_doubled15.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const cal = { offset: [0.0012347826086958058, -0.017142616191904325, -0.062369565217391454], scale: [1.0011826086956521, 1.000944340329835, 1.0005869565217391], gyroBias: [-4.785257371314343, -4.602487506246881, 1.671319340329833] };
  const run = (dedupe) => {
    const corr = new Corrector(cal), p = new ImuProcessor();
    let started = false, last = -1;
    for (const r of rows) {
      if (dedupe && r[0] <= last) continue;
      last = Math.max(last, r[0]);
      if (r[0] > 104.946) break;
      if (!started && r[0] >= 73.396) {
        p.startSet();
        started = true;
      }
      p.push(corr.apply({ t: r[0], a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
    }
    const live = p.reps.length;
    p.finish();
    return { live, final: p.reps.length };
  };
  const fixed = run(true);
  assert.equal(fixed.final, 15, JSON.stringify(fixed));
  assert.ok(fixed.live >= 14, JSON.stringify(fixed));
  assert.equal(run(false).final, 15, "and the runaway guard no longer eats the set even with the doubled packets");
});

// 2026-12-19 08:42 — 16 bench reps in one 37 s movement, shown as 4: at 27 s the raw speed had crept
// past 4 m/s and the runaway guard dropped the movement with the 11 reps counted so far.
test("16 bench reps in one long movement: the creep must not trip the runaway guard", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_long16.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const cal = { offset: [0.0012347826086958058, -0.017142616191904325, -0.062369565217391454], scale: [1.0011826086956521, 1.000944340329835, 1.0005869565217391], gyroBias: [-4.785257371314343, -4.602487506246881, 1.671319340329833] };
  const corr = new Corrector(cal), p = new ImuProcessor();
  let started = false, seen = 0;
  for (const r of rows) {
    if (r[0] > 446.646) break;
    if (!started && r[0] >= 408.796) {
      p.startSet();
      started = true;
    }
    p.push(corr.apply({ t: r[0], a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
    if (started) {
      assert.ok(p.reps.length >= seen, `reps went back from ${seen} to ${p.reps.length} at ${r[0]}`);
      seen = p.reps.length;
    }
  }
  assert.ok(!p.lost, "nothing dropped as a runaway");
  p.finish();
  assert.equal(p.reps.length, 16);
  for (const r of p.reps) assert.ok(r.travelCm > 15 && r.travelCm < 32, `travel ${r.travelCm}`);
});

// 2026-12-19 08:47 — 16 bench reps, the 13th pressed low on purpose (7 cm against 22–24 cm).
// Counted 16 live; the end-of-movement correction used to drop the low one (16 → 15).
test("16 bench reps with one deliberately low: stays 16, the low one marked shallow", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_shallow16.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const cal = { offset: [-0.0006767241379310729, -0.01904730134932564, -0.0485000000000006], scale: [1.0001939655172416, 0.999073388305847, 1.0001120689655176], gyroBias: [-0.8048950524737636, -0.2130847076461768, 0.38519240379810027] };
  const corr = new Corrector(cal), p = new ImuProcessor();
  let started = false;
  for (const r of rows) {
    if (r[0] > 764.646) break;
    if (!started && r[0] >= 726.746) {
      p.startSet();
      started = true;
    }
    p.push(corr.apply({ t: r[0], a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
  }
  assert.equal(p.reps.length, 16, "live");
  p.finish();
  assert.equal(p.reps.length, 16, "after the end");
  const shallow = p.reps.filter((r) => r.shallow);
  assert.deepEqual(shallow.map((r) => r.n), [13]);
  assert.ok(shallow[0].travelCm > 3 && shallow[0].travelCm < 12, `travel ${shallow[0].travelCm}`);
  assert.equal(p.summary().shallow, 1);
  assert.ok(p.summary().velocityLoss < 40, "the low rep does not count as fatigue");
});

// 2026-12-19 09:01 — 11 full bench reps (22–30 cm), a short stop, then 8 short ones on purpose (13–16 cm).
test("11 full + 8 deliberately short bench reps: 19 counted, exactly the short ones marked shallow", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_short_tail19.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const cal = { offset: [-0.0006767241379310729, -0.01904730134932564, -0.0485000000000006], scale: [1.0001939655172416, 0.999073388305847, 1.0001120689655176], gyroBias: [-0.8048950524737636, -0.2130847076461768, 0.38519240379810027] };
  const corr = new Corrector(cal), p = new ImuProcessor();
  let started = false;
  for (const r of rows) {
    if (r[0] > 1562.496) break;
    if (!started && r[0] >= 1520.196) {
      p.startSet();
      started = true;
    }
    p.push(corr.apply({ t: r[0], a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
  }
  p.finish();
  assert.equal(p.reps.length, 19);
  const is = shallowTest(p.reps, true);
  assert.deepEqual(p.reps.filter(is).map((r) => r.n), [12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal(p.reps.filter(shallowTest(p.reps, false)).length, 0, "not judged while the set is still going");
});

// 2026-12-19 09:06 — 10 full bench reps (26–29 cm, 0.8–0.9 s up) then 5 short quick ones (19–22 cm, 0.5 s up).
// The user counted 15 and the app showed 15. The quick ones are ~25 % shorter: not short enough to mark.
test("10 full + 5 short quick bench reps: 15, never going back", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_10full_5quick.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const cal = { offset: [-0.0006767241379310729, -0.01904730134932564, -0.0485000000000006], scale: [1.0001939655172416, 0.999073388305847, 1.0001120689655176], gyroBias: [-0.8048950524737636, -0.2130847076461768, 0.38519240379810027] };
  const corr = new Corrector(cal), p = new ImuProcessor();
  let started = false, seen = 0;
  for (const r of rows) {
    if (r[0] > 1908.796) break;
    if (!started && r[0] >= 1879.496) {
      p.startSet();
      started = true;
    }
    p.push(corr.apply({ t: r[0], a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
    if (started) {
      assert.ok(p.reps.length >= seen);
      seen = p.reps.length;
    }
  }
  assert.equal(p.reps.length, 15, "live");
  p.finish();
  assert.equal(p.reps.length, 15);
  const up = p.reps.map((r) => r.concentric);
  assert.ok(Math.max(...up.slice(10)) < 0.65 && Math.min(...up.slice(0, 10)) > 0.7, "the quick ones are clearly quicker");
});

// 2026-12-19 09:09 — 10 full bench reps then 5 short slow ones (17–18 cm, lowered over ~1.8 s). User: 15, app: 15.
test("10 full + 5 short slow bench reps: 15, the last four marked shallow", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const rows = gunzipSync(readFileSync(new URL("./data/sensor_bench_10full_5slowshort.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
  const cal = { offset: [-0.0006767241379310729, -0.01904730134932564, -0.0485000000000006], scale: [1.0001939655172416, 0.999073388305847, 1.0001120689655176], gyroBias: [-0.8048950524737636, -0.2130847076461768, 0.38519240379810027] };
  const corr = new Corrector(cal), p = new ImuProcessor();
  let started = false, seen = 0;
  for (const r of rows) {
    if (r[0] > 2066.546) break;
    if (!started && r[0] >= 2031.096) {
      p.startSet();
      started = true;
    }
    p.push(corr.apply({ t: r[0], a: [r[1], r[2], r[3]], g: [r[4], r[5], r[6]] }));
    if (started) {
      assert.ok(p.reps.length >= seen);
      seen = p.reps.length;
    }
  }
  assert.equal(p.reps.length, 15, "live");
  p.finish();
  assert.equal(p.reps.length, 15);
  assert.deepEqual(p.reps.filter(shallowTest(p.reps, true)).map((r) => r.n), [12, 13, 14, 15]);
});
