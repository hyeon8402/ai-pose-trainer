/**
 * Taps, typing and files in the bottom sheet, passed on to the screen they belong to.
 */
import {
  $, active, closeSheet, cur, folders, leaveSheet, persist, render, sheet, sheetBody, state, toast,
} from "./core.js";
import { keepFormName, motionRows, onFormOption, onMediaChosen, openExerciseForm } from "./exercise-form.js";
import { setGym } from "./gyms.js";
import { renderManageFilters, renderManageList, toggleFolderExercise } from "./manage.js";
import { addExercise, renderPickFilters, renderPickList, togglePick } from "./picker.js";
import { refreshAlarm, testAlarm } from "./rest.js";
import { ghRestore, importBackup } from "./restore.js";
import { openRoutineEditor } from "./routines.js";
import { menuSet } from "./set-menu.js";
import { openSettings } from "./settings.js";
import { workoutSheetActions } from "./sheet-workout.js";
import { exerciseSheetActions } from "./sheet-exercise.js";
import { settingsSheetActions } from "./sheet-settings.js";
import { weightPadActions } from "./weight-pad.js";
import { shareSheetActions } from "./share/sheet.js";

sheet.addEventListener("click", (event) => {
  if (event.target === sheet) leaveSheet(); // tap outside
});
sheet.addEventListener("cancel", (event) => {
  if (event.target !== sheet) return;
  event.preventDefault(); // the phone's back button, Esc
  leaveSheet();
});
// closing the picker of a fresh 자유운동 with nothing picked: drop the empty plan
sheet.addEventListener("close", () => {
  const w = active();
  if (w && w.planned && !w.exercises.length && state.pickTarget !== "routine") {
    state.data.workouts = state.data.workouts.filter((x) => x !== w);
    persist(true);
    render();
  }
});

// data-sheet="…" buttons by name
const ACTIONS = { ...workoutSheetActions, ...exerciseSheetActions, ...settingsSheetActions, ...shareSheetActions, ...weightPadActions };
sheetBody.addEventListener("click", (event) => {
  const gh = event.target.closest("[data-ghsha]");
  if (gh) return ghRestore(gh.dataset.ghsha);
  const st = event.target.closest("[data-settype]");
  if (st && state.typeTarget) {
    const { ei, si } = state.typeTarget;
    const set = cur()?.exercises[ei]?.sets[si];
    state.typeTarget = null;
    if (set) {
      set.type = st.dataset.settype;
      persist(true);
    }
    closeSheet();
    return render();
  }
  const gp = event.target.closest("[data-grip]");
  const rp = event.target.closest("[data-rir]");
  if ((gp || rp) && state.setMenu) {
    const set = menuSet();
    if (set) {
      if (gp) {
        if (gp.dataset.grip === "normal") delete set.grip;
        else set.grip = gp.dataset.grip;
      } else {
        set.rir = rp.dataset.rir === "" ? null : Number(rp.dataset.rir);
      }
      persist(true);
    }
    state.setMenu = null;
    closeSheet();
    return render();
  }
  const mv = event.target.closest("[data-rmove]");
  if (mv) {
    const [i, dir] = mv.dataset.rmove.split(":").map(Number);
    const list = state.routineDraft.exIds;
    [list[i], list[i + dir]] = [list[i + dir], list[i]];
    state.routineDraft.name = $("routine-name").value;
    return openRoutineEditor();
  }
  const rm = event.target.closest("[data-rremove]");
  if (rm) {
    state.routineDraft.exIds.splice(Number(rm.dataset.rremove), 1);
    state.routineDraft.name = $("routine-name").value;
    return openRoutineEditor();
  }
  const fav = event.target.closest("[data-fav]");
  if (fav) {
    const id = fav.dataset.fav;
    const set = new Set(state.data.favorites || []);
    set.has(id) ? set.delete(id) : set.add(id);
    state.data.favorites = [...set];
    persist();
    return renderPickList();
  }
  // a filter tapped while a name is typed in: back to the filters
  if (event.target.closest(".filter-row button")) for (const id of ["pick-search", "manage-search"]) if ($(id)) $(id).value = "";
  const mg = event.target.closest("[data-muscle-group]");
  if (mg) {
    state.pickMuscle = mg.dataset.muscleGroup;
    if ($("manage-list")) return renderManageFilters(), renderManageList();
    renderPickFilters();
    return renderPickList();
  }
  const eq = event.target.closest("[data-eq]");
  if (eq) {
    state.pickEq = eq.dataset.eq;
    if ($("manage-list")) return renderManageFilters(), renderManageList();
    renderPickFilters();
    return renderPickList();
  }
  if (event.target.id === "pick-top") return $("pick-scroll").scrollTo({ top: 0, behavior: "smooth" });
  const unpick = event.target.closest("[data-unpick]");
  if (unpick) {
    state.pickSelected.splice(Number(unpick.dataset.unpick), 1);
    return renderPickList();
  }
  const pickRow = event.target.closest("[data-pick]");
  if (pickRow && !event.target.closest("[data-edit]")) return togglePick(pickRow.dataset.pick);
  const part = event.target.closest("[data-part]");
  if (part) {
    state.pickPart = part.dataset.part;
    state.data.settings.lastPick = state.pickPart;
    const gymPicked = state.pickPart.startsWith("f:") && state.pickTarget !== "routine" && cur() && !cur().end;
    if (gymPicked && cur().gymId !== state.pickPart.slice(2)) {
      setGym(cur(), state.pickPart.slice(2));
      toast(`오늘 운동 장소: ${folders().find((f) => f.id === cur().gymId)?.name ?? ""}`);
    }
    persist();
    renderPickFilters();
    return renderPickList();
  }
  const add = event.target.closest("[data-add]");
  if (add) return addExercise(add.dataset.add);
  const fx = event.target.closest("[data-fx]");
  if (fx && !event.target.closest(".more")) return toggleFolderExercise(fx.dataset.fx);
  const edit = event.target.closest("[data-edit]");
  if (edit) {
    const fromPicker = Boolean($("pick-list"));
    const keep = [...(state.pickSelected ?? [])];
    openExerciseForm(edit.dataset.edit, fromPicker ? "picker" : "manage");
    state.form.keep = keep;
    state.form.target = state.pickTarget;
    return;
  }
  const panelBtn = event.target.closest("[data-panel]");
  if (panelBtn && state.form) {
    keepFormName();
    state.form.panel = panelBtn.dataset.panel;
    return openExerciseForm();
  }
  if (event.target.closest("[data-panel-close]") && state.form) {
    keepFormName();
    state.form.panel = null;
    return openExerciseForm();
  }
  const opt = event.target.closest("[data-opt]");
  if (opt && state.form) {
    keepFormName();
    return onFormOption(opt.dataset.opt, opt.dataset.v);
  }
  const motion = event.target.closest("[data-motion]");
  if (motion && state.form) {
    keepFormName();
    state.form.values.imgFrom = motion.dataset.motion;
    state.form.pendingMedia = null;
    state.form.panel = null;
    return openExerciseForm();
  }
  const mpart = event.target.closest("[data-mpart]");
  if (mpart) {
    state.managePart = mpart.dataset.mpart;
    state.folderOnly = false;
    renderManageFilters();
    $("manage-scroll").scrollTop = 0;
    return renderManageList();
  }
  const s = event.target.closest("[data-sheet]");
  if (!s) return;
  if (s.dataset.sheet === "coach-set") {
    state.data.settings[s.dataset.k] = s.dataset.k === "coachWeeks" ? Number(s.dataset.v) : s.dataset.v;
    persist(true);
    openSettings("coach");
    return;
  }
  ACTIONS[s.dataset.sheet]?.();
});
sheetBody.addEventListener("input", (event) => {
  if (event.target.id === "pick-search") renderPickList();
  if (event.target.id === "manage-search") renderManageList();
  if (event.target.id === "motion-search") {
    state.form.motionQuery = event.target.value;
    $("motion-rows").innerHTML = motionRows();
  }
  if (event.target.id === "set-height") {
    const v = Number(event.target.value);
    state.data.settings.heightCm = v >= 120 && v <= 230 ? v : undefined;
    persist(true);
  }
  if (event.target.id === "set-body") {
    state.data.settings.bodyStyle = event.target.value;
    persist(true);
    render();
  }
  if (event.target.id === "set-bg-alarm") {
    state.data.settings.bgAlarm = event.target.checked;
    persist(true);
  }
  if (event.target.id === "set-alarm") {
    const v = event.target.value;
    const loud = ["low", "mid", "high"].includes(v);
    state.data.settings.sound = loud;
    state.data.settings.alarmOff = v === "off";
    if (loud) state.data.settings.alarmVolume = v;
    persist(true);
    refreshAlarm();
    testAlarm();
  }
});
sheetBody.addEventListener("change", (event) => {
  if (event.target.id === "import-file") importBackup(event.target.files[0]);
  if (event.target.id === "media-file") onMediaChosen(event.target.files[0]);
});
