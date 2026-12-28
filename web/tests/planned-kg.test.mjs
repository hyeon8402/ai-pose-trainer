// A set from the camera or the sensor keeps the weight that was planned for it.
import test from "node:test";
import assert from "node:assert/strict";
import { addCameraSet, emptyData, plannedKg } from "../js/log/store.js";

const running = (sets) => ({ ...emptyData(), workouts: [{ id: "a", start: 1, end: null, note: "", exercises: [{ exId: "bench", sets }] }] });

test("no weight given: the planned one; a given one wins", () => {
  const d = running([{ kg: 60, reps: 8, done: true }, { kg: 62.5, reps: 8, done: false }, { kg: 65, reps: 8, done: false }]);
  assert.equal(plannedKg(d, "bench"), 62.5);
  addCameraSet(d, { exId: "bench", reps: 9 });
  assert.equal(plannedKg(d, "bench"), 65);
  addCameraSet(d, { exId: "bench", kg: 70, reps: 7 });
  assert.deepEqual(d.workouts[0].exercises[0].sets.map((s) => [s.kg, s.reps]), [[60, 8], [62.5, 9], [70, 7]]);
  assert.equal(plannedKg(d, "bench"), null);
  assert.equal(plannedKg(emptyData(), "bench"), null);
});
