/**
 * Pure calculations for the workout log: estimated 1RM, volume, personal records and the
 * muscle fatigue model. No DOM here, so it runs in the Node tests too.
 *
 * Data shapes
 *   workout: { id, start (ms), end (ms|null), exercises: [{ exId, sets: [set] }] }
 *   set:     { kg, reps, sec, type: "normal"|"warmup"|"compound"|"super"|"tri"|"drop"|"amrap"|"failure"|"assisted", rir: number|null, done }
 * (Written for the Korean fork; not part of the original project.)
 */

import { MUSCLES, findExercise, helpersOf } from "./catalog.js";

const HOUR = 3600 * 1000;

/** A set that counts for statistics: finished and not a warm-up. */
export const isWorkSet = (set) => Boolean(set && set.done && set.type !== "warmup");

/**
 * Estimated one-rep max. Reps left in the tank (RIR) are added to the reps, because
 * 100 kg x 8 with 2 more possible is really a 10-rep effort. Averages the Epley and
 * Brzycki formulas up to 12 reps; above that only Epley (both get unreliable).
 */
export function estimate1RM(kg, reps, rir = 0) {
  if (!(kg > 0) || !(reps > 0)) return null;
  const r = reps + Math.max(0, Math.min(5, rir ?? 0));
  if (r === 1) return kg;
  const epley = kg * (1 + r / 30);
  if (r > 12) return epley;
  const brzycki = (kg * 36) / (37 - r);
  return (epley + brzycki) / 2;
}

export const setVolume = (set) => (set.kg > 0 && set.reps > 0 ? set.kg * set.reps : 0);

/** Body weight known on that day: the last one written down, else the first one after it. */
export function bodyKgAt(body, ms) {
  const known = (body || []).filter((b) => b.kg > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  const day = dayKey(ms);
  return (known.filter((b) => b.day <= day).pop() ?? known[0])?.kg ?? null;
}

/**
 * Assisted exercises (assisted pull-up, dip): the kg of a set is the help of the machine, so more
 * of it is easier. What was lifted is the body weight without it. core.js says which exercises
 * these are: (exId, ms) => undefined (not one) | body weight | null (not written down).
 */
let assistBody = () => undefined;
export const setAssistRule = (rule) => (assistBody = rule);
/** The sets with kg = what was really lifted; the help stands in `assist`. */
export function liftedSets(sets, exId, at) {
  const body = assistBody(exId, at);
  if (body === undefined) return sets;
  return sets.map((s) => ({ ...s, assist: s.kg, noBody: body === null, kg: s.kg !== null && body > s.kg ? Math.round((body - s.kg) * 100) / 100 : null }));
}
/** How good a set was, to find the best one. With no body weight: less help, then more reps. */
export const setPower = (s) =>
  estimate1RM(s.kg, s.reps, s.rir) ?? (s.noBody && s.assist !== null && s.reps > 0 ? 1000 - s.assist + s.reps / 1000 : 0);

/**
 * Machines and cable stations feel different from gym to gym (150 kg on one leg press is not
 * 150 kg on another), so their records are compared within one gym. `gymId` narrows the
 * history to workouts done there ("" = workouts with no gym); null/undefined = all.
 */
export const GYM_SCOPED_EQ = ["머신", "케이블", "스미스머신"];
const atGym = (w, gymId) => gymId === null || gymId === undefined || (w.gymId ?? "") === gymId;

/** Camera / sensor numbers of one day's sets: seconds going down, % slower at the end. */
function measured(sets) {
  const avg = (key) => {
    const v = sets.map((s) => s.cam?.[key]).filter((x) => typeof x === "number");
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  return { lower: avg("lower"), loss: avg("velocityLoss") };
}

/** Per workout numbers for one exercise, oldest first (for charts). */
export function exerciseHistory(workouts, exId, gymId = null) {
  const rows = [];
  for (const w of [...workouts].filter((w) => w.end && atGym(w, gymId)).sort((a, b) => a.start - b.start)) {
    const sets = liftedSets(w.exercises.filter((e) => e.exId === exId).flatMap((e) => e.sets).filter(isWorkSet), exId, w.start);
    if (!sets.length) continue;
    const helps = sets.map((s) => s.assist).filter((v) => typeof v === "number");
    const e1rms = sets.map((s) => estimate1RM(s.kg, s.reps, s.rir)).filter((v) => v !== null);
    rows.push({
      workoutId: w.id,
      date: w.start,
      best1RM: e1rms.length ? Math.max(...e1rms) : null,
      maxKg: Math.max(0, ...sets.map((s) => s.kg || 0)),
      minAssist: helps.length ? Math.min(...helps) : null,
      maxReps: Math.max(0, ...sets.map((s) => s.reps || 0)),
      maxSec: Math.max(0, ...sets.map((s) => s.sec || 0)),
      volume: sets.reduce((sum, s) => sum + setVolume(s), 0),
      sets: sets.length,
      gymId: w.gymId ?? "",
      ...measured(sets),
    });
  }
  return rows;
}

/** Sets of the most recent finished workout that had this exercise (to pre-fill). */
export function previousSets(workouts, exId, beforeId = null, gymId = null) {
  let done = workouts
    .filter((w) => w.end && w.id !== beforeId && w.exercises.some((e) => e.exId === exId))
    .sort((a, b) => b.start - a.start);
  // same gym first (machines); another gym's numbers only when this gym has none yet
  if (gymId) done = done.filter((w) => w.gymId === gymId).concat(done.filter((w) => w.gymId !== gymId));
  if (!done.length) return [];
  return done[0].exercises.filter((e) => e.exId === exId).flatMap((e) => e.sets).filter((s) => s.done);
}

/** Were straps used the last time this exercise was done? (so they need not be ticked again) */
export function lastStrap(workouts, exId) {
  const last = workouts.filter((w) => w.end && w.exercises.some((e) => e.exId === exId)).sort((a, b) => b.start - a.start)[0];
  return Boolean(last?.exercises.some((e) => e.exId === exId && e.strap));
}

/**
 * Which sets of `workout` beat every earlier one of their exercise (estimated 1RM, see setPower).
 * Returns a Set of "exerciseIndex-setIndex" keys. Only the best set per exercise counts.
 */
export function personalRecords(workouts, workout, gymScoped = () => false) {
  const keys = new Set();
  workout.exercises.forEach((entry, ei) => {
    let before = 0;
    const gym = gymScoped(entry.exId) ? workout.gymId ?? "" : null; // a machine's record is per gym
    for (const w of workouts) {
      if (w.id === workout.id || !w.end || w.start >= workout.start || !atGym(w, gym)) continue;
      for (const e of w.exercises) {
        if (e.exId !== entry.exId) continue;
        for (const s of liftedSets(e.sets.filter(isWorkSet), e.exId, w.start)) before = Math.max(before, setPower(s));
      }
    }
    let best = { value: before, key: null };
    liftedSets(entry.sets, entry.exId, workout.start).forEach((s, si) => {
      if (!isWorkSet(s)) return;
      const v = setPower(s);
      if (v > best.value + 1e-9) best = { value: v, key: `${ei}-${si}` };
    });
    // the first time an exercise is done is not a "record"
    if (best.key && before > 0) keys.add(best.key);
  });
  return keys;
}

/** A value between the points [[x, y], ...]; flat outside them. */
function between(points, x) {
  for (let i = 1; i < points.length; i += 1) {
    const [[a, ya], [b, yb]] = [points[i - 1], points[i]];
    if (x <= b) return ya + (yb - ya) * (Math.max(0, x - a) / (b - a));
  }
  return points.at(-1)[1];
}
/** RIR → how much of a hard set it was. Below 0.6 only for light sets (guessRir), never for a typed "5+". */
const EFFORT = [[0, 1], [1, 0.95], [2, 0.85], [3, 0.75], [4, 0.65], [5, 0.6], [10, 0.35], [15, 0.2]];
/** RIR → how much longer or shorter the recovery takes: sets to failure are felt a day longer. */
const RECOVERY = [[0, 1.25], [1, 1.15], [2, 1], [3, 0.9], [4, 0.8]];
export const NO_RIR = 2; // a hard set whose RIR was not written down counts as this

/** The RIR that was written down (failure = 0), else null. RIR can be a string (old backups) or junk. */
function typedRir(set) {
  if (set.type === "failure") return 0;
  return rirMissing(set) ? null : Math.min(5, Number(set.rir));
}

/** How hard a set was, 0..1: sets to failure count fully, easy sets less. */
export const effort = (set) => between(EFFORT, typedRir(set) ?? NO_RIR);

/** How many reps would have been possible with `kg` for someone with this estimated 1RM. */
function repsPossible(kg, best) {
  let r = 0;
  while (r < 60 && estimate1RM(kg, r + 1) <= best + 1e-9) r += 1;
  if (r === 0 || r === 60) return r;
  const [a, b] = [estimate1RM(kg, r), estimate1RM(kg, r + 1)];
  return r + (best - a) / (b - a);
}

/**
 * RIR of a set without one, from its weight and reps against the best of the last three months.
 * It only ever finds a set easier than NO_RIR: whether a set went to failure cannot be seen.
 * Every work set before it in the same exercise costs a rep; fewer reps than the last set with
 * that weight, or a kind of set that is done tired (drop, super…), is never called easy.
 * @returns null when there is nothing to compare with
 */
export function guessRir(sets, i, best) {
  const s = sets[i];
  if (!(best > 0) || !(s.kg > 0) || !(s.reps > 0)) return null;
  const before = sets.slice(0, i).filter(isWorkSet);
  const last = before.at(-1);
  if (s.type && s.type !== "normal") return NO_RIR;
  if (last && last.kg === s.kg && s.reps < last.reps) return NO_RIR;
  return Math.max(NO_RIR, repsPossible(s.kg, best) - s.reps - Math.min(4, before.length));
}

/** True when a set's RIR was left empty (or is unreadable). */
export const rirMissing = (set) => set.type !== "failure" && !(String(set.rir ?? "").trim() !== "" && Number.isFinite(Number(set.rir)) && Number(set.rir) >= 0);

export const FATIGUE = {
  halfLifeHours: { large: 30, small: 26 }, // small was 22: studies find little difference between muscles
  capacity: { large: 8, small: 8 }, // this many hard sets at once = 100 % (small was 6: four
  // lateral raises read redder than four bench sets; small muscles already recover a little faster)
  recoveredBelow: 30, // percent: under this a muscle counts as recovered
  recentHours: 18, // used this recently: say "lightly used", not "recovered", even under 30 %
  lookbackHours: 7 * 24,
  bestDays: 90, // a set is compared with the best of this many days: an old record says little about today
};

/** (exId, workout, exercise) => best estimated 1RM up to that workout, see FATIGUE.bestDays; 0 = none. */
function bestFinder(workouts) {
  const known = new Map();
  return (exId, w, exercise) => {
    const key = `${exId}|${w.id}`;
    if (!known.has(key)) {
      const gym = GYM_SCOPED_EQ.includes(exercise.eq) ? w.gymId ?? "" : null;
      let best = 0;
      for (const o of workouts) {
        if (o.start > w.start || o.start < w.start - FATIGUE.bestDays * 24 * HOUR || !atGym(o, gym)) continue;
        for (const e of o.exercises || []) {
          if (e.exId !== exId) continue;
          for (const s of liftedSets((e.sets || []).filter(isWorkSet), exId, o.start)) best = Math.max(best, estimate1RM(s.kg, s.reps, typedRir(s) ?? 0) ?? 0);
        }
      }
      known.set(key, best);
    }
    return known.get(key);
  };
}

/**
 * Fatigue per muscle at time `now`, 0..100 (can exceed 100 after a very big session).
 * Each work set adds effort x (1 for primary, 0.5 for secondary muscles), which then
 * halves every half-life (longer after sets to failure, shorter after easy ones). Also returns
 * the hours until each muscle drops below FATIGUE.recoveredBelow.
 */
export function muscleFatigue(workouts, now, custom = []) {
  const load = Object.fromEntries(Object.keys(MUSCLES).map((m) => [m, []])); // [[what is left now, half-life]]
  const bestOf = bestFinder(workouts);
  const info = Object.fromEntries(Object.keys(MUSCLES).map((m) => [m, { lastAt: 0, sources: {}, noRir: 0, guessed: 0 }]));
  const valid = (t) => typeof t === "number" && Number.isFinite(t) && t >= 0;
  for (const w of workouts) {
    for (const entry of w.exercises || []) {
      const exercise = findExercise(entry.exId, custom);
      if (!exercise) continue;
      // a muscle listed as both primary and secondary (custom exercises) counts once, as primary
      const shares = new Map();
      for (const m of helpersOf(exercise, entry)) shares.set(m, 0.5);
      for (const m of exercise.primary || []) shares.set(m, 1);
      let lifted = null; // what the sets really were, only worked out when needed
      for (const [si, s] of (entry.sets || []).entries()) {
        if (!isWorkSet(s)) continue;
        const at = [s.doneAt, w.end, w.start].find(valid);
        if (at === undefined) continue;
        const age = (now - at) / HOUR;
        if (age < 0 || age > FATIGUE.lookbackHours) continue;
        const missing = rirMissing(s);
        let guess = null;
        if (missing && ["weight", "assist"].includes(exercise.kind ?? "weight")) {
          lifted ??= liftedSets(entry.sets, entry.exId, w.start);
          guess = guessRir(lifted, si, bestOf(entry.exId, w, exercise));
        }
        const rir = typedRir(s) ?? guess ?? NO_RIR;
        for (const [muscle, share] of shares) {
          if (!(muscle in load)) continue;
          const half = FATIGUE.halfLifeHours[MUSCLES[muscle].large ? "large" : "small"] * between(RECOVERY, rir);
          const add = between(EFFORT, rir) * share * 0.5 ** (age / half);
          load[muscle].push([add, half]);
          const i = info[muscle];
          i.lastAt = Math.max(i.lastAt, at);
          i.sources[entry.exId] = (i.sources[entry.exId] || 0) + add;
          if (missing) i.noRir++;
          if (guess !== null) i.guessed++;
        }
      }
    }
  }
  const result = {};
  for (const [m, parts] of Object.entries(load)) {
    const full = FATIGUE.capacity[MUSCLES[m].large ? "large" : "small"];
    const at = (hours) => (parts.reduce((sum, [v, half]) => sum + v * 0.5 ** (hours / half), 0) / full) * 100;
    const percent = at(0);
    // each part fades at its own speed: look for the hour
    let [lo, hi] = [0, 0];
    if (percent > FATIGUE.recoveredBelow) {
      hi = 24;
      while (at(hi) > FATIGUE.recoveredBelow) hi *= 2;
      for (let k = 0; k < 24; k += 1) {
        const mid = (lo + hi) / 2;
        if (at(mid) > FATIGUE.recoveredBelow) lo = mid;
        else hi = mid;
      }
    }
    result[m] = { percent, hoursToRecover: hi, ...info[m] };
  }
  return result;
}

/** Local calendar day "YYYY-MM-DD" of a timestamp. */
export function dayKey(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Totals for a finished (or running) workout. */
export function workoutSummary(workout, custom = []) {
  let sets = 0;
  let volume = 0;
  const muscles = new Set();
  for (const entry of workout.exercises) {
    const exercise = findExercise(entry.exId, custom);
    const work = liftedSets(entry.sets.filter(isWorkSet), entry.exId, workout.start);
    sets += work.length;
    volume += work.reduce((sum, s) => sum + setVolume(s), 0);
    if (work.length && exercise) exercise.primary.forEach((m) => muscles.add(m));
  }
  const end = workout.end || Date.now();
  return { sets, volume, minutes: Math.max(0, Math.round((end - workout.start) / 60000)), muscles: [...muscles] };
}

// ---- period statistics (the 통계 tab) -----------------------------------------------

/** The six body groups the statistics use, in display order. */
export const GROUPS = ["등", "어깨", "팔", "가슴", "하체", "코어"];
const PART_GROUP = { 등: "등", 어깨: "어깨", 팔: "팔", 가슴: "가슴", 하체: "하체", 복근: "코어" };
export const partGroup = (part) => PART_GROUP[part] ?? null; // cardio has no group

export const METRICS = { volume: "볼륨", sets: "세트", reps: "횟수" };

/** What one finished work set adds for a metric. */
export function setAmount(set, metric) {
  if (metric === "sets") return 1;
  if (metric === "reps") return set.reps > 0 ? set.reps : 0;
  return setVolume(set);
}

/** Monday 00:00 (local) of the week containing ms, shifted by `offset` weeks. */
export function weekStart(ms, offset = 0) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
  return d.getTime();
}

/** First day 00:00 of the month containing ms, shifted by `offset` months. */
export function monthStart(ms, offset = 0) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime();
}

/** [start, end) of the week or month `offset` periods away from the one holding `now`. */
export function periodRange(now, unit, offset = 0) {
  return unit === "month"
    ? [monthStart(now, offset), monthStart(now, offset + 1)]
    : [weekStart(now, offset), weekStart(now, offset + 1)];
}

/** Calls fn(set, exercise, time) for every finished work set with start <= time < end. */
function eachSet(workouts, list, start, end, fn) {
  for (const w of workouts) {
    if (!w.end) continue;
    for (const entry of w.exercises) {
      const exercise = findExercise(entry.exId, list);
      if (!exercise) continue;
      for (const s of liftedSets(entry.sets.filter(isWorkSet), entry.exId, w.start)) {
        const t = s.doneAt || w.start;
        if (t >= start && t < end) fn(s, exercise, t);
      }
    }
  }
}

/** Totals per body group between start and end. `group` limits to one group ("전체" = all). */
export function groupTotals(workouts, list, start, end, metric = "volume") {
  const totals = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  eachSet(workouts, list, start, end, (s, exercise) => {
    const g = partGroup(exercise.part);
    if (g) totals[g] += setAmount(s, metric);
  });
  return totals;
}

const inGroup = (exercise, group) => group === "전체" || partGroup(exercise.part) === group;

/** Running total for each day from `start` for `days` days (e.g. Mon..Sun). */
export function cumulativeByDay(workouts, list, start, days, metric = "volume", group = "전체") {
  const daily = new Array(days).fill(0);
  const end = new Date(start);
  end.setDate(end.getDate() + days);
  eachSet(workouts, list, start, end.getTime(), (s, exercise, t) => {
    if (!inGroup(exercise, group)) return;
    const d = new Date(t);
    const s0 = new Date(start);
    const index = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - s0) / 86400000);
    if (index >= 0 && index < days) daily[index] += setAmount(s, metric);
  });
  let sum = 0;
  return daily.map((v) => (sum += v));
}

/** Totals for the last `count` weeks or months (oldest first), ending with the current one. */
export function periodTotals(workouts, list, now, unit, count, metric = "volume", group = "전체") {
  const out = [];
  for (let offset = -(count - 1); offset <= 0; offset++) {
    const [start, end] = periodRange(now, unit, offset);
    let value = 0;
    eachSet(workouts, list, start, end, (s, exercise) => {
      if (inGroup(exercise, group)) value += setAmount(s, metric);
    });
    out.push({ start, end, value });
  }
  return out;
}

