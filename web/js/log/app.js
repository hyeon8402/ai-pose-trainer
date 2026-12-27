/**
 * Workout log app (index.html): today's workout, history calendar, statistics with
 * estimated 1RM, and the muscle fatigue map. Everything is stored on the phone.
 * (Written for the Korean fork; not part of the original project.)
 */
import { askConfirm } from "../ask.js";
import { bodyMapSvg, fatigueColor } from "./body.js";
import {
  FATIGUE,
  GROUPS,
  METRICS,
  cumulativeByDay,
  dayKey,
  groupTotals,
  periodRange,
  periodTotals,
  estimate1RM,
  exerciseHistory,
  isWorkSet,
  muscleFatigue,
  personalRecords,
  previousSets,
  setVolume,
  workoutSummary,
  GYM_SCOPED_EQ,
} from "./calc.js";
import { coachReport, weightRanges, weightRange, COACH_GOALS, COACH_WEEKS } from "./coach.js";
import { EQUIPMENT, GEAR_GROUPS, GEAR_NEEDS, MUSCLES, MUSCLE_GROUPS, builtInExercise, exercisesForGear, exerciseList, findExercise, inMuscleGroup, partFor } from "./catalog.js";
import { deleteMedia, exportMedia, getMedia, importMedia, loadAll, mediaIds, mediaUrl, putMedia } from "./media.js";
import { initCalendar, placeCalendar, renderCalendar } from "./calendar.js";
import { addPhotos, openCompare, openPhoto, photoCard } from "./photos.js";
import { allPhotos, askToKeep, backupMedia, backupText, bodyOn, dayPart, dayPhotos, load, newId, normalizeSet, restoreBackup, save, setBody } from "./store.js";
import { DATA_PATH, DEFAULT_REPO, MEDIA_PATH, checkRepo, fetchFile, fetchPhoto, forgetGh, ghConfig, ghReady, listBackups, pushBackup, saveGhConfig } from "./ghbackup.js";

const $ = (id) => document.getElementById(id);
const view = $("view");
const sheet = $("sheet");
const sheetBody = $("sheet-body");

const TITLES = { workout: "홈", history: "기록", calendar: "달력", stats: "통계", exercise: "종목별 기록" };
// set types: [type, name, what it is, label on the set number (none = the number)]
const SET_TYPE_LIST = [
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
const TYPE_LABEL = Object.fromEntries(SET_TYPE_LIST.filter((t) => t[3]).map((t) => [t[0], t[3]]));
const TYPE_NAME = Object.fromEntries(SET_TYPE_LIST.map((t) => [t[0], t[1]]));

const state = {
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
  resultId: null, // finished workout whose result page is shown
  persisted: false,
};

// ---- helpers ------------------------------------------------------------------
const esc = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n, digits = 1) => (n === null || n === undefined ? "-" : String(Math.round(n * 10 ** digits) / 10 ** digits));
const kgText = (n) => (n === null || n === undefined ? "" : fmt(n));
/** All exercises with the user's edits (see catalog.exerciseList). */
const exList = () => exerciseList(state.data);
const exName = (id) => findExercise(id, exList())?.name ?? "삭제된 운동";
const exOf = (id) => findExercise(id, exList());
const active = () => state.data.workouts.find((w) => w.end === null) || null;
/** The workout the set rows belong to: the one being edited, else today's. */
const cur = () => (state.editId ? state.data.workouts.find((w) => w.id === state.editId) : active()) || null;
const restOf = (entry) => entry?.rest ?? state.data.settings.restSeconds;
/** Rest after one set: the set's own time if it has one, else the exercise's. */
const restAfter = (entry, set) => (typeof set?.rest === "number" ? set.rest : restOf(entry));
const PART_ICON = { 가슴: "🫁", 등: "🔙", 어깨: "🤷", 팔: "💪", 하체: "🦵", 복근: "🧱", 유산소: "🏃" };

/** Picture of an exercise: the user's own photo/GIF, else the two built-in photos taking turns. */
function thumb(e, cls = "thumb") {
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
const folders = () => state.data.folders;
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
function dateText(ms, withYear = false) {
  const d = new Date(ms);
  return `${withYear ? `${d.getFullYear()}년 ` : ""}${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`;
}
function clock(seconds) {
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
function setText(set, kind) {
  if (kind === "time") return set.sec ? `${set.sec}초` : "-";
  if (kind === "reps") return `${set.kg ? `+${fmt(set.kg)}kg ` : ""}${set.reps ?? "-"}회`;
  return `${set.kg !== null ? fmt(set.kg) : "-"}kg × ${set.reps ?? "-"}`;
}

let saveTimer = null;
function persist(now = false) {
  clearTimeout(saveTimer);
  const run = () => {
    if (!save(state.data)) toast("저장하지 못했어요. 저장 공간을 확인해 주세요");
  };
  if (now) run();
  else saveTimer = setTimeout(run, 300);
}

let toastTimer = null;
function toast(message, ms = 2500) {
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

// ---- tabs ---------------------------------------------------------------------
function setTab(tab) {
  if (state.editId) finishEdit(true);
  state.resultId = null;
  state.tab = tab;
  for (const b of $("tabs").children) {
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("title").textContent = TITLES[tab];
  render();
  window.scrollTo(0, 0);
}

function render() {
  const renderers = { workout: renderWorkout, history: renderHistory, calendar: () => renderCalendar(state.data), stats: renderStats, exercise: renderExerciseStats };
  view.innerHTML = renderers[state.tab]();
  if (state.tab === "workout") tickElapsed();
  if (state.tab === "calendar") placeCalendar();
}

// ---- workout tab ----------------------------------------------------------------
/** Title like "12월 15일, 저녁 운동" (or the routine's name). */
const workoutTitle = (w) => {
  const d = new Date(w.start);
  return `${d.getMonth() + 1}월 ${d.getDate()}일, ${w.title ? esc(w.title) : `${dayPart(w.start)} 운동`}`;
};

/** Muscles this workout trains: primary red, helpers yellow (drawn on the body map). */
function targetMap(w) {
  const map = {};
  for (const entry of w.exercises) {
    const e = exOf(entry.exId);
    if (!e) continue;
    e.secondary.forEach((m) => (map[m] = { percent: Math.max(map[m]?.percent ?? 0, 45) }));
    e.primary.forEach((m) => (map[m] = { percent: 95 }));
  }
  return map;
}

function renderWorkout() {
  if (state.resultId) return renderResult();
  const w = active();
  if (!w) return renderHome();
  if (!w.planned && state.focus !== null && w.exercises[state.focus]) return renderFocus(w, state.focus);
  state.focus = null;
  return renderOverview(w);
}

/** " 2/3" when the same exercise is in today's list more than once (which one this is). */
function dupTag(w, ei) {
  const id = w.exercises[ei].exId;
  const all = w.exercises.flatMap((x, i) => (x.exId === id ? [i] : []));
  return all.length > 1 ? `<span class="dup-tag">${all.indexOf(ei) + 1}/${all.length}</span>` : "";
}

/** Today's list: picked exercises before starting, progress while working out. */
function renderOverview(w) {
  const rows = w.exercises
    .map((entry, ei) => {
      const e = exOf(entry.exId);
      const done = entry.sets.filter((x) => x.done).length;
      const muscles = e ? [...e.primary, ...e.secondary].slice(0, 3).map((m) => MUSCLES[m]?.name ?? m).join(", ") : "";
      return `<div class="ov-swipe" data-ei="${ei}"><span class="swipe-hint info">정보</span><span class="swipe-hint del">빼기</span>
      <div class="ov-row ${done && done === entry.sets.length ? "all" : ""}" data-ei="${ei}">
        <button type="button" class="ov-main" data-action="${w.planned ? "info" : "focus"}">
          <span class="ov-thumb">${thumb(e)}${done ? `<b class="badge">${done}</b>` : ""}</span>
          <span class="ov-text"><b>${esc(exName(entry.exId))}${dupTag(w, ei)}</b><small>${esc(muscles)}</small></span>
        </button>
        <button type="button" class="more drag-handle" data-action="ex-menu" aria-label="누르면 메뉴, 누른 채 끌면 순서 이동">⋯</button>
      </div></div>`;
    })
    .join("");
  return `
  <div class="ov-top">
    <div class="grow">
      <span class="eyebrow">${w.planned ? "WORKOUT PLAN" : "ACTIVE SESSION"}</span>
      <h2>${workoutTitle(w)}</h2>
      ${gymChip(w)}
    </div>
    ${w.planned ? `<span class="count-pill">${w.exercises.length}종목</span>` : `<b class="rest-time" id="elapsed">0:00</b>`}
    <button class="btn small icon" type="button" data-action="workout-menu" aria-label="운동 메뉴">⋯</button>
  </div>
  <section class="card map-card">
    <div class="row between"><span class="muted small-text">타겟 자극 부위</span><span class="map-legend"><i></i>주동근 <em></em>보조근</span></div>
    <div class="target-map">${bodyMapSvg(targetMap(w), state.data.settings.bodyStyle)}</div>
  </section>
  ${w.exercises.length
    ? `<section class="card ov-card">
         <div class="row between"><h3>운동 목록</h3><span class="muted small-text">${w.planned ? "⋯ 끌기 순서 · → 정보 · ← 빼기" : "눌러서 세트 입력 · → 정보 · ← 빼기"}</span></div>
         <div class="ov-list">${rows}</div>
       </section>`
    : `<section class="card empty">'운동 추가'로 오늘 할 운동을 골라 보세요.</section>`}
  <div class="bottom-action two">
    ${w.planned
      ? `<button class="btn free" type="button" data-action="begin">▶ 운동 시작</button>`
      : `<button class="btn free" type="button" data-action="finish">⚑ 운동 완료</button>`}
    <button class="btn add-routine" type="button" data-action="pick">＋ 운동 추가</button>
  </div>`;
}

/** Sets of the last two finished workouts with this exercise, side by side. */
function recentSessions(exId, beforeId, gymId = null) {
  let list = state.data.workouts
    .filter((w) => w.end && w.id !== beforeId && w.exercises.some((e) => e.exId === exId))
    .sort((a, b) => b.start - a.start);
  if (gymId) list = list.filter((w) => w.gymId === gymId).concat(list.filter((w) => w.gymId !== gymId));
  list = list.slice(0, 2);
  const kind = exOf(exId)?.kind ?? "weight";
  return list
    .map((w) => {
      const sets = w.exercises.filter((e) => e.exId === exId).flatMap((e) => e.sets).filter((x) => x.done);
      const d = new Date(w.start);
      const other = gymId && w.gymId !== gymId ? `<em class="other-gym">${esc(gymOf(w)?.name ?? "다른 곳")}</em>` : "";
      return `<div class="recent-col"><b><i></i>${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.${other}</b>
        <ol>${sets.map((x) => `<li>${kind === "time" ? `${x.sec ?? 0}초` : `${kind === "weight" || x.kg ? `${kgText(x.kg ?? 0)}<small>kg</small> ` : ""}${x.reps ?? 0}<small>회</small>`}</li>`).join("")}</ol></div>`;
    })
    .join("");
}

/** One exercise full-screen: picture, sets, this session's numbers, recent sessions. */
/**
 * Volume against last time, as progress: "800 / 1,600kg" with a bar, green once past it.
 * (Before any set it used to read "▾1,600kg" in red, as if the workout had already gone badly.)
 */
function volumeLine(volume, last) {
  const prev = last?.volume > 0 ? last.volume : 0;
  if (!prev) return `<div class="vol"><span>볼륨 <b>${fmt(volume, 0)}</b>kg</span></div>`;
  const diff = volume - prev;
  const pct = Math.min(100, (volume / prev) * 100);
  const past = volume > 0 && diff >= 0;
  const note = past ? `<span class="up">▴ ${fmt(diff, 0)}kg 더</span>` : volume > 0 ? `<small>${fmt(-diff, 0)}kg 남음</small>` : "";
  return `<div class="vol vol-progress${past ? " past" : ""}">
    <div class="vol-txt"><span>볼륨 <b>${fmt(volume, 0)}</b><small> / ${fmt(prev, 0)}kg 지난번</small></span>${note}</div>
    <div class="vol-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct.toFixed(1)}%"></i></div>
  </div>`;
}

function renderFocus(w, i) {
  const entry = w.exercises[i];
  const e = exOf(entry.exId);
  const kind = e?.kind ?? "weight";
  const prs = personalRecords(state.data.workouts, w, gymScoped);
  const work = entry.sets.filter(isWorkSet);
  const volume = work.reduce((sum, x) => sum + setVolume(x), 0);
  const gym = gymFor(w, entry.exId);
  const last = exerciseHistory(state.data.workouts, entry.exId, gym).filter((r) => r.workoutId !== w.id).pop();
  const machine = machineFor(gymOf(w), entry.exId);
  const best1RM = Math.max(0, ...work.map((x) => estimate1RM(x.kg, x.reps, x.rir) ?? 0));
  const maxKg = Math.max(0, ...work.map((x) => x.kg || 0));
  const reps = work.reduce((sum, x) => sum + (x.reps || 0), 0);
  const secs = work.reduce((sum, x) => sum + (x.sec || 0), 0);
  const dashes = w.exercises
    .map((x, j) => {
      const n = x.sets.filter((y) => y.done).length;
      const cls = [j === i ? "cur" : "", n && n === x.sets.length ? "full" : n ? "part" : ""].join(" ");
      return `<button type="button" class="${cls}" data-action="focus" data-ei="${j}" aria-label="${esc(exName(x.exId))}"></button>`;
    })
    .join("");
  const recent = recentSessions(entry.exId, w.id, gym);
  const camera = e?.camera
    ? `<a class="btn small cam-inline-btn" href="camera.html?exercise=${encodeURIComponent(e.camera)}" title="카메라로 횟수 세기"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg><span>AI 카운트</span></a>`
    : "";
  const sensorBtn = kind !== "time"
    ? `<a class="btn small cam-inline-btn sensor-inline-btn" href="sensor.html?ex=${encodeURIComponent(entry.exId)}" title="손목·바벨 센서로 횟수·속도 재기"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 6V3h6v3M9 18v3h6v-3"/><path d="M9.5 12h1.5l1-2 1 4 1-2h.5"/></svg><span>센서</span></a>`
    : "";
  return `
  <div class="focus-top">
    <button class="btn small icon" type="button" data-action="overview" aria-label="운동 목록">‹</button>
    <b class="rest-time" id="elapsed">0:00</b>
    <div class="dashes">${dashes}</div>
  </div>
  <section class="focus" data-ei="${i}">
    <button type="button" class="focus-pic" data-action="info">${thumb(e, "thumb focus-img")}</button>
    <div class="focus-name"><h2>${esc(exName(entry.exId))}${dupTag(w, i)}</h2></div>
    <div class="focus-tools">${camera}${sensorBtn}<button class="btn small cam-inline-btn info-inline-btn" type="button" data-action="info" aria-label="운동 정보"><b aria-hidden="true">ⓘ</b><span>정보</span></button></div>
    ${machine ? `<div class="machine-line">${machine.photo ? `<img src="${machine.photo}" alt="">` : ""}<span><small>${esc(gymOf(w).name)} 기계</small>${esc(machine.name || "사진만 등록됨")}</span></div>` : ""}
    ${kind !== "time" ? volumeLine(volume, last) : ""}
    <details class="memo" ${entry.note ? "open" : ""}><summary>메모</summary>
      <textarea data-note="${i}" rows="2" maxlength="300" placeholder="이 운동 메모 (예: 의자 높이 4, 그립 넓게)">${esc(entry.note ?? "")}</textarea></details>
    ${renderExerciseCard(w, entry, i, prs, true)}
    <div class="focus-btns">
      <button type="button" class="link-btn red add-wide" data-action="add-set">＋ 세트 추가</button>
      <button type="button" class="link-btn green" data-action="all-done">✓ 모든 세트 완료</button>
      <button type="button" class="link-btn next-ex" data-action="next">${i < w.exercises.length - 1 ? "다음 운동 →" : "목록으로 →"}</button>
    </div>
    <h3 class="sub">현재 기록</h3>
    <div class="rec-grid">${kind === "weight"
      ? `<div><b>${best1RM ? fmt(best1RM, 1) : "-"}<small>kg</small></b><span>1RM 추정</span></div>
         <div><b>${maxKg ? fmt(maxKg) : "-"}<small>kg</small></b><span>최고 무게</span></div>
         <div><b>${fmt(volume, 0)}<small>kg</small></b><span>총 볼륨</span></div>`
      : kind === "time"
        ? `<div><b>${work.length}</b><span>세트</span></div><div><b>${secs}<small>초</small></b><span>총 시간</span></div><div><b>${Math.max(0, ...work.map((x) => x.sec || 0))}<small>초</small></b><span>최고</span></div>`
        : `<div><b>${work.length}</b><span>세트</span></div><div><b>${reps}<small>회</small></b><span>총 횟수</span></div><div><b>${Math.max(0, ...work.map((x) => x.reps || 0))}<small>회</small></b><span>최고</span></div>`}</div>
    <h3 class="sub">최근 기록</h3>
    ${recent ? `<div class="recent">${recent}</div>` : `<p class="muted small-text">이 운동은 처음이에요.</p>`}
    <a class="btn small yt" href="https://www.youtube.com/results?search_query=${encodeURIComponent(`${exName(entry.exId)} 자세`)}" target="_blank" rel="noopener">▶ 유튜브에서 자세 영상 찾기</a>
  </section>
  <div class="bottom-action rest-ctl">
    <div class="rest-info">
      <span class="rest-eyebrow">REST TIMER</span>
      <span class="rest-sub">세트 간 휴식</span>
    </div>
    <div class="rest-stepper" role="group" aria-label="휴식 시간 조절">
      <button class="round step-btn" type="button" data-action="rest-minus" aria-label="10초 줄이기">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </button>
      <b class="rest-val">${restOf(entry)}<small>초</small></b>
      <button class="round step-btn" type="button" data-action="rest-plus" aria-label="10초 늘리기">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </button>
    </div>
    <button class="round go rest-start-btn" type="button" data-action="rest-go" aria-label="지금 휴식 시작">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
      <span>시작</span>
    </button>
  </div>`;
}

/** After 운동 완료: what was done, then a rating and a note. */
function renderResult() {
  const w = state.data.workouts.find((x) => x.id === state.resultId);
  if (!w) {
    state.resultId = null;
    return renderWorkout();
  }
  const finished = state.data.workouts.filter((x) => x.end).sort((a, b) => a.start - b.start);
  const nth = finished.indexOf(w) + 1;
  const [wkStart, wkEnd] = periodRange(w.start, "week", 0);
  const weekCount = finished.filter((x) => x.start >= wkStart && x.start < wkEnd).length;
  const sum = workoutSummary(w, exList());
  const prs = personalRecords(state.data.workouts, w, gymScoped);
  const reps = w.exercises.flatMap((e) => e.sets.filter(isWorkSet)).reduce((a, x) => a + (x.reps || 0), 0);
  const lines = w.exercises
    .map((entry, ei) => {
      const work = entry.sets.filter(isWorkSet);
      if (!work.length) return "";
      const kind = exOf(entry.exId)?.kind ?? "weight";
      const top = Math.max(0, ...work.map((x) => x.kg || 0));
      const rm = Math.max(0, ...work.map((x) => estimate1RM(x.kg, x.reps, x.rir) ?? 0));
      const pr = entry.sets.some((_, si) => prs.has(`${ei}-${si}`));
      return `<div class="res-ex">${thumb(exOf(entry.exId))}<div class="grow">
        <b>${esc(exName(entry.exId))}${pr ? ' <span class="pr">🏆 PR</span>' : ""}</b>
        ${kind === "weight" ? `<small class="muted">최고 무게 ${fmt(top)}kg · 1RM ${fmt(rm, 1)}kg</small>` : ""}
        <div class="chips-sets">${work.map((x) => `<span><b>${kind === "time" ? x.sec ?? 0 : kind === "weight" ? kgText(x.kg) : x.reps ?? 0}</b><small>${kind === "time" ? "초" : kind === "weight" ? `${x.reps}회` : "회"}</small></span>`).join("")}</div>
      </div></div>`;
    })
    .join("");
  return `
  <section class="res-hero">
    <div class="row between">
      <div>
        <span class="eyebrow">WORKOUT COMPLETE</span>
        <h2>${workoutTitle(w)}</h2>
        <span class="muted small-text">${dateText(w.start, true)}</span>
      </div>
      <span class="nth-badge">#${nth}번째 기록</span>
    </div>
    <div class="target-map">${bodyMapSvg(targetMap(w), state.data.settings.bodyStyle)}</div>
    <div class="res-grid">
      <div><b>${sum.minutes}<small>분</small></b><span>운동 시간</span></div>
      <div><b>${fmt(sum.volume, 0)}<small>kg</small></b><span>총 볼륨</span></div>
      <div><b>${sum.sets}<small>세트</small></b><span>완료 세트</span></div>
      <div><b>${w.exercises.length}<small>종목</small></b><span>수행 종목</span></div>
      <div><b>${reps}<small>회</small></b><span>총 반복</span></div>
      <div><b>${weekCount}<small>회</small></b><span>이번 주 운동</span></div>
    </div>
  </section>
  <section class="card">
    <h3>종목별 수행 요약</h3>
    ${lines || '<span class="muted">완료한 세트가 없어요</span>'}
  </section>
  <section class="card rate-card">
    <h3>오늘 운동 만족도는 어땠나요?</h3>
    <div class="stars">${[1, 2, 3, 4, 5].map((v) => `<button type="button" class="${(w.rating ?? 0) >= v ? "on" : ""}" data-action="rate" data-v="${v}" aria-label="${v}점">★</button>`).join("")}</div>
    <textarea id="w-note" rows="3" maxlength="500" placeholder="운동을 마치며 느낀 점을 메모해 보세요.">${esc(w.note ?? "")}</textarea>
  </section>
  <div class="bottom-action two">
    <button class="btn add-routine" type="button" data-goto="history">기록 보기</button>
    <button class="btn free" type="button" data-action="result-home">→ 홈으로</button>
  </div>`;
}

/** 기록 수정: a finished workout's sets, editable. */
function renderEdit() {
  const w = cur();
  if (!w) {
    state.editId = null;
    return renderHistory();
  }
  const prs = personalRecords(state.data.workouts, w, gymScoped);
  const d = new Date(w.start);
  const hm = (t) => new Date(t).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `
  <section class="card edit-hero-card">
    <div class="row between">
      <div>
        <span class="eyebrow">EDIT WORKOUT</span>
        <h2>${workoutTitle(w)}</h2>
      </div>
      <button class="btn small edit-rename-btn" type="button" data-action="rename-workout">이름 수정 ✎</button>
    </div>
    ${gymChip(w)}
    <div class="edit-time-pill">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      <span>${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. · ${hm(w.start)} ~ ${hm(w.end)}</span>
    </div>
    <div class="stars">${[1, 2, 3, 4, 5].map((v) => `<button type="button" class="${(w.rating ?? 0) >= v ? "on" : ""}" data-action="rate" data-v="${v}" aria-label="${v}점">★</button>`).join("")}</div>
    <textarea id="w-note" rows="2" maxlength="500" placeholder="운동을 마치며 느낀 점을 메모해 보세요.">${esc(w.note ?? "")}</textarea>
  </section>
  ${w.exercises.map((entry, ei) => renderExerciseCard(w, entry, ei, prs)).join("")}
  <p class="legend edit-tip">✓ 체크를 해제한 세트는 '수정 완료'를 누르면 기록에서 제외됩니다.</p>
  <div class="bottom-action two">
    <button class="btn add-routine" type="button" data-action="pick">＋ 운동 추가</button>
    <button class="btn free" type="button" data-action="edit-done">✓ 수정 완료</button>
  </div>`;
}

/** Leave 기록 수정: drop unchecked sets and empty exercises. */
async function finishEdit(silent = false) {
  const w = cur();
  state.editId = null;
  if (!w) return;
  w.exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done) })).filter((e) => e.sets.length);
  if (!w.exercises.length) {
    if (silent || await askConfirm("남은 세트가 없어요. 이 기록을 지울까요?")) state.data.workouts = state.data.workouts.filter((x) => x !== w);
    else {
      state.editId = w.id;
      return;
    }
  }
  persist(true);
  ghAutoBackup("기록 수정");
  if (!silent) {
    toast("기록을 고쳤어요");
    render();
  }
}

function renderHome() {
  const fatigue = muscleFatigue(state.data.workouts, Date.now(), exList());
  const tired = Object.entries(fatigue)
    .filter(([, f]) => f.percent >= FATIGUE.recoveredBelow)
    .sort((a, b) => b[1].percent - a[1].percent);
  const last = [...state.data.workouts].filter((w) => w.end).sort((a, b) => b.start - a.start)[0];
  const routines = [...(state.data.routines || [])].sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));

  const recentUsed = Object.entries(fatigue)
    .filter(([, f]) => f.percent < FATIGUE.recoveredBelow && f.percent >= 5 && f.lastAt && Date.now() - f.lastAt < FATIGUE.recentHours * 3600e3)
    .sort((a, b) => b[1].percent - a[1].percent);
  const recoveryBadge = !state.data.workouts.length
    ? `<span class="status-pill ready">준비 완료</span>`
    : tired.length
      ? `<span class="status-pill warn">피로 ${tired.length}부위</span>`
      : recentUsed.length ? `<span class="status-pill good">부하 낮음</span>` : `<span class="status-pill good">100% 회복</span>`;

  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const weekCount = state.data.workouts.filter((w) => w.end && w.start >= monday.getTime()).length;
  const nMuscles = Object.keys(fatigue).length || Object.keys(MUSCLES).length;
  const recPct = Math.max(0, Math.round(100 * (1 - tired.length / nMuscles)));
  const recoveryRing = `<span class="rec-ring ${tired.length ? "warn" : ""}" style="--p:${recPct}" role="img" aria-label="회복된 부위 ${recPct}%" title="회복된 부위 ${recPct}%"></span>`;

  return `
  <section class="hero-card">
    <div class="hero-top">
      <div class="hero-copy">
        <span class="eyebrow">AI POSE TRAINER</span>
        <h2>실시간 자세 분석 &amp; 카운팅</h2>
        <p>카메라로 관절 각도와 반복 횟수를 자동 기록하세요</p>
      </div>
      <a class="hero-cam-btn" href="camera.html" aria-label="AI 카메라 실행">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>
        <span>카메라 켜기</span>
      </a>
    </div>
    <div class="hero-sub-grid">
      <button class="sub-tile" type="button" data-goto="stats">
        <span class="sub-ic flame">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
        </span>
        <div class="sub-txt">
          <b>이번 주 운동</b>
          <small>${weekCount}회 · 월요일부터</small>
        </div>
        <span class="chev">›</span>
      </button>
      <button class="sub-tile" type="button" data-goto="history">
        <span class="sub-ic cal">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        </span>
        <div class="sub-txt">
          <b>지난 기록</b>
          <small>${last ? dateText(last.start) : "첫 운동 시작 전"}</small>
        </div>
        <span class="chev">›</span>
      </button>
    </div>
  </section>

  <div class="section-head">
    <h2 class="section-title">내 루틴</h2>
    <button class="text-action" type="button" data-action="new-routine">＋ 새 루틴</button>
  </div>

  ${routines.length
    ? `<div class="routine-stack">${routines.map((r) => `
      <section class="card routine">
        <div class="row between">
          <div class="grow">
            <div class="routine-title-row">
              <h3>${esc(r.name)}</h3>
              <span class="count-pill">${r.exIds.length}종목</span>
            </div>
            <p class="routine-exs">${r.exIds.map((id) => esc(exName(id))).slice(0, 4).join(" · ")}${r.exIds.length > 4 ? ` 외 ${r.exIds.length - 4}개` : ""}</p>
            ${r.lastUsed ? `<span class="muted small-text">최근 수행 · ${dateText(r.lastUsed)}</span>` : ""}
          </div>
          <button class="btn small icon ghost" type="button" data-routine-edit="${esc(r.id)}" aria-label="루틴 수정">⋯</button>
        </div>
        <button class="btn routine-go" type="button" data-routine-start="${esc(r.id)}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          <span>이 루틴으로 시작</span>
        </button>
      </section>`).join("")}</div>`
    : `<button class="empty-routine-card" type="button" data-action="new-routine">
        <span class="empty-ic">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6.5h11"/><path d="M6.5 17.5h11"/><path d="M6 20v-2a6 6 0 1 1 12 0v2"/><path d="M6 4v2a6 6 0 1 0 12 0V4"/></svg>
        </span>
        <b>나만의 운동 루틴 만들기</b>
        <span>자주 하는 분할 운동을 묶어두고 터치 한 번으로 시작하세요</span>
      </button>`}

  ${state.data.workouts.length ? `
  <section class="card status-card">
    <div class="row between">
      <div class="row">
        <h3>근육 회복 리포트</h3>
        ${recoveryRing}${recoveryBadge}
      </div>
      <button class="btn small ghost" type="button" data-goto="stats">피로도 지도 ›</button>
    </div>
    ${tired.length
      ? `<div class="chips-line">${tired.map(([m, f]) => `<span class="chip fatigue-chip" style="background:${fatigueColor(f.percent)};color:#14100a">${MUSCLES[m].name} ${Math.round(f.percent)}%</span>`).join("")}</div>
         <span class="muted small-text">아직 회복 중인 부위입니다. 무리한 중량은 피하세요.</span>`
      : recentUsed.length
        ? `<span class="muted small-text">피로가 높은 부위는 없어요. ${recentUsed.slice(0, 3).map(([m]) => MUSCLES[m].name).join("·")}는 18시간 안에 가볍게 썼어요.</span>`
        : `<span class="muted small-text">모든 근육이 충분히 회복되었습니다. 오늘 고중량 훈련에 적합해요!</span>`}
  </section>` : ""}

  ${last ? `
  <section class="card last-card">
    <div class="row between">
      <h3>최근 완료한 운동</h3>
      <button class="btn small ghost" type="button" data-goto="history">전체 기록 ›</button>
    </div>
    ${workoutCardBody(last)}
  </section>` : ""}

  <div class="bottom-action two">
    <button class="btn free" type="button" data-action="start">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
      <span>자유운동</span>
    </button>
    <button class="btn add-routine" type="button" data-action="new-routine">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      <span>루틴 추가</span>
    </button>
  </div>`;
}

// ---- routines -----------------------------------------------------------------
function openRoutineEditor(id) {
  if (id !== undefined) {
    const r = id ? state.data.routines.find((x) => x.id === id) : null;
    state.routineDraft = r ? { id: r.id, name: r.name, exIds: [...r.exIds] } : { id: null, name: "", exIds: [] };
  }
  const d = state.routineDraft;
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card">
      <div class="grow">
        <span class="eyebrow">${d.id ? "ROUTINE EDITOR" : "NEW ROUTINE"}</span>
        <h2>${d.id ? "루틴 수정" : "새 루틴 만들기"}</h2>
      </div>
      <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div class="routine-field-box">
      <label class="routine-field-label" for="routine-name">루틴 이름</label>
      <input type="text" id="routine-name" placeholder="예: 가슴·삼두 날, 하체 루틴" maxlength="30" value="${esc(d.name)}">
    </div>
    <div class="row between">
      <span class="routine-sec-lbl">구성 운동</span>
      <span class="count-pill">${d.exIds.length}종목</span>
    </div>
    <div class="routine-list">${d.exIds.length
      ? d.exIds.map((exId, i) => {
          const exObj = exOf(exId);
          const mTxt = exObj ? exObj.primary.map((m) => MUSCLES[m]?.name ?? m).join(" · ") : "";
          return `<div class="routine-item">
            <span class="r-num">${i + 1}</span>
            ${thumb(exObj)}
            <div class="grow r-meta">
              <b>${esc(exName(exId))}</b>
              ${mTxt ? `<small class="muted">${esc(mTxt)}</small>` : ""}
            </div>
            <div class="r-ctrls">
              <button class="btn small r-act" type="button" data-rmove="${i}:-1" ${i === 0 ? "disabled" : ""} aria-label="위로">↑</button>
              <button class="btn small r-act" type="button" data-rmove="${i}:1" ${i === d.exIds.length - 1 ? "disabled" : ""} aria-label="아래로">↓</button>
              <button class="btn small danger r-act r-del" type="button" data-rremove="${i}" aria-label="빼기">✕</button>
            </div>
          </div>`;
        }).join("")
      : `<div class="routine-empty-box">아직 담은 운동이 없어요.<br><small class="muted">아래 '＋ 운동 추가'로 종목을 담아 보세요.</small></div>`}</div>
    <button class="btn add-custom routine-pick-btn" type="button" data-sheet="routine-pick"><span>+</span> 운동 추가</button>
    <button class="btn primary routine-save-btn" type="button" data-sheet="routine-save">루틴 저장</button>
    ${d.id ? `<button class="btn danger action-sheet-danger" type="button" data-sheet="routine-delete">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
      <span>루틴 삭제</span>
    </button>` : ""}`);
}

function saveRoutine() {
  const d = state.routineDraft;
  d.name = $("routine-name").value.trim();
  if (!d.name) return toast("루틴 이름을 입력해 주세요");
  if (!d.exIds.length) return toast("운동을 하나 이상 담아 주세요");
  state.data.routines = state.data.routines || [];
  const existing = state.data.routines.find((r) => r.id === d.id);
  if (existing) Object.assign(existing, { name: d.name, exIds: d.exIds });
  else state.data.routines.push({ id: newId(), name: d.name, exIds: d.exIds });
  persist(true);
  closeSheet();
  render();
  toast("루틴을 저장했어요");
}

function startRoutine(id) {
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

function renderExerciseCard(w, entry, ei, prs, bare = false) {
  const exercise = exOf(entry.exId);
  const kind = exercise?.kind ?? "weight";
  const prev = previousSets(state.data.workouts, entry.exId, w.id, gymFor(w, entry.exId));
  const muscles = exercise ? exercise.primary.map((m) => MUSCLES[m].name).join(" · ") : "";
  const camera = exercise?.camera
    ? `<a class="btn small" href="camera.html?exercise=${encodeURIComponent(exercise.camera)}" title="카메라로 횟수 세기">📷</a>`
    : "";
  const timeRow = kind === "time";
  const header = timeRow
    ? `<div class="set-row time header"><span>세트</span><span>초</span><span>완료</span><span></span></div>`
    : `<div class="set-row header"><span>세트</span><span>${kind === "reps" ? "+kg" : "kg"}</span><span>회</span><span>완료</span><span></span></div>`;
  let number = 0;
  const rows = entry.sets
    .map((s, si) => {
      if (s.type !== "warmup") number += 1;
      const label = TYPE_LABEL[s.type] ?? number;
      const p = prev[si];
      const isPr = prs.has(`${ei}-${si}`);
      const inputs = timeRow
        ? `<input data-field="sec" type="number" inputmode="numeric" min="0" placeholder="${p?.sec ?? "초"}" value="${s.sec ?? ""}">`
        : `<input data-field="kg" type="number" inputmode="decimal" min="0" step="0.5" placeholder="${p?.kg ?? (kind === "reps" ? "0" : "kg")}" value="${kgText(s.kg)}">
           <input data-field="reps" type="number" inputmode="numeric" min="0" placeholder="${p?.reps ?? "회"}" value="${s.reps ?? ""}">`;
      return `<div class="swipe-wrap"><span class="swipe-hint add">＋ 세트 추가</span><span class="swipe-hint del">세트 삭제 −</span><div class="set-row${timeRow ? " time" : ""}${s.done ? " done" : ""}" data-ei="${ei}" data-si="${si}">
        <button class="set-type ${s.type}${isPr ? " is-pr" : ""}" type="button" data-action="cycle-type" aria-label="세트 종류: ${TYPE_NAME[s.type]}${isPr ? " · 개인 기록" : ""}"
          ${s.cam?.score != null ? `title="카메라 점수 ${s.cam.score}점"` : ""}>${label}${s.cam?.score != null ? '<i class="cam-dot"></i>' : ""}</button>
        ${inputs}
        <button class="check" type="button" data-action="toggle-done" aria-label="세트 완료" aria-pressed="${s.done}">✓</button>
        <button class="set-more" type="button" data-action="set-menu" aria-label="${si + 1}번째 세트 설정">⋯</button>
      </div></div>${setMeta(entry, s, ei, si)}`;
    })
    .join("");
  let swiped = false;
  try {
    swiped = localStorage.getItem("ai-pose-trainer.swipeUsed") === "1";
  } catch (_e) {}
  const hint = entry.sets.length && !swiped ? '<p class="swipe-tip">세트를 → 밀면 추가, ← 밀면 삭제</p>' : "";
  if (bare) return `<div class="sets focus-sets" data-ei="${ei}">${header}${rows}${hint}</div>`;
  return `
  <section class="card edit-ex-card" data-ei="${ei}">
    <div class="ex-head">
      <button class="thumb-btn" type="button" data-show="${esc(entry.exId)}" aria-label="운동 모습 보기">${thumb(exercise)}</button>
      <div class="grow ex-head-txt">
        <h3>${esc(exName(entry.exId))}</h3>
        ${muscles ? `<small class="muted">${esc(muscles)}</small>` : ""}
      </div>
      ${camera}
      <button class="btn small icon ex-del-btn" type="button" data-action="remove-exercise" aria-label="종목 삭제">✕</button>
    </div>
    <div class="sets">${header}${rows}</div>
    <div class="ex-card-actions">
      <button class="btn small ex-set-btn add" type="button" data-action="add-set">＋ 세트 추가</button>
      <button class="btn small ex-set-btn del" type="button" data-action="remove-set" ${entry.sets.length ? "" : "disabled"}>− 세트 삭제</button>
    </div>
  </section>`;
}

/** ⚡ 자유운동: an empty plan, then straight to the picker. Nothing is timed until 시작. */
function startWorkout() {
  if (!active()) state.data.workouts.push({ id: newId(), start: Date.now(), end: null, note: "", planned: true, ...gymInit(), exercises: [] });
  state.focus = null;
  persist(true);
  render();
  window.scrollTo(0, 0);
  openPicker();
}

function beginWorkout() {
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

/** Sets for an exercise newly added to a workout: last time's, or three empty ones. */
function freshSets(exId, beforeId, gymId = null) {
  const prev = previousSets(state.data.workouts, exId, beforeId, gymId);
  return prev.length
    ? prev.map((x) => normalizeSet({ ...x, done: false, doneAt: undefined, cam: undefined }))
    : [normalizeSet({}), normalizeSet({}), normalizeSet({})];
}

function addExercise(exId, finish = true) {
  const w = cur();
  if (!w) return;
  w.exercises.push({ exId, sets: freshSets(exId, w.id, gymFor(w, exId)) });
  persist(true);
  if (!finish) return;
  closeSheet();
  render();
  requestAnimationFrame(() => view.querySelector(`[data-ei="${w.exercises.length - 1}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
}

/** 운동 완료 pressed: ask, with the option to keep this workout as a routine. */
async function askFinish() {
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

function finishWorkout(makeRoutine = false) {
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
  state.resultId = w.id;
  persist(true);
  render();
  window.scrollTo(0, 0);
  ghAutoBackup(`${workoutTitle(w).replace(/<[^>]+>/g, "")} 완료`);
}

/** Start a new (planned) workout from a past one, with its sets filled in. */
function repeatWorkout(id) {
  const old = state.data.workouts.find((x) => x.id === id);
  if (!old) return;
  if (active()) return toast("진행 중인 운동이 있어요. 먼저 마치거나 취소해 주세요");
  state.data.workouts.push({
    id: newId(), start: Date.now(), end: null, note: "", planned: true, ...gymInit(),
    ...(old.title ? { title: old.title } : {}),
    exercises: old.exercises.map((e) => ({
      exId: e.exId,
      ...(e.rest ? { rest: e.rest } : {}),
      sets: e.sets.filter((x) => x.done).map((x) => normalizeSet({ ...x, done: false, doneAt: undefined, cam: undefined })),
    })),
  });
  persist(true);
  closeSheet();
  setTab("workout");
}

function onWorkoutClick(target) {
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
      let lastDone = null;
      for (const x of entry.sets) {
        if (x.done) continue;
        const ok = kind === "time" ? x.sec > 0 : x.reps > 0 && (kind !== "weight" || x.kg > 0);
        if (!ok) {
          skipped += 1;
          continue;
        }
        x.done = true;
        x.doneAt = Date.now();
        changed += 1;
        lastDone = x;
      }
      if (changed && !state.editId) startRest(restAfter(entry, lastDone));
      if (skipped) toast(`${skipped}세트는 무게·횟수가 비어 있어서 남겨 뒀어요`);
      persist(true);
      return render();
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
      return render();
    case "edit-done":
      return finishEdit();
    case "remove-exercise":
      if (entry) askConfirm(`${exName(entry.exId)}을(를) ${state.editId ? "이 기록" : "오늘 운동"}에서 뺄까요?`).then((yes) => {
        if (!yes) return;
        w.exercises.splice(ei, 1);
        persist(true);
        render();
      });
      return;
    case "add-set": {
      const last = entry.sets[entry.sets.length - 1];
      entry.sets.push(normalizeSet(last ? { ...last, done: false, doneAt: undefined, type: last.type === "warmup" ? "normal" : last.type } : {}));
      persist(true);
      return render();
    }
    case "remove-set":
      entry.sets.pop();
      persist(true);
      return render();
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
        const missing = kind === "time" ? !(s.sec > 0) : !(s.reps > 0) || (kind === "weight" && !(s.kg > 0));
        if (missing) {
          toast(kind === "time" ? "시간(초)을 입력해 주세요" : kind === "weight" ? "무게와 횟수를 입력해 주세요" : "횟수를 입력해 주세요");
          return;
        }
        s.done = true;
        s.doneAt = Date.now();
        if (s.type !== "warmup" && !state.editId) startRest(restAfter(entry, s));
        if (navigator.vibrate) navigator.vibrate(20);
      } else {
        s.done = false;
        delete s.doneAt;
      }
      persist(true);
      render();
      if (s.done && personalRecords(state.data.workouts, w, gymScoped).has(`${ei}-${si}`)) toast("🏆 개인 기록 달성! (추정 1RM)");
      return;
    }
    default:
  }
}

/** Copy the inputs of one set row into the set. */
function readRow(row, s) {
  row.querySelectorAll("[data-field]").forEach((input) => {
    const v = input.value;
    s[input.dataset.field] = v === "" ? null : Number(v);
  });
}

async function renameWorkout() {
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

function onWorkoutInput(target) {
  const row = target.closest("[data-si]");
  const w = cur();
  if (!row || !w) return;
  const s = w.exercises[Number(row.dataset.ei)]?.sets[Number(row.dataset.si)];
  if (!s) return;
  readRow(row, s);
  persist();
}

let elapsedTimer = null;
function tickElapsed() {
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

// ---- rest after each set ----------------------------------------------------------
/** The number shown for a set (warm-ups are not counted), as in the set rows. */
function setNumber(entry, si) {
  return entry.sets.slice(0, si + 1).filter((x) => x.type !== "warmup").length || si + 1;
}
const GRIPS = [
  ["normal", "노멀", "보통 너비로 잡기"],
  ["wide", "와이드", "어깨보다 넓게"],
  ["narrow", "내로우", "좁게"],
  ["under", "언더핸드", "손바닥이 위(나)를 보게, 역그립"],
  ["neutral", "뉴트럴", "손바닥이 마주 보게, 해머 그립"],
  ["mixed", "믹스", "한 손은 오버, 한 손은 언더"],
];
const GRIP_NAME = Object.fromEntries(GRIPS.map(([k, n]) => [k, n]));
const rirText = (rir) => (rir === null || rir === undefined ? "-" : `RIR ${rir >= 5 ? "5+" : rir} · RPE ${Math.max(5, 10 - rir)}`);

/** A small line under a set row showing what was set in its ⋯ menu (only when something was). */
function setMeta(entry, s, ei, si) {
  const parts = [];
  if (s.grip) parts.push(GRIP_NAME[s.grip]);
  if (s.rir !== null && s.rir !== undefined) parts.push(`RIR ${s.rir >= 5 ? "5+" : s.rir}`);
  if (typeof s.rest === "number" && s.type !== "warmup") parts.push(`⏱ ${s.rest ? clock(s.rest) : "휴식 없음"}`);
  if (!parts.length) return "";
  return `<button type="button" class="set-meta" data-action="set-menu" data-ei="${ei}" data-si="${si}" aria-label="${si + 1}번째 세트 설정: ${parts.join(", ")}">${parts.map(esc).join(" · ")}</button>`;
}

function setMenuItem(key, icon, label, value = "", danger = false) {
  return `<button class="btn action-sheet-item${danger ? " danger-item" : ""}" type="button" data-sheet="${key}">
    <span class="act-ic">${icon}</span>
    <span class="act-label">${label}${value ? `<small class="act-val">${value}</small>` : ""}</span>
    <span class="act-chev">›</span></button>`;
}

/** ⋯ on a set row: set type, grip, effort, rest after the set, delete, add one above. */
function openSetMenu(ei, si) {
  const entry = cur()?.exercises[ei];
  const s = entry?.sets[si];
  if (!s) return;
  state.setMenu = { ei, si };
  const kind = exOf(entry.exId)?.kind ?? "weight";
  const what = kind === "time" ? (s.sec ? `${s.sec}초` : "") : [s.kg ? `${kgText(s.kg)}kg` : "", s.reps ? `${s.reps}회` : ""].filter(Boolean).join(" × ");
  const sv = (d) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card">
      <div class="grow">
        <span class="eyebrow">SET OPTIONS</span>
        <h2>${esc(exName(entry.exId))} ${s.type === "warmup" ? "웜업" : `${setNumber(entry, si)}세트`}</h2>
        ${what ? `<small class="muted">${what}</small>` : ""}
      </div>
      <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">${sv('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>')}</button>
    </div>
    <div class="action-sheet-group">
      ${setMenuItem("sm-type", sv('<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>'), "세트 타입", TYPE_NAME[s.type])}
      ${kind === "weight" || kind === "reps" ? setMenuItem("sm-grip", sv('<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>'), "그립 타입", GRIP_NAME[s.grip ?? "normal"]) : ""}
      ${setMenuItem("sm-rir", sv('<path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4"/><circle cx="12" cy="12" r="3"/>'), "운동자각도", rirText(s.rir))}
      ${s.type === "warmup" ? "" : setMenuItem("sm-rest", sv('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>'), "세트별 휴식 타이머", `${restText(restAfter(entry, s))}${typeof s.rest === "number" ? " (이 세트만)" : " (기본)"}`)}
    </div>
    <div class="action-sheet-group">
      ${setMenuItem("sm-insert", sv('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'), "위에 세트 추가", "이 세트를 복사해서 바로 위에")}
    </div>
    <button class="btn danger action-sheet-danger" type="button" data-sheet="sm-delete">
      ${sv('<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>')}
      <span>이 세트 삭제</span>
    </button>`);
}

function openSetRest(ei, si) {
  const entry = cur()?.exercises[ei];
  const s = entry?.sets[si];
  if (!s) return;
  state.setRestTarget = { ei, si, editId: state.editId };
  let chosen = restAfter(entry, s);
  openSheet(`
    <div class="row between"><h2>${setNumber(entry, si)}세트 뒤 휴식</h2><button class="btn small" type="button" data-sheet="close">닫기</button></div>
    <p class="muted small-text">이 세트를 마친 뒤 쉴 시간이에요. 위아래로 끌어서 정해요. 0분 00초는 휴식 없이 바로 다음 세트예요.</p>
    ${durationWheels(chosen)}
    <div class="row">
      <button class="btn grow" type="button" data-sheet="set-rest-after">이 세트부터 끝까지</button>
      <button class="btn primary grow" type="button" data-sheet="set-rest-one">이 세트만</button>
    </div>
    ${typeof s.rest === "number" ? `<button class="btn grow" type="button" data-sheet="set-rest-clear" style="width:100%;margin-top:8px">기본값(${restText(restOf(entry))})으로 되돌리기</button>` : ""}`);
  initWheels((t) => (chosen = t));
  state.restChoice = () => chosen;
}

function openGripSheet() {
  const s = menuSet();
  if (!s) return;
  openSheet(`
    <h2 class="type-title">그립 타입</h2>
    <div class="type-list">${GRIPS.map(([k, name, desc]) => `
      <button type="button" class="type-opt ${(s.grip ?? "normal") === k ? "on" : ""}" data-grip="${k}">
        <i class="radio"></i><span class="type-txt"><b>${name}</b><small>${desc}</small></span></button>`).join("")}</div>`);
}

function openRirSheet() {
  const s = menuSet();
  if (!s) return;
  const opts = [["", "-", "기록 안 함"], [0, "0", "더는 못 함 (RPE 10)"], [1, "1", "1개 더 가능 (RPE 9)"], [2, "2", "2개 더 가능 (RPE 8)"], [3, "3", "3개 더 가능 (RPE 7)"], [4, "4", "4개 더 가능 (RPE 6)"], [5, "5+", "5개 이상 더 가능"]];
  openSheet(`
    <h2 class="type-title">운동자각도 <small class="muted">몇 개 더 할 수 있었나요?</small></h2>
    <div class="type-list">${opts.map(([v, lab, desc]) => `
      <button type="button" class="type-opt ${String(s.rir ?? "") === String(v) ? "on" : ""}" data-rir="${v}">
        <i class="radio"></i><span class="type-badge">${lab}</span><span class="type-txt"><b>RIR ${lab}</b><small>${desc}</small></span></button>`).join("")}</div>
    <p class="legend">RIR은 세트를 끝냈을 때 남은 횟수예요. 1RM 추정에도 쓰여요.</p>`);
}

const menuSet = () => {
  const m = state.setMenu;
  return m ? cur()?.exercises[m.ei]?.sets[m.si] ?? null : null;
};

function setMenuAction(key) {
  const m = state.setMenu;
  const entry = m ? cur()?.exercises[m.ei] : null;
  const s = entry?.sets[m.si];
  if (!s) return closeSheet();
  switch (key) {
    case "sm-type":
      state.typeTarget = { ei: m.ei, si: m.si, editId: state.editId };
      return openSheet(`
        <h2 class="type-title">세트 타입 <small class="muted">${m.si + 1}번째 세트</small></h2>
        <div class="type-list">${SET_TYPE_LIST.map(([t, name, desc, lab]) => `
          <button type="button" class="type-opt ${s.type === t ? "on" : ""}" data-settype="${t}">
            <i class="radio"></i><span class="type-badge ${t}">${lab ?? m.si + 1}</span>
            <span class="type-txt"><b>${name}</b><small>${desc}</small></span></button>`).join("")}</div>`);
    case "sm-grip":
      return openGripSheet();
    case "sm-rir":
      return openRirSheet();
    case "sm-rest":
      return openSetRest(m.ei, m.si);
    case "sm-insert":
      entry.sets.splice(m.si, 0, normalizeSet({ ...s, done: false, doneAt: undefined, cam: undefined }));
      break;
    case "sm-delete":
      entry.sets.splice(m.si, 1);
      toast("세트를 지웠어요");
      break;
  }
  state.setMenu = null;
  closeSheet();
  persist(true);
  render();
}

function applySetRest(mode) {
  const target = state.setRestTarget;
  state.setRestTarget = null;
  const w = cur();
  const entry = target && w ? w.exercises[target.ei] : null;
  const t = state.restChoice?.() ?? 0;
  closeSheet();
  if (!entry || !entry.sets[target.si]) return;
  const sets = mode === "after" ? entry.sets.slice(target.si) : [entry.sets[target.si]];
  for (const s of sets) {
    if (mode === "clear") delete s.rest;
    else s.rest = t;
  }
  // a rest that is counting down right now for this set follows the new time
  persist(true);
  render();
  if (mode === "after" && sets.length > 1) toast(`${setNumber(entry, target.si)}세트부터 끝까지 휴식 ${restText(t)}`);
}

// ---- rest timer -----------------------------------------------------------------
let restTimer = null;
let audio = null;
function startRest(seconds = state.data.settings.restSeconds) {
  if (!seconds) return;
  unlockAudio();
  state.rest = { end: Date.now() + seconds * 1000, total: seconds, alerted: false };
  playRestSound(seconds);
  $("rest-bar").hidden = false;
  document.body.classList.add("resting");
  clearInterval(restTimer);
  restTimer = setInterval(tickRest, 250);
  tickRest();
}
function stopRest() {
  state.rest = null;
  stopRestSound();
  clearInterval(restTimer);
  $("rest-bar").hidden = true;
  $("rest-bar").classList.remove("over");
  document.body.classList.remove("resting");
}
function tickRest() {
  const r = state.rest;
  if (!r) return;
  const left = (r.end - Date.now()) / 1000;
  $("rest-time").textContent = left >= 0 ? clock(Math.ceil(left)) : `+${clock(-left)}`;
  $("rest-progress").style.width = `${Math.max(0, Math.min(100, (1 - left / r.total) * 100))}%`;
  $("rest-bar").classList.toggle("over", left < 0);
  const whole = Math.ceil(left);
  // when the background sound file is playing it already holds the ticks and the alarm
  if (left > 0 && whole <= 3 && r.ticked !== whole && !r.alerted) {
    r.ticked = whole;
    if (!r.bg) tick();
  }
  if (left <= 0 && !r.alerted) {
    r.alerted = true;
    if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 400]);
    if (!r.bg) beep();
  }
  if (left < -120) stopRest(); // forgotten timer: hide it after two minutes
}
// ---- rest alarm sound -----------------------------------------------------------
// Phones only let a page play sound after a tap, so the sound is switched on when a rest
// starts (always from a tap) and then plays by itself when the rest ends.
const ALARM_LEVELS = { low: 0.35, mid: 0.7, high: 1 };
function alarmLevel() {
  if (!state.data.settings.sound) return 0;
  return ALARM_LEVELS[state.data.settings.alarmVolume] ?? ALARM_LEVELS.high;
}
function unlockAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch (_error) {
    audio = null;
  }
}
/** Play notes [[startSec, freq, lengthSec], ...] at the alarm volume. */
function playNotes(notes, scale = 1) {
  const level = alarmLevel() * scale;
  if (!level) return;
  unlockAudio();
  if (!audio) return;
  try {
    // a limiter lets the tones be loud without crackling
    const limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 12;
    limiter.connect(audio.destination);
    const t0 = audio.currentTime + 0.02;
    for (const [at, f, len] of notes) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = level >= 0.9 ? "square" : "triangle"; // square sounds much louder at the same level
      osc.frequency.value = f;
      // short fade in and out so each tone is a clean beep
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(level, t0 + at + 0.01);
      gain.gain.setValueAtTime(level, t0 + at + len - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(limiter);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.02);
    }
  } catch (_error) {
    /* no sound */
  }
}
/** Rest is over: three rising three-tone chirps, about two seconds. */
function beep() {
  const notes = [];
  for (let r = 0; r < 3; r += 1) {
    [880, 1175, 1568].forEach((f, i) => notes.push([r * 0.7 + i * 0.16, f, 0.14]));
  }
  playNotes(notes);
}
// ---- alarm that still rings with the screen off or in another app ---------------------
// A phone stops a page's timers in the background, but keeps playing its sound. So when a
// rest starts, the page makes one sound file: silence for the whole rest, then the 3·2·1
// ticks and the alarm, and starts playing it. It rings on time even if the page is asleep.
const restSound = new Audio();
let restSoundUrl = null;

function buildAlarmWav(secondsLeft, level) {
  const rate = 8000;
  const end = Math.max(0, secondsLeft);
  const n = Math.ceil((end + 2.4) * rate);
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const text = (at, str) => [...str].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true); // 8-bit
  text(36, "data");
  v.setUint32(40, n, true);
  const pcm = new Uint8Array(buf, 44);
  pcm.fill(128); // silence
  const drive = 0.6 + level * 1.4; // louder levels are driven harder (clipped, brighter)
  const tone = (at, f, len, amp) => {
    if (at < 0) return;
    const start = Math.round(at * rate);
    const count = Math.round(len * rate);
    for (let i = 0; i < count && start + i < n; i += 1) {
      const t = i / rate;
      const fade = Math.min(1, i / 40, (count - i) / 40);
      let x = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * 3 * f * t);
      x = Math.max(-1, Math.min(1, x * drive)) * amp * fade;
      pcm[start + i] = Math.round(128 + x * 127);
    }
  };
  for (const k of [3, 2, 1]) if (end - k >= 0.2) tone(end - k, 1046, 0.09, 0.6 * level);
  for (let r = 0; r < 3; r += 1) [880, 1175, 1568].forEach((f, i) => tone(end + r * 0.7 + i * 0.16, f, 0.14, level));
  return new Blob([buf], { type: "audio/wav" });
}

function playRestSound(secondsLeft) {
  stopRestSound();
  const level = alarmLevel();
  if (!level || !state.data.settings.bgAlarm || !state.rest) return;
  try {
    restSoundUrl = URL.createObjectURL(buildAlarmWav(secondsLeft, level));
    restSound.src = restSoundUrl;
    restSound.volume = 1;
    const rest = state.rest;
    restSound.play().then(
      () => {
        if (state.rest === rest) rest.bg = true;
      },
      () => {
        if (state.rest === rest) rest.bg = false; // could not play: the page beeps instead
      },
    );
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: "휴식 타이머", artist: "AI 운동 기록" });
      navigator.mediaSession.setActionHandler("pause", () => stopRest());
      navigator.mediaSession.setActionHandler("stop", () => stopRest());
    }
  } catch (_error) {
    /* the page beeps instead */
  }
}

function stopRestSound() {
  if (state.rest) state.rest.bg = false;
  restSound.pause();
  restSound.removeAttribute("src");
  restSound.load();
  if (restSoundUrl) URL.revokeObjectURL(restSoundUrl);
  restSoundUrl = null;
}

/** 3, 2, 1 seconds left: one short tick each. */
const tick = () => playNotes([[0, 1046, 0.09]], 0.6);

$("rest-time").addEventListener("click", openRestNow);
$("rest-bar").addEventListener("click", (event) => {
  const b = event.target.closest("[data-rest]");
  if (!b || !state.rest) return;
  if (b.dataset.rest === "skip") return stopRest();
  const delta = Number(b.dataset.rest);
  state.rest.end += delta * 1000;
  state.rest.total = Math.max(5, state.rest.total + delta);
  state.rest.alerted = state.rest.end <= Date.now();
  if (!state.rest.alerted) playRestSound((state.rest.end - Date.now()) / 1000);
  else stopRestSound();
  tickRest();
});

// ---- exercise picker ----------------------------------------------------------
function openSheet(html, size = "") {
  if (!html.includes("filter-row")) sheetBody.classList.remove("filters-open");
  sheetBody.innerHTML = html;
  sheet.classList.toggle("tall", size === "tall");
  if (!sheet.open) sheet.showModal();
}
function closeSheet() {
  if (sheet.open) sheet.close();
}
sheet.addEventListener("click", (event) => {
  if (event.target === sheet) closeSheet(); // tap outside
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

function moveExercise(dir) {
  const list = cur()?.exercises;
  const i = state.menuEi;
  if (!list || !list[i + dir]) return;
  [list[i], list[i + dir]] = [list[i + dir], list[i]];
  persist(true);
  closeSheet();
  render();
}

function openPicker(target = "workout", keep = []) {
  state.pickTarget = target;
  state.pickSelected = [...keep];
  openSheet(`
    <div class="picker-top">
      <button class="btn small icon" type="button" data-sheet="close" aria-label="닫기">‹</button>
      <input type="search" id="pick-search" placeholder="종목 검색 (예: 벤치, 스쿼트)" autocomplete="off">
      <button class="btn small icon filter-toggle" type="button" data-sheet="pick-filters" aria-label="필터 (즐겨찾기·최근·장비)" aria-expanded="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg></button>
      <button class="btn small icon" type="button" data-sheet="manage" aria-label="운동 종류 관리">⚙</button>
    </div>
    <div class="filter-row r1" id="pick-row1"></div>
    <div class="filter-row r2" id="pick-row2"></div>
    <div class="filter-row r3" id="pick-row3"></div>
    <button class="add-custom" type="button" data-sheet="new-from-picker"><span>+</span> 커스텀 운동 추가</button>
    <div class="pick-scroll" id="pick-scroll">
      <div class="pick-rows" id="pick-list"></div>
      <button class="to-top" type="button" id="pick-top" aria-label="맨 위로" hidden>↑</button>
    </div>
    <div class="pick-bottom"><button class="btn primary pick-add" type="button" data-sheet="add-selected" id="pick-add" hidden></button>
      <button class="btn pick-undo" type="button" data-sheet="pick-undo" id="pick-undo" hidden aria-label="마지막 선택 취소">↺</button></div>`, "tall");
  renderPickFilters();
  renderPickList();
  $("pick-scroll").addEventListener("scroll", (e) => ($("pick-top").hidden = e.target.scrollTop < 400));
}

function renderPickFilters() {
  const row1 = [
    ["전체", "전체"], ["fav", "좋아하는"], ["freq", "자주하는"], ["recent", "최근"], ["mine", "커스텀"],
    ...folders().map((f) => [`f:${f.id}`, `${folderIcon(f)}${esc(f.name)}`]),
  ];
  if (!row1.some(([v]) => v === state.pickPart)) state.pickPart = "전체";
  const chips = (row, current, attr) =>
    row.map(([v, t]) => `<button type="button" class="${v === current ? "on" : ""}" data-${attr}="${esc(v)}">${t}</button>`).join("");
  $("pick-row1").innerHTML = chips(row1, state.pickPart, "part");
  $("pick-row2").innerHTML = chips(["전체", ...Object.keys(MUSCLE_GROUPS)].map((g) => [g, g]), state.pickMuscle, "muscle-group");
  $("pick-row3").innerHTML = chips(["전체", ...EQUIPMENT].map((g) => [g, g]), state.pickEq, "eq");
  markFilters(["pick-row1", state.pickPart !== "전체"], ["pick-row3", state.pickEq !== "전체"]);
}

/** Gemini UI spec: one filter line (부위) shows; the others open with 필터 — or stay
 * in view while one of them is chosen, so a filter never hides itself. */
function markFilters(...rows) {
  let any = false;
  for (const [id, active] of rows) {
    $(id)?.classList.toggle("active", active);
    any ||= active;
  }
  sheetBody.querySelector(".filter-toggle")?.classList.toggle("dot", any);
}

/** When each exercise was last done (ms), from finished workouts. */
function lastDone() {
  const at = new Map();
  for (const w of state.data.workouts) {
    for (const e of w.exercises) at.set(e.exId, Math.max(at.get(e.exId) || 0, w.start));
  }
  return at;
}
const isFavorite = (id) => (state.data.favorites || []).includes(id);

function renderPickList() {
  const q = ($("pick-search")?.value || "").replace(/\s/g, "").toLowerCase();
  const used = usage();
  const recent = lastDone();
  const mode = state.pickPart;
  let list = exList()
    .filter((e) => !e.hidden)
    .filter((e) => !q || e.name.replace(/\s/g, "").toLowerCase().includes(q))
    .filter((e) => inMuscleGroup(e, state.pickMuscle))
    .filter((e) => state.pickEq === "전체" || (e.eq ?? "기타") === state.pickEq);
  if (!q) {
    if (mode === "fav") list = list.filter((e) => isFavorite(e.id));
    else if (mode === "freq") list = list.filter((e) => used.get(e.id));
    else if (mode === "recent") list = list.filter((e) => recent.get(e.id));
    else if (mode === "mine") list = list.filter((e) => e.mine);
    else if (mode.startsWith("f:")) list = list.filter((e) => folders().find((f) => `f:${f.id}` === mode)?.exIds.includes(e.id));
  }
  list.sort((a, b) =>
    mode === "recent" ? (recent.get(b.id) || 0) - (recent.get(a.id) || 0)
      : (isFavorite(b.id) - isFavorite(a.id)) || (used.get(b.id) || 0) - (used.get(a.id) || 0));
  const names = (ms) => ms.map((m) => MUSCLES[m]?.name ?? m).join(", ");
  const empty = {
    fav: "♡를 눌러 자주 쓰는 운동을 모아 보세요.",
    freq: "기록한 운동이 여기에 모여요.",
    recent: "최근에 한 운동이 여기에 나와요.",
    mine: "'커스텀 운동 추가'로 나만의 운동을 만들어 보세요.",
  };
  $("pick-list").innerHTML = list.length
    ? list
        .map((e) => {
          // the same exercise can be picked more than once (e.g. bench for upper and lower chest):
          // every place it takes in the order shows as its own number
          const orders = state.pickSelected.flatMap((id, i) => (id === e.id ? [i] : []));
          const order = orders.length ? orders[0] : -1;
          return `<div class="pick-row ${order >= 0 ? "picked" : ""}" data-pick="${esc(e.id)}">
            <button type="button" class="fav ${isFavorite(e.id) ? "on" : ""}" data-fav="${esc(e.id)}" aria-label="좋아하는 운동">${isFavorite(e.id) ? "♥" : "♡"}</button>
            <span class="pick-thumb">${thumb(e)}</span>
            <span class="pick-text"><b>${esc(e.name)}${e.camera ? `<span class="cam-badge" title="AI 카메라 지원"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg></span>` : ""}</b>
              <small>${names(e.primary) || "근육 정보 없음"}${e.secondary.length ? ` <i>· ${names(e.secondary)}</i>` : ""}</small>
              ${(() => { const m = mode.startsWith("f:") ? machineFor(folders().find((f) => `f:${f.id}` === mode), e.id) : null; return m ? `<small class="meta machine-meta">${m.photo ? `<img src="${m.photo}" alt="">` : "🏋"} ${esc(m.name || "기계 사진 있음")}</small>` : `<small class="meta">${esc(e.eq ?? "기타")}${used.get(e.id) ? ` · ${used.get(e.id)}번` : ""}</small>`; })()}
              ${orders.length ? `<span class="pick-orders">${orders.map((i) => `<b class="pick-order" data-unpick="${i}" title="눌러서 이 순서 빼기">#${i + 1} <i>✕</i></b>`).join("")}</span>` : ""}</span>
            <button type="button" class="more" data-edit="${esc(e.id)}" aria-label="수정·폴더·숨기기">⋯</button>
          </div>`;
        })
        .join("")
    : `<p class="muted pick-empty">${q ? "찾는 종목이 없어요. '커스텀 운동 추가'로 만들어 보세요." : mode.startsWith("f:") ? "이 폴더가 비어 있어요. ⚙ → 폴더를 고르고 운동을 눌러 담아 보세요." : empty[mode] || "해당하는 종목이 없어요."}</p>`;
  renderPickAdd();
}

function renderPickAdd() {
  const btn = $("pick-add");
  if (!btn) return;
  const n = state.pickSelected.length;
  btn.hidden = n === 0;
  $("pick-undo").hidden = n === 0;
  btn.textContent = state.pickTarget === "routine" ? `루틴에 ${n}개 담기` : `＋ ${n} 운동 추가`;
}

/** Tap an exercise: it goes to the end of the order — again if it is already there. */
function togglePick(id) {
  const before = state.pickSelected.filter((x) => x === id).length;
  state.pickSelected.push(id);
  if (before) toast(`${exName(id)}을(를) 한 번 더 담았어요 (${before + 1}번째) · 숫자를 누르면 빠져요`);
  renderPickList();
}

function addSelected() {
  if (state.pickTarget === "routine") {
    state.routineDraft.exIds.push(...state.pickSelected);
    state.pickSelected = [];
    return openRoutineEditor();
  }
  if (!cur()) state.data.workouts.push({ id: newId(), start: Date.now(), end: null, note: "", planned: true, ...gymInit(), exercises: [] });
  const ids = [...state.pickSelected];
  state.pickSelected = [];
  ids.forEach((id, i) => addExercise(id, i === ids.length - 1));
}

/** How many workouts used each exercise. */
function usage() {
  const used = new Map();
  for (const w of state.data.workouts) for (const e of w.exercises) used.set(e.exId, (used.get(e.exId) || 0) + 1);
  return used;
}

// ---- exercise management (add / edit / hide / delete) ------------------------------
/**
 * 운동 종류 관리, laid out like the picker: search, filter rows (전체 · 커스텀 · 숨김 · folders),
 * muscle group and equipment rows, then the list. With a folder chosen, tapping an exercise
 * puts it in or takes it out of that folder right away.
 */
function openManage(fromPicker) {
  if (fromPicker !== undefined) state.manageFromPicker = fromPicker;
  openSheet(`
    <div class="picker-top two">
      <button class="btn small icon" type="button" data-sheet="manage-back" aria-label="뒤로">‹</button>
      <input type="search" id="manage-search" placeholder="종목 검색 (예: 벤치, 스쿼트)" autocomplete="off">
      <button class="btn small icon filter-toggle" type="button" data-sheet="pick-filters" aria-label="필터 (장비)" aria-expanded="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg></button>
    </div>
    <div class="filter-row r1" id="manage-row1"></div>
    <div class="filter-row r2" id="manage-row2"></div>
    <div class="filter-row r3" id="manage-row3"></div>
    <div id="folder-bar"></div>
    <button class="add-custom" type="button" data-sheet="new"><span>+</span> 커스텀 운동 추가</button>
    <div class="pick-scroll" id="manage-scroll"><div class="pick-rows" id="manage-list"></div></div>`, "tall");
  renderManageFilters();
  renderManageList();
}

const manageFolder = () => (state.managePart.startsWith("f:") ? folders().find((f) => `f:${f.id}` === state.managePart) : null);

function renderManageFilters() {
  const row1 = [["전체", "전체"], ["mine", "커스텀"], ["hidden", "숨김"], ...folders().map((f) => [`f:${f.id}`, `${folderIcon(f)}${esc(f.name)}`])];
  if (!row1.some(([v]) => v === state.managePart)) state.managePart = "전체";
  const chips = (row, current, attr) =>
    row.map(([v, t]) => `<button type="button" class="${v === current ? "on" : ""}" data-${attr}="${esc(v)}">${t}</button>`).join("");
  $("manage-row1").innerHTML = chips(row1, state.managePart, "mpart") + `<button type="button" class="new-folder" data-sheet="new-folder">＋ 폴더</button>`;
  $("manage-row2").innerHTML = chips(["전체", ...Object.keys(MUSCLE_GROUPS)].map((g) => [g, g]), state.pickMuscle, "muscle-group");
  $("manage-row3").innerHTML = chips(["전체", ...EQUIPMENT].map((g) => [g, g]), state.pickEq, "eq");
  markFilters(["manage-row3", state.pickEq !== "전체"]);
  const f = manageFolder();
  $("manage-list")?.style.setProperty("--fc", folderColor(f));
  $("folder-bar").innerHTML = f
    ? `<div class="folder-bar" style="--fc:${esc(folderColor(f))}">
        <span class="folder-ic" style="color:${esc(folderColor(f))}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></span>
        <div class="grow folder-info">
          <div class="folder-title-line"><b>${esc(f.name)}</b><span class="folder-cnt">${f.exIds.length}종목</span></div>
          <small class="muted">${f.gear?.length ? `기구 ${f.gear.length}개 · 목록을 탭해 담거나 빼요` : "목록을 탭해 폴더에 담거나 뺍니다"}</small>
        </div>
        <div class="folder-acts">
          <button type="button" class="chip folder-filter-btn" data-sheet="folder-gear">기구</button>
          <button type="button" class="chip folder-filter-btn ${state.folderOnly ? "on" : ""}" data-sheet="folder-only">담은 것만</button>
          <button class="btn small icon folder-ic-btn" type="button" data-sheet="rename-folder" aria-label="폴더 이름 바꾸기">✎</button>
          <button class="btn small icon danger folder-ic-btn" type="button" data-sheet="delete-folder" aria-label="폴더 삭제">🗑</button>
        </div>
      </div>`
    : "";
}

function renderManageList() {
  const q = ($("manage-search")?.value || "").replace(/\s/g, "").toLowerCase();
  const used = usage();
  const mode = state.managePart;
  const folder = manageFolder();
  let list = exList()
    .filter((e) => !(e.mine && e.deleted))
    .filter((e) => (mode === "hidden" ? e.hidden : !e.hidden))
    .filter((e) => !q || e.name.replace(/\s/g, "").toLowerCase().includes(q))
    .filter((e) => inMuscleGroup(e, state.pickMuscle))
    .filter((e) => state.pickEq === "전체" || (e.eq ?? "기타") === state.pickEq);
  if (mode === "mine") list = list.filter((e) => e.mine);
  if (folder) {
    const inside = new Set(folder.exIds);
    if (state.folderOnly) list = list.filter((e) => inside.has(e.id));
  }
  const names = (ms) => ms.map((m) => MUSCLES[m]?.name ?? m).join(", ");
  $("manage-list").innerHTML = list.length
    ? list
        .map((e) => {
          const tags = [e.mine ? "커스텀" : "", e.edited ? "수정됨" : "", e.hidden ? "숨김" : ""].filter(Boolean);
          const inF = folder?.exIds.includes(e.id);
          return `<div class="pick-row ${folder ? "" : "plain"} ${inF ? "picked" : ""}" ${folder ? `data-fx="${esc(e.id)}"` : `data-edit="${esc(e.id)}"`}>
            ${folder ? `<span class="fx-check ${inF ? "on" : ""}">${inF ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>` : ""}</span>` : ""}
            <span class="pick-thumb">${thumb(e)}</span>
            <span class="pick-text"><b>${esc(e.name)}${e.camera ? `<span class="cam-badge" title="AI 카메라 지원"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg></span>` : ""}</b>
              <small>${names(e.primary) || "근육 정보 없음"}${e.secondary.length ? ` <i>· ${names(e.secondary)}</i>` : ""}</small>
              <small class="meta">${esc(e.eq ?? "기타")}${used.get(e.id) ? ` · ${used.get(e.id)}번` : ""}${tags.length ? ` · ${tags.join(" · ")}` : ""}</small></span>
            <button type="button" class="more" data-edit="${esc(e.id)}" aria-label="수정·숨기기">⋯</button>
          </div>`;
        })
        .join("")
    : `<p class="muted pick-empty">${
        mode === "hidden" ? "숨긴 운동이 없어요." : mode === "mine" ? "'커스텀 운동 추가'로 나만의 운동을 만들어 보세요." : folder && state.folderOnly ? "이 폴더가 비어 있어요. '담은 것만'을 끄고 운동을 눌러 담아 보세요." : "해당하는 종목이 없어요."}</p>`;
}

/** Put exercise id in the chosen folder, or take it out. */
function toggleFolderExercise(id) {
  const f = manageFolder();
  if (!f) return;
  const i = f.exIds.indexOf(id);
  i >= 0 ? f.exIds.splice(i, 1) : f.exIds.push(id);
  persist(true);
  renderManageFilters();
  renderManageList();
}

const KINDS = [["weight", "무게 × 횟수"], ["reps", "오직 횟수만"], ["time", "오직 시간만"]];

/**
 * Form for a new exercise (id null) or an existing one, laid out like the custom-exercise
 * screen: motion picture on top, then name, category, record type and muscles. Opening it
 * again with no id argument redraws the form being edited (after picking a motion etc.).
 */
function openExerciseForm(id, from = "manage") {
  if (id !== undefined) {
    const e = id ? exOf(id) : null;
    state.form = {
      id,
      from,
      pendingMedia: null,
      panel: null,
      values: {
        name: e?.name ?? "",
        eq: e?.eq ?? (state.pickEq !== "전체" ? state.pickEq : "기타"),
        kind: e?.kind ?? "weight",
        primary: [...(e?.primary ?? [])],
        secondary: [...(e?.secondary ?? [])],
        imgFrom: e?.imgFrom ?? null,
        folders: folders().filter((f) => (id ? f.exIds.includes(id) : [state.pickPart, from === "manage" ? state.managePart : ""].includes(`f:${f.id}`))).map((f) => f.id),
      },
    };
  }
  const { id: fid, values: v, panel } = state.form;
  const e = fid ? exOf(fid) : null;
  const original = fid ? builtInExercise(fid) : null;
  const used = fid ? usage().get(fid) || 0 : 0;
  const names = (ms) => ms.map((m) => MUSCLES[m]?.name ?? m).join(", ");
  const draft = { id: fid, img: original?.img, imgFrom: v.imgFrom };
  const hasPicture = (fid && mediaUrl(fid)) || v.imgFrom || original?.img || state.form.pendingMedia;
  const picture = state.form.pendingMedia
    ? `<span class="thumb motion-pic"><img src="${URL.createObjectURL(state.form.pendingMedia)}" alt=""></span>`
    : hasPicture ? thumb(draft, "thumb motion-pic") : `<span class="motion-empty"><b>＋</b>사진·모션 추가</span>`;
  // ⋯ menu: the rarely used and the hard-to-undo (restore defaults, delete)
  const menu = [];
  if (fid && original && e.edited) menu.push(`<button type="button" class="opt" data-sheet="restore"><i class="ic">↺</i>기본값으로 되돌리기</button>`);
  if (fid && e.mine) menu.push(`<button type="button" class="opt danger" data-sheet="delete-exercise"><i class="ic">🗑</i>이 운동 삭제</button>`);
  const hideBtn = !fid ? "" : e.hidden
    ? `<button class="btn ghost-wide" type="button" data-sheet="unhide">${ICON.eye}다시 보이기</button>`
    : original ? `<button class="btn ghost-wide" type="button" data-sheet="hide">${ICON.eyeOff}숨기기</button>` : "";
  const card = (panelKey, icon, label, value, empty) => `<button type="button" class="field-card ${empty ? "empty" : ""}" data-panel="${panelKey}">
      <span class="fc-label">${icon}${label}</span><span class="fc-value">${value}</span><span class="fc-chev">›</span></button>`;

  // bottom list for the field being chosen
  const radio = (list, current, key) =>
    list.map(([val, text]) => `<button type="button" class="opt ${val === current ? "on" : ""}" data-opt="${key}" data-v="${esc(val)}"><i></i>${text}</button>`).join("");
  const checks = (key, chosen) =>
    Object.entries(MUSCLES).map(([m, info]) => `<button type="button" class="opt ${chosen.includes(m) ? "on" : ""}" data-opt="${key}" data-v="${m}"><i class="box"></i>${info.name}</button>`).join("");
  const panels = {
    eq: ["카테고리", radio(EQUIPMENT.map((q) => [q, q]), v.eq, "eq")],
    kind: ["기록 방식", radio(KINDS, v.kind, "kind")],
    primary: ["주 근육 (피로도 1세트)", checks("primary", v.primary)],
    secondary: ["보조 근육 (피로도 0.5세트)", checks("secondary", v.secondary)],
    more: ["더 보기", menu.join("")],
    folders: ["폴더", folders().map((f) => `<button type="button" class="opt ${v.folders.includes(f.id) ? "on" : ""}" data-opt="folders" data-v="${esc(f.id)}"><i class="box"></i>${esc(f.name)}</button>`).join("")],
    "motion-list": ["비슷한 운동 모션 고르기", `<input type="search" id="motion-search" placeholder="검색 (예: 로우)" autocomplete="off" value="${esc(state.form.motionQuery ?? "")}"><div id="motion-rows">${motionRows()}</div>`],
    motion: ["비슷한 운동 모션 추가", `
      <button type="button" class="opt" data-sheet="motion-list"><i class="ic">☰</i>운동 목록에서 고르기</button>
      <button type="button" class="opt" data-sheet="pick-media"><i class="ic">🖼</i>갤러리 (사진·GIF)</button>
      ${(fid && mediaUrl(fid)) || v.imgFrom || state.form.pendingMedia ? `<button type="button" class="opt danger" data-sheet="remove-picture"><i class="ic">✕</i>그림 지우기</button>` : ""}`],
  };
  openSheet(`
    <div class="form-top form-top-v2"><button class="btn small icon" type="button" data-sheet="form-back" aria-label="뒤로">‹</button>
      <h2>${fid ? "운동 수정" : "커스텀 운동 추가"}</h2>
      ${menu.length ? `<button class="btn small icon" type="button" data-panel="more" aria-label="더 보기">⋯</button>` : `<span class="form-top-pad"></span>`}</div>
    <button type="button" class="motion-slot motion-slot-v2 ${hasPicture ? "" : "is-empty"}" data-panel="motion">${picture}${hasPicture ? `<span class="photo-chip">${ICON.photo}사진 변경</span>` : ""}</button>
    <input type="file" id="media-file" accept="image/*" hidden>
    <label class="name-card"><span class="fc-label">운동 이름</span>
      <input type="text" id="ex-name" placeholder="예: 케이블 체스트 프레스" maxlength="40" value="${esc(v.name)}"><span class="name-pen" aria-hidden="true">${ICON.pen}</span></label>
    <div class="card-grid">
      ${card("eq", ICON.dumbbell, "카테고리", esc(v.eq))}
      ${card("kind", ICON.weight, "기록 방식", KINDS.find(([k]) => k === v.kind)?.[1] ?? "")}
      ${card("primary", ICON.target, "주 근육", v.primary.length ? esc(names(v.primary)) : "눌러서 고르기", !v.primary.length)}
      ${card("secondary", ICON.arm, "보조 근육", v.secondary.length ? esc(names(v.secondary)) : "없음", false)}
      ${folders().length ? `<div class="card-wide">${card("folders", ICON.folder, "폴더", v.folders.length ? esc(folders().filter((f) => v.folders.includes(f.id)).map((f) => f.name).join(", ")) : "담지 않음", false)}</div>` : ""}
    </div>
    ${used && fid ? `<p class="legend">이 종목은 ${used}번 기록돼 있어요. 바꾸면 지난 기록의 이름·피로도 계산에도 반영돼요.</p>` : ""}
    <button class="btn primary big-start" type="button" data-sheet="save-exercise">${fid ? "저장하기" : "추가하기"}</button>
    ${hideBtn}
    ${panel ? `<div class="panel-backdrop" data-panel-close></div><div class="bottom-panel"><div class="grip"></div><h3>${panels[panel][0]}</h3><div class="opts">${panels[panel][1]}</div>
      ${["primary", "secondary", "folders"].includes(panel) ? `<button class="btn primary" type="button" data-panel-close>완료</button>` : ""}</div>` : ""}`, "tall");
}

const SVG = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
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

/** Built-in exercises that have photos, for "비슷한 운동 모션". */
function motionRows() {
  const q = (state.form?.motionQuery ?? "").replace(/\s/g, "");
  return exList()
    .filter((e) => e.img && !e.mine && (!q || e.name.replace(/\s/g, "").includes(q)))
    .map((e) => `<button type="button" class="motion-row ${state.form.values.imgFrom === e.id ? "on" : ""}" data-motion="${e.id}">${thumb({ img: e.img }, "thumb")}<span>${esc(e.name)}</span></button>`)
    .join("");
}

/** Where "뒤로" (or finishing) on the exercise form goes. */
function backFromForm(addId) {
  const f = state.form || {};
  if (f.from === "picker") return openPicker(f.target ?? state.pickTarget, addId ? [...(f.keep ?? []), addId] : f.keep ?? []);
  openManage();
}

/** Keep what was typed when the form is redrawn. */
function keepFormName() {
  const input = $("ex-name");
  if (input && state.form) state.form.values.name = input.value;
}

function onFormOption(key, value) {
  const v = state.form.values;
  if (key === "eq" || key === "kind") {
    v[key] = value;
    state.form.panel = null;
  } else {
    const list = v[key];
    const i = list.indexOf(value);
    i >= 0 ? list.splice(i, 1) : list.push(value);
    if (key === "primary") v.secondary = v.secondary.filter((m) => m !== value);
    if (key === "secondary") v.primary = v.primary.filter((m) => m !== value);
  }
  openExerciseForm();
}

/** Put the chosen folders' membership for exercise id. */
function saveFolders(id) {
  const chosen = new Set(state.form?.values?.folders ?? []);
  for (const f of folders()) {
    const has = f.exIds.includes(id);
    if (chosen.has(f.id) && !has) f.exIds.push(id);
    if (!chosen.has(f.id) && has) f.exIds = f.exIds.filter((x) => x !== id);
  }
}

async function onMediaChosen(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) return toast("사진이나 GIF 파일을 골라 주세요");
  if (file.size > 8 * 1024 * 1024) return toast("8MB보다 작은 파일을 골라 주세요");
  const { id } = state.form || {};
  if (!id) {
    // new exercise: keep it until "저장"
    keepFormName();
    state.form.pendingMedia = file;
    state.form.panel = null;
    openExerciseForm();
    return toast("추가하면 함께 저장돼요");
  }
  try {
    keepFormName();
    await putMedia(id, file);
    toast("사진을 저장했어요");
    render();
    state.form.panel = null;
    openExerciseForm();
  } catch (_error) {
    toast("사진을 저장하지 못했어요");
  }
}

function readExerciseForm() {
  keepFormName();
  const v = state.form.values;
  return {
    name: v.name.trim(),
    part: partFor(v.primary, v.eq),
    eq: v.eq,
    kind: v.kind,
    primary: [...v.primary],
    secondary: [...v.secondary],
    imgFrom: v.imgFrom || undefined,
  };
}

async function saveExercise() {
  const { id } = state.form || {};
  const values = readExerciseForm();
  if (!values.name) return toast("이름을 입력해 주세요");
  const clash = exList().find((e) => e.id !== id && !e.deleted && e.name.replace(/\s/g, "") === values.name.replace(/\s/g, ""));
  if (clash && !(await askConfirm(`'${clash.name}'이(가) 이미 있어요. 그래도 저장할까요?`))) return;
  if (!id) {
    const exercise = { id: `custom-${newId()}`, ...values };
    state.data.customExercises.push(exercise);
    saveFolders(exercise.id);
    if (state.form.pendingMedia) putMedia(exercise.id, state.form.pendingMedia).then(render, () => toast("사진을 저장하지 못했어요"));
    persist(true);
    toast("새 운동을 만들었어요");
    return backFromForm(exercise.id);
  }
  const own = state.data.customExercises.find((e) => e.id === id);
  if (own) {
    Object.assign(own, values);
  } else {
    // built-in: keep only what differs from the original
    const original = builtInExercise(id);
    const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const edit = {};
    for (const key of ["name", "part", "kind", "eq", "imgFrom"]) if ((values[key] ?? null) !== (original[key] ?? null)) edit[key] = values[key];
    for (const key of ["primary", "secondary"]) if (!same(values[key], original[key])) edit[key] = values[key];
    if (Object.keys(edit).length) state.data.exerciseEdits[id] = edit;
    else delete state.data.exerciseEdits[id];
  }
  saveFolders(id);
  persist(true);
  toast("저장했어요");
  render();
  backFromForm();
}

function setHidden(hide) {
  const { id } = state.form || {};
  if (!id) return;
  const hidden = new Set(state.data.hiddenExercises);
  hide ? hidden.add(id) : hidden.delete(id);
  state.data.hiddenExercises = [...hidden];
  const own = state.data.customExercises.find((e) => e.id === id);
  if (own && !hide) delete own.deleted;
  persist(true);
  toast(hide ? "숨겼어요. 관리 화면의 '숨김'에서 다시 보이게 할 수 있어요" : "다시 보이게 했어요", 3500);
  backFromForm();
}

async function restoreDefault() {
  const { id } = state.form || {};
  if (!id || !(await askConfirm("이 종목을 처음 설정(이름·부위·근육)으로 되돌릴까요?"))) return;
  delete state.data.exerciseEdits[id];
  persist(true);
  render();
  toast("기본값으로 되돌렸어요");
  openExerciseForm(id, state.form.from);
}

async function deleteExercise() {
  const { id } = state.form || {};
  const own = state.data.customExercises.find((e) => e.id === id);
  if (!own) return;
  const used = usage().get(id) || 0;
  if (used) {
    // keep it so old records still show its name, but remove it everywhere else
    if (!(await askConfirm(`'${own.name}'은(는) ${used}번 기록돼 있어요. 목록에서 지울까요? 지난 기록은 그대로 남아요.`))) return;
    own.deleted = true;
    state.data.hiddenExercises = [...new Set([...state.data.hiddenExercises, id])];
  } else {
    if (!(await askConfirm(`'${own.name}'을(를) 지울까요?`))) return;
    state.data.customExercises = state.data.customExercises.filter((e) => e !== own);
    state.data.hiddenExercises = state.data.hiddenExercises.filter((h) => h !== id);
  }
  persist(true);
  render();
  toast("지웠어요");
  backFromForm();
}


// ---- in-app text input (replaces the system prompt(): new/rename folder, rename workout) ----
const FOLDER_COLORS = ["#22c55e", "#3b82f6", "#a855f7", "#f59e0b", "#ef4444"];
const FOLDER_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.2l2 2.2h6.8A2.5 2.5 0 0 1 21 8.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>`;
const folderColor = (f) => f?.color || FOLDER_COLORS[0];
const folderIcon = (f) => `<span class="f-ic" style="color:${esc(folderColor(f))}">${FOLDER_SVG}</span>`;

// ---- gyms: a folder is a gym; a workout remembers where it was done ----------------
const gymOf = (w) => (w?.gymId ? folders().find((f) => f.id === w.gymId) ?? null : null);
/** Machines / cables: their numbers are compared within one gym. */
const gymScoped = (exId) => GYM_SCOPED_EQ.includes(exOf(exId)?.eq);
/** The gym to narrow an exercise's history to inside workout w (null = all gyms). */
const gymFor = (w, exId) => (gymScoped(exId) && gymOf(w) ? w.gymId : null);
/** A new workout starts at the last gym used. */
const gymInit = () => {
  const id = state.data.settings.lastGym;
  return id && folders().some((f) => f.id === id) ? { gymId: id } : {};
};
function setGym(w, id) {
  if (!w) return;
  if (id) w.gymId = id;
  else delete w.gymId;
  if (!w.end) state.data.settings.lastGym = id || null;
}
/** The machine a gym has for this exercise ({ gear, name, photo url }), if one was noted. */
const MACHINE_GEAR = (g) => g.startsWith("m-") || g === "cable";
function machineFor(f, exId) {
  if (!f?.machines) return null;
  const g = (GEAR_NEEDS[exId] || []).find(MACHINE_GEAR);
  const m = g && f.machines[g];
  if (!m) return null;
  return { gear: g, name: m.name || "", photo: m.photo ? mediaUrl(`m:${f.id}:${g}`) : null };
}
const gymChip = (w) => {
  const f = gymOf(w);
  return `<button type="button" class="gym-chip ${f ? "" : "none"}" data-action="gym" ${f ? `style="--fc:${esc(folderColor(f))}"` : ""}>
    <span class="gym-pin">${f ? folderIcon(f) : "📍"}</span>${f ? esc(f.name) : "헬스장 고르기"}<i>▾</i></button>`;
};

/** Pick one of a few options in an app-styled dialog; resolves the value or undefined. */
function askPick({ title, desc = "", options, current }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dialog";
    d.innerHTML = `<div class="ask-inner"><h2>${esc(title)}</h2>${desc ? `<p class="ask-desc">${esc(desc)}</p>` : ""}
      <div class="ask-list">${options.map((o, i) => `<button type="button" class="ask-opt ${o.v === current ? "on" : ""}" data-i="${i}">${o.icon ?? ""}<span>${esc(o.label)}</span>${o.v === current ? "<b>✓</b>" : ""}</button>`).join("")}</div>
      <div class="ask-actions one"><button type="button" class="btn ask-cancel">닫기</button></div></div>`;
    document.body.append(d);
    let result;
    d.querySelectorAll(".ask-opt").forEach((b) => b.addEventListener("click", () => { result = options[Number(b.dataset.i)].v; d.close(); }));
    d.querySelector(".ask-cancel").addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    d.showModal();
  });
}

async function chooseGym(w) {
  if (!w) return;
  if (!folders().length) return toast("종목 관리(⚙)에서 '＋ 폴더'로 헬스장을 먼저 만들어 주세요");
  const v = await askPick({
    title: "어느 헬스장인가요?",
    desc: "머신·케이블 기록은 헬스장별로 따로 쌓여요 (기계마다 무게 느낌이 달라서).",
    options: [...folders().map((f) => ({ v: f.id, label: f.name, icon: folderIcon(f) })), { v: "", label: "정하지 않음" }],
    current: w.gymId ?? "",
  });
  if (v === undefined) return;
  setGym(w, v);
  persist(true);
  render();
}

/**
 * Ask for a short text in an app-styled dialog. Resolves { text, color } or null (취소, back, outside tap).
 * `colors` adds a colour row (folders).
 */
function askText({ title, desc = "", value = "", placeholder = "", max = 15, ok = "확인", allowEmpty = false, colors = null, color = null, icon = "" }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dialog";
    let picked = color || colors?.[0] || null;
    d.innerHTML = `<form method="dialog" class="ask-inner">
      <h2>${icon ? `<span class="ask-ic" style="color:${esc(picked || "")}">${icon}</span>` : ""}${esc(title)}</h2>
      ${desc ? `<p class="ask-desc">${esc(desc)}</p>` : ""}
      <div class="ask-field"><input type="text" maxlength="${max}" placeholder="${esc(placeholder)}" value="${esc(value)}" enterkeyhint="done" autocomplete="off">
        <button type="button" class="ask-clear" aria-label="지우기">✕</button></div>
      <div class="ask-count"><span>0</span> / ${max}자</div>
      ${colors ? `<div class="ask-colors"><span>폴더 색상</span><div>${colors.map((c) => `<button type="button" class="ask-color${c === picked ? " on" : ""}" data-c="${c}" style="--c:${c}" aria-label="색 ${c}">${FOLDER_SVG}</button>`).join("")}</div></div>` : ""}
      <div class="ask-actions"><button type="button" class="btn ask-cancel">취소</button><button type="submit" class="btn primary ask-ok">${esc(ok)}</button></div>
    </form>`;
    document.body.append(d);
    const input = d.querySelector("input"), okBtn = d.querySelector(".ask-ok"), count = d.querySelector(".ask-count span");
    const sync = () => {
      count.textContent = [...input.value].length;
      d.querySelector(".ask-clear").hidden = !input.value;
      okBtn.disabled = !allowEmpty && !input.value.trim();
    };
    let result = null;
    input.addEventListener("input", sync);
    d.querySelector(".ask-clear").addEventListener("click", () => { input.value = ""; sync(); input.focus(); });
    d.querySelector(".ask-cancel").addEventListener("click", () => d.close());
    d.querySelectorAll(".ask-color").forEach((b) => b.addEventListener("click", () => {
      picked = b.dataset.c;
      d.querySelectorAll(".ask-color").forEach((x) => x.classList.toggle("on", x === b));
      const ic = d.querySelector(".ask-ic");
      if (ic) ic.style.color = picked;
    }));
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.querySelector("form").addEventListener("submit", (e) => {
      if (okBtn.disabled) return e.preventDefault();
      result = { text: input.value.trim(), color: picked };
    });
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    sync();
    d.showModal();
    setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 50);
  });
}

// ---- folders (e.g. one per gym) ----------------------------------------------
async function newFolder() {
  const res = await askText({ title: "새 폴더 만들기", desc: "운동을 묶어서 관리할 폴더 이름을 입력해 주세요.", placeholder: "예: 회사 헬스장, OO헬스 강남점", max: 15, ok: "만들기", colors: FOLDER_COLORS, icon: FOLDER_SVG });
  if (!res?.text) return;
  const f = { id: newId(), name: res.text.slice(0, 30), color: res.color, exIds: [] };
  const picked = await askGear(f);
  if (picked) {
    f.gear = picked.gear;
    f.exIds = exercisesForGear(picked.gear);
    await saveMachines(f, picked);
  }
  state.data.folders.push(f);
  persist(true);
  state.managePart = `f:${f.id}`;
  state.folderOnly = false;
  if (!$("manage-list")) return openManage();
  state.folderOnly = Boolean(f.exIds.length);
  renderManageFilters();
  renderManageList();
  toast(f.exIds.length ? `${f.exIds.length}종목을 담았어요. 목록을 눌러 더하거나 빼요` : "이제 이 폴더에 넣을 운동을 눌러 담으세요");
}

/** Shrink a photo to at most 720 px on its long side as a JPEG (a machine photo, ~60–120 KB). */
async function shrinkPhoto(file, max = 720) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob((b) => r(b || file), "image/jpeg", 0.8));
  } catch (_e) {
    return file;
  }
}

/**
 * "이 헬스장에 있는 기구": tick what the gym has, and (optional) note each machine — a photo and
 * its model name, e.g. "해머스트렝스 45도". Resolves { gear, machines, photos } or null.
 * The count on the button is how many built-in exercises that gear allows.
 */
function askGear(f) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dialog gear-dialog";
    const sel = new Set(f.gear ?? ["body"]);
    const notes = Object.fromEntries(Object.entries(f.machines ?? {}).map(([g, m]) => [g, { name: m.name ?? "", photo: m.photo ? mediaUrl(`m:${f.id}:${g}`) : null }]));
    const photos = {}; // gear -> Blob (new) | null (removed)
    const dbs = new Set(f.dumbbells ?? []);
    const label = Object.fromEntries(GEAR_GROUPS.flatMap(([, items]) => items));
    const groupHtml = ([g, items]) => `<section class="gear-group" data-group="${esc(g)}"><b>${g} <span class="gear-count"></span></b><div>${items.map(([id, t]) => `<button type="button" class="gear-chip${sel.has(id) ? " on" : ""}" data-g="${id}" aria-pressed="${sel.has(id)}">${esc(t)}</button>`).join("")}</div></section>`;
    d.innerHTML = `<form method="dialog" class="gear-page">
      <header class="gear-top"><button type="button" class="gear-back ask-cancel" aria-label="뒤로">‹</button><h2>기구 선택</h2></header>
      <div class="gear-groups">
        <div class="gear-head"><span class="gear-tile" style="--fc:${esc(folderColor(f))}">${FOLDER_SVG}</span>
          <div><h3>${esc(f.name)}에 있는 기구</h3><p>고른 기구로 할 수 있는 운동을 폴더에 담아요. 담은 뒤에도 더하거나 뺄 수 있어요.</p></div></div>
        ${GEAR_GROUPS.map(groupHtml).join("")}
        <section class="db-notes" hidden><b>덤벨 무게 <small>(선택)</small></b><p>있는 무게를 적어 두면 AI 코치용 기록에 같이 들어가요.</p>
          <div class="db-fill"><input type="number" inputmode="decimal" class="db-from" placeholder="1" aria-label="시작 kg"><span>~</span><input type="number" inputmode="decimal" class="db-to" placeholder="10" aria-label="끝 kg"><span>kg,</span><input type="number" inputmode="decimal" class="db-step" placeholder="1" aria-label="간격 kg"><span>kg씩</span><button type="button" class="btn small db-add">채우기</button></div>
          <div class="db-chips"></div></section>
        <section class="machine-notes"><b>기계 사진·이름 <small>(선택)</small></b><p>헬스장마다 기계가 달라요. 사진과 이름을 남기면 운동할 때 보여요.</p><div class="mn-rows"></div></section>
      </div>
      <input type="file" accept="image/*" class="mn-file" hidden>
      <div class="ask-actions gear-foot"><button type="button" class="btn ask-cancel">${f.gear ? "취소" : "건너뛰기"}</button><button type="submit" class="btn primary ask-ok"></button></div>
    </form>`;
    document.body.append(d);
    const ok = d.querySelector(".ask-ok");
    const rows = () => {
      const list = [...sel].filter(MACHINE_GEAR);
      d.querySelector(".machine-notes").hidden = !list.length;
      d.querySelector(".mn-rows").innerHTML = list.map((g) => {
        const n = notes[g] ?? {};
        return `<div class="mn-row" data-g="${g}"><button type="button" class="mn-photo" aria-label="${esc(label[g])} 사진">${n.photo ? `<img src="${n.photo}" alt="">` : ICON.photo}</button>
          <label><small>${esc(label[g])}</small><input type="text" maxlength="40" placeholder="기계 이름 (예: 해머스트렝스)" value="${esc(n.name ?? "")}"></label>
          ${n.photo ? `<button type="button" class="mn-del" aria-label="사진 지우기">✕</button>` : ""}</div>`;
      }).join("");
    };
    const dbRows = () => {
      d.querySelector(".db-notes").hidden = !sel.has("dumbbell");
      const w = [...dbs].sort((a, b) => a - b);
      d.querySelector(".db-chips").innerHTML = w.length
        ? `${w.map((v) => `<button type="button" class="db-chip" data-kg="${v}" aria-label="${v}kg 빼기">${v}<i>✕</i></button>`).join("")}<span class="db-sum">${w.length}개 · ${esc(weightRanges(w))}</span><button type="button" class="db-clear">모두 지우기</button>`
        : `<span class="db-sum">예) 1~10kg 1kg씩 채우고, 12~40kg 2kg씩 한 번 더. 없는 무게는 눌러서 빼요.</span>`;
    };
    const sync = () => {
      dbRows();
      const n = exercisesForGear([...sel]).length;
      ok.textContent = `${n}종목 담기`;
      ok.disabled = !n && !f.gear;
      GEAR_GROUPS.forEach(([g, items], i) => {
        d.querySelectorAll(".gear-count")[i].textContent = `${items.filter(([id]) => sel.has(id)).length}/${items.length}`;
      });
    };
    d.querySelector(".gear-groups").addEventListener("input", (e) => {
      const row = e.target.closest(".mn-row");
      if (row) (notes[row.dataset.g] ??= {}).name = e.target.value;
    });
    let photoFor = null;
    d.querySelector(".gear-groups").addEventListener("click", (e) => {
      const chip = e.target.closest(".gear-chip");
      if (chip) {
        const id = chip.dataset.g;
        sel.has(id) ? sel.delete(id) : sel.add(id);
        chip.classList.toggle("on", sel.has(id));
        chip.setAttribute("aria-pressed", String(sel.has(id)));
        sync();
        if (MACHINE_GEAR(id)) rows();
        return;
      }
      if (e.target.closest(".db-add")) {
        const num = (c) => Number(d.querySelector(c).value || d.querySelector(c).placeholder);
        const add = weightRange(num(".db-from"), num(".db-to"), num(".db-step"));
        if (!add.length) return toast("시작·끝·간격을 확인해 주세요");
        add.forEach((v) => dbs.add(v));
        d.querySelector(".db-from").value = d.querySelector(".db-to").value = d.querySelector(".db-step").value = "";
        return dbRows();
      }
      const chipKg = e.target.closest(".db-chip");
      if (chipKg) {
        dbs.delete(Number(chipKg.dataset.kg));
        return dbRows();
      }
      if (e.target.closest(".db-clear")) {
        dbs.clear();
        return dbRows();
      }
      const row = e.target.closest(".mn-row");
      if (!row) return;
      if (e.target.closest(".mn-photo")) {
        photoFor = row.dataset.g;
        d.querySelector(".mn-file").click();
      } else if (e.target.closest(".mn-del")) {
        photos[row.dataset.g] = null;
        notes[row.dataset.g].photo = null;
        rows();
      }
    });
    d.querySelector(".mn-file").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file || !photoFor) return;
      const blob = await shrinkPhoto(file);
      photos[photoFor] = blob;
      (notes[photoFor] ??= {}).photo = URL.createObjectURL(blob);
      rows();
    });
    let result = null;
    d.querySelectorAll(".ask-cancel").forEach((b) => b.addEventListener("click", () => d.close()));
    d.querySelector("form").addEventListener("submit", () => {
      const machines = {};
      for (const g of [...sel].filter(MACHINE_GEAR)) {
        const n = notes[g] ?? {};
        const name = (n.name ?? "").trim().slice(0, 40);
        if (name || n.photo) machines[g] = { ...(name ? { name } : {}), ...(n.photo ? { photo: true } : {}) };
      }
      result = { gear: [...sel], machines, photos, dumbbells: sel.has("dumbbell") ? [...dbs].sort((a, b) => a - b) : [] };
    });
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    rows();
    sync();
    d.showModal();
  });
}

/** Store what askGear returned on the folder: machine notes, and the photos in media. */
async function saveMachines(f, res) {
  for (const [g, blob] of Object.entries(res.photos)) {
    try {
      if (blob) await putMedia(`m:${f.id}:${g}`, blob);
      else await deleteMedia(`m:${f.id}:${g}`);
    } catch (_e) {
      toast("기계 사진을 저장하지 못했어요");
    }
  }
  for (const g of Object.keys(f.machines ?? {})) if (!res.machines[g] && mediaUrl(`m:${f.id}:${g}`)) await deleteMedia(`m:${f.id}:${g}`).catch(() => {});
  if (Object.keys(res.machines).length) f.machines = res.machines;
  else delete f.machines;
  if (res.dumbbells?.length) f.dumbbells = res.dumbbells;
  else delete f.dumbbells;
}

/** Re-tick an existing folder's gear: add what it now allows, drop what only the old gear allowed. */
async function folderGear() {
  const f = manageFolder();
  if (!f) return;
  const res = await askGear(f);
  if (!res) return;
  const gear = res.gear;
  await saveMachines(f, res);
  const before = new Set(exercisesForGear(f.gear ?? []));
  const now = new Set(exercisesForGear(gear));
  const kept = f.exIds.filter((id) => now.has(id) || !before.has(id)); // hand-added ones stay
  const added = [...now].filter((id) => !kept.includes(id));
  const removed = f.exIds.length - kept.length;
  f.exIds = [...kept, ...added];
  f.gear = gear;
  persist(true);
  renderManageFilters();
  renderManageList();
  toast(`${added.length}종목 담고 ${removed}종목 뺐어요`);
}

async function renameFolder() {
  const f = manageFolder();
  if (!f) return;
  const res = await askText({ title: "폴더 바꾸기", value: f.name, placeholder: "폴더 이름", max: 15, ok: "저장", colors: FOLDER_COLORS, color: folderColor(f), icon: FOLDER_SVG });
  if (!res?.text) return;
  f.name = res.text.slice(0, 30);
  f.color = res.color;
  persist(true);
  renderManageFilters();
}

async function deleteFolder() {
  const f = manageFolder();
  if (!f || !(await askConfirm(`'${f.name}' 폴더를 지울까요? 안에 담긴 운동과 기록은 그대로예요.`))) return;
  state.data.folders = folders().filter((x) => x !== f);
  for (const g of Object.keys(f.machines ?? {})) deleteMedia(`m:${f.id}:${g}`).catch(() => {});
  if (state.data.settings.lastGym === f.id) state.data.settings.lastGym = null;
  state.managePart = "전체";
  persist(true);
  renderManageFilters();
  renderManageList();
}

/** Big picture of an exercise with its muscles. */
function showExercise(id) {
  const e = exOf(id);
  if (!e) return;
  const names = (list) => list.map((m) => MUSCLES[m]?.name ?? m).join(", ") || "-";
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card">
      <div class="grow">
        <span class="eyebrow">EXERCISE GUIDE · ${esc(e.eq ?? "기타")}</span>
        <h2>${esc(e.name)}</h2>
      </div>
      <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div class="ex-hero-frame">${thumb(e, "thumb hero")}</div>
    <div class="ex-muscle-grid">
      <div class="ex-m-card primary">
        <span class="ex-m-tag"><i class="dot-pri"></i>주동근 · 주로 쓰는 근육</span>
        <b>${esc(names(e.primary))}</b>
      </div>
      <div class="ex-m-card secondary">
        <span class="ex-m-tag"><i class="dot-sec"></i>보조근 · 보조 근육</span>
        <b>${esc(names(e.secondary))}</b>
      </div>
    </div>
    <button class="btn ex-edit-btn" type="button" data-edit="${esc(e.id)}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
      <span>이 운동 수정 · 사진 등록</span>
    </button>
    ${e.img && !mediaUrl(e.id) ? `<p class="legend ex-credit">사진 출처: free-exercise-db (퍼블릭 도메인)</p>` : ""}`);
}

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
  const actions = {
    close: () => (state.pickTarget === "routine" && $("pick-list") ? openRoutineEditor() : closeSheet()),
    picker: openPicker,
    manage: () => openManage(Boolean($("pick-list"))),
    "pick-filters": () => {
      const open = sheetBody.classList.toggle("filters-open");
      sheetBody.querySelector(".filter-toggle")?.setAttribute("aria-expanded", String(open));
    },
    "manage-back": () => (state.manageFromPicker ? openPicker(state.pickTarget, state.pickSelected ?? []) : closeSheet()),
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
      backFromForm();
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
      render();
      window.scrollTo(0, 0);
    },
    "w-result": () => {
      closeSheet();
      state.tab = "workout";
      setTab("workout");
      state.resultId = state.menuWid;
      render();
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
    "new-folder": newFolder,
    "folder-gear": folderGear,
    "delete-folder": deleteFolder,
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
    "sm-type": () => setMenuAction("sm-type"),
    "sm-grip": () => setMenuAction("sm-grip"),
    "sm-rir": () => setMenuAction("sm-rir"),
    "sm-rest": () => setMenuAction("sm-rest"),
    "sm-insert": () => setMenuAction("sm-insert"),
    "sm-delete": () => setMenuAction("sm-delete"),
    "alarm-test": () => beep(),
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
      toast(`기본 휴식 시간을 ${restText(t)}(으)로 바꿨어요`);
    },
    export: exportBackup,
    "gh-connect": ghConnect,
    "gh-open": () => {
      state.ghOpen = true;
      renderGhBox();
    },
    "gh-push": () => ghAutoBackup("직접 백업", { loud: true }),
    "gh-restore": ghRestoreList,
    "gh-off": async () => {
      if (!(await askConfirm("이 폰에서 GitHub 연결을 끊을까요? 저장소에 있는 백업은 그대로 남아요."))) return;
      forgetGh();
      renderGhBox();
      toast("연결을 끊었어요");
    },
    settings: () => openSettings("list"),
    "set-rest": () => openSettings("rest"),
    "set-me": () => openSettings("me"),
    "set-data": () => openSettings("data"),
    "set-coach": () => openSettings("coach"),
    "coach-set": () => {
      state.data.settings[s.dataset.k] = s.dataset.k === "coachWeeks" ? Number(s.dataset.v) : s.dataset.v;
      persist(true);
      openSettings("coach");
    },
    "coach-export": () => {
      const text = coachText();
      const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `AI코치-운동기록-${dayKey(Date.now())}.md`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast("파일을 만들었어요. AI 채팅에 올리면 돼요");
    },
    "coach-copy": async () => {
      try {
        await navigator.clipboard.writeText(coachText());
        toast("복사했어요. AI 채팅에 붙여 넣으면 돼요");
      } catch (_e) {
        toast("복사하지 못했어요. 파일로 내보내기를 써 주세요");
      }
    },
    "set-app": () => openSettings("app"),
    import: () => $("import-file").click(),
    "wipe": wipeAll,
  };
  actions[s.dataset.sheet]?.();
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
    state.data.settings.sound = v !== "off";
    if (v !== "off") state.data.settings.alarmVolume = v;
    persist(true);
    beep();
  }
});
sheetBody.addEventListener("change", (event) => {
  if (event.target.id === "import-file") importBackup(event.target.files[0]);
  if (event.target.id === "media-file") onMediaChosen(event.target.files[0]);
});

// ---- history tab ----------------------------------------------------------------
function workoutCardBody(w) {
  const sum = workoutSummary(w, exList());
  const prs = personalRecords(state.data.workouts, w, gymScoped);
  const lines = w.exercises
    .map((entry, ei) => {
      const kind = exOf(entry.exId)?.kind ?? "weight";
      const work = entry.sets.filter(isWorkSet);
      if (!work.length) return "";
      const top = [...work].sort((a, b) => (estimate1RM(b.kg, b.reps, b.rir) ?? b.reps ?? b.sec ?? 0) - (estimate1RM(a.kg, a.reps, a.rir) ?? a.reps ?? a.sec ?? 0))[0];
      const pr = entry.sets.some((_, si) => prs.has(`${ei}-${si}`)) ? " 🏆" : "";
      const camScores = work.map((x) => x.cam?.score).filter((v) => v != null);
      const cam = camScores.length ? ` · 📷 ${Math.round(camScores.reduce((a, b) => a + b, 0) / camScores.length)}점` : "";
      return `<li><span>${esc(exName(entry.exId))}${pr}</span><span>${setText(top, kind)} · ${work.length}세트${cam}</span></li>`;
    })
    .join("");
  return `
    <div class="w-head">
      <div>
        <b class="w-date">${dateText(w.start)}</b>
        ${w.title || w.rating ? `<div class="w-sub">${w.title ? `<span>${esc(w.title)}</span>` : ""}${w.rating ? `<span class="star-mini">${"★".repeat(w.rating)}</span>` : ""}</div>` : ""}
      </div>
      <div class="w-meta-pills">
        <span>${sum.minutes}분</span>
        <span>${sum.sets}세트</span>
        <b>${fmt(sum.volume, 0)}kg</b>
      </div>
    </div>
    <div class="chips-line">${sum.muscles.map((m) => `<span class="chip">${MUSCLES[m].name}</span>`).join("")}</div>
    <ul class="w-lines">${lines}</ul>
    ${w.note ? `<p class="w-note">${esc(w.note)}</p>` : ""}`;
}

function renderHistory() {
  if (state.editId) return renderEdit();
  const finished = state.data.workouts.filter((w) => w.end).sort((a, b) => b.start - a.start);
  const byDay = new Map();
  for (const w of finished) {
    const k = dayKey(w.start);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(w);
  }
  const month = new Date(state.calMonth);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const startDay = new Date(first);
  startDay.setDate(1 - first.getDay());
  const today = dayKey(Date.now());
  const bodyDays = new Set((state.data.body || []).map((b) => b.day));
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDay);
    d.setDate(startDay.getDate() + i);
    const k = dayKey(d.getTime());
    const cls = [
      d.getMonth() !== month.getMonth() ? "other" : "",
      byDay.has(k) ? "has" : "",
      k === today ? "today" : "",
      k === state.calDay ? "selected" : "",
      bodyDays.has(k) ? "body" : "",
    ].join(" ");
    cells.push(`<button type="button" class="${cls}" data-day="${k}">${d.getDate()}${dayPhotos(state.data, k).length ? '<i class="cal-photo"></i>' : ""}</button>`);
    if (i >= 34 && d.getMonth() !== month.getMonth() && d.getDay() === 6) break;
  }
  const monthCount = finished.filter((w) => new Date(w.start).getMonth() === month.getMonth() && new Date(w.start).getFullYear() === month.getFullYear()).length;
  const shown = state.calDay ? byDay.get(state.calDay) || [] : finished.slice(0, 20);
  return `
  <section class="card">
    <div class="row between">
      <button class="btn small" type="button" data-month="-1" aria-label="이전 달">◀</button>
      <h2>${month.getFullYear()}년 ${month.getMonth() + 1}월 <span class="muted small-text">${monthCount}회</span></h2>
      <button class="btn small" type="button" data-month="1" aria-label="다음 달">▶</button>
    </div>
    <div class="calendar">${DOW.map((d) => `<span class="dow">${d}</span>`).join("")}${cells.join("")}</div>
    <div class="cal-legend small-text muted"><span><i class="c-work"></i>운동</span><span><i class="c-body"></i>체중·골격근량</span><span><i class="c-photo"></i>눈바디</span></div>
  </section>
  ${bodyCard(state.calDay || today)}
  ${photoCard(state.data, state.calDay || today, today, !state.calDay || state.calDay === today ? "오늘" : dateText(new Date(state.calDay + "T00:00").getTime()))}
  <h3 class="muted small-text">${state.calDay ? `${dateText(new Date(state.calDay + "T00:00").getTime())} 기록 <button class="btn small" type="button" data-day="">전체 보기</button>` : "최근 기록"}</h3>
  ${shown.length
    ? shown.map((w) => `<section class="card w-card"><button class="more w-more" type="button" data-wmenu="${esc(w.id)}" aria-label="기록 메뉴">⋯</button>${workoutCardBody(w)}</section>`).join("")
    : `<section class="card empty">${state.calDay ? "이날은 기록이 없어요" : "아직 기록이 없어요"}</section>`}`;
}

// ---- body weight and skeletal muscle mass ---------------------------------------
const mmdd = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
function bodyChange(v, prev, key) {
  if (v == null || !prev || prev[key] == null) return "";
  const d = Math.round((v - prev[key]) * 10) / 10;
  const cls = d === 0 ? "" : key === "smm" ? (d > 0 ? "up" : "down") : "";
  return `<small class="${cls}">${d > 0 ? "+" : d < 0 ? "−" : "±"}${fmt(Math.abs(d), 1)} (${mmdd(prev.day)} 대비)</small>`;
}

/** Record or change the day's body weight and skeletal muscle mass (InBody etc.). */
function bodyCard(day) {
  const today = dayKey(Date.now());
  if (day > today) return "";
  const { entry, prevKg, prevSmm } = bodyOn(state.data, day);
  const label = day === today ? "오늘" : dateText(new Date(day + "T00:00").getTime());
  const ratio = entry?.kg && entry?.smm ? (entry.smm / entry.kg) * 100 : null;
  return `
  <section class="card body-card">
    <div class="row between"><h2>몸 기록 <span class="muted small-text">${label}</span></h2>${entry ? `<button class="btn small" type="button" data-body-del="${day}">지우기</button>` : ""}</div>
    <div class="body-inputs">
      <label><span>체중</span><div class="unit-field"><input id="body-kg" class="field" type="number" inputmode="decimal" step="0.1" min="20" max="300" placeholder="${prevKg ? fmt(prevKg.kg, 1) : "75.0"}" value="${entry?.kg ?? ""}"><i>kg</i></div>${bodyChange(entry?.kg, prevKg, "kg")}</label>
      <label><span>골격근량</span><div class="unit-field"><input id="body-smm" class="field" type="number" inputmode="decimal" step="0.1" min="5" max="150" placeholder="${prevSmm ? fmt(prevSmm.smm, 1) : "33.0"}" value="${entry?.smm ?? ""}"><i>kg</i></div>${bodyChange(entry?.smm, prevSmm, "smm")}</label>
      <button class="btn primary body-save" type="button" data-body-save="${day}">${entry ? "수정" : "기록"}</button>
    </div>
    ${ratio ? `<p class="muted small-text">골격근 비율 ${fmt(ratio, 1)}% (골격근량 ÷ 체중)</p>` : ""}
  </section>`;
}

function onBodySave(day) {
  const kg = $("body-kg").value.trim();
  const smm = $("body-smm").value.trim();
  if (!kg && !smm) return toast("체중이나 골격근량을 넣어 주세요");
  const e = setBody(state.data, day, { kg, smm });
  if (!e || (kg && e.kg === null) || (smm && e.smm === null)) {
    if (e) setBody(state.data, day, {}); // keep nothing half-saved
    return toast("숫자를 확인해 주세요 (체중 20~300, 골격근량 5~150 kg)");
  }
  persist(true);
  toast(`${mmdd(day)} 몸 기록을 저장했어요`);
  render();
}

/** Stats tab: how body weight and skeletal muscle mass changed. */
function bodyStatsCard() {
  const list = (state.data.body || []).map((b) => ({ ...b, date: new Date(b.day + "T00:00").getTime(), ratio: b.kg && b.smm ? (b.smm / b.kg) * 100 : null }));
  const metrics = { kg: "체중", smm: "골격근량", ratio: "골격근 비율" };
  const unit = { kg: "kg", smm: "kg", ratio: "%" };
  const key = state.bodyMetric in metrics ? state.bodyMetric : "kg";
  const has = list.filter((b) => b[key] != null);
  const last = has[has.length - 1];
  // change over the last 30 days (from the latest record at least 30 days older, else the first)
  const base = last ? [...has].reverse().find((b) => b.date <= last.date - 30 * 86400000) || has[0] : null;
  const change = last && base && base !== last ? last[key] - base[key] : null;
  return `
  <section class="card">
    <div class="row between"><h2>몸 변화</h2><span class="muted small-text">기록 ${list.length}일</span></div>
    ${list.length
      ? `<div class="stat-grid">
          <div class="stat"><b>${last ? fmt(last[key], 1) : "-"}</b><span>최근 ${metrics[key]} (${unit[key]})${last ? ` · ${mmdd(last.day)}` : ""}</span></div>
          <div class="stat"><b>${change == null ? "-" : `${change > 0 ? "+" : change < 0 ? "−" : "±"}${fmt(Math.abs(change), 1)}`}</b><span>${base && base !== last ? `${mmdd(base.day)} 대비` : "변화"}</span></div>
        </div>
        <div class="chips-line">${Object.entries(metrics).map(([k, t]) => `<button type="button" class="chip ${k === key ? "on" : ""}" data-bmetric="${k}">${t}</button>`).join("")}</div>
        ${lineChart(has, key)}
        <p class="legend">기록 탭 달력에서 날짜를 눌러 넣거나 고칠 수 있어요. 골격근량은 인바디 같은 체성분 측정기 값을 넣어요 (기계마다 값이 조금씩 달라서 같은 기계로 재는 게 좋아요).</p>`
      : `<p class="muted small-text">기록 탭 달력 아래 <b>몸 기록</b>에서 체중과 골격근량을 넣으면 여기에 변화 그래프가 나와요.</p>`}
  </section>`;
}

// ---- stats tab ------------------------------------------------------------------
function renderExerciseStats() {
  const finished = state.data.workouts.filter((w) => w.end);
  const usedIds = [...new Set(finished.flatMap((w) => w.exercises.map((e) => e.exId)))];
  if (!usedIds.length) return `<section class="card empty">운동을 기록하면 종목별 그래프가 여기에 나와요.</section>`;
  if (!state.statsEx || !usedIds.includes(state.statsEx)) state.statsEx = usedIds[0];
  const exercise = exOf(state.statsEx);
  const kind = exercise?.kind ?? "weight";
  const scoped = gymScoped(state.statsEx);
  const gymsHere = scoped ? [...new Set(exerciseHistory(state.data.workouts, state.statsEx).map((r) => r.gymId))] : [];
  if (!scoped || gymsHere.length < 2) state.statsGym = null;
  else if (state.statsGym !== null && state.statsGym !== undefined && !gymsHere.includes(state.statsGym)) state.statsGym = null;
  const hist = exerciseHistory(state.data.workouts, state.statsEx, state.statsGym ?? null);
  const gymLine = scoped && gymsHere.length >= 2
    ? `<div class="chips-line gym-filter">${[[null, "전체"], ...gymsHere.map((g) => [g, g ? folders().find((f) => f.id === g)?.name ?? "지운 폴더" : "장소 모름"])]
        .map(([g, t]) => `<button type="button" class="chip ${(state.statsGym ?? null) === g ? "on" : ""}" data-sgym="${g ?? "*"}">${esc(t)}</button>`).join("")}</div>
       <p class="legend">머신·케이블은 기계마다 무게 느낌이 달라 헬스장별로 나눠 볼 수 있어요.</p>`
    : "";
  const metrics =
    kind === "time"
      ? { maxSec: "최고 시간(초)" }
      : kind === "reps"
        ? { maxReps: "최고 횟수", volume: "볼륨" }
        : { best1RM: "추정 1RM", maxKg: "최고 무게", volume: "볼륨" };
  // measured with the camera or the sensor: only offered when there is something to draw
  const depthKey = hist.some((r) => r.deep !== null) ? "deep" : "bent";
  const vias = hist.filter((r) => r[depthKey] !== null).map((r) => r.via);
  const via = vias.sort((a, b) => vias.filter((v) => v === b).length - vias.filter((v) => v === a).length)[0];
  if (vias.length) Object.assign(metrics, { [depthKey]: "깊이", lower: "내려가는 시간" });
  if (hist.some((r) => r.loss !== null)) metrics.loss = "속도 저하";
  const FORM_NOTE = {
    deep: "카메라로 잰 앉은 깊이의 평균. 0°가 패럴렐, 선이 올라갈수록 더 깊어요. 같은 방식으로 잰 날만 이어요.",
    bent: "카메라로 잰 굽힌 각도의 평균. 선이 올라갈수록 더 깊어요. 같은 방식으로 잰 날만 이어요.",
    lower: "카메라로 잰 내려가는 시간의 평균 (초).",
    loss: "세트 처음보다 마지막 반복이 느려진 정도의 평균 (%). 클수록 한계에 가까운 세트예요.",
  };
  if (!(state.statsMetric in metrics)) state.statsMetric = Object.keys(metrics)[0];
  const best = (key) => (hist.length ? Math.max(...hist.map((r) => r[key] ?? 0)) : null);
  const statBoxes =
    kind === "weight"
      ? `<div class="stat"><b>${fmt(best("best1RM"))}</b><span>최고 추정 1RM (kg)</span></div>
         <div class="stat"><b>${fmt(best("maxKg"))}</b><span>최고 무게 (kg)</span></div>`
      : kind === "reps"
        ? `<div class="stat"><b>${best("maxReps")}</b><span>최고 횟수</span></div><div class="stat"><b>${fmt(best("volume"), 0)}</b><span>최고 볼륨</span></div>`
        : `<div class="stat"><b>${best("maxSec")}</b><span>최고 시간 (초)</span></div><div class="stat"><b>${hist.reduce((n, r) => n + r.sets, 0)}</b><span>총 세트</span></div>`;
  return `
  <section class="card ex-stat-card">
    <span class="eyebrow">EXERCISE PROGRESS</span>
    <select id="stats-ex" class="field">${usedIds
      .map((id) => `<option value="${esc(id)}" ${id === state.statsEx ? "selected" : ""}>${esc(exName(id))}</option>`)
      .join("")}</select>
    ${gymLine}
    <div class="stat-grid">${statBoxes}<div class="stat"><b>${hist.length}</b><span>운동한 날</span></div></div>
    <div class="chips-line">${Object.entries(metrics)
      .map(([k, label]) => `<button type="button" class="chip ${k === state.statsMetric ? "on" : ""}" data-metric="${k}">${label}</button>`)
      .join("")}</div>
    ${FORM_NOTE[state.statsMetric]
      ? `${lineChart(state.statsMetric === "loss" ? hist : hist.filter((r) => r.via === via), state.statsMetric, true)}<p class="legend">${FORM_NOTE[state.statsMetric]}</p>`
      : lineChart(hist, state.statsMetric)}
    ${kind === "weight" && !FORM_NOTE[state.statsMetric] ? `<p class="legend">추정 1RM은 한 번에 들 수 있는 최대 무게를 세트 기록으로 계산한 값이에요 (Epley·Brzycki 평균, RIR 반영). 실제로 1RM을 시도할 땐 보조자와 함께 하세요.</p>` : ""}
  </section>`;
}

/** `form`: camera/sensor numbers, where 0 and below are real values and no day is "the best". */
function lineChart(rows, key, form = false) {
  const pts = rows.filter((r) => r[key] !== null && (form || r[key] > 0));
  if (pts.length < 2) return `<p class="muted small-text">두 번 이상 기록하면 그래프가 그려져요.</p>`;
  const W = 340;
  const H = 180;
  const pad = { l: 34, r: 10, t: 12, b: 24 };
  const values = pts.map((r) => r[key]);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < 1) {
    hi += 1;
    lo -= 1;
  }
  const span = hi - lo;
  lo -= span * 0.1;
  hi += span * 0.1;
  const x = (i) => pad.l + (i / (pts.length - 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const path = pts.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join("");
  const top = form ? null : Math.max(...values);
  // depth is drawn turned round (up = deeper) but named with the same degrees as the set result
  const axis = (v) => (key === "deep" ? `${Math.round(-v)}\u00b0` : key === "bent" ? `${Math.round(180 - v)}\u00b0` : fmt(v, key === "lower" ? 1 : 0));
  const grid = [0, 0.5, 1]
    .map((f) => {
      const v = lo + f * (hi - lo);
      return `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.l - 4}" y="${y(v) + 3}" text-anchor="end">${axis(v)}</text>`;
    })
    .join("");
  const labelEvery = Math.ceil(pts.length / 5);
  const labels = pts
    .map((r, i) => (i % labelEvery === 0 || i === pts.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${new Date(r.date).getMonth() + 1}/${new Date(r.date).getDate()}</text>` : ""))
    .join("");
  const dots = pts
    .map((r, i) => `<circle class="dot ${r[key] === top ? "best" : ""}" cx="${x(i)}" cy="${y(r[key])}" r="${r[key] === top ? 5 : 3.5}"><title>${form ? axis(r[key]) : fmt(r[key])}</title></circle>`)
    .join("");
  const yb = (H - pad.b).toFixed(1);
  const area = `${path}L${x(pts.length - 1).toFixed(1)},${yb}L${x(0).toFixed(1)},${yb}Z`;
  const fill = `<defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a36" stop-opacity=".18"/><stop offset="1" stop-color="#ff5a36" stop-opacity="0"/></linearGradient></defs><path class="area" d="${area}" fill="url(#chart-fill)" stroke="none"/>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="기록 그래프">${grid}${fill}<path class="line" d="${path}"/>${dots}${labels}</svg>`;
}

// ---- statistics tab (fatigue map, this week, trend, periods, muscles used) ------------
const UNIT = { volume: "kg", sets: "세트", reps: "회" };
const short = (v) => (v >= 10000 ? `${fmt(v / 1000, 0)}k` : v >= 1000 ? `${fmt(v / 1000, 1)}k` : fmt(v, 0));
const amount = (v, metric = state.st.metric) => `${Math.round(v).toLocaleString("ko-KR")}${UNIT[metric]}`;
const verb = { volume: "들었어요", sets: "했어요", reps: "했어요" };
function moreLess(diff, metric = state.st.metric) {
  if (Math.abs(diff) < 0.5) return `<b>똑같이</b> ${verb[metric]}`;
  return diff > 0
    ? `<b class="up">${amount(diff, metric)} 더</b> ${verb[metric]}`
    : `<b class="down">${amount(-diff, metric)} 덜</b> ${verb[metric]}`;
}
function seg(name, options, current) {
  return `<div class="seg" role="group">${options
    .map(([v, t]) => `<button type="button" data-st="${name}" data-v="${v}" class="${String(v) === String(current) ? "on" : ""}">${t}</button>`)
    .join("")}</div>`;
}

function renderStats() {
  const st = state.st;
  const list = exList();
  const now = Date.now();
  const week = st.unit === "week";
  const unitName = week ? "주" : "달";
  const [curStart, curEnd] = periodRange(now, st.unit, 0);
  const [prevStart, prevEnd] = periodRange(now, st.unit, -1);
  const cur = groupTotals(state.data.workouts, list, curStart, curEnd, st.metric);
  const prev = groupTotals(state.data.workouts, list, prevStart, prevEnd, st.metric);

  // running totals: this period so far vs the previous one up to the same day
  const days = week ? 7 : 31;
  const curRun = cumulativeByDay(state.data.workouts, list, curStart, days, st.metric, st.group);
  const prevRun = cumulativeByDay(state.data.workouts, list, prevStart, days, st.metric, st.group);
  const today = Math.min(days - 1, Math.floor((now - curStart) / 86400000));
  const prevDays = Math.round((prevEnd - prevStart) / 86400000);
  const sameDayPrev = prevRun[Math.min(today, prevDays - 1)];
  const dayName = week ? `${["월", "화", "수", "목", "금", "토", "일"][today]}요일` : `${today + 1}일`;

  const series = periodTotals(state.data.workouts, list, now, st.unit, st.periods, st.metric, st.group);
  const past = series.slice(0, -1);
  const average = past.length ? past.reduce((a, b) => a + b.value, 0) / past.length : 0;
  const groupLabel = st.group === "전체" ? "" : `${st.group} `;

  return `
  ${fatigueCard()}
  <div class="section-head stats-divider">
    <div>
      <span class="eyebrow">TRAINING ANALYTICS</span>
      <h2 class="section-title">운동량 및 추이 분석</h2>
    </div>
  </div>
  <section class="card controls">
    <div class="row">
      <select class="pill green" id="st-group" aria-label="부위">${["전체", ...GROUPS].map((g) => `<option ${g === st.group ? "selected" : ""}>${g}</option>`).join("")}</select>
      <select class="pill blue" id="st-metric" aria-label="기준">${Object.entries(METRICS).map(([k, t]) => `<option value="${k}" ${k === st.metric ? "selected" : ""}>${t} 추이</option>`).join("")}</select>
      <span class="grow"></span>
      ${seg("unit", [["week", "주별"], ["month", "월별"]], st.unit)}
    </div>
  </section>
  <section class="card">
    <div class="row between"><h2>부위별 비교</h2><span class="muted small-text">이번 ${unitName} vs 지난${unitName}</span></div>
    ${groupBars(cur, prev)}
    <div class="chart-legend"><span><i class="c-cur"></i>이번 ${unitName}</span><span><i class="c-prev"></i>지난${unitName}</span></div>
  </section>
  <section class="card">
    <span class="eyebrow">CUMULATIVE TREND</span>
    <p class="headline">${groupLabel}이번 ${unitName}에 <b class="gold">${amount(curRun[today])}</b> ${verb[st.metric]}<br>
      <span class="muted">지난${unitName} ${dayName}보다 ${moreLess(curRun[today] - sameDayPrev)}</span></p>
    ${runChart(curRun, prevRun, today, week, prevDays)}
    <div class="chart-legend"><span><i class="c-cur line"></i>이번 ${unitName}</span><span><i class="c-prev line"></i>지난${unitName}</span></div>
  </section>
  <section class="card">
    <div class="row between"><h2>기간별 추이</h2>${seg("periods", [[3, "3"], [6, "6"], [9, "9"], [12, "12"]], st.periods)}</div>
    <p class="headline">${groupLabel}이번 ${unitName}에 <b class="gold">${amount(series[series.length - 1].value)}</b> ${verb[st.metric]}<br>
      <span class="muted">지난 ${past.length}${week ? "주" : "개월"} 평균보다 ${moreLess(series[series.length - 1].value - average)}</span></p>
    ${periodChart(series, average, week)}
    <div class="chart-legend"><span><i class="c-avg"></i>평균</span></div>
  </section>
  ${radarCard()}
  ${bodyStatsCard()}`;
}

/** The fatigue map in 3D (the default), unless the phone can't or the user picked a picture. */
const is3d = () => (state.data.settings.bodyStyle ?? "3d") === "3d" && !state.no3d;
const fatigueNow = () => muscleFatigue(state.data.workouts, Date.now() + state.st.fatigueAt * 3600 * 1000, exList());
const MAP3D = "./body3d.js";
function attach3d(fatigue) {
  requestAnimationFrame(async () => {
    const host = $("map3d-host");
    if (!host) return;
    const current = () => host.isConnected && host === $("map3d-host");
    const toPicture = () => {
      state.no3d = true; // stays on the picture for this visit
      host.querySelector(".map3d-loading")?.remove();
    };
    try {
      const mod = await import(MAP3D);
      if (!current()) return;
      const ok = await mod.mount3d(host, fatigue, {
        picked: state.pickedMuscle,
        onPick: (m) => {
          state.pickedMuscle = m;
          const f = fatigueNow();
          const at = Date.now() + state.st.fatigueAt * 3600 * 1000;
          const el = $("fatigue-detail");
          if (el && f[m]) el.innerHTML = muscleDetail(m, f[m], at);
          mod.recolor3d(f, m);
        },
        onClear: () => {
          state.pickedMuscle = null;
          const el = $("fatigue-detail");
          if (el) el.innerHTML = fatigueHint();
          mod.recolor3d(fatigueNow(), null);
        },
      });
      if (!current()) return;
      if (!ok) return toPicture();
      // the slider may have moved while the model loaded: colour for what is on screen now
      mod.recolor3d(fatigueNow(), state.pickedMuscle ?? null);
      host.addEventListener("map3d-lost", () => {
        state.no3d = true;
        render();
      }, { once: true });
    } catch (e) {
      console.warn("3D map failed", e);
      if (current()) toPicture();
    }
  });
}

const fatigueHint = () =>
  `<span class="muted small-text">${state.data.workouts.length ? "그림에서 부위를 누르면 자세히 볼 수 있어요" : "운동 기록을 쌓으면 부위별 부하가 색으로 표시돼요"}</span>`;

function fatigueCard() {
  const st = state.st;
  const at = Date.now() + st.fatigueAt * 3600 * 1000;
  const fatigue = muscleFatigue(state.data.workouts, at, exList());
  if (is3d()) attach3d(fatigue);
  const picked = state.pickedMuscle && fatigue[state.pickedMuscle];
  const d = new Date(at);
  const label = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]}) ${d.getHours()}시`;
  const list = Object.entries(fatigue).sort((a, b) => b[1].percent - a[1].percent);
  return `
  <section class="card">
    <h2>근육 피로도</h2>
    ${is3d() ? `<div id="fatigue-map" class="map3d"><div class="map3d-host" id="map3d-host">${bodyMapSvg(fatigue, "photo")}<span class="map3d-loading">3D 불러오는 중…</span></div><p class="map3d-hint">옆으로 밀어 돌리기 · 두 번 탭하면 그 부위 확대 · 부위를 누르면 자세히</p></div>` : `<div id="fatigue-map">${bodyMapSvg(fatigue, state.data.settings.bodyStyle)}</div>`}
    <div class="fatigue-legend">${[["낮음", 10], ["보통", 40], ["높음", 70], ["매우 높음", 95]]
      .map(([t, p]) => `<span><i style="background:${fatigueColor(p)}"></i>${t}</span>`)
      .join("")}<span><i class="none"></i>색 없음 · 5% 미만</span></div>
    <p class="time-label"><b id="fatigue-when">${label}</b> <span class="muted small-text" id="fatigue-rel">${relText(st.fatigueAt)}</span></p>
    <input type="range" class="time-slider" id="fatigue-time" min="-168" max="72" step="1" value="${st.fatigueAt}" aria-label="피로도를 볼 시간">
    <div class="row between small-text muted"><span>7일 전</span><button class="btn small" type="button" data-st="fatigueAt" data-v="0">지금</button><span>3일 뒤</span></div>
    <div id="fatigue-detail">${picked
      ? muscleDetail(state.pickedMuscle, picked, at)
      : fatigueHint()}</div>
    <details class="tips"><summary>부위별 상태</summary>
      <div class="bars" id="fatigue-bars">${fatigueBars(list)}</div>
      <p class="legend">최근 7일 세트로 계산한 추정치예요. 큰 근육은 약 30시간, 작은 근육은 약 22시간마다 피로가 절반으로 줄어든다고 보고, 주 근육은 1세트, 보조 근육은 0.5세트로 세요. 힘든 세트 8개를 방금 했으면 100%예요. RIR이 낮을수록(힘들게 할수록) 더 쌓이고, RIR을 안 적으면 RIR 2로 봐요. 18시간 안에 쓴 부위는 낮게 나와도 '회복됨' 대신 '가볍게 씀'으로 보여요. 실제 회복은 잠·식사·컨디션에 따라 달라요.</p>
    </details>
  </section>`;
}
const relText = (h) => (h === 0 ? "지금" : h < 0 ? `${-h >= 24 ? `${Math.floor(-h / 24)}일 ` : ""}${-h % 24 ? `${-h % 24}시간 ` : ""}전` : `${h >= 24 ? `${Math.floor(h / 24)}일 ` : ""}${h % 24 ? `${h % 24}시간 ` : ""}뒤 (예상)`);
const fatigueBars = (list) =>
  list
    .map(([m, f]) => `<div class="bar-row"><span>${MUSCLES[m].name}</span><div class="bar"><div style="width:${Math.min(100, f.percent)}%;background:${fatigueColor(f.percent)}"></div></div><b>${Math.round(f.percent)}%</b></div>`)
    .join("");

/** Moving the time slider: redraw only the map and labels (keeps the slider under the finger). */
function onFatigueTime(hours) {
  state.st.fatigueAt = hours;
  const at = Date.now() + hours * 3600 * 1000;
  const fatigue = muscleFatigue(state.data.workouts, at, exList());
  const d = new Date(at);
  if (is3d() && $("map3d-host")?.classList.contains("ready")) {
    import(MAP3D).then((b) => b.recolor3d(fatigue));
  } else if (state.data.settings.bodyStyle === "drawing") {
    $("fatigue-map").innerHTML = bodyMapSvg(fatigue, "drawing");
  } else {
    // photo: only recolour, so the picture does not flicker while dragging
    $("fatigue-map").querySelectorAll("[data-muscle]").forEach((el) => {
      const percent = fatigue[el.dataset.muscle]?.percent ?? 0;
      el.setAttribute("fill", percent < 5 ? "transparent" : fatigueColor(percent));
    });
  }
  $("fatigue-when").textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]}) ${d.getHours()}시`;
  $("fatigue-rel").textContent = relText(hours);
  $("fatigue-bars").innerHTML = fatigueBars(Object.entries(fatigue).sort((a, b) => b[1].percent - a[1].percent));
  const picked = state.pickedMuscle && fatigue[state.pickedMuscle];
  if (picked) $("fatigue-detail").innerHTML = muscleDetail(state.pickedMuscle, picked, at);
}

/** Bars per body group: this period next to the previous one. */
function groupBars(cur, prev) {
  const W = 340;
  const H = 170;
  const top = 22;
  const base = 130;
  const max = Math.max(1, ...GROUPS.flatMap((g) => [cur[g], prev[g]]));
  const step = W / GROUPS.length;
  const bars = GROUPS.map((g, i) => {
    const x = i * step + step / 2;
    const hCur = ((base - top) * cur[g]) / max;
    const hPrev = ((base - top) * prev[g]) / max;
    return `<rect class="b-prev" x="${x - 13}" y="${base - hPrev}" width="12" height="${Math.max(hPrev, prev[g] ? 2 : 0)}" rx="3"/>
      <rect class="b-cur" x="${x + 1}" y="${base - hCur}" width="12" height="${Math.max(hCur, cur[g] ? 2 : 0)}" rx="3"/>
      ${cur[g] ? `<text class="v" x="${x}" y="${base - Math.max(hCur, hPrev) - 6}" text-anchor="middle">${short(cur[g])}</text>` : ""}
      <text class="g" x="${x}" y="${base + 22}" text-anchor="middle">${g}</text>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="부위별 비교"><line class="axis" x1="0" x2="${W}" y1="${base}" y2="${base}"/>${bars}</svg>`;
}

/** Running totals by day: this period (up to today) and the previous one. */
function runChart(cur, prev, today, week, prevDays) {
  const W = 340;
  const H = 180;
  const pad = { l: 8, r: 8, t: 14, b: 30 };
  const n = cur.length;
  const max = Math.max(1, ...cur.slice(0, today + 1), ...prev.slice(0, prevDays));
  const x = (i) => pad.l + (i / (n - 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const path = (arr, upto) => arr.slice(0, upto + 1).map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const labels = week
    ? ["월", "화", "수", "목", "금", "토", "일"].map((d, i) => `<text class="g" x="${x(i)}" y="${H - 8}" text-anchor="middle">${d}</text>`).join("")
    : [1, 8, 15, 22, 29].map((d) => `<text class="g" x="${x(d - 1)}" y="${H - 8}" text-anchor="middle">${d}일</text>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="누적 추이">
    <line class="axis" x1="${pad.l}" x2="${W - pad.r}" y1="${y(0)}" y2="${y(0)}"/>
    <path class="l-prev" d="${path(prev, prevDays - 1)}"/>
    <path class="l-cur" d="${path(cur, today)}"/>
    <circle class="d-cur" cx="${x(today)}" cy="${y(cur[today])}" r="4.5"/>
    ${labels}</svg>`;
}

/** Totals per week or month with a dashed average line (average of the earlier periods). */
function periodChart(series, average, week) {
  const W = 340;
  const H = 190;
  const base = 140;
  const top = 18;
  const max = Math.max(1, average, ...series.map((p) => p.value));
  const step = W / series.length;
  const bw = Math.min(26, step * 0.5);
  const y = (v) => base - ((base - top) * v) / max;
  const label = (p) => {
    const d = new Date(p.start);
    if (!week) return [`${d.getMonth() + 1}월`, ""];
    // week of the month by its Thursday (ISO style), e.g. "12월 3W"
    const thu = new Date(p.start + 3 * 86400000);
    return [`${thu.getMonth() + 1}월`, `${Math.ceil(thu.getDate() / 7)}W`];
  };
  const bars = series.map((p, i) => {
    const x = i * step + step / 2;
    const [a, b] = label(p);
    const last = i === series.length - 1;
    return `<rect class="${last ? "b-cur" : "b-past"}" x="${x - bw / 2}" y="${y(p.value)}" width="${bw}" height="${Math.max(base - y(p.value), p.value ? 2 : 0)}" rx="4"/>
      ${p.value ? `<text class="v" x="${x}" y="${y(p.value) - 6}" text-anchor="middle">${short(p.value)}</text>` : ""}
      <text class="g" x="${x}" y="${base + 20}" text-anchor="middle">${a}</text>
      ${b ? `<text class="g" x="${x}" y="${base + 38}" text-anchor="middle">${b}</text>` : ""}`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="기간별 합계">
    <line class="axis" x1="0" x2="${W}" y1="${base}" y2="${base}"/>${bars}
    ${average ? `<line class="avg" x1="0" x2="${W}" y1="${y(average)}" y2="${y(average)}"/>` : ""}</svg>`;
}

/** Hexagon of sets per body group: this period, and the period just before it. */
function radarCard() {
  const days = state.st.radar;
  const now = Date.now();
  const list = exList();
  const DAY = 86400000;
  const all = days === 0;
  const first = Math.min(now, ...state.data.workouts.map((w) => w.start));
  const start = all ? first : now - days * DAY;
  const cur = groupTotals(state.data.workouts, list, start, now + 1, "sets");
  const prev = all ? null : groupTotals(state.data.workouts, list, start - days * DAY, start, "sets");
  const max = Math.max(1, ...GROUPS.map((g) => cur[g]), ...(prev ? GROUPS.map((g) => prev[g]) : []));
  const C = 150;
  const R = 100;
  const pt = (i, v) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / GROUPS.length;
    return [C + Math.cos(a) * R * v, C + Math.sin(a) * R * v];
  };
  const poly = (vals) => vals.map((v, i) => pt(i, v).map((n) => n.toFixed(1)).join(",")).join(" ");
  const rings = [0.25, 0.5, 0.75, 1].map((r) => `<polygon class="ring" points="${poly(GROUPS.map(() => r))}"/>`).join("");
  const spokes = GROUPS.map((_, i) => `<line class="ring" x1="${C}" y1="${C}" x2="${pt(i, 1)[0]}" y2="${pt(i, 1)[1]}"/>`).join("");
  const labels = GROUPS.map((g, i) => {
    const [x, y] = pt(i, 1.22);
    return `<text class="g big" x="${x}" y="${y + 5}" text-anchor="middle">${g}</text><text class="v" x="${x}" y="${y + 21}" text-anchor="middle">${fmt(cur[g], 0)}세트</text>`;
  }).join("");
  const total = GROUPS.reduce((a, g) => a + cur[g], 0);
  return `
  <section class="card">
    <h2>사용 근육</h2>
    ${seg("radar", [[7, "7일"], [30, "30일"], [90, "90일"], [0, "전체기간"]], days)}
    ${total ? `<svg class="chart radar" viewBox="-10 -10 320 330" role="img" aria-label="부위별 세트 균형">${rings}${spokes}
      ${prev ? `<polygon class="r-prev" points="${poly(GROUPS.map((g) => prev[g] / max))}"/>` : ""}
      <polygon class="r-cur" points="${poly(GROUPS.map((g) => cur[g] / max))}"/>
      ${labels}</svg>
      <div class="chart-legend"><span><i class="c-radar"></i>${all ? "전체 기간" : `최근 ${days}일`}</span>${prev ? `<span><i class="c-rprev"></i>그 전 ${days}일</span>` : ""}</div>
      <p class="legend">부위별 완료 세트 수예요 (워밍업 제외). 한쪽으로 치우쳤는지 보기 좋아요.</p>`
      : `<p class="muted small-text">이 기간에 기록한 세트가 없어요.</p>`}
  </section>`;
}

function recoverText(f, at = Date.now()) {
  if (f.percent < FATIGUE.recoveredBelow) {
    if (f.lastAt && at - f.lastAt < FATIGUE.recentHours * 3600e3) return "가볍게 씀 (최근)";
    return f.percent < 5 ? "거의 안 씀" : "회복됨";
  }
  const h = Math.ceil(f.hoursToRecover);
  return h >= 24 ? `약 ${Math.floor(h / 24)}일 ${h % 24}시간 뒤 회복` : `약 ${h}시간 뒤 회복`;
}

/** Tapped muscle: %, state, which exercises made it, and how many sets had no RIR. */
function muscleDetail(m, f, at) {
  const total = Object.values(f.sources || {}).reduce((a, b) => a + b, 0);
  const src = Object.entries(f.sources || {}).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([id, v]) => `<span class="chip">${esc(exName(id))} ${total ? Math.round((v / total) * 100) : 0}%</span>`).join("");
  return `<div class="row between"><b>${MUSCLES[m].name}</b><span>${Math.round(f.percent)}% · ${recoverText(f, at)}</span></div>
    ${src ? `<div class="chips-line">${src}</div>` : ""}
    ${f.noRir ? `<span class="muted small-text">RIR을 안 적은 세트 ${f.noRir}개는 RIR 2로 계산했어요</span>` : ""}`;
}

// ---- wheel picker (drag up/down to choose minutes and seconds) -----------------
const WHEEL_ITEM = 40; // px, must match .wheel > div height in log.css
const MINUTES = Array.from({ length: 11 }, (_, i) => i); // 0..10
const SECONDS = Array.from({ length: 12 }, (_, i) => i * 5); // 0..55

function wheel(name, values, current, unit) {
  return `<div class="wheel-col"><div class="wheel" data-wheel="${name}" tabindex="0" role="listbox" aria-label="${unit}">
    ${values.map((v) => `<div data-value="${v}" role="option" ${v === current ? 'aria-selected="true" class="sel"' : ""}>${String(v).padStart(2, "0")}</div>`).join("")}
  </div><span class="wheel-unit">${unit}</span></div>`;
}

/** The wheel's values, with an exact value typed on the keypad (e.g. 33 s) slotted in. */
const withValue = (values, v) => (values.includes(v) ? values : [...values, v].sort((x, y) => x - y));

/** Minutes + seconds wheels for a duration. */
function durationWheels(seconds) {
  const m = Math.min(MINUTES.at(-1), Math.floor(seconds / 60));
  const sec = seconds % 60;
  return `<div class="wheel-wrap">${wheel("min", MINUTES, m, "분")}${wheel("sec", withValue(SECONDS, sec), sec, "초")}</div>
    <p class="wheel-hint">가운데 숫자를 누르면 키패드로 입력해요</p>`;
}

/**
 * Make the wheels in the open sheet scrollable; onChange(totalSeconds) after each settle.
 * Tapping the number in the middle opens the phone's number pad for typing it instead.
 */
function initWheels(onChange) {
  const wrap = sheetBody.querySelector(".wheel-wrap");
  const wheels = [...sheetBody.querySelectorAll("[data-wheel]")];
  const byName = (n) => wheels.find((w) => w.dataset.wheel === n);
  const value = (w) => Number(w.querySelector(".sel")?.dataset.value ?? 0);
  const total = () => value(byName("min")) * 60 + value(byName("sec"));
  const itemsOf = (w) => [...w.children];
  const pick = (w, index) => {
    itemsOf(w).forEach((item, i) => {
      item.classList.toggle("sel", i === index);
      if (i === index) item.setAttribute("aria-selected", "true");
      else item.removeAttribute("aria-selected");
    });
  };
  const indexAt = (w) => Math.max(0, Math.min(w.children.length - 1, Math.round(w.scrollTop / WHEEL_ITEM)));
  // The band sits on the middle of the wheels (where the chosen number snaps) and spans the
  // numbers + 분/초. Measured from the wheels' boxes, not from the moving numbers, so it never
  // jumps while a wheel is still settling.
  const align = () => {
    if (!wrap?.isConnected || !wheels.length) return;
    const wr = wrap.getBoundingClientRect();
    const r = wheels[0].getBoundingClientRect();
    wrap.style.setProperty("--band-y", `${(r.top + r.height / 2 - wr.top).toFixed(1)}px`);
    const parts = [...wrap.querySelectorAll(".wheel, .wheel-unit")].map((e) => e.getBoundingClientRect());
    const l = Math.min(...parts.map((p) => p.left)) - 14, rgt = Math.max(...parts.map((p) => p.right)) + 14;
    wrap.style.setProperty("--band-x", `${((l + rgt) / 2 - wr.left).toFixed(1)}px`);
    wrap.style.setProperty("--band-w", `${(rgt - l).toFixed(1)}px`);
  };
  const scrollToValue = (w, v, smooth) => {
    const i = itemsOf(w).findIndex((it) => Number(it.dataset.value) === v);
    if (i < 0) return;
    pick(w, i);
    w.scrollTo({ top: i * WHEEL_ITEM, behavior: smooth ? "smooth" : "auto" });
  };

  for (const w of wheels) {
    const start = Math.max(0, itemsOf(w).findIndex((i) => i.classList.contains("sel")));
    w.scrollTop = start * WHEEL_ITEM;
    let timer = null;
    const settle = () => {
      if (!w.isConnected) return; // the sheet changed before the wheel stopped
      pick(w, indexAt(w));
      align();
      onChange(total());
    };
    w.addEventListener("scroll", () => {
      pick(w, indexAt(w));
      clearTimeout(timer);
      timer = setTimeout(settle, 140);
    });
    // tap a number to jump to it; tap the chosen one to type it; arrow keys for keyboards
    w.addEventListener("click", (event) => {
      const item = event.target.closest("[data-value]");
      if (!item) return;
      if (item.classList.contains("sel")) return openPad(w.dataset.wheel);
      w.scrollTo({ top: itemsOf(w).indexOf(item) * WHEEL_ITEM, behavior: "smooth" });
    });
    w.addEventListener("keydown", (event) => {
      if (event.key === "Enter") return openPad(w.dataset.wheel);
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      w.scrollBy({ top: event.key === "ArrowUp" ? -WHEEL_ITEM : WHEEL_ITEM, behavior: "smooth" });
    });
  }
  requestAnimationFrame(align);
  setTimeout(align, 300); // after the sheet has finished opening

  // ---- number pad: two boxes over the band, 분 and 초 ----
  function openPad(focus) {
    if (!wrap || wrap.querySelector(".wheel-pad")) return;
    const t = total();
    const pad = document.createElement("form");
    pad.className = "wheel-pad";
    pad.innerHTML = `
      <input name="min" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" aria-label="분" value="${String(Math.floor(t / 60)).padStart(2, "0")}"><span>분</span>
      <input name="sec" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" aria-label="초" value="${String(t % 60).padStart(2, "0")}"><span>초</span>
      <button class="btn primary small" type="submit">확인</button>`;
    wrap.append(pad);
    wrap.classList.add("typing");
    const [mi, si] = pad.querySelectorAll("input");
    const first = focus === "sec" ? si : mi;
    first.focus();
    first.select();
    let closed = false;
    const close = (apply) => {
      if (closed) return;
      closed = true;
      if (apply) {
        const max = MINUTES.at(-1);
        let m = parseInt(mi.value || "0", 10) || 0;
        let sec = parseInt(si.value || "0", 10) || 0;
        m += Math.floor(sec / 60); // 90초 → 1분 30초
        sec %= 60;
        if (m > max) {
          toast(`최대 ${max}분까지 돼요`);
          m = max;
          sec = 0;
        }
        const sw = byName("sec");
        if (!itemsOf(sw).some((it) => Number(it.dataset.value) === sec)) {
          const vals = withValue(itemsOf(sw).map((it) => Number(it.dataset.value)), sec);
          sw.innerHTML = vals.map((v) => `<div data-value="${v}" role="option">${String(v).padStart(2, "0")}</div>`).join("");
        }
        scrollToValue(byName("min"), m, false);
        scrollToValue(sw, sec, false);
        onChange(total());
      }
      pad.remove();
      wrap.classList.remove("typing");
      setTimeout(align, 60);
    };
    mi.addEventListener("input", () => {
      mi.value = mi.value.replace(/\D/g, "");
      if (mi.value.length >= 2) {
        si.focus();
        si.select();
      }
    });
    si.addEventListener("input", () => (si.value = si.value.replace(/\D/g, "")));
    mi.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        si.focus();
        si.select();
      }
    });
    pad.addEventListener("submit", (e) => {
      e.preventDefault();
      close(true);
    });
    pad.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // keep the sheet open
        close(false);
      }
    });
    // tapping elsewhere (or the keyboard's 완료) keeps what was typed
    pad.addEventListener("focusout", () =>
      setTimeout(() => {
        if (!pad.contains(document.activeElement)) close(true);
      }, 0),
    );
  }
}

const restText = (seconds) => (seconds ? `${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, "0")}초` : "끔");

/** Tap the timer while resting: change just this rest. */
function openRestNow() {
  if (!state.rest) return;
  const left = Math.max(0, Math.round((state.rest.end - Date.now()) / 1000));
  let chosen = left;
  openSheet(`
    <div class="row between"><h2>이번 휴식 시간</h2><button class="btn small" type="button" data-sheet="close">닫기</button></div>
    <p class="muted small-text">위아래로 끌어서 남은 시간을 정해요.</p>
    ${durationWheels(left)}
    <div class="row">
      <button class="btn grow" type="button" data-sheet="rest-default">기본값으로 저장</button>
      <button class="btn primary grow" type="button" data-sheet="rest-apply">적용</button>
    </div>`);
  initWheels((t) => (chosen = t));
  state.restChoice = () => chosen;
}

// ---- settings / backup -------------------------------------------------------
// GPT review 8: a short list first (6 rows), each opening one page; nothing to scroll past.
const IN_APP = () => document.documentElement.classList.contains("in-app");
const WHERE = () => (IN_APP() ? "이 앱에 저장" : "이 브라우저에 저장");
const SOUND_NAME = { off: "소리 끔", low: "소리 작게", mid: "소리 보통", high: "소리 크게" };
const soundKey = () => (state.data.settings.sound ? state.data.settings.alarmVolume ?? "high" : "off");
const chev = '<span class="set-chev" aria-hidden="true">›</span>';
const counts = (d) => ({
  workouts: d.workouts.filter((w) => w.end).length,
  routines: (d.routines || []).length,
  custom: (d.customExercises || []).filter((e) => !e.deleted).length,
  photos: allPhotos(d).length,
});
/** Calendar pictures no day points at any more (after 전체 교체 or 기록 삭제). */
async function dropLoosePhotos() {
  const used = new Set(allPhotos(state.data).map((p) => `d:${p.id}`));
  for (const id of mediaIds()) if (id.startsWith("d:") && !used.has(id)) await deleteMedia(id).catch(() => {});
}
async function onPhotoAdd(input) {
  const day = input.dataset.photoAdd;
  const files = [...input.files];
  input.value = "";
  if (!files.length) return;
  toast("사진 용량을 줄이는 중...", 8000);
  const r = await addPhotos(() => state.data, day, files);
  persist(true);
  const typed = ["body-kg", "body-smm"].map((k) => [k, $(k)?.value]); // typed but not saved yet
  render();
  for (const [k, v] of typed) if (v && $(k)) $(k).value = v;
  toast(
    [r.added ? `사진 ${r.added}장을 넣었어요` : "", r.over ? `하루 3장까지라 ${r.over}장은 뺐어요` : "", r.failed ? `${r.failed}장은 저장하지 못했어요` : ""].filter(Boolean).join(" · "),
    r.over || r.failed ? 4500 : 2500,
  );
  if (r.added) ghAutoBackup("눈바디 사진");
}
function ghSummary() {
  const c = ghConfig();
  if (!ghReady(c)) return "자동 백업 꺼짐";
  if (c.pending) return "자동 백업 실패 · 다시 시도 대기";
  return c.lastAt ? `자동 백업 ${agoText(c.lastAt)}` : "자동 백업 켜짐";
}
const pageHead = (title) => `
  <div class="set-head"><button class="set-back" type="button" data-sheet="settings" aria-label="설정으로">‹</button><h2>${title}</h2>
    <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">✕</button></div>`;

function openSettings(page = "list") {
  if (typeof page !== "string") page = "list";
  state.settingsPage = page;
  const st = state.data.settings;
  if (page === "rest") {
    openSheet(`${pageHead("휴식과 알림")}
    <div class="settings-card">
      <div class="row between"><b>기본 휴식 시간</b><span class="rest-val-pill" id="rest-value">${restText(st.restSeconds)}</span></div>
      ${durationWheels(st.restSeconds)}
      <p class="legend">세트를 완료하면 이 시간만큼 휴식 타이머가 돌아요. 0분 00초로 두면 타이머를 꺼요. 지금 운동의 이번 휴식만 바꾸려면 운동 화면 아래 휴식 시간을 누르세요.</p>
      <div class="row between setting-line"><span>휴식 끝 알림 소리</span>
        <span class="row" style="gap:6px"><select id="set-alarm" style="width:auto">${[["off", "끔"], ["low", "작게"], ["mid", "보통"], ["high", "크게"]]
          .map(([v, n]) => `<option value="${v}" ${soundKey() === v ? "selected" : ""}>${n}</option>`).join("")}</select>
        <button class="btn small" type="button" data-sheet="alarm-test">▶ 듣기</button></span></div>
      <p class="legend">폰의 미디어 볼륨을 따라가요. 소리가 작으면 폰 옆 볼륨 버튼으로 미디어 볼륨도 올려 주세요.</p>
      <label class="row between setting-line"><span>화면이 꺼져도 알림</span><input type="checkbox" class="toggle-switch" id="set-bg-alarm" ${st.bgAlarm !== false ? "checked" : ""}></label>
      <p class="legend">휴식하는 동안 조용한 소리를 틀어 두는 방식이라, 화면이 꺼지거나 다른 앱에 있어도 알림이 울려요. 다른 앱에서 듣던 음악이 휴식 동안 멈추거나 작아질 수 있어요. 그게 불편하면 꺼 주세요.</p>
    </div>`);
    initWheels((t) => {
      state.data.settings.restSeconds = t;
      const label = $("rest-value");
      if (label) label.textContent = restText(t);
      persist(true);
    });
    return;
  }
  if (page === "me") {
    openSheet(`${pageHead("내 정보와 표시")}
    <div class="settings-card">
      <label class="row between"><span>키 (cm)</span><input type="number" id="set-height" inputmode="numeric" min="120" max="230" placeholder="175" value="${st.heightCm ?? ""}" style="width:88px;text-align:center"></label>
      <p class="legend">카메라 거리·속도 계산에 써요 (이동 거리 cm, 속도 m/s).</p>
      <label class="row between setting-line"><span>피로도 지도 그림</span><select id="set-body" style="width:auto">
        <option value="3d" ${(st.bodyStyle ?? "3d") === "3d" ? "selected" : ""}>3D (돌려 보기)</option>
        <option value="photo" ${st.bodyStyle === "photo" ? "selected" : ""}>실사 (제미나이)</option>
        <option value="drawing" ${st.bodyStyle === "drawing" ? "selected" : ""}>단순 그림</option></select></label>
    </div>`);
    return;
  }
  if (page === "coach") {
    const weeks = COACH_WEEKS.includes(st.coachWeeks) ? st.coachWeeks : 4;
    const goal = COACH_GOALS[st.coachGoal] ? st.coachGoal : "hypertrophy";
    const seg = (key, list, cur) => `<div class="seg coach-seg">${list.map(([v, t]) => `<button type="button" class="${v === cur ? "on" : ""}" data-sheet="coach-set" data-k="${key}" data-v="${v}">${t}</button>`).join("")}</div>`;
    openSheet(`${pageHead("AI 코치용 기록")}
    <div class="settings-card coach-card">
      <p class="coach-lead">내 운동 기록을 정리한 .md 파일을 만들어요. GPT·Claude·Gemini에 올리면 트레이너처럼 종목마다 <b>증량 / 유지 / 디로드 / 보강</b>을 골라 줘요.</p>
      <b class="coach-label">기간</b>${seg("coachWeeks", COACH_WEEKS.map((w) => [w, `${w}주`]), weeks)}
      <b class="coach-label">목표</b>${seg("coachGoal", Object.entries(COACH_GOALS).map(([k, t]) => [k, t.split(" (")[0]]), goal)}
      <p class="legend">들어가는 것: 부탁 글, 키·최근 몸무게, 헬스장 기구·덤벨 무게·기계 이름, 종목별 세트(무게·횟수·RIR)와 추정 1RM 변화, 부위별 주당 세트. 사진·운동 메모는 들어가지 않아요.</p>
      <div class="coach-actions"><button type="button" class="btn" data-sheet="coach-copy">글 복사</button><button type="button" class="btn primary" data-sheet="coach-export">파일로 내보내기</button></div>
    </div>`);
    return;
  }
  if (page === "data") {
    const n = counts(state.data);
    openSheet(`${pageHead("백업과 복원")}
    <section class="backup-card">
      <div class="backup-head">
        <span class="backup-ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
        <div class="grow"><h3>${WHERE()}</h3><span class="muted small-text">${ghSummary()}</span></div>
      </div>
      <div class="backup-stats">
        <div><b>${n.workouts}회</b><span>완료 운동</span></div>
        <div><b>${n.routines}개</b><span>저장 루틴</span></div>
        <div><b>${n.custom}개</b><span>커스텀 종목</span></div>
      </div>
      <p class="backup-note">${IN_APP()
        ? "앱과 Chrome의 기록은 따로 저장돼요. 앱을 삭제하거나 폰을 바꾸기 전에 백업해 주세요."
        : "이 브라우저와 AI PT 앱의 기록은 따로 저장돼요. 사이트 데이터를 지우거나 폰을 바꾸기 전에 백업해 주세요."}</p>
      <div class="backup-actions">
        <button class="btn primary backup-save" type="button" data-sheet="export">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>백업 저장</span>
        </button>
        <button class="btn backup-load" type="button" data-sheet="import">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          <span>불러오기</span>
        </button>
      </div>
      <input type="file" id="import-file" accept="application/json,.json" hidden>
      <div class="gh-box" id="gh-box"></div>
    </section>
    <div class="set-danger">
      <button class="btn set-danger-btn" type="button" data-sheet="wipe">기록 삭제 관리…</button>
    </div>`);
    renderGhBox();
    return;
  }
  if (page === "app") {
    openSheet(`${pageHead("앱 정보")}
    <div class="settings-card">
      ${IN_APP()
        ? `<div class="row between"><span>AI PT 앱</span><b id="app-build">버전 확인 중</b></div>
           <button class="btn primary" type="button" data-app-update>앱 업데이트 확인</button>
           <p class="legend">화면은 인터넷이 될 때 저절로 새로 받아요. 블루투스 같은 앱 자체가 바뀌면 여기서 업데이트해요.</p>`
        : `<div class="row between"><span>웹으로 쓰는 중</span><b>Chrome</b></div>
           <p class="legend">안드로이드 앱(AI PT)으로 쓰면 화면을 옮기거나 꺼도 센서 연결이 유지돼요. 기록은 웹과 따로라 백업 저장 → 앱에서 불러오기로 옮겨요.</p>
           <a class="btn" href="https://github.com/hyeon8402/ai-pose-trainer/releases" target="_blank" rel="noopener">안드로이드 앱 받기</a>`}
    </div>
    <p class="legend credits">3D 근육 모델: 앱의 근육 그림을 바탕으로 Tripo AI로 만듦 · 3D 표시: three.js (MIT)</p>`);
    globalThis.Capacitor?.Plugins?.App?.getInfo?.().then((i) => {
      const el = $("app-build");
      if (el) el.textContent = `버전 ${i.build}`;
    }).catch(() => {});
    return;
  }
  // the list
  const row = (attrs, title, sub, id = "") =>
    `<${attrs.startsWith("href") ? "a" : "button type=\"button\""} class="menu-row" ${attrs}><span class="grow"><b>${title}</b><small ${id ? `id="${id}"` : ""}>${sub}</small></span>${chev}</${attrs.startsWith("href") ? "a" : "button"}>`;
  openSheet(`
    <div class="set-head"><h2>설정</h2><button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">✕</button></div>
    <div class="set-list">
      ${row('data-sheet="set-rest"', "휴식과 알림", `${restText(st.restSeconds)} · ${SOUND_NAME[soundKey()]}`)}
      ${row('href="sensor-setup.html"', "센서 설정", `${sensorBadge.text || "연결"} · 보정 · 센서 업데이트`, "set-sensor-sub")}
      ${row('data-sheet="manage"', "운동 종류와 폴더", "종목 편집과 폴더 관리")}
      ${row('data-sheet="set-me"', "내 정보와 표시", `키 ${st.heightCm ? st.heightCm + "cm" : "미입력"} · 피로도 ${{ drawing: "단순 그림", photo: "실사" }[st.bodyStyle] ?? "3D"}`)}
      ${row('data-sheet="set-coach"', "AI 코치용 기록", `.md 파일 · ${COACH_WEEKS.includes(st.coachWeeks) ? st.coachWeeks : 4}주 · ${(COACH_GOALS[st.coachGoal] ?? COACH_GOALS.hypertrophy).split(" (")[0]}`)}
      ${row('data-sheet="set-data"', "백업과 복원", `${WHERE()} · ${ghSummary()}`)}
      ${row('data-sheet="set-app"', "앱 정보", IN_APP() ? "AI PT 앱 업데이트 확인" : "웹으로 쓰는 중 · 안드로이드 앱")}
    </div>`);
}

// ---- sensor status in the header (GPT review 8 §4) ----------------------------
// Shown once a sensor was set up. Never opens a new connection: in the app the link lives on
// across screens, so it asks which sensors are connected now and reads the battery once.
const sensorBadge = { text: "", wasConnected: false };
async function updateSensorBadge() {
  const el = $("sensor-badge");
  if (!el) return;
  let known = null;
  try {
    known = JSON.parse(localStorage.getItem("ai-pose-trainer.sensorDevice") || "null");
  } catch (_e) {}
  if (!known) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const set = (cls, html, text) => {
    el.className = `sensor-badge ${cls}`;
    el.innerHTML = `${html} <span aria-hidden="true">›</span>`;
    sensorBadge.text = text;
    const sub = $("set-sensor-sub");
    if (sub) sub.textContent = `${text} · 보정 · 센서 업데이트`;
  };
  const bt = navigator.bluetooth;
  if (!bt?.native) {
    // Chrome: the connection belongs to the sensor page, so there is nothing to show here
    set("off", "센서 연결", "연결");
    return;
  }
  if (!sensorBadge.text) set("wait", "확인 중", "확인 중");
  let ids = [];
  try {
    ids = await bt.connectedIds();
  } catch (_e) {}
  // the phone's list holds every Bluetooth device connected right now (a watch, earbuds…):
  // only our sensor counts — the one set up in this app, or one named "AI PT"
  const ours = (d) => d.id === known.id || /AI PT/i.test(d.name || "");
  const dev = ids.length ? (await bt.getDevices()).find((d) => ids.includes(d.id) && ours(d)) : null;
  if (!dev) {
    if (sensorBadge.wasConnected) set("lost", "끊김 · 재연결", "끊김");
    else set("off", "센서 연결", "연결 안 됨");
    return;
  }
  sensorBadge.wasConnected = true;
  let battery = null;
  try {
    const { SVC_UUID, STATUS_UUID, parseStatus } = await import("../imu.js");
    const svc = await dev.gatt.getPrimaryService(SVC_UUID);
    const v = await (await svc.getCharacteristic(STATUS_UUID)).readValue();
    if (v?.byteLength) battery = parseStatus(v).battery;
  } catch (_e) {}
  set("on", `<span class="dot">●</span> 연결됨${battery != null ? ` ${battery}%` : ""}`, battery != null ? `연결됨 ${battery}%` : "연결됨");
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") updateSensorBadge();
});
setInterval(() => {
  if (document.visibilityState === "visible") updateSensorBadge();
}, 20000);

/** The AI-coach Markdown with the chosen period and goal. */
function coachText() {
  const st = state.data.settings;
  return coachReport({
    data: state.data,
    exercises: exList(),
    weeks: COACH_WEEKS.includes(st.coachWeeks) ? st.coachWeeks : 4,
    goal: COACH_GOALS[st.coachGoal] ? st.coachGoal : "hypertrophy",
  });
}

async function exportBackup() {
  const blob = new Blob([backupText(state.data, await exportMedia())], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `운동기록-백업-${dayKey(Date.now())}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  toast("백업 파일을 저장했어요 (다운로드 폴더)");
}

/**
 * Ask in the sheet and wait for one of its [data-choice] buttons; closing the sheet (back,
 * outside tap, ✕) answers null.
 */
function askSheet(html) {
  return new Promise((resolve) => {
    const done = (v) => {
      sheetBody.removeEventListener("click", onClick);
      sheet.removeEventListener("close", onClose);
      resolve(v);
    };
    const onClick = (e) => {
      const c = e.target.closest("[data-choice]");
      if (c) done(c.dataset.choice);
    };
    const onClose = () => done(null);
    openSheet(html);
    sheetBody.addEventListener("click", onClick);
    sheet.addEventListener("close", onClose);
  });
}

/** 합치기 / 전체 교체 / 취소, as three plain buttons. Anything else leaves the records alone. */
async function chooseRestoreMode(now, merged, backup) {
  return askSheet(`
    <div class="set-head"><h2>백업 불러오기</h2><button class="sheet-close-x" type="button" data-choice="cancel" aria-label="취소">✕</button></div>
    <div class="restore-compare"><div><small>지금</small><b>${now.workouts}회</b></div><div><small>백업</small><b>${backup.workouts}회</b></div></div>
    <div class="set-list">
      <button class="menu-row" type="button" data-choice="merge"><span class="grow"><b>기존 기록에 합치기</b><small>합치면 ${merged.workouts}회 · 같은 기록은 한 번만</small></span>${chev}</button>
      <button class="menu-row" type="button" data-choice="replace"><span class="grow"><b>백업으로 전체 교체</b><small>지금 기록을 지우고 백업 내용만 남겨요</small></span>${chev}</button>
    </div>
    <button class="btn" type="button" data-choice="cancel">취소</button>`);
}

async function confirmReplace(now, backup) {
  for (;;) {
    const c = await askSheet(`
      <div class="set-head"><h2>전체 교체할까요?</h2><button class="sheet-close-x" type="button" data-choice="cancel" aria-label="취소">✕</button></div>
      <div class="restore-compare"><div><small>지금 (지워져요)</small><b>${now.workouts}회</b><small>루틴 ${now.routines} · 종목 ${now.custom} · 눈바디 ${now.photos}장</small></div>
        <div><small>백업</small><b>${backup.workouts}회</b><small>루틴 ${backup.routines} · 종목 ${backup.custom} · 눈바디 ${backup.photos}장</small></div></div>
      <p class="legend">되돌릴 수 없어요. 설정(휴식 시간·키 등)도 백업 때 것으로 바뀌어요. 불안하면 지금 기록을 먼저 백업 파일로 저장해 두세요.</p>
      <button class="btn" type="button" data-choice="backup">지금 기록 먼저 백업 저장</button>
      <div class="row"><button class="btn grow" type="button" data-choice="cancel">취소</button>
        <button class="btn grow set-danger-solid" type="button" data-choice="replace">전체 교체</button></div>`);
    if (c === "backup") {
      await exportBackup();
      continue;
    }
    return c === "replace";
  }
}

/** Put a backup's text (and photos) into the app. Cancel, back or outside tap change nothing. */
async function applyBackup(text, media) {
  const backup = restoreBackup(text, state.data, { merge: false }); // throws on a bad file, before asking
  const now = counts(state.data);
  const mode = await chooseRestoreMode(now, counts(restoreBackup(text, state.data, { merge: true })), counts(backup));
  if (mode !== "merge" && mode !== "replace") return back();
  if (mode === "replace" && !(await confirmReplace(now, counts(backup)))) return back();
  const merge = mode === "merge";
  state.data = restoreBackup(text, state.data, { merge });
  await importMedia(media ?? backupMedia(text));
  persist(true);
  if (!merge) await dropLoosePhotos();
  closeSheet();
  render();
  toast(`불러왔어요 (${state.data.workouts.filter((w) => w.end).length}회 기록)`);
  return true;
  function back() {
    toast("불러오기를 취소했어요. 기록은 그대로예요");
    if (sheet.open) openSettings("data"); // ✕/취소 → back to 백업과 복원; back or outside tap just closes
    return false;
  }
}

async function importBackup(file) {
  if (!file) return;
  try {
    await applyBackup(await file.text());
  } catch (error) {
    toast(error.message || "불러오지 못했어요", 4000);
  }
}

// ---- GitHub 자동 백업 (private repo; see ghbackup.js) ----------------------------
let ghBusy = false;
let ghAgain = false;
/** Back up to GitHub if it is set up. Quiet on success unless asked; a failure is retried later. */
async function ghAutoBackup(label, { loud = false } = {}) {
  if (!ghReady()) return;
  if (ghBusy) {
    ghAgain = true; // something changed while the last one was going out
    return;
  }
  if (!navigator.onLine) {
    saveGhConfig({ pending: true });
    if (loud) toast("인터넷이 연결되면 백업할게요");
    return;
  }
  ghBusy = true;
  try {
    const media = await exportMedia((id) => !id.startsWith("d:")); // calendar photos go one by one
    const { dirty } = ghConfig();
    const dataText = backupText(state.data, {});
    const mediaText = Object.keys(media).length ? JSON.stringify(media) : null;
    await pushBackup({ dataText, mediaText, label, photos: allPhotos(state.data), getPhoto: (id) => getMedia(`d:${id}`) });
    if (dirty && ghConfig().dirty === dirty) saveGhConfig({ dirty: 0 });
    toast(loud ? "GitHub에 백업했어요" : "☁ GitHub 자동 백업 완료", loud ? 2500 : 1600);
  } catch (error) {
    saveGhConfig({ pending: true, lastError: error.message || "백업 실패" });
    toast(`GitHub 백업 실패: ${error.message || "알 수 없는 오류"} · 다음에 다시 시도해요`, 4500);
  } finally {
    ghBusy = false;
    if ($("gh-box")) renderGhBox();
    if (ghAgain) {
      ghAgain = false;
      if (!ghConfig().pending) ghAutoBackup(label);
    }
  }
}

/**
 * The calendar is changed in many small steps: one backup a minute after the last one, or when
 * the app is left. `dirty` (when it last changed) stays until a backup that has the change
 * went out, so one cut off by closing the app goes out the next time.
 */
let calTimer = 0;
function calendarBackup() {
  if (!ghReady()) return;
  saveGhConfig({ dirty: Math.max(Date.now(), (ghConfig().dirty || 0) + 1) });
  clearTimeout(calTimer);
  calTimer = setTimeout(sendCalendar, 60000);
}
function sendCalendar() {
  clearTimeout(calTimer);
  if (ghConfig().dirty) ghAutoBackup("달력");
}

const agoText = (t) => {
  if (!t) return "아직 없음";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
};

function renderGhBox() {
  const box = $("gh-box");
  if (!box) return;
  const c = ghConfig();
  const ready = ghReady(c);
  box.innerHTML = `
    <div class="gh-head">
      <span class="gh-ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.29-1.69-1.29-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5z"/></svg></span>
      <div class="grow"><b>GitHub 자동 백업</b><span class="muted small-text">${ready ? esc(c.repo) + " (비공개)" : "운동을 마치거나 달력을 고치면 내 비공개 저장소에 저장"}</span></div>
      <span class="backup-badge ${ready ? (c.pending ? "local" : "safe") : "local"}">${ready ? (c.pending ? "다시 시도 대기" : "연결됨") : "꺼짐"}</span>
    </div>
    ${ready
      ? `<p class="gh-status">마지막 백업: <b>${agoText(c.lastAt)}</b>${c.lastError && c.pending ? `<br><span class="gh-err">${esc(c.lastError)}</span>` : ""}</p>
         <div class="backup-actions">
           <button class="btn primary" type="button" data-sheet="gh-push">지금 백업</button>
           <button class="btn" type="button" data-sheet="gh-restore">불러오기</button>
         </div>
         <button class="btn small gh-off" type="button" data-sheet="gh-off">연결 해제 (여기서 열쇠 지우기)</button>`
      : !state.ghOpen
      ? `<button class="btn" type="button" data-sheet="gh-open">자동 백업 설정하기</button>`
      : `<label class="gh-field"><span>저장소</span><input type="text" id="gh-repo" value="${esc(c.repo || DEFAULT_REPO)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
         <label class="gh-field"><span>열쇠 (토큰)</span><input type="password" id="gh-token" placeholder="github_pat_..." autocomplete="off" autocapitalize="off" spellcheck="false"></label>
         <button class="btn primary" type="button" data-sheet="gh-connect">연결 확인</button>
         <p class="legend">열쇠는 저장소 하나에만 쓰기 권한이 있는 "Fine-grained token"으로 만들어 주세요. ${IN_APP() ? "토큰은 이 앱에 저장되며" : "토큰은 이 브라우저에 저장되며"} 백업 파일에는 포함되지 않아요.</p>`}`;
}

async function ghConnect() {
  const repo = $("gh-repo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
  const token = $("gh-token").value.trim();
  if (!token) return toast("열쇠(토큰)를 붙여 넣어 주세요");
  const c = { ...ghConfig(), repo, token };
  toast("연결 확인 중...", 8000);
  try {
    await checkRepo(c);
  } catch (error) {
    return toast(error.message || "연결하지 못했어요", 5000);
  }
  saveGhConfig({ repo, token, lastError: null, mediaHash: null, photosDone: [] });
  renderGhBox();
  await ghAutoBackup("첫 백업", { loud: true });
}

async function ghRestoreList() {
  let list;
  try {
    toast("백업 목록을 가져오는 중...", 8000);
    list = await listBackups(30);
  } catch (error) {
    return toast(error.message || "목록을 가져오지 못했어요", 5000);
  }
  toast("목록을 가져왔어요", 800);
  const when = (d) => new Date(d).toLocaleString("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card"><div class="grow"><span class="eyebrow">GITHUB BACKUPS</span><h2>어느 백업으로 불러올까요?</h2>
      <small class="muted">${esc(ghConfig().repo)} · 최근 ${list.length}개</small></div>
      <button class="sheet-close-x" type="button" data-sheet="settings" aria-label="닫기">✕</button></div>
    ${list.length
      ? `<div class="action-sheet-group gh-list">${list.map((b, i) => `<button class="btn action-sheet-item" type="button" data-ghsha="${esc(b.sha)}">
          <span class="act-label"><b>${when(b.date)}</b>${i === 0 ? ' <span class="backup-badge safe">최신</span>' : ""}<br><small class="muted">${esc(b.message.replace(/^백업: /, ""))}</small></span><span class="act-chev">›</span></button>`).join("")}</div>`
      : `<p class="muted">아직 백업이 없어요.</p>`}`);
}

/** Calendar photos the restored days mention but this phone does not have. */
async function ghFetchPhotos() {
  const todo = allPhotos(state.data).filter((p) => !mediaUrl(`d:${p.id}`));
  let missing = 0;
  for (const [i, p] of todo.entries()) {
    toast(`눈바디 사진을 받는 중... ${i + 1}/${todo.length}`, 20000);
    const blob = await fetchPhoto(p);
    if (blob) await putMedia(`d:${p.id}`, blob);
    else missing += 1;
  }
  if (!todo.length) return;
  render();
  toast(missing ? `사진 ${todo.length - missing}장을 받았어요 · ${missing}장은 백업에 없어요` : `눈바디 사진 ${todo.length}장도 불러왔어요`, 4000);
}

async function ghRestore(sha) {
  try {
    toast("백업을 받는 중...", 8000);
    const text = await fetchFile(DATA_PATH, sha);
    if (!text) return toast("그 백업을 찾지 못했어요", 4000);
    const mediaText = await fetchFile(MEDIA_PATH);
    if (await applyBackup(text, mediaText ? JSON.parse(mediaText) : {})) await ghFetchPhotos();
  } catch (error) {
    toast(error.message || "불러오지 못했어요", 5000);
  }
}

/** 기록 삭제 관리: what goes, what stays, back up first, then a deliberate second tap. */
async function wipeAll() {
  const n = counts(state.data);
  let armed = false;
  for (;;) {
    const c = await askSheet(`
      ${pageHead("기록 삭제")}
      <div class="settings-card">
        <b>지워지는 것</b>
        <p class="legend" style="margin:0">운동 기록 ${n.workouts}회, 저장 루틴 ${n.routines}개, 커스텀 종목 ${n.custom}개, 몸무게·골격근량 기록, 눈바디 사진 ${n.photos}장, 즐겨찾기·폴더, 종목 편집·숨김</p>
        <b class="setting-line">남는 것</b>
        <p class="legend" style="margin:0">설정(휴식 시간·소리·키), GitHub 연결과 저장소에 있는 백업</p>
      </div>
      <button class="btn" type="button" data-choice="backup">먼저 백업 저장</button>
      <div class="row"><button class="btn grow" type="button" data-choice="cancel">취소</button>
        <button class="btn grow set-danger-solid" type="button" data-choice="wipe">${armed ? "한 번 더 누르면 지워져요" : "기록 삭제"}</button></div>`);
    if (c === "backup") {
      await exportBackup();
      continue;
    }
    if (c === "wipe" && !armed) {
      armed = true;
      continue;
    }
    if (c !== "wipe") {
      if (c === "cancel") openSettings("data");
      return;
    }
    break;
  }
  const settings = state.data.settings;
  state.data = load({ getItem: () => null });
  state.data.settings = settings;
  stopRest();
  persist(true);
  await dropLoosePhotos();
  closeSheet();
  render();
  toast("모든 기록을 지웠어요");
}

// ---- wiring -------------------------------------------------------------------
initCalendar({
  view,
  sheetBody,
  openSheet,
  closeSheet,
  toast,
  data: () => state.data,
  changed(saved = true) {
    if (saved) {
      persist(true);
      calendarBackup();
    }
    render();
  },
  openRecords(day) {
    state.calDay = day;
    state.calMonth = new Date(`${day.slice(0, 7)}-01T00:00`).getTime();
    setTab("history");
  },
});
$("tabs").addEventListener("click", (event) => {
  const b = event.target.closest("[data-tab]");
  if (b) setTab(b.dataset.tab);
});
$("btn-settings").addEventListener("click", () => openSettings("list"));
updateSensorBadge();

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
  if (day) {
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
view.addEventListener("input", (event) => {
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
// swipe left/right on the focus screen to move between exercises
let touch = null;
view.addEventListener("touchstart", (event) => {
  touch = state.focus !== null && !event.target.closest("input, select, textarea, .dashes, .swipe-wrap") ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
}, { passive: true });
view.addEventListener("touchend", (event) => {
  if (!touch || state.focus === null || state.tab !== "workout") return;
  const dx = event.changedTouches[0].clientX - touch.x;
  const dy = event.changedTouches[0].clientY - touch.y;
  touch = null;
  const w = active();
  if (!w || Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
  const next = state.focus + (dx < 0 ? 1 : -1);
  if (next < 0 || next >= w.exercises.length) return;
  state.focus = next;
  render();
  window.scrollTo(0, 0);
}, { passive: true });

// ---- swipe a set row: → adds a set below it (copy), ← deletes it ----------------
const SWIPE_AT = 80; // px
let rowSwipe = null;
let swipeClickBlock = 0;
view.addEventListener("click", (event) => {
  if (Date.now() < swipeClickBlock) {
    event.stopPropagation();
    event.preventDefault();
  }
}, { capture: true });
// tap the toast after deleting a set to put it back
$("toast").addEventListener("click", () => {
  if (state.undoFn) {
    const fn = state.undoFn;
    state.undoFn = null;
    fn();
    persist(true);
    render();
    return toast("되돌렸어요");
  }
  const u = state.undoSet;
  if (!u) return;
  state.undoSet = null;
  u.entry.sets.splice(Math.min(u.si, u.entry.sets.length), 0, u.set);
  persist(true);
  render();
  toast("되돌렸어요");
});
view.addEventListener("touchstart", (event) => {
  const row = event.target.closest(".swipe-wrap .set-row");
  rowSwipe = row ? { row, x: event.touches[0].clientX, y: event.touches[0].clientY, dx: 0, on: false, dead: false } : null;
}, { passive: true });
view.addEventListener("touchmove", (event) => {
  const g = rowSwipe;
  if (!g || g.dead) return;
  const dx = event.touches[0].clientX - g.x;
  const dy = event.touches[0].clientY - g.y;
  if (!g.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (g.dead = true); // scrolling
    if (Math.abs(dx) < 12) return;
    g.on = true;
    g.row.classList.add("swiping");
    document.activeElement?.blur?.();
  }
  event.preventDefault();
  g.dx = Math.max(-140, Math.min(140, dx));
  g.row.style.transform = `translateX(${g.dx}px)`;
  const wrap = g.row.parentElement;
  wrap.classList.toggle("go-add", g.dx >= SWIPE_AT);
  wrap.classList.toggle("go-del", g.dx <= -SWIPE_AT);
  wrap.classList.toggle("dir-add", g.dx > 0);
  wrap.classList.toggle("dir-del", g.dx < 0);
}, { passive: false });
view.addEventListener("touchend", () => {
  const g = rowSwipe;
  rowSwipe = null;
  if (!g || !g.on) return;
  g.row.classList.remove("swiping");
  g.row.style.transform = "";
  const wrap = g.row.parentElement;
  wrap.classList.remove("go-add", "go-del", "dir-add", "dir-del");
  // a swipe is not a tap: ignore a click that follows right away (✓ or a box under the finger)
  swipeClickBlock = Date.now() + 400;
  if (Math.abs(g.dx) < SWIPE_AT) return;
  const w = cur();
  const entry = w?.exercises[Number(g.row.dataset.ei)];
  const si = Number(g.row.dataset.si);
  if (!entry || !entry.sets[si]) return;
  try {
    localStorage.setItem("ai-pose-trainer.swipeUsed", "1"); // the "밀면 추가·삭제" tip has done its job
  } catch (_e) {}
  if (g.dx > 0) {
    const from = entry.sets[si];
    readRow(g.row, from);
    entry.sets.splice(si + 1, 0, normalizeSet({ ...from, done: false, doneAt: undefined, cam: undefined, type: from.type === "warmup" ? "normal" : from.type }));
    navigator.vibrate?.(15);
    toast(`${si + 2}번째에 세트를 추가했어요`);
  } else {
    const removed = entry.sets.splice(si, 1)[0];
    navigator.vibrate?.(25);
    toast(`${si + 1}번째 세트를 지웠어요 · 여기를 누르면 되돌려요`, 4500);
    state.undoSet = { entry, si, set: removed };
  }
  persist(true);
  render();
});
view.addEventListener("touchcancel", () => {
  if (rowSwipe?.on) {
    rowSwipe.row.style.transform = "";
    rowSwipe.row.classList.remove("swiping");
  }
  rowSwipe = null;
});

// ---- swipe an exercise in the list: ← takes it out, → shows its info ----------
let ovSwipe = null;
view.addEventListener("touchstart", (event) => {
  const row = event.target.closest(".ov-swipe .ov-row");
  ovSwipe = row && !event.target.closest(".drag-handle") ? { row, x: event.touches[0].clientX, y: event.touches[0].clientY, dx: 0, on: false, dead: false } : null;
}, { passive: true });
view.addEventListener("touchmove", (event) => {
  const g = ovSwipe;
  if (!g || g.dead) return;
  const dx = event.touches[0].clientX - g.x;
  const dy = event.touches[0].clientY - g.y;
  if (!g.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (g.dead = true);
    if (Math.abs(dx) < 12) return;
    g.on = true;
    g.row.classList.add("swiping");
  }
  event.preventDefault();
  g.dx = Math.max(-140, Math.min(140, dx));
  g.row.style.transform = `translateX(${g.dx}px)`;
  const wrap = g.row.parentElement;
  wrap.classList.toggle("dir-info", g.dx > 0);
  wrap.classList.toggle("dir-del", g.dx < 0);
  wrap.classList.toggle("go-info", g.dx >= SWIPE_AT);
  wrap.classList.toggle("go-del", g.dx <= -SWIPE_AT);
}, { passive: false });
const endOvSwipe = async () => {
  const g = ovSwipe;
  ovSwipe = null;
  if (!g || !g.on) return;
  g.row.classList.remove("swiping");
  g.row.style.transform = "";
  g.row.parentElement.classList.remove("dir-del", "dir-info", "go-del", "go-info");
  swipeClickBlock = Date.now() + 400;
  if (Math.abs(g.dx) < SWIPE_AT) return;
  const w = cur();
  const ei = Number(g.row.dataset.ei);
  const entry = w?.exercises[ei];
  if (!entry) return;
  if (g.dx > 0) return showExercise(entry.exId); // → 정보, ← 빼기 (same sides as the set rows: ← removes)
  if (entry.sets.some((x) => x.done) && !(await askConfirm(`${exName(entry.exId)}에 완료한 세트가 있어요. 그래도 뺄까요?`))) return;
  w.exercises.splice(ei, 1);
  if (state.focus !== null && state.focus >= w.exercises.length) state.focus = null;
  navigator.vibrate?.(25);
  persist(true);
  render();
  toast(`${exName(entry.exId)}을(를) 뺐어요 · 여기를 누르면 되돌려요`, 4500);
  state.undoFn = () => w.exercises.splice(Math.min(ei, w.exercises.length), 0, entry);
};
view.addEventListener("touchend", endOvSwipe);
view.addEventListener("touchcancel", () => {
  if (ovSwipe?.on) {
    ovSwipe.row.style.transform = "";
    ovSwipe.row.classList.remove("swiping");
    ovSwipe.row.parentElement.classList.remove("dir-del", "dir-info", "go-del", "go-info");
  }
  ovSwipe = null;
});

// ---- drag ⋯ on the exercise list to change the order ----------------------------
let rowDrag = null;
view.addEventListener("pointerdown", (event) => {
  const handle = event.target.closest(".ov-row .drag-handle");
  if (!handle) return;
  const row = handle.closest(".ov-swipe");
  rowDrag = { row, handle, id: event.pointerId, y: event.clientY, on: false, from: Number(row.dataset.ei), to: Number(row.dataset.ei) };
});
view.addEventListener("pointermove", (event) => {
  const g = rowDrag;
  if (!g || event.pointerId !== g.id) return;
  const dy = event.clientY - g.y;
  if (!g.on) {
    if (Math.abs(dy) < 8) return;
    g.on = true;
    g.handle.setPointerCapture?.(event.pointerId);
    g.rows = [...g.row.parentElement.querySelectorAll(".ov-swipe")];
    g.mids = g.rows.map((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; });
    g.h = g.row.getBoundingClientRect().height + 2;
    g.row.classList.add("dragging");
    navigator.vibrate?.(10);
  }
  event.preventDefault();
  g.row.style.transform = `translateY(${dy}px)`;
  const mid = g.mids[g.from] + dy;
  let to = g.from;
  while (to < g.rows.length - 1 && mid > g.mids[to + 1]) to++;
  while (to > 0 && mid < g.mids[to - 1]) to--;
  g.to = to;
  // slide the others out of the way
  g.rows.forEach((r, i) => {
    if (r === g.row) return;
    const shift = g.from < to && i > g.from && i <= to ? -g.h : g.from > to && i < g.from && i >= to ? g.h : 0;
    r.style.transform = shift ? `translateY(${shift}px)` : "";
  });
});
const endRowDrag = (event) => {
  const g = rowDrag;
  if (!g || (event && event.pointerId !== g.id)) return;
  rowDrag = null;
  if (!g.on) return; // a plain tap: the click opens the menu
  g.rows.forEach((r) => (r.style.transform = ""));
  g.row.classList.remove("dragging");
  swipeClickBlock = Date.now() + 400; // the click after a drag must not open the menu
  const w = cur();
  if (!w || g.to === g.from) return;
  const [moved] = w.exercises.splice(g.from, 1);
  w.exercises.splice(g.to, 0, moved);
  if (state.focus === g.from) state.focus = g.to;
  persist(true);
  render();
};
view.addEventListener("pointerup", endRowDrag);
view.addEventListener("pointercancel", endRowDrag);

// a GitHub backup that failed (no signal at the gym) is retried later
const retryGh = () => {
  if (ghBusy) return;
  if (ghConfig().pending) ghAutoBackup("밀린 백업");
  else sendCalendar();
};
window.addEventListener("online", retryGh);
setTimeout(retryGh, 4000);

// save right away when leaving the page
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    persist(true);
    sendCalendar();
  } else retryGh();
});

askToKeep().then((kept) => (state.persisted = kept));
state.pickPart = state.data.settings.lastPick || null;
setTab("workout");
loadAll().then(render); // the user's own pictures, then draw again with them
