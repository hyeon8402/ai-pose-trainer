// Bugs found by an outside review (ChatGPT, 2026-12-18), checked here before fixing.
import test from "node:test";
import assert from "node:assert/strict";
import { SquatCounter } from "../js/exercises.js";
import { ImuProcessor } from "../js/imu.js";

test("slow descent (0.9° per frame): the bottom is when the angle stops falling", () => {
  const q = new SquatCounter();
  for (let i = 0; i <= 100; i++) {
    q._beginFrame(i / 30);
    q._trackReps(170 - i * 0.9);
  }
  assert.ok(Math.abs(q._bottomT - 100 / 30) < 0.07, `bottom at ${q._bottomT}`);
});

test("fixed hips while the torso looks shorter (leaning): no movement, no speed", () => {
  const q = new SquatCounter();
  // standing still at the top first (the distance scale is learned here)
  for (let i = 0; i < 15; i++) {
    q._beginFrame(i / 30);
    q._observe({ point: [500, 600], hip: [500, 600], shoulder: [500, 400] });
  }
  // leaning forward: the shoulder-hip line looks half as long, the hips do not move
  for (let i = 15; i < 30; i++) {
    const len = 200 - ((i - 14) / 15) * 100;
    q._beginFrame(i / 30);
    q._observe({ point: [500, 600], hip: [500, 600], shoulder: [500, 600 - len] });
  }
  assert.ok(q._p, "the position is tracked");
  assert.ok(q._speed < 1e-9, `speed ${q._speed}`);
});

test("a new set forgets that the last one ended in a lift", () => {
  const p = new ImuProcessor();
  p.lifting = true;
  p.liftEnd = 19;
  p.startSet();
  assert.equal(p.lifting, false);
  assert.equal(p.liftEnd, null);
});

// Weight stack, 3 s steady negative (2.6 s at constant speed), 0.3 s pause, 0.8 s lift.
// Experimental stack mode only: the default (wrist) mode is not changed.
for (const rest of [100, 20]) {
  for (const noise of [0, 0.004]) {
    test(`stack mode: steady 3 s negatives, ${rest / 100} s rest at the top, noise ${noise} g`, () => {
      const p = new ImuProcessor({ stackMode: true });
      let i = 0;
      let seed = 7;
      const run = (n, a = () => 0) => {
        for (let k = 0; k < n; k++) {
          const e = noise * (2 * ((seed = (seed * 16807) % 2147483647) / 2147483647) - 1);
          p.push({ t: i++ / 100, a: [0, 0, 1 + a(k) / 9.80665 + e], g: [0, 0, 0] });
        }
      };
      run(200);
      for (let j = 0; j < 5; j++) {
        run(300, (k) => (k < 20 ? -1 : k >= 280 ? 1 : 0) * (0.4 / 2.8 / 0.2));
        run(30);
        run(80, (k) => 0.2 * (Math.PI / 0.8) ** 2 * Math.cos((Math.PI * (k + 0.5)) / 80));
        run(rest);
      }
      run(200);
      const reps = p.reps;
      assert.equal(reps.length, 5, JSON.stringify(reps.map((r) => [r.eccentric, r.meanVelocity])));
      for (const r of reps) {
        assert.ok(Math.abs(r.eccentric - 3.3) < 0.2, `eccentric ${r.eccentric}`);
        assert.ok(Math.abs(r.meanVelocity - 0.5) < 0.05, `speed ${r.meanVelocity}`);
      }
    });
  }
}
