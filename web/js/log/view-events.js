/**
 * Taps, typing and choices on the main screen, passed on to the screen they belong to.
 */
import { askConfirm } from "../ask.js";
import { openCompare, openPhoto } from "./photos.js";
import { bodyOn, setBody } from "./store.js";
import { cur, mmdd, openSheet, persist, render, setTab, state, toast, view, workoutTitle } from "./core.js";
import { ghAutoBackup } from "./github-ui.js";
import { keepBodyDraft, onBodySave } from "./history.js";
import { onFatigueTime } from "./fatigue.js";
import { onWorkoutInput, startRoutine } from "./workout-actions.js";
import { openRoutineEditor } from "./routines.js";
import { showExercise } from "./exercise-info.js";
import { onPhotoAdd } from "./photo-add.js";
import { openWeightPad } from "./weight-pad.js";
import { onWorkoutClick } from "./workout-click.js";

view.addEventListener("click", (event) => {
  const t = event.target;
  const go = t.closest("[data-goto]");
  if (go) return setTab(go.dataset.goto);
  const rs = t.closest("[data-routine-start]");
  if (rs) return startRoutine(rs.dataset.routineStart);
  const re = t.closest("[data-routine-edit]");
  if (re) return openRoutineEditor(re.dataset.routineEdit);
  const show = t.closest("[data-show]");
  if (show) return showExercise(show.dataset.show);
  const kg = t.closest('.set-row input[data-field="kg"]');
  if (kg) return openWeightPad(Number(kg.closest("[data-si]").dataset.ei), Number(kg.closest("[data-si]").dataset.si));
  const one = t.closest("[data-exstat]");
  if (one) {
    state.statsEx = one.dataset.exstat || null;
    render();
    return window.scrollTo(0, 0);
  }
  const action = t.closest("[data-action]");
  if (action) return onWorkoutClick(action);
  const bsave = t.closest("[data-body-save]");
  if (bsave) return onBodySave(bsave.dataset.bodySave);
  const po = t.closest("[data-photo-open]");
  if (po)
    return openPhoto(state.data, po.dataset.photoDay, po.dataset.photoOpen, {
      onChange: () => {
        persist(true);
        render();
        ghAutoBackup("눈바디 사진 정리");
      },
    });
  const pc = t.closest("[data-photo-compare]");
  if (pc) return openCompare(state.data, pc.dataset.photoCompare);
  const bdel = t.closest("[data-body-del]");
  if (bdel) {
    const day = bdel.dataset.bodyDel;
    const old = bodyOn(state.data, day).entry;
    setBody(state.data, day, {});
    state.bodyDraft = null;
    persist(true);
    render();
    toast(`${mmdd(day)} 몸 기록을 지웠어요 · 여기를 누르면 되돌려요`, 4500);
    state.undoFn = () => old && setBody(state.data, day, old);
    return;
  }
  const bm = t.closest("[data-bmetric]");
  if (bm) {
    state.bodyMetric = bm.dataset.bmetric;
    return render();
  }
  const month = t.closest("[data-month]");
  if (month) {
    const d = new Date(state.calMonth);
    state.calMonth = new Date(d.getFullYear(), d.getMonth() + Number(month.dataset.month), 1).getTime();
    return render();
  }
  const day = t.closest("[data-day]");
  if (day && state.tab === "history") {
    state.calDay = day.dataset.day && day.dataset.day !== state.calDay ? day.dataset.day : null;
    return render();
  }
  const wm = t.closest("[data-wmenu]");
  if (wm) {
    state.menuWid = wm.dataset.wmenu;
    const w = state.data.workouts.find((x) => x.id === state.menuWid);
    return openSheet(`
      <div class="sheet-grip"></div>
      <div class="sheet-head-card">
        <div class="grow">
          <span class="eyebrow">WORKOUT RECORD</span>
          <h2>${w ? workoutTitle(w) : "기록"}</h2>
        </div>
        <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="action-sheet-group">
        <button class="btn action-sheet-item" type="button" data-sheet="w-repeat">
          <span class="act-ic accent"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg></span>
          <span class="act-label">이 기록으로 운동 시작</span>
          <span class="act-chev">›</span>
        </button>
        <button class="btn action-sheet-item" type="button" data-sheet="w-edit">
          <span class="act-ic info"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg></span>
          <span class="act-label">기록 수정</span>
          <span class="act-chev">›</span>
        </button>
        <button class="btn action-sheet-item" type="button" data-sheet="w-result">
          <span class="act-ic good"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg></span>
          <span class="act-label">완료 결과 보기</span>
          <span class="act-chev">›</span>
        </button>
      </div>
      <button class="btn danger action-sheet-danger" type="button" data-sheet="w-delete">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        <span>기록 삭제</span>
      </button>`);
  }
  const del = t.closest("[data-delete]");
  if (del) {
    askConfirm("이 운동 기록을 지울까요? 되돌릴 수 없어요.").then((yes) => {
      if (!yes) return;
      state.data.workouts = state.data.workouts.filter((w) => w.id !== del.dataset.delete);
      persist(true);
      render();
    });
    return;
  }
  const stBtn = t.closest("[data-st]");
  if (stBtn) {
    const key = stBtn.dataset.st;
    const v = stBtn.dataset.v;
    state.st[key] = key === "unit" ? v : Number(v);
    return render();
  }
  const sgym = t.closest("[data-sgym]");
  if (sgym) {
    state.statsGym = sgym.dataset.sgym === "*" ? null : sgym.dataset.sgym;
    return render();
  }
  const metric = t.closest("[data-metric]");
  if (metric) {
    state.statsMetric = metric.dataset.metric;
    return render();
  }
  const muscle = t.closest("[data-muscle]");
  if (muscle) {
    state.pickedMuscle = muscle.dataset.muscle;
    render();
    view.querySelectorAll(`[data-muscle="${state.pickedMuscle}"]`).forEach((n) => n.classList.add("picked"));
  }
});
// a tap on a weight opens the − / ＋ sheet, not the keyboard; the other numbers are chosen whole, so typing replaces them
view.addEventListener("mousedown", (event) => {
  if (event.target.matches('.set-row input[data-field="kg"]')) event.preventDefault();
});
view.addEventListener("focusin", (event) => {
  if (event.target.matches(".set-row input, .unit-field input")) event.target.select();
});
view.addEventListener("input", (event) => {
  if (event.target.id === "body-kg" || event.target.id === "body-smm") keepBodyDraft();
  if (event.target.closest("[data-si]")) onWorkoutInput(event.target);
  if (event.target.dataset.note !== undefined) {
    const entry = cur()?.exercises[Number(event.target.dataset.note)];
    if (entry) {
      entry.note = event.target.value;
      persist();
    }
  }
  if (event.target.id === "w-note") {
    const w = state.data.workouts.find((x) => x.id === (state.resultId || state.editId));
    if (w) {
      w.note = event.target.value;
      persist();
    }
  }
  if (event.target.id === "fatigue-time") onFatigueTime(Number(event.target.value));
});
view.addEventListener("change", (event) => {
  if (event.target.matches("[data-photo-add]")) return onPhotoAdd(event.target);
  if (event.target.id === "st-group" || event.target.id === "st-metric") {
    state.st[event.target.id === "st-group" ? "group" : "metric"] = event.target.value;
    render();
  } else if (event.target.id === "stats-ex") {
    state.statsEx = event.target.value;
    render();
  } else if (event.target.closest("[data-si]")) {
    onWorkoutInput(event.target);
  }
});
