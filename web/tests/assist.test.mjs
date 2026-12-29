// Assisted pull-ups: the kg is the machine's help, so less is better.
import test from "node:test";
import assert from "node:assert/strict";
import { bodyKgAt, exerciseHistory, personalRecords, setAssistRule, workoutSummary } from "../js/log/calc.js";

const T = (day) => new Date(`2026-12-${day}T10:00`).getTime();
const w = (day, sets, exId = "ap") => ({ id: `w${day}`, start: T(day), end: T(day) + 36e5, exercises: [{ exId, sets: sets.map(([kg, reps]) => ({ kg, reps, rir: null, type: "normal", done: true })) }] });
const rule = (body) => setAssistRule((id, ms) => (id === "ap" ? bodyKgAt(body, ms) : undefined));
const pr = (all, x) => [...personalRecords(all, x)];

test("body weight on a day: the last one before it, else the first after", () => {
  const body = [{ day: "2026-12-20", kg: 74 }, { day: "2026-12-10", kg: 75 }, { day: "2026-12-12", smm: 33 }];
  assert.deepEqual(["05", "10", "15", "25"].map((d) => bodyKgAt(body, T(d))), [75, 75, 75, 74]);
  assert.equal(bodyKgAt([], T("10")), null);
});

test("lifted = body weight - help, for volume, 1RM and records", () => {
  rule([{ day: "2026-12-01", kg: 75 }]);
  const a = w("10", [[40, 8]]);
  const easier = w("12", [[60, 8]]);
  const harder = w("14", [[35, 8]]);
  const more = w("16", [[35, 10]]);
  const all = [a, easier, harder, more];
  assert.equal(workoutSummary(a).volume, 35 * 8);
  assert.deepEqual(exerciseHistory(all, "ap").map((r) => [r.maxKg, r.minAssist, r.volume]), [[35, 40, 280], [15, 60, 120], [40, 35, 320], [40, 35, 400]]);
  assert.deepEqual([easier, harder, more].map((x) => pr(all, x)), [[], ["0-0"], ["0-0"]]);
  assert.equal(workoutSummary(w("18", [[0, 5]])).volume, 375, "no help at all: the whole body");
  assert.equal(workoutSummary(w("18", [[90, 5]])).volume, 0, "more help than body weight");
});

test("no body weight written down: no volume, records still go by help and reps", () => {
  rule([]);
  const all = [w("10", [[40, 8]]), w("12", [[60, 12]]), w("14", [[40, 9]]), w("16", [[35, 5]])];
  assert.equal(workoutSummary(all[0]).volume, 0);
  assert.deepEqual(all.slice(1).map((x) => pr(all, x).length), [0, 1, 1]);
});

test("other exercises are as before", () => {
  rule([{ day: "2026-12-01", kg: 75 }]);
  const b = w("10", [[60, 10]], "bench");
  assert.equal(workoutSummary(b).volume, 600);
  assert.equal(exerciseHistory([b], "bench")[0].minAssist, null);
});
