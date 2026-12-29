/**
 * The bar at the bottom of the exercise screen: the rest, and one big button for what comes next
 * (✓ 2세트 완료 → 다음: 딥스 → 운동 완료). While a rest runs, #rest-bar lies over its first row.
 */
import { previousSets } from "./calc.js";
import { $, active, esc, exName, exOf, restOf, setFilled, setText, state } from "./core.js";
import { gymFor } from "./gyms.js";

/** The set to do next in an exercise, or -1. */
export const nextSet = (entry) => entry.sets.findIndex((s) => !s.done);

/** The exercise to go on with after `i`: the next one with sets left, from the top again after the last; -1 = none. */
export function nextExercise(w, i) {
  const n = w.exercises.length;
  for (let k = 1; k < n; k += 1) if (nextSet(w.exercises[(i + k) % n]) >= 0) return (i + k) % n;
  return -1;
}

/** What the big button does: { action, ei, label, small }. */
export function nextStep(w, i) {
  const entry = w.exercises[i];
  const si = nextSet(entry);
  if (si >= 0) {
    const s = entry.sets[si];
    const kind = exOf(entry.exId)?.kind ?? "weight";
    const last = previousSets(state.data.workouts, entry.exId, w.id, gymFor(w, entry.exId))[si];
    const filled = { ...s, kg: s.kg ?? last?.kg ?? null, reps: s.reps ?? last?.reps ?? null, sec: s.sec ?? last?.sec ?? null };
    const n = entry.sets.slice(0, si + 1).filter((x) => x.type !== "warmup").length;
    return { action: "do-set", label: `✓ ${s.type === "warmup" ? "웜업" : `${n}세트`} 완료`, small: setFilled(filled, kind) ? setText(filled, kind) : "" };
  }
  const j = nextExercise(w, i);
  if (j >= 0) return { action: "focus", ei: j, label: `다음: ${exName(w.exercises[j].exId)} →`, small: "" };
  return { action: "finish", label: "⚑ 운동 완료", small: "" };
}

const button = (w, i) => {
  const step = nextStep(w, i);
  return `<button type="button" class="btn dock-go" data-action="${step.action}" ${step.ei === undefined ? "" : `data-ei="${step.ei}"`}><span>${esc(step.label)}</span>${step.small ? `<small>${esc(step.small)}</small>` : ""}</button>`;
};

export function dock(w, i) {
  const sv = (d) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
  return `<div class="dock" id="dock" data-dock="${i}">
    <div class="dock-rest">
      <span class="dock-lbl">휴식</span>
      <div class="rest-stepper" role="group" aria-label="휴식 시간 조절">
        <button class="step-btn" type="button" data-action="rest-minus" aria-label="10초 줄이기">${sv('<path d="M5 12h14"/>')}</button>
        <b class="rest-val">${restOf(w.exercises[i])}<small>초</small></b>
        <button class="step-btn" type="button" data-action="rest-plus" aria-label="10초 늘리기">${sv('<path d="M5 12h14M12 5v14"/>')}</button>
      </div>
      <button class="dock-start" type="button" data-action="rest-go" aria-label="지금 휴식 시작">▶ 시작</button>
    </div>
    <div class="dock-next">${button(w, i)}</div>
  </div>`;
}

/** A number was typed in a set: the button shows it too. */
export function refreshDock() {
  const w = active();
  const el = $("dock");
  if (el && w?.exercises[state.focus]) el.querySelector(".dock-next").innerHTML = button(w, state.focus);
}

/** After a set is done: the next one must not be hidden under the bar. */
export function showNextSet() {
  const row = document.querySelector(".focus-sets .set-row.next");
  const bar = $("dock");
  if (!row || !bar) return;
  const over = row.getBoundingClientRect().bottom + 12 - bar.getBoundingClientRect().top;
  if (over > 0) window.scrollBy({ top: over, behavior: "smooth" });
}

// ---- which exercise is open, for coming back from the camera or the sensor page -------------
const KEY = "ai-pose-trainer.focus";
export function keepFocus() {
  try {
    const w = active();
    if (w && !w.planned && state.focus !== null) localStorage.setItem(KEY, JSON.stringify({ id: w.id, i: state.focus }));
    else localStorage.removeItem(KEY);
  } catch (_error) {
    /* only this page knows it */
  }
}
export function restoreFocus() {
  try {
    const { id, i } = JSON.parse(localStorage.getItem(KEY)) ?? {};
    const w = active();
    if (w && w.id === id && !w.planned && w.exercises[i]) state.focus = i;
  } catch (_error) {
    /* nothing kept */
  }
}
