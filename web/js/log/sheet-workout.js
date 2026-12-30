/**
 * Sheet buttons (data-sheet="…") about the running workout, a record, a routine, a set and the rest.
 */
import { josa } from "./calendar/text.js";
import { askConfirm } from "../ask.js";
import { $, active, closeSheet, cur, persist, render, restText, setTab, state, toast } from "./core.js";
import { showExercise } from "./exercise-info.js";
import { moveExercise, openPicker } from "./picker.js";
import { startRest, stopRest, testAlarm } from "./rest.js";
import { saveRoutine } from "./routines.js";
import { applySetRest, setMenuAction } from "./set-menu.js";
import { finishWorkout, renameWorkout, repeatWorkout } from "./workout-actions.js";

export const workoutSheetActions = {
  "finish-ok": () => {
    const make = $("make-routine")?.checked;
    closeSheet();
    finishWorkout(make);
  },
  "ex-up": () => moveExercise(-1),
  "ex-down": () => moveExercise(1),
  "ex-info": () => showExercise(cur().exercises[state.menuEi].exId),
  "ex-remove": async () => {
    const w = cur();
    const entry = w?.exercises[state.menuEi];
    if (!entry) return;
    if (entry.sets.some((x) => x.done) && !(await askConfirm("완료한 세트가 있어요. 그래도 뺄까요?"))) return;
    w.exercises.splice(state.menuEi, 1);
    persist(true);
    closeSheet();
    render();
  },
  "rename-workout": renameWorkout,
  "cancel-workout": async () => {
    const w = active();
    if (!w || !(await askConfirm("이 운동 기록을 지울까요? 되돌릴 수 없어요."))) return;
    state.data.workouts = state.data.workouts.filter((x) => x !== w);
    state.focus = null;
    stopRest();
    persist(true);
    closeSheet();
    render();
  },
  "w-repeat": () => repeatWorkout(state.menuWid),
  "w-edit": () => {
    closeSheet();
    state.editId = state.menuWid;
    state.editBefore = structuredClone(state.data.workouts.find((w) => w.id === state.editId) ?? null);
    render();
    window.scrollTo(0, 0);
  },
  "w-result": () => {
    closeSheet();
    Object.assign(state, { resultId: state.menuWid, resultFrom: "history" });
    render();
    window.scrollTo(0, 0);
  },
  "w-delete": async () => {
    if (!(await askConfirm("이 운동 기록을 지울까요? 되돌릴 수 없어요."))) return;
    state.data.workouts = state.data.workouts.filter((w) => w.id !== state.menuWid);
    persist(true);
    closeSheet();
    render();
  },
  "routine-pick": () => {
    state.routineDraft.name = $("routine-name").value;
    openPicker("routine");
  },
  "routine-save": saveRoutine,
  "routine-delete": async () => {
    const d = state.routineDraft;
    if (!(await askConfirm(`'${d.name}' 루틴을 지울까요? 운동 기록은 그대로예요.`))) return;
    state.data.routines = state.data.routines.filter((r) => r.id !== d.id);
    persist(true);
    closeSheet();
    render();
  },
  "sm-type": () => setMenuAction("sm-type"),
  "sm-grip": () => setMenuAction("sm-grip"),
  "sm-rir": () => setMenuAction("sm-rir"),
  "sm-rest": () => setMenuAction("sm-rest"),
  "sm-insert": () => setMenuAction("sm-insert"),
  "sm-delete": () => setMenuAction("sm-delete"),
  "alarm-test": () => testAlarm(),
  "set-rest-one": () => applySetRest("one"),
  "set-rest-after": () => applySetRest("after"),
  "set-rest-clear": () => applySetRest("clear"),
  "rest-apply": () => {
    const t = state.restChoice?.() ?? 0;
    closeSheet();
    if (t) startRest(t);
    else stopRest();
  },
  "rest-default": () => {
    const t = state.restChoice?.() ?? 0;
    state.data.settings.restSeconds = t;
    persist(true);
    closeSheet();
    if (t) startRest(t);
    else stopRest();
    toast(`기본 휴식 시간을 ${josa(restText(t), "으로")} 바꿨어요`);
  },
};
