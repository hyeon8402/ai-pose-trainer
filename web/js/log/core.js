/**
 * What every screen of the workout log shares: the state, saving, the toast, the bottom sheet and
 * small text helpers. Imports no other screen. `render` and `setTab` belong to app.js, which hands
 * them over with setScreen(), so a screen can ask for a redraw without importing app.js.
 */
import { askConfirm } from "../ask.js";
import { bodyKgAt, setAssistRule } from "./calc.js";
import { exerciseList, findExercise, helpersOf } from "./catalog.js";
import { mediaUrl } from "./media.js";
import { STORAGE_KEY, dayPart, load, save } from "./store.js";

export const $ = (id) => document.getElementById(id);
export const view = $("view");
export const sheet = $("sheet");
export const sheetBody = $("sheet-body");
// set types: [type, name, what it is, label on the set number (none = the number)]
export const SET_TYPE_LIST = [
  ["normal", "일반", "일반 세트", null],
  ["warmup", "웜업", "근육을 준비하기 위한 워밍업 (기록·볼륨에 안 들어가요)", "W"],
  ["compound", "컴파운드", "같은 근육 운동 두 가지를 연속으로", "C"],
  ["super", "슈퍼", "두 가지 운동을 휴식 없이", "S"],
  ["tri", "트라이", "세 가지 운동을 휴식 없이", "T"],
  ["drop", "드랍", "휴식 없이 무게를 내려서 이어 하기", "D"],
  ["amrap", "암랩", "가능한 한 많은 횟수", "A"],
  ["failure", "실패", "끝까지 못 한 세트", "F"],
  ["assisted", "보조", "보조를 받아 세트를 완료", "B"],
];
export const TYPE_LABEL = Object.fromEntries(SET_TYPE_LIST.filter((t) => t[3]).map((t) => [t[0], t[3]]));
export const TYPE_NAME = Object.fromEntries(SET_TYPE_LIST.map((t) => [t[0], t[1]]));

export const state = {
  data: load(),
  tab: "workout",
  calMonth: startOfMonth(Date.now()),
  calDay: null,
  statsEx: null,
  statsMetric: "best1RM",
  bodyMetric: "kg", // stats tab body chart: kg | smm | ratio
  pickPart: null, // first row: "전체" | "fav" | "freq" | "recent" | "mine" | "f:<folder id>" (remembered)
  pickMuscle: "전체",
  pickEq: "전체",
  pickSelected: [], // exercises ticked in the picker, in tap order
  pickTarget: "workout", // where picked exercises go: "workout" or "routine"
  routineDraft: null, // { id|null, name, exIds } while editing a routine
  managePart: "전체",
  pickedMuscle: null,
  st: { unit: "week", metric: "volume", group: "전체", periods: 6, radar: 7, fatigueAt: 0 },
  rest: null, // { end, total }
  focus: null, // index of the exercise shown full-screen while working out (null = overview)
  editId: null, // finished workout being edited (기록 수정)
  editBefore: null, // that workout as it was before the editing
  resultId: null, // finished workout whose result page is shown
  resultFrom: null, // "history" when it was opened from there
  bodyDraft: null, // { day, kg, smm } typed in the history tab and not saved yet
  persisted: false,
};

// ---- helpers ------------------------------------------------------------------
export const esc = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const fmt = (n, digits = 1) => (n === null || n === undefined ? "-" : String(Math.round(n * 10 ** digits) / 10 ** digits));
/** A weight as it is kept: two places, for 61.25 (it goes into the input and is read back). */
export const kgText = (n) => (n === null || n === undefined ? "" : fmt(n, 2));
/** All exercises with the user's edits (see catalog.exerciseList). */
export const exList = () => exerciseList(state.data);
export const exName = (id) => findExercise(id, exList())?.name ?? "삭제된 운동";
export const exOf = (id) => findExercise(id, exList());
setAssistRule((id, ms) => (exOf(id)?.kind === "assist" ? bodyKgAt(state.data.body, ms) : undefined));
/** Has a set what it takes to be ticked? (help of 0 kg is a real number: none was needed) */
export const setFilled = (s, kind) =>
  kind === "time" ? s.sec > 0 : s.reps > 0 && (kind !== "weight" || s.kg > 0) && (kind !== "assist" || (s.kg !== null && s.kg >= 0));
export const active = () => state.data.workouts.find((w) => w.end === null) || null;
/** The workout the set rows belong to: the one being edited, else today's. */
export const cur = () => (state.editId ? state.data.workouts.find((w) => w.id === state.editId) : active()) || null;
export const restOf = (entry) => entry?.rest ?? state.data.settings.restSeconds;
/** Rest after one set: the set's own time if it has one, else the exercise's. */
export const restAfter = (entry, set) => (typeof set?.rest === "number" ? set.rest : restOf(entry));
const PART_ICON = { 가슴: "🫁", 어깨: "🤷", 팔: "💪", 하체: "🦵", 복근: "🧱", 유산소: "🏃" };

/** Picture of an exercise: the user's own photo/GIF, else the two built-in photos taking turns. */
export function thumb(e, cls = "thumb") {
  if (!e) return `<span class="${cls} none">?</span>`;
  const own = e.id ? mediaUrl(e.id) : null;
  if (own) return `<span class="${cls}"><img src="${own}" alt="" loading="lazy"></span>`;
  // "비슷한 운동 모션": another exercise's photos
  const img = e.imgFrom ? findExercise(e.imgFrom, exerciseList(state.data))?.img : e.img;
  if (img) {
    return `<span class="${cls} anim"><img src="${img}-0.jpg" alt="" loading="lazy"><img src="${img}-1.jpg" alt="" loading="lazy"></span>`;
  }
  return `<span class="${cls} none">${PART_ICON[e.part] ?? "🏋️"}</span>`;
}
export const folders = () => state.data.folders;
export const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export function dateText(ms, withYear = false) {
  const d = new Date(ms);
  return `${withYear ? `${d.getFullYear()}년 ` : ""}${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`;
}
export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
function startOfMonth(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}
export function setText(set, kind) {
  if (kind === "time") return set.sec ? `${set.sec}초` : "-";
  if (kind === "reps") return `${set.kg ? `+${kgText(set.kg)}kg ` : ""}${set.reps ?? "-"}회`;
  if (kind === "assist") return `보조 ${kgText(set.assist ?? set.kg) || "-"}kg × ${set.reps ?? "-"}`;
  return `${set.kg !== null ? kgText(set.kg) : "-"}kg × ${set.reps ?? "-"}`;
}

// The camera and sensor pages save into the same place. `seen` is what was stored when this page
// last looked, `mine` is this page's data at that moment: with both it is known who changed what.
const stored = () => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch (_error) {
    return null;
  }
};
let seen = stored();
let mine = JSON.stringify(state.data);

/** Take over what another page saved (true if there was something). Unsaved changes here go. */
export function reloadIfChanged() {
  const now = stored();
  if (now === seen) return false;
  clearTimeout(saveTimer);
  state.data = load();
  seen = now;
  mine = JSON.stringify(state.data);
  Object.assign(state, { undoSet: null, undoFn: null, setMenu: null, typeTarget: null });
  const has = (id) => state.data.workouts.some((w) => w.id === id);
  if (!has(state.editId)) state.editId = null;
  if (!has(state.resultId)) state.resultId = null;
  if (state.focus !== null && !active()?.exercises[state.focus]) state.focus = null;
  closeSheet();
  return true;
}

let saveTimer = null;
let saveFailedAt = -Infinity;
/** Save now or in a moment. @returns false when saving now failed (the toast has said so) */
export function persist(now = false) {
  clearTimeout(saveTimer);
  const run = () => {
    const text = JSON.stringify(state.data);
    // nothing changed here: never write an old copy over what another page saved
    if (text === mine && stored() !== null) return true;
    if (!save(state.data)) {
      toast("저장하지 못했어요. 폰 저장 공간을 확인해 주세요. 방금 바꾼 내용은 앱을 닫으면 사라져요", 6000);
      saveFailedAt = performance.now();
      return false;
    }
    mine = text;
    seen = stored();
    return true;
  };
  if (now) return run();
  saveTimer = setTimeout(run, 300);
  return true;
}

let toastTimer = null;
export function toast(message, ms = 2500) {
  // "저장했어요" right after a failed save would hide the bad news
  if (performance.now() - saveFailedAt < 1000) return;
  const el = $("toast");
  state.undoSet = null; // only the toast right after a deletion can undo it
  state.undoFn = null;
  el.textContent = message;
  el.hidden = false;
  try {
    // a popover, shown again each time: that puts it over an open sheet
    el.popover = "manual";
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
  } catch (_error) {
    /* old browser: under the sheet, as before */
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

let screen = null; // { draw, showTab }, see app.js
export const setScreen = (s) => {
  screen = s;
};
export const render = () => screen.draw();
export const setTab = (tab) => screen.showTab(tab);

/** Title like "12월 15일, 저녁 운동" (or the routine's name). */
export const workoutTitle = (w) => {
  const d = new Date(w.start);
  return `${d.getMonth() + 1}월 ${d.getDate()}일, ${w.title ? esc(w.title) : `${dayPart(w.start)} 운동`}`;
};

/** Muscles this workout trains: primary red, helpers yellow (drawn on the body map). */
export function targetMap(w) {
  const map = {};
  for (const entry of w.exercises) {
    const e = exOf(entry.exId);
    if (!e) continue;
    helpersOf(e, entry).forEach((m) => (map[m] = { percent: Math.max(map[m]?.percent ?? 0, 45) }));
    e.primary.forEach((m) => (map[m] = { percent: 95 }));
  }
  return map;
}

let guard = null;
/** For the sheet that is open now: `fn` says whether closing it would lose something written. */
export const guardSheet = (fn) => {
  guard = fn;
};
/** Closed by the person (✕, ‹, beside it, back): ask first when something written would be lost. */
export async function leaveSheet(go = closeSheet) {
  if (sheet.open && guard?.()) {
    const leave = await askConfirm("쓰던 내용이 있어요", { desc: "저장하지 않고 닫으면 사라져요.", ok: "그냥 닫기", cancel: "계속 쓰기", stay: true });
    if (!leave) return;
  }
  go();
}

export function openSheet(html, size = "") {
  guard = null;
  if (!html.includes("filter-row")) sheetBody.classList.remove("filters-open");
  sheetBody.innerHTML = html;
  sheet.classList.toggle("tall", size === "tall");
  if (!sheet.open) sheet.showModal();
}
export function closeSheet() {
  if (sheet.open) sheet.close();
}

const SVG = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  dumbbell: SVG('<path d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12"/>'),
  weight: SVG('<path d="M7 9h10l2 11H5z"/><circle cx="12" cy="6" r="2.5"/>'),
  target: SVG('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/>'),
  arm: SVG('<path d="M4 18c2-1 3-3 3-6s2-6 6-6c2 0 3 1 3 2.5S15 11 13 11c3 0 7 1.5 7 4.5S17 20 13 20H6"/>'),
  folder: SVG('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'),
  pen: SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  photo: SVG('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 9"/>'),
  eye: SVG('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: SVG('<path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
};

export const FOLDER_COLORS = ["#22c55e", "#3b82f6", "#a855f7", "#f59e0b", "#ef4444"];
export const FOLDER_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.2l2 2.2h6.8A2.5 2.5 0 0 1 21 8.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>`;
export const folderColor = (f) => f?.color || FOLDER_COLORS[0];
export const folderIcon = (f) => `<span class="f-ic" style="color:${esc(folderColor(f))}">${FOLDER_SVG}</span>`;

export const mmdd = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

export const restText = (seconds) => (seconds ? `${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, "0")}초` : "끔");

export const IN_APP = () => document.documentElement.classList.contains("in-app");
export const chev = '<span class="set-chev" aria-hidden="true">›</span>';
