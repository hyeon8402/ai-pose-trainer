import test from "node:test";
import assert from "node:assert/strict";
import { barsSvg, compareRows, fixedSince, lastMeasured, repBars, setNumbers, speedPercents } from "../js/set-result.js";
import { normalize } from "../js/log/store.js";
import { exerciseHistory } from "../js/log/calc.js";
import { coachReport } from "../js/log/coach.js";

const rep = (o = {}) => ({ full: true, check: null, depth: 2, minAngle: 80, eccentric: 1.2, meanVelocity: 0.5, parts: { depth: { score: 1, status: "good" }, tempo: { score: 1, status: "good" } }, ...o });
const sum = (attempts, fixes = []) => ({ attempts, fixes, avgScore: 88.4, velocityLoss: 20.4 });
const day = 864e5;
const set = (cam, doneAt = 10) => ({ kg: 80, reps: 5, done: true, doneAt, cam });
const workout = (id, start, sets) => ({ id, start, end: start + 1000, exercises: [{ exId: "squat", sets }] });

test("setNumbers: only counted reps; squat depth only when every rep has it", () => {
  const n = setNumbers(sum([rep({ depth: -4 }), rep({ depth: 2 }), rep({ full: false, depth: 50 }), rep({ check: "cut", depth: 60 })], [{ key: "tempo" }]), "live-full");
  assert.deepEqual(n, { score: 88, velocityLoss: 20, meanVelocity: 0.5, depth: -1, bend: 80, lower: 1.2, fix: "tempo", via: "live-full" });
  assert.equal(setNumbers(sum([rep(), rep({ depth: null })]), "live-full").depth, undefined);
  assert.equal(setNumbers(sum([]), "live-full").fix, undefined);
});

test("the numbers survive saving; junk does not", () => {
  const data = normalize({ workouts: [workout("a", 1, [set({ depth: -3, bend: 70, lower: 1.4, fix: "depth", via: "file-heavy", junk: 1 })])] });
  assert.deepEqual(data.workouts[0].exercises[0].sets[0].cam, { depth: -3, bend: 70, lower: 1.4, fix: "depth", via: "file-heavy" });
  const bad = normalize({ workouts: [workout("a", 1, [set({ fix: "<b>", via: "x" })])] });
  assert.deepEqual(bad.workouts[0].exercises[0].sets[0].cam, {});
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
  assert.deepEqual(w({ depth: 12, lower: 0.8, velocityLoss: 30 }, { depth: -2, lower: 1.4, velocityLoss: 15 }), { depth: "더 깊어요", lower: "더 천천히", loss: "덜 느려졌어요" });
  assert.deepEqual(w({ depth: 2, lower: 1.2 }, { depth: 9, lower: 1.4 }), { depth: "비슷해요", lower: "비슷해요" });
  assert.deepEqual(w({ bend: 80 }, { bend: 95 }), { depth: "덜 내려갔어요" });
  assert.deepEqual(compareRows({}, { depth: 1 }), []);
});

test("fixedSince: only when measured in every rep and on target", () => {
  assert.equal(fixedSince({ fix: "depth" }, sum([rep(), rep()])), "depth");
  assert.equal(fixedSince({ fix: "form" }, sum([rep()])), null); // not measured this time
  assert.equal(fixedSince({ fix: "depth" }, sum([rep({ parts: { depth: { score: 0.4 } } })])), null);
  assert.equal(fixedSince({ fix: "none" }, sum([rep()])), null);
  assert.equal(fixedSince(null, sum([rep()])), null);
});

test("repBars and speed: uncounted reps keep their place but have no bar", () => {
  const a = [rep(), rep({ full: false }), rep({ meanVelocity: 0.4 }), rep({ check: "cut" }), rep({ meanVelocity: 0.3 })];
  assert.deepEqual(speedPercents(a), [100, null, 80, null, 60]);
  const rows = repBars(a);
  assert.deepEqual(rows.map((r) => r.key), ["depth", "lower", "speed"]);
  assert.deepEqual(rows[0].bars.map((b) => b.status), ["good", "half", "good", "check", "good"]);
  const svg = barsSvg(rows[0], { jump: true });
  assert.equal((svg.match(/data-rep=/g) || []).length, 5);
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
  assert.deepEqual(repBars([rep({ full: false })]), []);
});

test("history and the coach report carry the measurements", () => {
  const now = 100 * day;
  const ws = [workout("a", now - 5 * day, [set({ depth: 6, bend: 90, lower: 1, velocityLoss: 10, via: "live-full" })]), workout("b", now - 2 * day, [set({ depth: -4, bend: 80, lower: 1.4, velocityLoss: 0, via: "live-full" })]), workout("c", now - day, [{ kg: 80, reps: 5, done: true }])];
  const h = exerciseHistory(ws, "squat");
  assert.deepEqual(h.map((r) => r.deep), [-6, 4, null]);
  assert.equal(h[1].loss, 0);
  const md = coachReport({ data: { workouts: ws }, now });
  assert.ok(md.includes("앉은 깊이 -4°, 내려감 1.4초, 속도 저하 0%"), md);
  assert.ok(md.includes("서로 비교하지 마"));
  assert.ok(!coachReport({ data: { workouts: [ws[2]] }, now }).includes("자세 측정"));
});
