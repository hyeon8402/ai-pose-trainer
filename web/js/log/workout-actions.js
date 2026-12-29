/**
 * What can be done to a workout: start, add an exercise, finish, repeat, rename.
 */
import { askConfirm } from "../ask.js";
import { newId, normalizeSet } from "./store.js";
import {
  $, active, clock, closeSheet, cur, dateText, openSheet, persist, render, setTab, state, toast,
  workoutTitle,
} from "./core.js";
import { askText, gymInit } from "./gyms.js";
import { stopRest } from "./rest.js";
import { ghAutoBackup } from "./github-ui.js";
import { refreshDock } from "./dock.js";
import { addExercise, openPicker } from "./picker.js";

/** Leave 기록 수정: drop unchecked sets and empty exercises. */
export async function finishEdit(silent = false) {
  const w = cur();
  const before = state.editBefore;
  state.editId = state.editBefore = null;
  if (!w) return;
  const putBack = () => {
    const at = state.data.workouts.indexOf(w);
    if (at >= 0 && before) state.data.workouts[at] = before;
  };
  const dropped = w.exercises.reduce((n, e) => n + e.sets.filter((x) => !x.done).length, 0);
  if (silent && before && !w.exercises.some((e) => e.sets.some((x) => x.done))) {
    // left by a tab with every set unticked: nobody asked to delete the record
    putBack();
    persist(true);
    return toast("체크된 세트가 없어서 고치기 전 기록으로 되돌렸어요", 4500);
  }
  const all = w.exercises;
  w.exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done) })).filter((e) => e.sets.length);
  if (!w.exercises.length) {
    if (await askConfirm("남은 세트가 없어요. 이 기록을 지울까요?")) state.data.workouts = state.data.workouts.filter((x) => x !== w);
    else {
      w.exercises = all; // not deleted: everything stands as it did
      Object.assign(state, { editId: w.id, editBefore: before });
      return render();
    }
  }
  persist(true);
  ghAutoBackup("기록 수정");
  if (!silent) {
    toast("기록을 고쳤어요");
    render();
  } else if (dropped && before) {
    toast(`체크 안 한 세트 ${dropped}개를 뺐어요 · 여기를 누르면 되돌려요`, 4500);
    state.undoFn = putBack;
  }
}

export function startRoutine(id) {
  const r = state.data.routines.find((x) => x.id === id);
  if (!r || active()) return;
  r.lastUsed = Date.now();
  state.data.workouts.push({ id: newId(), start: Date.now(), end: null, note: "", title: r.name, planned: true, ...gymInit(), exercises: [] });
  r.exIds.forEach((exId) => addExercise(exId, false));
  state.focus = null;
  persist(true);
  render();
  window.scrollTo(0, 0);
}

/** ⚡ 자유운동: an empty plan, then straight to the picker. Nothing is timed until 시작. */
export function startWorkout() {
  if (!active()) state.data.workouts.push({ id: newId(), start: Date.now(), end: null, note: "", planned: true, ...gymInit(), exercises: [] });
  state.focus = null;
  persist(true);
  render();
  window.scrollTo(0, 0);
  openPicker();
}

export function beginWorkout() {
  const w = active();
  if (!w) return;
  if (!w.exercises.length) return toast("운동을 먼저 추가해 주세요");
  delete w.planned;
  w.start = Date.now();
  state.focus = 0;
  persist(true);
  render();
  window.scrollTo(0, 0);
}

/** 운동 완료 pressed: ask, with the option to keep this workout as a routine. */
export async function askFinish() {
  const w = active();
  if (!w) return;
  if (!w.exercises.some((e) => e.sets.some((x) => x.done))) {
    if (!(await askConfirm("완료한 세트가 없어요. 이 운동을 지울까요?"))) return;
    state.data.workouts = state.data.workouts.filter((x) => x !== w);
    state.focus = null;
    stopRest();
    persist(true);
    return render();
  }
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="finish-hero">
      <span class="finish-ic">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>
      </span>
      <h2>운동 완료</h2>
      <p class="muted">기록이 저장되고 결과 화면으로 넘어가요.<br>✓를 누르지 않은 세트는 제외됩니다.</p>
    </div>
    <label class="finish-routine-card">
      <div class="grow">
        <b>이 운동으로 루틴 만들기</b>
        <small class="muted">오늘 구성한 종목 순서를 내 루틴에 저장</small>
      </div>
      <input type="checkbox" id="make-routine">
    </label>
    <div class="finish-actions">
      <button class="btn finish-cancel" type="button" data-sheet="close">취소</button>
      <button class="btn primary finish-ok" type="button" data-sheet="finish-ok">저장 및 완료</button>
    </div>`);
}

export function finishWorkout(makeRoutine = false) {
  const w = active();
  if (!w) return;
  w.exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done) })).filter((e) => e.sets.length);
  w.end = Date.now();
  if (makeRoutine) {
    state.data.routines = state.data.routines || [];
    state.data.routines.push({ id: newId(), name: w.title || `${dateText(w.start)} 루틴`, exIds: w.exercises.map((e) => e.exId), lastUsed: Date.now() });
    toast("루틴도 만들었어요");
  }
  stopRest();
  state.focus = null;
  Object.assign(state, { resultId: w.id, resultFrom: null });
  persist(true);
  render();
  window.scrollTo(0, 0);
  ghAutoBackup(`${workoutTitle(w).replace(/<[^>]+>/g, "")} 완료`);
}

/** Start a new (planned) workout from a past one, with its sets filled in. */
export function repeatWorkout(id) {
  const old = state.data.workouts.find((x) => x.id === id);
  if (!old) return;
  if (active()) return toast("진행 중인 운동이 있어요. 먼저 마치거나 취소해 주세요");
  state.data.workouts.push({
    id: newId(), start: Date.now(), end: null, note: "", planned: true, ...gymInit(),
    ...(old.title ? { title: old.title } : {}),
    exercises: old.exercises.map((e) => ({
      exId: e.exId,
      ...(e.rest ? { rest: e.rest } : {}),
      ...(e.strap ? { strap: true } : {}),
      sets: e.sets.filter((x) => x.done).map((x) => normalizeSet({ ...x, done: false, doneAt: undefined, cam: undefined })),
    })),
  });
  persist(true);
  closeSheet();
  setTab("workout");
}

/** Copy the inputs of one set row into the set. */
export function readRow(row, s) {
  row.querySelectorAll("[data-field]").forEach((input) => {
    const v = input.value;
    s[input.dataset.field] = v === "" ? null : Number(v);
  });
}

export async function renameWorkout() {
  const w = cur();
  if (!w) return;
  const res = await askText({ title: "운동 이름", desc: "비워 두면 '저녁 운동'처럼 시간대로 붙어요.", value: w.title ?? "", placeholder: "예: 하체 데이", max: 20, ok: "저장", allowEmpty: true });
  if (!res) return;
  const name = res.text;
  if (name) w.title = name.slice(0, 30);
  else delete w.title;
  persist(true);
  closeSheet();
  render();
}

export function onWorkoutInput(target) {
  const row = target.closest("[data-si]");
  const w = cur();
  if (!row || !w) return;
  const s = w.exercises[Number(row.dataset.ei)]?.sets[Number(row.dataset.si)];
  if (!s) return;
  readRow(row, s);
  persist();
  refreshDock();
}

let elapsedTimer = null;
export function tickElapsed() {
  clearInterval(elapsedTimer);
  const update = () => {
    const el = $("elapsed");
    const w = active();
    if (!el || !w) return clearInterval(elapsedTimer);
    el.textContent = clock((Date.now() - w.start) / 1000);
  };
  update();
  elapsedTimer = setInterval(update, 1000);
}
