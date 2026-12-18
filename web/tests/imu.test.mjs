import { test } from "node:test";
import assert from "node:assert/strict";
import { ImuProcessor, parsePacket, samplesCsv } from "../js/imu.js";

/**
 * A pretend set: the sensor (tilted, so "up" is not a sensor axis) goes down `depth`
 * metres in `down` s, waits `pause` s, comes up in `ups[i]` s (getting slower), then
 * rests 1 s. Smooth (cosine) moves; accelerometer = gravity + motion + noise.
 */
function fakeSet({ reps = 5, depth = 0.4, down = 1.5, pause = 0.3, up = 0.9, slowDown = 0.15, noise = 0.01, seed = 1, upAxis = [0.3, 0.2, 0.93], top = 1, bias = 0, sign = 1 } = {}) {
  let r = seed;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const n = Math.hypot(...upAxis);
  const u = upAxis.map((x) => x / n);
  const segs = [{ len: 1, a: () => 0 }];
  const truth = [];
  for (let i = 0; i < reps; i++) {
    const T = up * (1 + slowDown * i);
    // y(t) = -d/2 (1 - cos(pi t / T)) → a = -d/2 (pi/T)^2 cos(pi t/T)
    segs.push({ len: down, a: (t) => -(depth / 2) * (Math.PI / down) ** 2 * Math.cos((Math.PI * t) / down) });
    segs.push({ len: pause, a: () => 0 });
    segs.push({ len: T, a: (t) => (depth / 2) * (Math.PI / T) ** 2 * Math.cos((Math.PI * t) / T) });
    segs.push({ len: i === reps - 1 ? 1.5 : top, a: () => 0 });
    truth.push(depth / T); // mean speed of the up move
  }
  const samples = [];
  let t = 0;
  for (const s of segs) {
    for (let k = 0; k < Math.round(s.len * 100); k++) {
      const acc = (sign * s.a(k / 100)) / 9.80665; // g, upward (sign -1: the lift goes down)
      samples.push({ t, a: u.map((x, i) => x * (1 + acc) + rand() * noise + (i === 0 ? bias : 0)), g: [rand() * 0.8, rand() * 0.8, rand() * 0.8] });
      t += 0.01;
    }
  }
  return { samples, truth };
}

test("counts reps and measures lifting speed from the raw sensor", () => {
  const { samples, truth } = fakeSet();
  const p = new ImuProcessor();
  for (const s of samples) p.push(s);
  assert.equal(p.reps.length, 5);
  p.reps.forEach((rep, i) => {
    const err = Math.abs(rep.meanVelocity - truth[i]) / truth[i];
    assert.ok(err < 0.15, `rep ${i + 1}: ${rep.meanVelocity.toFixed(3)} vs ${truth[i].toFixed(3)} m/s`);
    assert.ok(Math.abs(rep.travelCm - 40) < 8, `travel ${rep.travelCm.toFixed(1)} cm`);
  });
  const s = p.summary();
  assert.ok(s.velocityLoss > 30, `velocity loss ${s.velocityLoss}%`);
});

test("an upside-down sensor counts the same (up is learned from gravity)", () => {
  const { samples } = fakeSet({ upAxis: [0, 0, -1], reps: 4 }); // sensor upside down: 'up' is -z
  const p = new ImuProcessor({ direction: 1 });
  for (const s of samples) p.push(s);
  assert.equal(p.reps.length, 4, "orientation does not matter");
});

test("small wobbles are not reps", () => {
  const { samples } = fakeSet({ depth: 0.04, reps: 6 });
  const p = new ImuProcessor();
  for (const s of samples) p.push(s);
  assert.equal(p.reps.length, 0);
});

test("BLE packet parsing and CSV", () => {
  const buf = new ArrayBuffer(8 + 2 * 12);
  const v = new DataView(buf);
  v.setUint8(0, 1); v.setUint8(1, 2); v.setUint16(2, 7, true); v.setUint32(4, 5000, true);
  [1000, 0, -20, 15, -30, 0, 0, 1000, 0, 0, 0, 900].forEach((x, i) => v.setInt16(8 + i * 2, x, true));
  const p = parsePacket(v);
  assert.equal(p.seq, 7);
  assert.equal(p.samples.length, 2);
  assert.deepEqual(p.samples[0].a, [1, 0, -0.02]);
  assert.deepEqual(p.samples[0].g, [1.5, -3, 0]);
  assert.equal(p.samples[1].t, 5.01);
  assert.match(samplesCsv(p.samples), /^t_s,ax_g/);
});

test("touch-and-go reps (no rest between) and a biased accelerometer still count right", () => {
  const { samples, truth } = fakeSet({ top: 0, pause: 0, bias: 0.01, reps: 6 });
  const p = new ImuProcessor();
  for (const s of samples) p.push(s);
  assert.equal(p.reps.length, 6);
  p.reps.forEach((rep, i) => {
    const err = Math.abs(rep.meanVelocity - truth[i]) / truth[i];
    assert.ok(err < 0.25, `rep ${i + 1}: ${rep.meanVelocity.toFixed(3)} vs ${truth[i].toFixed(3)} m/s`);
  });
});

test("a slow 3 s negative on a weight stack (no rotation) is counted and timed", () => {
  // the stack moves straight up and down: lower 0.4 m in 3 s (smooth), pause, lift in 0.8 s
  let r = 7;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const move = (len, sign) => (t) => sign * 0.4 * (Math.PI / len) ** 2 / 2 * Math.cos((Math.PI * t) / len);
  const segs = [[2, () => 0]];
  for (let i = 0; i < 5; i++) segs.push([3, move(3, -1)], [0.3, () => 0], [0.8, move(0.8, 1)], [1, () => 0]);
  const p = new ImuProcessor();
  let t = 0;
  for (const [len, a] of segs) {
    for (let k = 0; k < Math.round(len * 100); k++) {
      p.push({ t: t + k / 100, a: [rand() * 0.004, rand() * 0.004, 1 + a(k / 100) / 9.80665 + rand() * 0.004], g: [rand() * 0.5, rand() * 0.5, rand() * 0.5] });
    }
    t += len;
  }
  p.push({ t: t + 1, a: [0, 0, 1], g: [0, 0, 0] });
  assert.equal(p.reps.length, 5);
  for (const rep of p.reps) {
    assert.ok(rep.eccentric != null && Math.abs(rep.eccentric - 3.3) < 0.5, `negative ${rep.eccentric} s (lowering 3 s + pause 0.3 s)`);
    assert.ok(Math.abs(rep.meanVelocity - 0.5) < 0.1, `lift ${rep.meanVelocity.toFixed(2)} m/s`);
  }
});

test("a downward lift (pulldown: the working move goes down) counts with direction -1", () => {
  // gravity stays as it is, only the movement is mirrored: down is the lift
  const { samples, truth } = fakeSet({ reps: 4, sign: -1 });
  const p = new ImuProcessor({ direction: -1 });
  for (const s of samples) p.push(s);
  assert.equal(p.reps.length, 4);
  p.reps.forEach((rep, i) => {
    const err = Math.abs(rep.meanVelocity - truth[i]) / truth[i];
    assert.ok(err < 0.15, `rep ${i + 1}: ${rep.meanVelocity.toFixed(3)} vs ${truth[i].toFixed(3)} m/s`);
  });
});
