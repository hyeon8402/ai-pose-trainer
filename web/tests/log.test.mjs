import assert from "node:assert/strict";
import test from "node:test";

import {
  FATIGUE,
  GROUPS,
  cumulativeByDay,
  groupTotals,
  periodRange,
  periodTotals,
  weekStart,
  effort,
  estimate1RM,
  exerciseHistory,
  muscleFatigue,
  personalRecords,
  previousSets,
  workoutSummary,
} from "../js/log/calc.js";
import { EXERCISES, MUSCLES, exerciseList, findExercise } from "../js/log/catalog.js";
import { addCameraSet, dayPart, backupMedia, emptyData, load, normalize, restoreBackup, backupText, save } from "../js/log/store.js";

const H = 3600 * 1000;
const set = (kg, reps, extra = {}) => ({ kg, reps, sec: null, type: "normal", rir: null, done: true, ...extra });
const workout = (id, start, exercises, end = start + H) => ({ id, start, end, note: "", exercises });

test("catalog: every muscle and camera link is valid", () => {
  const ids = new Set();
  for (const e of EXERCISES) {
    assert.ok(!ids.has(e.id), `duplicate ${e.id}`);
    ids.add(e.id);
    for (const m of [...e.primary, ...e.secondary]) assert.ok(m in MUSCLES, `${e.id}: ${m}`);
    if (e.camera) assert.ok(["Squat", "Push-up", "Bench press", "Chest press"].includes(e.camera));
  }
  assert.equal(findExercise("bench").name, "벤치프레스");
  assert.equal(findExercise("mine", [{ id: "mine", name: "내 운동" }]).name, "내 운동");
});

test("estimated 1RM", () => {
  assert.equal(estimate1RM(100, 1), 100);
  const e = estimate1RM(100, 5);
  assert.ok(e > 111 && e < 115, `${e}`); // Epley 116.7, Brzycki 112.5
  // 2 reps in reserve counts like 2 more reps
  assert.equal(estimate1RM(100, 8, 2), estimate1RM(100, 10));
  assert.equal(estimate1RM(0, 10), null);
  assert.equal(estimate1RM(60, 0), null);
  assert.ok(estimate1RM(40, 20) > 60); // high reps: Epley only
});

test("history, previous sets and summary skip warm-ups and unfinished sets", () => {
  const w1 = workout("a", 1000 * H, [{ exId: "bench", sets: [set(40, 10, { type: "warmup" }), set(80, 8), set(80, 6)] }]);
  const w2 = workout("b", 1100 * H, [{ exId: "bench", sets: [set(85, 5), set(90, 3, { done: false })] }]);
  const hist = exerciseHistory([w2, w1], "bench");
  assert.deepEqual(hist.map((r) => r.workoutId), ["a", "b"]); // oldest first
  assert.equal(hist[0].volume, 80 * 8 + 80 * 6);
  assert.equal(hist[0].maxKg, 80);
  assert.equal(hist[1].sets, 1);
  assert.deepEqual(previousSets([w1, w2], "bench").map((s) => s.kg), [85]);
  assert.deepEqual(previousSets([w1, w2], "bench", "b").map((s) => s.kg), [40, 80, 80]);
  const sum = workoutSummary(w1);
  assert.equal(sum.sets, 2);
  assert.equal(sum.minutes, 60);
  assert.deepEqual(sum.muscles, ["chest"]);
});

test("personal records: only the best set that beats every earlier one", () => {
  const w1 = workout("a", 1000 * H, [{ exId: "bench", sets: [set(80, 8)] }]);
  const w2 = workout("b", 1100 * H, [{ exId: "bench", sets: [set(80, 8), set(85, 8), set(90, 6)] }]);
  const prs = personalRecords([w1, w2], w2);
  // 85x8 (about 106.6) edges out 90x6 (about 106.3); both beat 80x8 (about 100.3)
  assert.deepEqual([...prs], ["0-1"]);
  assert.equal(personalRecords([w1, w2], w1).size, 0); // first time: no record
  const w3 = workout("c", 1200 * H, [{ exId: "bench", sets: [set(70, 5)] }]);
  assert.equal(personalRecords([w1, w2, w3], w3).size, 0);
});

test("effort follows reps in reserve", () => {
  assert.equal(effort({ type: "failure", rir: 3 }), 1);
  assert.equal(effort({ type: "normal", rir: 0 }), 1);
  assert.ok(effort({ type: "normal", rir: 4 }) < effort({ type: "normal", rir: 1 }));
  assert.equal(effort({ type: "normal", rir: null }), 0.85);
});

test("muscle fatigue: builds up, spreads to helpers, then recovers", () => {
  const now = 2000 * H;
  const hard = Array.from({ length: 8 }, () => set(80, 8, { rir: 0 }));
  const w = workout("a", now - H, [{ exId: "bench", sets: hard }], now);
  const right = muscleFatigue([w], now);
  assert.ok(Math.abs(right.chest.percent - 100) < 1, `chest ${right.chest.percent}`);
  // triceps help (0.5 each): 8 x 0.5 = 4 of a capacity of 6
  assert.ok(Math.abs(right.triceps.percent - (4 / FATIGUE.capacity.small) * 100) < 1);
  assert.equal(right.quads.percent, 0);
  assert.ok(right.chest.hoursToRecover > 55 && right.chest.hoursToRecover < 75, `${right.chest.hoursToRecover}`);

  const later = muscleFatigue([w], now + 37.5 * H); // one half-life of a large muscle after sets to failure (30 h x 1.25)
  assert.ok(Math.abs(later.chest.percent - 50) < 1);
  assert.ok(muscleFatigue([w], now + 8 * 24 * H).chest.percent === 0); // older than a week
  // warm-ups and unfinished sets do not tire you
  const easy = workout("b", now - H, [{ exId: "squat", sets: [set(60, 10, { type: "warmup" }), set(100, 5, { done: false })] }], now);
  assert.equal(muscleFatigue([easy], now).quads.percent, 0);
});

test("storage: load, save, normalize and backups", () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(load(storage), emptyData());
  const data = emptyData();
  data.workouts.push(workout("a", 5, [{ exId: "bench", sets: [set("80", "5", { rir: "" })] }]));
  assert.ok(save(normalize(data), storage));
  const back = load(storage);
  assert.equal(back.workouts[0].exercises[0].sets[0].kg, 80); // strings become numbers
  assert.equal(back.workouts[0].exercises[0].sets[0].rir, null);
  assert.equal(load({ getItem: () => "{broken" }).workouts.length, 0);

  const text = backupText(back);
  const other = emptyData();
  other.workouts.push(workout("z", 9, []));
  const merged = restoreBackup(text, other);
  assert.deepEqual(merged.workouts.map((w) => w.id).sort(), ["a", "z"]);
  assert.equal(restoreBackup(text, merged).workouts.length, 2); // no duplicates
  assert.deepEqual(restoreBackup(text, other, { merge: false }).workouts.map((w) => w.id), ["a"]);
  assert.throws(() => restoreBackup("nope", other), /읽을 수 없어요/);
  assert.throws(() => restoreBackup("{}", other), /백업 파일이 아니에요/);
});

test("exercise list: edits, hiding and own exercises", () => {
  const data = {
    customExercises: [{ id: "mine", name: "스미스 스쿼트", part: "하체", kind: "weight", primary: ["quads"], secondary: [] }],
    exerciseEdits: { bench: { name: "플랫 벤치", secondary: ["triceps"] } },
    hiddenExercises: ["lateral-raise"],
  };
  const list = exerciseList(data);
  const bench = findExercise("bench", list);
  assert.equal(bench.name, "플랫 벤치");
  assert.deepEqual(bench.secondary, ["triceps"]);
  assert.deepEqual(bench.primary, ["chest"]); // untouched fields stay
  assert.equal(bench.edited, true);
  assert.equal(findExercise("lateral-raise", list).hidden, true);
  assert.equal(findExercise("mine", list).mine, true);
  assert.equal(findExercise("bench").name, "벤치프레스"); // the built-in list is not changed
  assert.equal(list.length, EXERCISES.length + 1);

  // the fatigue model follows the edit: bench no longer loads the front delts
  const w = workout("a", 0, [{ exId: "bench", sets: [set(80, 8, { rir: 0 })] }], 0);
  assert.equal(muscleFatigue([w], H, list).frontDelt.percent, 0);
  assert.ok(muscleFatigue([w], H).frontDelt.percent > 0);
});

test("storage keeps exercise edits and merges them from backups", () => {
  const data = normalize({ workouts: [], exerciseEdits: { bench: { name: "A" } }, hiddenExercises: ["shrug"] });
  assert.equal(data.exerciseEdits.bench.name, "A");
  assert.deepEqual(normalize({ exerciseEdits: [1], hiddenExercises: "x" }).exerciseEdits, {});
  const backup = backupText(normalize({ exerciseEdits: { bench: { name: "B" }, squat: { name: "S" } }, hiddenExercises: ["dips"] }));
  const merged = restoreBackup(backup, data);
  assert.equal(merged.exerciseEdits.bench.name, "A"); // this phone's change wins
  assert.equal(merged.exerciseEdits.squat.name, "S");
  assert.deepEqual(merged.hiddenExercises.sort(), ["dips", "shrug"]);
});

test("folders (gyms) are kept, cleaned and merged; pictures ride along in backups", () => {
  const data = normalize({ folders: [{ id: "g1", name: "강남 헬스", exIds: ["bench", "bench", "squat"] }, { name: "no id" }] });
  assert.equal(data.folders.length, 1);
  assert.deepEqual(data.folders[0].exIds, ["bench", "squat"]); // duplicates removed
  const text = backupText(normalize({ folders: [{ id: "g2", name: "회사 헬스", exIds: ["dips"] }, { id: "g1", name: "다른 이름", exIds: [] }] }), { mine: "data:image/gif;base64,R0lG" });
  const merged = restoreBackup(text, data);
  assert.deepEqual(merged.folders.map((f) => f.name), ["강남 헬스", "회사 헬스"]); // same id: this phone wins
  assert.deepEqual(backupMedia(text), { mine: "data:image/gif;base64,R0lG" });
  assert.deepEqual(backupMedia("nope"), {});
});

test("every built-in exercise has its two photos", async () => {
  const { existsSync } = await import("node:fs");
  for (const e of EXERCISES) {
    for (const n of [0, 1]) assert.ok(existsSync(new URL(`../${e.img}-${n}.jpg`, import.meta.url)), `${e.id}-${n}`);
  }
});

test("period statistics: weeks start on Monday, groups, running totals, averages", () => {
  // Wednesday 2026-12-16 15:00 local
  const wed = new Date(2026, 11, 16, 15).getTime();
  const mon = new Date(2026, 11, 14).getTime();
  assert.equal(weekStart(wed), mon);
  assert.equal(weekStart(new Date(2026, 11, 20, 23).getTime()), mon); // Sunday belongs to the same week
  assert.deepEqual(periodRange(wed, "month"), [new Date(2026, 11, 1).getTime(), new Date(2027, 0, 1).getTime()]);

  const at = (y, m, d, h) => new Date(y, m, d, h).getTime();
  const wk = (id, t, ex) => ({ id, start: t, end: t + H, note: "", exercises: ex });
  const workouts = [
    wk("lastMon", at(2026, 11, 7, 18), [{ exId: "bench", sets: [set(50, 10), set(50, 10)] }]), // 1000
    wk("mon", at(2026, 11, 14, 18), [{ exId: "bench", sets: [set(60, 10)] }, { exId: "squat", sets: [set(100, 5)] }]),
    wk("tue", at(2026, 11, 15, 18), [{ exId: "crunch", sets: [set(null, 20)] }, { exId: "treadmill", sets: [{ ...set(null, null), sec: 600 }] }]),
  ];
  const [start, end] = periodRange(wed, "week");
  const totals = groupTotals(workouts, [], start, end);
  assert.equal(totals["가슴"], 600);
  assert.equal(totals["하체"], 500);
  assert.equal(totals["코어"], 0); // bodyweight crunches have no kg volume
  assert.equal(groupTotals(workouts, [], start, end, "reps")["코어"], 20);
  assert.equal(groupTotals(workouts, [], start, end, "sets")["코어"], 1);
  assert.deepEqual(Object.keys(totals), GROUPS); // cardio is left out

  assert.deepEqual(cumulativeByDay(workouts, [], start, 7), [1100, 1100, 1100, 1100, 1100, 1100, 1100]);
  assert.deepEqual(cumulativeByDay(workouts, [], start, 7, "volume", "가슴").slice(0, 2), [600, 600]);
  const prev = cumulativeByDay(workouts, [], weekStart(wed, -1), 7);
  assert.equal(prev[0], 1000);

  const weeks = periodTotals(workouts, [], wed, "week", 3);
  assert.deepEqual(weeks.map((w) => w.value), [0, 1000, 1100]);
  assert.equal(periodTotals(workouts, [], wed, "month", 2)[1].value, 2100);
});

test("a camera set lands in today's workout and keeps its score", () => {
  const data = emptyData();
  addCameraSet(data, { exId: "squat", kg: 80, reps: 8, startedAt: 1000, now: 5000, cam: { score: 86, velocityLoss: 22.5, junk: "x" } });
  assert.equal(data.workouts.length, 1);
  const w = data.workouts[0];
  assert.equal(w.end, null); // left running for the next sets
  assert.deepEqual(w.exercises[0].sets[0].cam, { score: 86, velocityLoss: 22.5 });
  // the next set joins the same workout and fills a pre-filled empty set first
  w.exercises[0].sets.push(normalize({}).workouts.length ? null : { kg: 80, reps: 8, sec: null, type: "warmup", rir: null, done: false });
  addCameraSet(data, { exId: "squat", kg: 80, reps: 6, now: 9000 });
  assert.equal(data.workouts.length, 1);
  assert.deepEqual(w.exercises[0].sets.map((x) => [x.reps, x.done, x.type]), [[8, true, "normal"], [6, true, "warmup"]]);
  // survives saving and loading
  const back = normalize(JSON.parse(JSON.stringify(data)));
  assert.equal(back.workouts[0].exercises[0].sets[0].cam.score, 86);
});

test("routines and workout titles are kept; day parts", () => {
  const data = normalize({
    routines: [{ id: "r1", name: "가슴 날", exIds: ["bench", "pec-deck"], lastUsed: 5 }, { name: "no id" }],
    workouts: [{ id: "w", start: 1, end: 2, title: "가슴 날", exercises: [] }],
  });
  assert.deepEqual(data.routines, [{ id: "r1", name: "가슴 날", exIds: ["bench", "pec-deck"], lastUsed: 5 }]);
  assert.equal(data.workouts[0].title, "가슴 날");
  const merged = restoreBackup(backupText(normalize({ routines: [{ id: "r2", name: "하체", exIds: ["squat"] }] })), data);
  assert.deepEqual(merged.routines.map((r) => r.name), ["가슴 날", "하체"]);
  assert.equal(dayPart(new Date(2026, 11, 15, 19).getTime()), "저녁");
  assert.equal(dayPart(new Date(2026, 11, 15, 7).getTime()), "아침");
  assert.equal(dayPart(new Date(2026, 11, 15, 2).getTime()), "새벽");
});

test("partFor works out the body part from the main muscle", async () => {
  const { partFor, EXERCISES } = await import("../js/log/catalog.js");
  assert.equal(partFor(["lats"], "머신"), "등");
  assert.equal(partFor(["quads"], "바벨"), "하체");
  assert.equal(partFor([], "유산소"), "유산소");
  for (const e of EXERCISES) if (e.part !== "유산소") assert.equal(partFor(e.primary, e.eq), e.part, e.id);
});

test("GitHub backup helpers: base64 of Korean text, change fingerprint, token kept out of the log", async () => {
  const { toBase64, hashText, ghConfig, saveGhConfig, forgetGh } = await import("../js/log/ghbackup.js");
  const text = '{"name":"벤치프레스 💪"}';
  assert.equal(Buffer.from(toBase64(text), "base64").toString("utf8"), text);
  const big = "가".repeat(100000);
  assert.equal(Buffer.from(toBase64(big), "base64").toString("utf8"), big);
  assert.equal(hashText("abc"), hashText("abc"));
  assert.notEqual(hashText("abc"), hashText("abd"));
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(ghConfig(storage).repo, "hyeon8402/workout-backup");
  saveGhConfig({ token: "t", repo: "a/b" }, storage);
  assert.equal(ghConfig(storage).token, "t");
  forgetGh(storage);
  assert.equal(ghConfig(storage).token, undefined);
  assert.equal(ghConfig(storage).repo, "a/b");
  assert.ok(!mem.has("workout-log-v1"), "the token lives under its own key");
});

test("a set keeps its own rest time, and bad values are dropped", () => {
  const data = normalize({
    workouts: [{ id: "w", start: 1, end: 2, exercises: [{ exId: "squat", rest: 90, sets: [{ reps: 5, rest: 120 }, { reps: 5 }, { reps: 5, rest: -3 }, { reps: 5, rest: 0 }] }] }],
  });
  const sets = data.workouts[0].exercises[0].sets;
  assert.equal(sets[0].rest, 120);
  assert.equal("rest" in sets[1], false);
  assert.equal("rest" in sets[2], false);
  assert.equal(sets[3].rest, 0);
});

// ---- body weight and skeletal muscle mass --------------------------------------------
import { setBody as _setBody, bodyOn as _bodyOn, normalize as _normalize, restoreBackup as _restore, backupText as _backupText, emptyData as _empty } from "../js/log/store.js";
test("body records: one per day, sane numbers, change from the previous record, kept through backup", () => {
  const d = _empty();
  _setBody(d, "2026-12-18", { kg: "78.44", smm: "35.2" });
  _setBody(d, "2026-12-10", { kg: 79.1 });
  _setBody(d, "2026-12-18", { kg: 78.4, smm: 35.3 }); // same day again: replaced
  assert.deepEqual(d.body.map((b) => b.day), ["2026-12-10", "2026-12-18"]);
  assert.equal(d.body[1].smm, 35.3);
  assert.equal(_setBody(d, "2026-12-12", { kg: 900 }), null); // out of range: nothing kept
  assert.equal(d.body.length, 2);
  const on = _bodyOn(d, "2026-12-19");
  assert.equal(on.entry, null);
  assert.equal(on.prevKg.kg, 78.4);
  assert.equal(_bodyOn(d, "2026-12-18").prevSmm, null); // no earlier muscle record
  _setBody(d, "2026-12-10", {}); // clear
  assert.equal(d.body.length, 1);
  // old data without body still loads, junk is dropped
  assert.deepEqual(_normalize({ workouts: [] }).body, []);
  assert.deepEqual(_normalize({ body: [{ day: "x", kg: 70 }, { day: "2026-01-01", kg: "abc" }, null] }).body, []);
  // merging a backup: this phone's entry wins on the same day, others are added
  const other = _empty();
  _setBody(other, "2026-12-18", { kg: 70 });
  _setBody(other, "2026-12-01", { kg: 80, smm: 34 });
  const merged = _restore(_backupText(other), d);
  assert.deepEqual(merged.body.map((b) => [b.day, b.kg]), [["2026-12-01", 80], ["2026-12-18", 78.4]]);
});

test("fatigue review (GPT·Gemini 2026-12-19): input guards, dedupe, recent use, sources", () => {
  // effort: halves interpolate, junk = not entered, failure wins
  assert.ok(Math.abs(effort({ rir: 1.5 }) - 0.9) < 1e-9);
  assert.equal(effort({ rir: " " }), 0.85);
  assert.equal(effort({ rir: "bad" }), 0.85);
  assert.equal(effort({ rir: -2 }), 0.85);
  assert.equal(effort({ rir: "3" }), 0.75);
  assert.equal(effort({ type: "failure", rir: 3 }), 1);
  const now = 3000 * H;
  // bench RIR 2 x4 just now: chest 42.5 %, triceps low but "recent", not recovered
  const w = workout("r", now - H, [{ exId: "bench", sets: Array.from({ length: 4 }, () => set(60, 8, { rir: 2 })) }], now);
  w.exercises[0].sets.forEach((x) => (x.doneAt = now - 0.1 * H));
  const f = muscleFatigue([w], now);
  assert.ok(Math.abs(f.chest.percent - 42.5 * 0.5 ** (0.1 / 30)) < 0.1, `${f.chest.percent}`);
  assert.ok(f.triceps.percent < FATIGUE.recoveredBelow && now - f.triceps.lastAt < FATIGUE.recentHours * H);
  assert.equal(Object.keys(f.chest.sources)[0], "bench");
  assert.equal(f.chest.noRir, 0);
  // bad timestamps never produce NaN
  const bad = workout("x", NaN, [{ exId: "squat", sets: [set(100, 5, { doneAt: "oops" })] }], now - 2 * H);
  const g = muscleFatigue([bad], now);
  for (const m of Object.values(g)) assert.ok(Number.isFinite(m.percent));
  assert.ok(g.quads.percent > 0);
  // a muscle in both lists of a custom exercise counts once, as primary
  const list = [{ id: "c1", name: "커스텀", part: "가슴", primary: ["chest"], secondary: ["chest"], kind: "weight" }];
  const c = workout("c", now - H, [{ exId: "c1", sets: [set(50, 10, { rir: 0, doneAt: now })] }], now);
  assert.ok(Math.abs(muscleFatigue([c], now, list).chest.percent - 100 / FATIGUE.capacity.large) < 0.01);
  // unentered RIR is counted
  const n = workout("n", now - H, [{ exId: "bench", sets: [set(60, 8, { doneAt: now })] }], now);
  assert.equal(muscleFatigue([n], now).chest.noRir, 1);
});

test("gym gear → exercises (folder fill), and folders keep colour and gear through a reload", async () => {
  const { EXERCISES, GEAR_NEEDS, GEAR_IDS, exercisesForGear } = await import("../js/log/catalog.js");
  for (const e of EXERCISES) assert.ok(GEAR_NEEDS[e.id], `no gear for ${e.id}`);
  for (const g of Object.values(GEAR_NEEDS).flat()) assert.ok(GEAR_IDS.includes(g), g);
  assert.deepEqual(exercisesForGear([]), []);
  const free = exercisesForGear(["barbell", "bench"]);
  assert.ok(free.includes("bench") && free.includes("deadlift") && !free.includes("squat"), "squat needs a rack");
  assert.ok(exercisesForGear(["barbell", "bench", "rack"]).includes("squat"));
  assert.deepEqual(exercisesForGear(["m-hip"]).sort(), ["abduction", "adduction"]);
  const { normalize } = await import("../js/log/store.js");
  const d = normalize({ workouts: [], folders: [{ id: "a", name: "회사", color: "#3b82f6", gear: ["barbell", "barbell", 3], exIds: ["bench"] }, { id: "b", name: "x", color: "red", exIds: [] }] });
  assert.equal(d.folders[0].color, "#3b82f6");
  assert.deepEqual(d.folders[0].gear, ["barbell"]);
  assert.equal(d.folders[1].color, undefined, "only #rrggbb colours");
});

test("gyms: machine history, previous sets and records are per gym; free weights are not", async () => {
  const { exerciseHistory, previousSets, personalRecords } = await import("../js/log/calc.js");
  const { normalize } = await import("../js/log/store.js");
  const W = (id, start, gymId, exId, kg) => ({ id, start, end: start + 3600e3, ...(gymId ? { gymId } : {}), note: "", exercises: [{ exId, sets: [{ kg, reps: 10, done: true, type: "normal" }] }] });
  const ws = [W("a", 1e9, "g1", "leg-press", 150), W("b", 2e9, "g2", "leg-press", 100), W("c", 3e9, null, "leg-press", 120)];
  assert.equal(exerciseHistory(ws, "leg-press").length, 3);
  assert.deepEqual(exerciseHistory(ws, "leg-press", "g1").map((r) => r.workoutId), ["a"]);
  assert.deepEqual(exerciseHistory(ws, "leg-press", "").map((r) => r.workoutId), ["c"], "\"\" = no gym");
  assert.equal(previousSets(ws, "leg-press", null, "g1")[0].kg, 150, "same gym first, even if older");
  assert.equal(previousSets(ws, "leg-press", null, "g3")[0].kg, 120, "no record there yet: the latest anywhere");
  assert.equal(previousSets(ws, "leg-press")[0].kg, 120);
  // 130 at g2 beats g2's 100 → record there; scoped off → 130 < 150 → no record
  const now = W("d", 4e9, "g2", "leg-press", 130);
  const scoped = (id) => id === "leg-press";
  assert.ok(personalRecords([...ws, now], now, scoped).size === 1);
  assert.ok(personalRecords([...ws, now], now).size === 0);
  // normalize keeps gymId and machine notes, drops junk
  const d = normalize({ workouts: [{ ...now, gymId: "g2" }, { ...now, id: "e", gymId: 5 }], folders: [{ id: "g2", name: "B", machines: { "m-legpress": { name: " 해머 45도 ", photo: true }, cable: { name: "" }, bad: null }, exIds: [] }] });
  assert.equal(d.workouts[0].gymId, "g2");
  assert.equal(d.workouts[1].gymId, undefined);
  assert.deepEqual(d.folders[0].machines, { "m-legpress": { name: "해머 45도", photo: true } });
});

test("AI coach report: dumbbell ranges, sections, gym split, period, goal", async () => {
  const { coachReport, weightRanges, weightRange } = await import("../js/log/coach.js");
  const { normalize } = await import("../js/log/store.js");
  assert.equal(weightRanges([...weightRange(1, 10, 1), ...weightRange(12, 40, 2)]), "1~10kg (1kg씩), 12~40kg (2kg씩)");
  assert.equal(weightRanges([2.5, 5, 7.5, 12]), "2.5~7.5kg (2.5kg씩), 12kg");
  assert.deepEqual(weightRange(5, 1, 1), []);
  assert.deepEqual(weightRange(1, 1000, 0.001), [], "absurd ranges refused");
  const day = 864e5, now = Date.UTC(2026, 11, 20, 3);
  const W = (dAgo, gymId, exId, sets) => ({ id: "w" + dAgo + exId, start: now - dAgo * day, end: now - dAgo * day + 3600e3, ...(gymId ? { gymId } : {}), exercises: [{ exId, sets: sets.map(([kg, reps, rir]) => ({ kg, reps, rir, done: true })) }] });
  const data = normalize({
    workouts: [W(2, "g1", "leg-press", [[160, 10, 2], [170, 8, ""]]), W(5, "g2", "leg-press", [[110, 10, 1]]), W(40, "g1", "leg-press", [[100, 10]])],
    folders: [{ id: "g1", name: "회사", gear: ["dumbbell", "m-legpress"], dumbbells: [1, 2, 3, 4, "x", -2], machines: { "m-legpress": { name: "해머 45도" } }, exIds: [] }, { id: "g2", name: "동네", exIds: [] }],
    settings: { heightCm: 175 }, body: [{ day: "2026-12-18", kg: 75 }],
  });
  assert.deepEqual(data.folders[0].dumbbells, [1, 2, 3, 4]);
  const md = coachReport({ data, now, weeks: 4, goal: "strength" });
  for (const want of ["# AI 코치 요청", "근력", "키 175cm", "몸무게 75kg", "덤벨 무게: 1~4kg (1kg씩)", "레그 프레스 기계: 해머 45도", "### 레그 프레스", "회사: 최고 무게 170kg", "동네: 최고 무게 110kg", "| 날짜 | 헬스장 | 세트 |", "160×10 @2", "170×8 ", "2회", "## 부위별 주당 세트", "대퇴사두"]) assert.ok(md.includes(want), want);
  assert.ok(!md.includes("100×10"), "older than 4 weeks left out");
  assert.ok(coachReport({ data, now, weeks: 8 }).includes("100×10"));
  assert.ok(coachReport({ data: { workouts: [] }, now }).includes("완료한 세트가 없어요"));
});

// ---- fatigue: light sets, sets to failure, small muscles (2026-12-29)
{
  const H = 3600e3, now = Date.parse("2026-12-29T12:00:00Z");
  const S = (kg, reps, n = 4, more = {}) => Array.from({ length: n }, () => ({ kg, reps, done: true, type: "normal", rir: null, ...more }));
  const W = (id, ago, sets, exId = "bench", more = {}) => ({ id, start: now - ago * H, end: now - ago * H, exercises: [{ exId, sets }], ...more });
  const chest = (...ws) => muscleFatigue(ws, now).chest;
  const old = W("old", 24 * 20, S(60, 10, 1));
  const pct = (sets, ...rest) => Math.round(chest(old, W("a", 0, sets), ...rest).percent);

  test("fatigue: without RIR a light set counts less, a usual one as before", () => {
    assert.equal(pct(S(60, 10)), 43);
    assert.ok(pct(S(50, 10)) < 30 && pct(S(50, 10)) > 20, String(pct(S(50, 10))));
    assert.equal(pct(S(20, 10)), 10);
    assert.ok(pct(S(20, 10)) < pct(S(40, 10, 4)) + 1);
    assert.equal(chest(old, W("a", 0, S(20, 10))).hoursToRecover, 0);
  });
  test("fatigue: what must never be called light", () => {
    assert.equal(Math.round(chest(W("a", 0, S(60, 10))).percent), 43, "first time");
    assert.equal(Math.round(chest(W("z", 24 * 200, S(120, 10, 1)), W("a", 0, S(60, 10))).percent), 43, "a record of long ago");
    assert.equal(pct(S(20, 10, 4, { type: "drop" })), 43, "drop sets");
    assert.equal(pct(S(20, 10, 4, { rir: 2 })), 43, "a written RIR wins");
    assert.equal(pct(S(20, 10, 4, { rir: 5 })), 30, "5+ stays 0.6");
    const falling = pct([12, 9, 7, 5].map((r) => S(50, r, 1)[0]));
    assert.ok(falling > 35, `reps going down: ${falling}`);
    assert.equal(Math.round(muscleFatigue([W("p", 0, S(null, 10), "pushup")], now).chest.percent), 43, "no weight");
  });
  test("fatigue: a machine is compared within its gym", () => {
    const heavy = W("h", 48 * 5, S(150, 10, 1), "leg-press", { gymId: "one" });
    const at = (gymId) => Math.round(muscleFatigue([heavy, W("a", 0, S(60, 10), "leg-press", { gymId })], now).quads.percent);
    assert.equal(at("two"), 43);
    assert.ok(at("one") < 20);
  });
  test("fatigue: sets to failure fade slower, and the hour matches the percent", () => {
    const fail = W("a", 0, S(60, 10, 8, { type: "failure" }));
    const usual = W("a", 0, S(60, 10, 8, { rir: 0 }));
    const f = chest(fail);
    assert.equal(Math.round(f.percent), 100);
    assert.equal(Math.round(f.hoursToRecover), 65);
    assert.equal(Math.round(chest(usual).hoursToRecover), 65);
    const mixed = W("m", 0, [...S(60, 10, 3, { rir: 0 }), ...S(60, 6, 3, { rir: 4 })]);
    const h = chest(mixed).hoursToRecover;
    assert.ok(h > 0 && Math.abs(muscleFatigue([mixed], now + h * H).chest.percent - FATIGUE.recoveredBelow) < 0.1);
  });
}

test("straps: the forearms are left out, kept in the store and remembered", async () => {
  const { lastStrap } = await import("../js/log/calc.js");
  const now = Date.parse("2026-12-29T12:00:00Z");
  const w = (exId, strap) => ({ id: "s", start: now, end: now, exercises: [{ exId, ...(strap ? { strap } : {}), sets: Array.from({ length: 4 }, () => ({ kg: 60, reps: 10, done: true, type: "normal", rir: 2 })) }] });
  const f = (exId, strap) => muscleFatigue([w(exId, strap)], now);
  assert.ok(f("lat-pulldown").forearms.percent > 20);
  assert.equal(f("lat-pulldown", true).forearms.percent, 0);
  assert.equal(f("lat-pulldown", true).biceps.percent, f("lat-pulldown").biceps.percent);
  assert.ok(f("barbell-curl", true).forearms.percent > 20, "no straps for curls");
  const kept = normalize({ workouts: [w("db-row", true)] });
  assert.equal(kept.workouts[0].exercises[0].strap, true);
  assert.equal(lastStrap(kept.workouts, "db-row"), true);
  assert.equal(lastStrap(kept.workouts, "bench"), false);
});
