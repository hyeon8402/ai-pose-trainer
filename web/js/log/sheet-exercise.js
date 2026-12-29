/**
 * Sheet buttons (data-sheet="…") of the exercise picker, the exercise form and the folders.
 */
import { askConfirm } from "../ask.js";
import { $, closeSheet, leaveSheet, render, sheetBody, state } from "./core.js";
import {
  backFromForm, deleteExercise, keepFormName, openExerciseForm, restoreDefault, saveExercise,
  setHidden,
} from "./exercise-form.js";
import {
  folderGear, newFolder, openManage, renameFolder, renderManageFilters,
  renderManageList,
} from "./manage.js";
import { deleteMedia, mediaUrl } from "./media.js";
import { addSelected, openPicker, renderPickList } from "./picker.js";
import { copyFolder } from "./share/sheet.js";
import { openSettings } from "./settings.js";
import { openRoutineEditor } from "./routines.js";

export const exerciseSheetActions = {
  close: () => (state.pickTarget === "routine" && $("pick-list") ? openRoutineEditor() : leaveSheet()),
  picker: openPicker,
  manage: () => {
    const settings = Boolean(sheetBody.querySelector(".set-list"));
    openManage(Boolean($("pick-list")));
    state.manageFromSettings = settings;
  },
  "pick-filters": () => {
    const open = sheetBody.classList.toggle("filters-open");
    sheetBody.querySelector(".filter-toggle")?.setAttribute("aria-expanded", String(open));
  },
  "manage-back": () => (state.manageFromPicker ? openPicker(state.pickTarget, state.pickSelected ?? []) : state.manageFromSettings ? openSettings("list") : closeSheet()),
  "rename-folder": renameFolder,
  new: () => openExerciseForm(null, "manage"),
  "new-from-picker": () => {
    const keep = [...state.pickSelected];
    openExerciseForm(null, "picker");
    state.form.keep = keep;
    state.form.target = state.pickTarget;
  },
  "form-back": () => {
    const f = state.form || {};
    if (f.panel) {
      keepFormName();
      f.panel = null;
      return openExerciseForm();
    }
    leaveSheet(() => backFromForm());
  },
  "motion-list": () => {
    keepFormName();
    state.form.panel = "motion-list";
    openExerciseForm();
  },
  "remove-picture": async () => {
    const f = state.form;
    keepFormName();
    f.pendingMedia = null;
    f.values.imgFrom = null;
    f.panel = null;
    if (f.id && mediaUrl(f.id)) {
      await deleteMedia(f.id).catch(() => {});
      render();
    }
    openExerciseForm();
  },
  "save-exercise": saveExercise,
  hide: () => setHidden(true),
  unhide: () => setHidden(false),
  restore: restoreDefault,
  "delete-exercise": deleteExercise,
  "add-selected": addSelected,
  "pick-undo": () => {
    state.pickSelected.pop(); // one step back: the last pick
    renderPickList();
  },
  "new-folder": newFolder,
  "folder-gear": folderGear,
  "folder-ai": () => copyFolder(state.managePart.slice(2)),
  "folder-only": () => {
    state.folderOnly = !state.folderOnly;
    renderManageFilters();
    renderManageList();
  },
  "pick-media": () => $("media-file").click(),
  "remove-media": async () => {
    const { id, from } = state.form || {};
    if (!id || !(await askConfirm("내가 넣은 사진을 지울까요?"))) return;
    await deleteMedia(id).catch(() => {});
    render();
    openExerciseForm(id, from);
  },
};
