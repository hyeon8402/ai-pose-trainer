import test from "node:test";
import assert from "node:assert/strict";
import { barsSvg, compareRows, lastMeasured, repBars, setNumbers, speedPercents } from "../js/set-result.js";
import { normalize } from "../js/log/store.js";
import { exerciseHistory } from "../js/log/calc.js";
import { coachReport } from "../js/log/coach.js";

const rep = (o = {}) => ({ full: true, check: null, depth: 2, minAngle: 80, eccentric: 1.2, meanVelocity: 0.5, parts: { depth: { score: 1, status: "good" }, tempo: { score: 1, status: "good" } }, ...o });
const sum = (attempts, fixes = []) => ({ attempts, fixes, avgScore: 88.4, velocityLoss: 20.4 });
const day = 864e5;
const set = (cam, doneAt = 10) => ({ kg: 80, reps: 5, done: true, doneAt, cam });
const workout = (id, start, sets) => ({ id, start, end: start + 1000, exercises: [{ exId: "squat", sets }] });

test("setNumbers: only counted reps", () => {
  const n = setNumbers(sum([rep({ eccentric: 1 }), rep({ eccentric: 1.6 }), rep({ full: false }), rep({ check: "cut", eccentric: 9 })]), "live-full");
  assert.deepEqual(n, { velocityLoss: 20, meanVelocity: 0.5, lower: 1.3, via: "live-full" });
  assert.equal(setNumbers(sum([]), "live-full").lower, undefined);
});

test("the numbers survive saving; junk does not", () => {
  const cams = (cam) => normalize({ workouts: [workout("a", 1, [set(cam)])] }).workouts[0].exercises[0].sets[0].cam;
  assert.deepEqual(cams({ velocityLoss: 0, lower: 1.4, via: "file-heavy", junk: 1 }), { velocityLoss: 0, lower: 1.4, via: "file-heavy" });
  assert.deepEqual(cams({ via: "x" }), {});
});

test("lastMeasured: newest, same way of measuring, before this set began", () => {
  const w = [workout("a", 1, [set({ via: "live-full", depth: 1 }, 100), set({ via: "file-heavy", depth: 2 }, 200)]), workout("b", 2, [set({ via: "live-full", depth: 3 }, 300)])];
  assert.equal(lastMeasured(w, "squat", "live-full").cam.depth, 3);
  assert.equal(lastMeasured(w, "squat", "live-full", 300).cam.depth, 1); // not itself after saving
  assert.equal(lastMeasured(w, "squat", "live-heavy"), null);
  assert.equal(lastMeasured(w, "bench", "live-full"), null);
});

test("compareRows: small changes are about the same, directions are right", () => {
  const w = (a, b) => Object.fromEntries(compareRows(a, b).map((r) => [r.key, r.word]));
  assert.deepEqual(w({ lower: 0.8, velocityLoss: 30 }, { lower: 1.4, velocityLoss: 15 }), { loss: "덜 느려졌어요", lower: "더 천천히" });
  assert.deepEqual(w({ lower: 1.2, velocityLoss: 10 }, { lower: 1.4, velocityLoss: 16 }), { loss: "비슷해요", lower: "비슷해요" });
  assert.deepEqual(compareRows({}, { lower: 1 }), []);
});

test("repBars and speed: uncounted reps keep their place but have no bar", () => {
  const a = [rep(), rep({ full: false }), rep({ meanVelocity: 0.4 }), rep({ check: "cut" }), rep({ meanVelocity: 0.3 })];
  assert.deepEqual(speedPercents(a), [100, null, 80, null, 60]);
  const rows = repBars(a);
  assert.deepEqual(rows.map((r) => r.key), ["speed", "lower"]);
  assert.deepEqual(rows[0].bars.map((b) => b.status), ["ok", "half", "ok", "check", "ok"]);
  const svg = barsSvg(rows[0], { jump: true });
  assert.equal((svg.match(/data-rep=/g) || []).length, 5);
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
  assert.deepEqual(repBars([rep({ full: false })]), []);
});

test("history and the coach report carry the measurements", () => {
  const now = 100 * day;
  const ws = [workout("a", now - 5 * day, [set({ lower: 1, velocityLoss: 10, via: "live-full" })]), workout("b", now - 2 * day, [set({ lower: 1.4, velocityLoss: 0, via: "live-full" })]), workout("c", now - day, [{ kg: 80, reps: 5, done: true }])];
  assert.deepEqual(exerciseHistory(ws, "squat").map((r) => [r.lower, r.loss]), [[1, 10], [1.4, 0], [null, null]]);
  const md = coachReport({ data: { workouts: ws }, now });
  assert.ok(md.includes("내려감 1.4초, 속도 저하 0%"), md);
  assert.ok(!coachReport({ data: { workouts: [ws[2]] }, now }).includes("속도 측정"));
});
