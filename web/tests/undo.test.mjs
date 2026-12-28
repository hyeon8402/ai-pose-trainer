import test from "node:test";
import assert from "node:assert/strict";
import { picture, undoStep } from "../js/log/undo.js";
import { BACKUP_KIND, addCameraSet, normalize, restoreBackup } from "../js/log/store.js";

const start = () => ({ days: { "2026-12-01": { shift: "day" } }, plan: { turns: [], items: [{ id: "a", name: "A" }, { id: "b", name: "B" }] } });
const step = (data, change) => {
  const before = picture(data);
  change(data);
  return { before, after: picture(data) };
};

test("undo puts back only what the step changed: a photo added since then stays", () => {
  const data = start();
  const s = step(data, (d) => (d.days["2026-12-02"] = { shift: "night" }));
  data.days["2026-12-02"].photos = [{ id: "p" }];
  data.plan.items.push({ id: "c", name: "나중에 넣음" });
  undoStep(data, s);
  assert.deepEqual(data.days, { "2026-12-01": { shift: "day" }, "2026-12-02": { photos: [{ id: "p" }] } });
  assert.deepEqual(data.plan.items.map((x) => x.id), ["a", "b", "c"]);
});

test("undo of a removed, added, changed and reordered entry", () => {
  for (const change of [(d) => d.plan.items.shift(), (d) => d.plan.items.push({ id: "z" }), (d) => (d.plan.items[1].name = "X"), (d) => d.plan.items.reverse(), (d) => (d.plan.quick = [{ id: "q" }])]) {
    const data = start();
    undoStep(data, step(data, change));
    assert.deepEqual(data, start(), String(change));
  }
});

const running = (id, sets) => ({ id, start: 1000, end: null, exercises: [{ exId: "squat", sets }] });
test("merging a backup made mid-workout never leaves two running workouts", () => {
  const now = normalize({ workouts: [running("now", [])] });
  const text = JSON.stringify({ kind: BACKUP_KIND, data: { workouts: [running("old", [{ kg: 50, reps: 5, done: true, doneAt: 5000 }, { kg: 50, reps: 5 }]), running("empty", [{ kg: 1 }])] } });
  const out = restoreBackup(text, now);
  assert.deepEqual(out.workouts.map((w) => [w.id, w.end]), [["now", null], ["old", 5000]]);
  assert.equal(out.workouts[1].exercises[0].sets.length, 1);
  assert.deepEqual(restoreBackup(text, normalize({ workouts: [] })).workouts.map((w) => w.end), [null, null]); // nothing running here: kept as it was
});

test("a camera set goes to the planned entry that still has sets to do, and keeps its grip and rest", () => {
  const data = normalize({ workouts: [{ id: "w", start: 1, end: null, exercises: [
    { exId: "bench", sets: [{ kg: 60, reps: 10, done: true }] },
    { exId: "bench", sets: [{ kg: 40, reps: 10, grip: "narrow", rest: 45 }] },
  ] }] });
  addCameraSet(data, { exId: "bench", kg: 42.5, reps: 9, now: 9 });
  const [a, b] = data.workouts[0].exercises;
  assert.equal(a.sets.length, 1);
  assert.deepEqual([b.sets.length, b.sets[0].kg, b.sets[0].done, b.sets[0].grip, b.sets[0].rest], [1, 42.5, true, "narrow", 45]);
});
