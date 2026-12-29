/**
 * Taps on a workout: every data-action button.
 */
import { josa } from "./calendar/text.js";
import { askConfirm } from "../ask.js";
import { personalRecords } from "./calc.js";
import { MUSCLES } from "./catalog.js";
import { normalizeSet } from "./store.js";
import {
  $, SET_TYPE_LIST, cur, esc, exName, exOf, openSheet, persist, render, restAfter, restOf, state,
  thumb, toast, workoutTitle, setFilled, setTab, view,
} from "./core.js";
import { chooseGym, gymScoped } from "./gyms.js";
import { startRest, stopRest } from "./rest.js";
import { openSetMenu, openSetRest } from "./set-menu.js";
import {
  askFinish, beginWorkout, finishEdit, readRow, renameWorkout, repeatWorkout, startWorkout,
} from "./workout-actions.js";
import { openRoutineEditor } from "./routines.js";
import { openPicker } from "./picker.js";
import { nextSet, showNextSet } from "./dock.js";
import { openManage } from "./manage.js";
import { showExercise } from "./exercise-info.js";

/** When a set ticked now was done: in an old record that is being edited, back then. */
const doneTime = (w) => (state.editId ? w.end ?? w.start : Date.now());

export function onWorkoutClick(target) {
  const action = target.dataset.action;
  const w = cur();
  const row = target.closest("[data-si]");
  const card = target.closest("[data-ei]");
  const found = Number((row || card)?.dataset.ei);
  const ei = Number.isNaN(found) && state.focus !== null && !state.editId ? state.focus : found;
  const entry = w && !Number.isNaN(ei) ? w.exercises[ei] : null;
  const si = row ? Number(row.dataset.si) : null;

  switch (action) {
    case "start":
      return startWorkout();
    case "new-routine":
      return openRoutineEditor(null);
    case "pick":
      return openPicker();
    case "finish":
      return askFinish();
    case "begin":
      return beginWorkout();
    case "focus":
      if (w?.planned) return showExercise(entry.exId);
      state.focus = ei;
      render();
      return window.scrollTo(0, 0);
    case "overview":
      state.focus = null;
      render();
      return window.scrollTo(0, 0);
    case "manage":
      return openManage(false);
    case "strap":
      if (entry.strap) delete entry.strap;
      else entry.strap = true;
      persist(true);
      render();
      return toast(entry.strap ? "스트랩 사용: 전완 피로도에서 빼요. 다음에도 켜져 있어요" : "스트랩 안 씀: 전완 피로도에 넣어요", 3000);
    case "memo": {
      const memo = $("focus-memo");
      memo.hidden = !memo.hidden;
      target.setAttribute("aria-expanded", String(!memo.hidden));
      return memo.hidden ? undefined : memo.focus();
    }
    case "do-set": {
      const i = nextSet(w.exercises[state.focus]);
      return onWorkoutClick(view.querySelector(`.focus-sets .set-row[data-si="${i}"] .check`));
    }
    case "repeat-last":
      return repeatWorkout(target.dataset.id);
    case "info":
      return entry && showExercise(entry.exId);
    case "next":
      if (ei < w.exercises.length - 1) state.focus = ei + 1;
      else {
        state.focus = null;
        toast("마지막 운동이었어요. 다 했으면 '운동 완료'를 눌러 주세요");
      }
      render();
      return window.scrollTo(0, 0);
    case "all-done": {
      const kind = exOf(entry.exId)?.kind ?? "weight";
      let skipped = 0;
      let changed = 0;
      const ticked = [];
      for (const x of entry.sets) {
        if (x.done) continue;
        if (!setFilled(x, kind)) {
          skipped += 1;
          continue;
        }
        x.done = true;
        x.doneAt = doneTime(w);
        changed += 1;
        ticked.push(x);
      }
      if (changed && !state.editId) startRest(restAfter(entry, ticked.at(-1)), ticked.at(-1));
      persist(true);
      render();
      if (changed) {
        toast(`${changed}세트를 완료했어요${skipped ? ` (빈 ${skipped}세트는 남김)` : ""} · 여기를 누르면 되돌려요`, 4500);
        state.undoFn = () => {
          if (state.rest?.set === ticked.at(-1)) stopRest();
          for (const x of ticked) {
            x.done = false;
            delete x.doneAt;
          }
        };
      } else if (skipped) toast(`${skipped}세트는 무게·횟수가 비어 있어서 남겨 뒀어요`);
      return;
    }
    case "rest-minus":
    case "rest-plus":
      entry.rest = Math.max(0, Math.min(600, restOf(entry) + (action === "rest-plus" ? 10 : -10)));
      persist();
      return render();
    case "set-rest":
    case "set-menu": {
      const s = entry?.sets[si];
      if (!s) return;
      const typed = target.closest(".sets")?.querySelector(`.set-row[data-si="${si}"]`);
      if (typed) readRow(typed, s); // keep what was typed in the row
      return action === "set-menu" ? openSetMenu(ei, si) : openSetRest(ei, si);
    }
    case "rest-go":
      return restOf(entry) ? startRest(restOf(entry)) : toast("휴식 시간을 먼저 정해 주세요");
    case "ex-menu": {
      state.menuEi = ei;
      const exObj = exOf(entry.exId);
      const mNames = exObj ? [...exObj.primary, ...exObj.secondary].slice(0, 3).map((m) => MUSCLES[m]?.name ?? m).join(", ") : "";
      return openSheet(`
        <div class="sheet-grip"></div>
        <div class="sheet-head-card">
          ${thumb(exObj)}
          <div class="grow">
            <span class="eyebrow">EXERCISE OPTIONS · ${ei + 1} / ${w.exercises.length}</span>
            <h2>${esc(exName(entry.exId))}</h2>
            ${mNames ? `<small class="muted">${esc(mNames)}</small>` : ""}
          </div>
          <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="action-sheet-group">
          <button class="btn action-sheet-item" type="button" data-sheet="ex-info">
            <span class="act-ic info"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg></span>
            <span class="act-label">운동 자세 · 타겟 근육 정보</span>
            <span class="act-chev">›</span>
          </button>
        </div>
        <button class="btn danger action-sheet-danger" type="button" data-sheet="ex-remove">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          <span>오늘 운동에서 빼기</span>
        </button>`);
    }
    case "workout-menu":
      return openSheet(`
        <div class="sheet-grip"></div>
        <div class="sheet-head-card">
          <div class="grow">
            <span class="eyebrow">SESSION MENU</span>
            <h2>${workoutTitle(w)}</h2>
          </div>
          <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="action-sheet-group">
          <button class="btn action-sheet-item" type="button" data-sheet="rename-workout">
            <span class="act-ic info"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg></span>
            <span class="act-label">운동 이름 바꾸기</span>
            <span class="act-chev">›</span>
          </button>
        </div>
        <button class="btn danger action-sheet-danger" type="button" data-sheet="cancel-workout">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          <span>운동 취소 (기록 지우기)</span>
        </button>`);
    case "rename-workout":
      return renameWorkout();
    case "gym":
      return chooseGym(cur());
    case "rate": {
      const rated = state.resultId ? state.data.workouts.find((x) => x.id === state.resultId) : w;
      if (!rated) return;
      rated.rating = rated.rating === Number(target.dataset.v) ? undefined : Number(target.dataset.v);
      persist(true);
      return render();
    }
    case "result-home":
      state.resultId = null;
      return setTab(state.resultFrom === "history" ? "history" : "workout");
    case "edit-done":
      return finishEdit();
    case "remove-exercise":
      if (entry) askConfirm(`${josa(exName(entry.exId), "을를")} ${state.editId ? "이 기록" : "오늘 운동"}에서 뺄까요?`).then((yes) => {
        if (!yes) return;
        w.exercises.splice(ei, 1);
        persist(true);
        render();
      });
      return;
    case "add-set": {
      const last = entry.sets[entry.sets.length - 1];
      entry.sets.push(normalizeSet(last ? { ...last, done: false, doneAt: undefined, cam: undefined, type: last.type === "warmup" ? "normal" : last.type } : {}));
      persist(true);
      return render();
    }
    case "cycle-type": {
      const s = entry.sets[si];
      readRow(row, s); // keep what was typed in the row
      state.typeTarget = { ei, si, editId: state.editId };
      return openSheet(`
        <h2 class="type-title">세트 타입 <small class="muted">${si + 1}번째 세트</small></h2>
        <div class="type-list">${SET_TYPE_LIST.map(([t, name, desc, lab]) => `
          <button type="button" class="type-opt ${s.type === t ? "on" : ""}" data-settype="${t}">
            <i class="radio"></i><span class="type-badge ${t}">${lab ?? si + 1}</span>
            <span class="type-txt"><b>${name}</b><small>${desc}</small></span></button>`).join("")}</div>`);
    }
    case "toggle-done": {
      const s = entry.sets[si];
      readRow(row, s);
      const kind = exOf(entry.exId)?.kind ?? "weight";
      if (!s.done) {
        // fill an empty field from the placeholder (last time's value), like most log apps
        row.querySelectorAll("input").forEach((input) => {
          if (input.value === "" && input.placeholder && !Number.isNaN(Number(input.placeholder))) {
            s[input.dataset.field] = Number(input.placeholder);
          }
        });
        if (!setFilled(s, kind)) {
          toast(kind === "time" ? "시간(초)을 입력해 주세요" : kind === "weight" ? "무게와 횟수를 입력해 주세요" : kind === "assist" ? "보조 무게와 횟수를 입력해 주세요" : "횟수를 입력해 주세요");
          return;
        }
        s.done = true;
        s.doneAt = doneTime(w);
        if (s.type !== "warmup" && !state.editId) startRest(restAfter(entry, s), s);
        if (navigator.vibrate) navigator.vibrate(20);
      } else {
        s.done = false;
        delete s.doneAt;
        if (state.rest?.set === s) stopRest(); // the rest it had started
      }
      persist(true);
      render();
      if (s.done) showNextSet();
      if (s.done && personalRecords(state.data.workouts, w, gymScoped).has(`${ei}-${si}`)) toast(`🏆 개인 기록 달성!${kind === "assist" ? "" : " (추정 1RM)"}`);
      return;
    }
    default:
  }
}
