/**
 * A finished sensor set: its reps kept as they are, the last one taken off or put back, and the
 * numbers worked out again with the counters' own formulas. No page, so node can test it.
 */
import { summarizeReps } from "./imu.js";
import { summarizeThigh } from "./thigh.js";

/** Freeze both counters' results (they keep running until the next set). */
export function freezeSet(proc, thigh) {
  proc.finish();
  thigh.finish();
  const set = {
    proc: { reps: [...proc.reps], summary: () => summarizeReps(set.proc.reps) },
    thigh: { reps: [...thigh.reps], attempts: [...thigh.attempts], summary: () => summarizeThigh(set.thigh.reps, set.thigh.attempts) },
    removed: [], // { key, rep } taken off the end ("마지막 반복 빼기"), newest last, for 되돌리기
  };
  return set;
}

const keyOf = (mode) => (mode === "thigh" ? "thigh" : "proc");
export const repsOf = (set, mode) => set[keyOf(mode)].reps;

/** The rack, a re-grip…: take the last rep off. */
export function dropLast(set, mode) {
  const key = keyOf(mode);
  const rep = set[key].reps.at(-1);
  if (!rep) return;
  set.removed.push({ key, rep });
  set[key].reps = set[key].reps.slice(0, -1);
  if (key === "thigh") set.thigh.attempts = set.thigh.attempts.filter((a) => a.at !== rep.at);
}

/** Put the last one taken off back where it was (also when the mode was changed since). */
export function undoDrop(set) {
  const last = set.removed.pop();
  if (!last) return;
  set[last.key].reps = [...set[last.key].reps, last.rep];
  if (last.key === "thigh") set.thigh.attempts = [...set.thigh.attempts, last.rep].sort((a, b) => a.at - b.at);
}
