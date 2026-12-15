/**
 * Workout log app (index.html): today's workout, history calendar, statistics with
 * estimated 1RM, and the muscle fatigue map. Everything is stored on the phone.
 * (Written for the Korean fork; not part of the original project.)
 */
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
  workoutSummary,
} from "./calc.js";
import { EQUIPMENT, MUSCLES, MUSCLE_GROUPS, PARTS, builtInExercise, exerciseList, findExercise, inMuscleGroup, partFor } from "./catalog.js";
import { deleteMedia, exportMedia, importMedia, loadAll, mediaUrl, putMedia } from "./media.js";
import { askToKeep, backupMedia, backupText, dayPart, load, newId, normalizeSet, restoreBackup, save } from "./store.js";

const $ = (id) => document.getElementById(id);
const view = $("view");
const sheet = $("sheet");
const sheetBody = $("sheet-body");

const TITLES = { workout: "홈", history: "기록", stats: "통계", exercise: "종목별 기록" };
const SET_TYPES = ["normal", "warmup", "drop", "failure"];
const TYPE_LABEL = { warmup: "W", drop: "D", failure: "F" };
const TYPE_NAME = { normal: "일반", warmup: "워밍업", drop: "드롭", failure: "실패" };

const state = {
  data: load(),
  tab: "workout",
  calMonth: startOfMonth(Date.now()),
  calDay: null,
  statsEx: null,
  statsMetric: "best1RM",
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
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

// ---- tabs ---------------------------------------------------------------------
function setTab(tab) {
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
  const renderers = { workout: renderWorkout, history: renderHistory, stats: renderStats, exercise: renderExerciseStats };
  view.innerHTML = renderers[state.tab]();
  if (state.tab === "workout") tickElapsed();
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
  const w = active();
  if (!w) return renderHome();
  const sum = workoutSummary(w, exList());
  const prs = personalRecords(state.data.workouts, w);
  const started = new Date(w.start).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  return `
  <section class="card workout-head">
    <div class="row between">
      <div><h2>${workoutTitle(w)}</h2><span class="muted small-text">시작 ${started}</span></div>
      <b class="rest-time" id="elapsed">0:00</b>
    </div>
    <div class="target-map">${bodyMapSvg(targetMap(w), state.data.settings.bodyStyle)}</div>
    ${w.exercises.length ? `<div class="fatigue-legend"><span><i style="background:${fatigueColor(95)}"></i>주 근육</span><span><i style="background:${fatigueColor(45)}"></i>보조 근육</span></div>
    <div class="stat-grid">
      <div class="stat"><b>${sum.sets}</b><span>완료 세트</span></div>
      <div class="stat"><b>${fmt(sum.volume, 0)}</b><span>볼륨 (kg)</span></div>
      <div class="stat"><b>${w.exercises.length}</b><span>종목</span></div>
    </div>` : `<p class="muted small-text" style="text-align:center">아래 '운동 추가'로 오늘 할 운동을 골라 보세요.</p>`}
  </section>
  ${w.exercises.map((entry, ei) => renderExerciseCard(w, entry, ei, prs)).join("")}
  <div class="row">
    <button class="btn grow danger" type="button" data-action="cancel-workout">운동 취소</button>
    <button class="btn primary grow" type="button" data-action="finish">운동 완료</button>
  </div>
  ${w.exercises.length ? `<p class="legend">세트 번호를 누르면 종류가 바뀌어요: 일반 → <b style="color:var(--warn)">W</b> 워밍업 → <b style="color:#c49bff">D</b> 드롭 → <b style="color:var(--bad)">F</b> 실패. 워밍업은 통계와 피로도에서 빠져요. RIR은 "몇 개 더 할 수 있었나"예요.</p>` : ""}
  <div class="bottom-action"><button class="btn add-ex" type="button" data-action="pick">＋ 운동 추가</button></div>`;
}

function renderHome() {
  const fatigue = muscleFatigue(state.data.workouts, Date.now(), exList());
  const tired = Object.entries(fatigue)
    .filter(([, f]) => f.percent >= FATIGUE.recoveredBelow)
    .sort((a, b) => b[1].percent - a[1].percent);
  const last = [...state.data.workouts].filter((w) => w.end).sort((a, b) => b.start - a.start)[0];
  const routines = [...(state.data.routines || [])].sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
  return `
  <div class="quick-tiles">
    <a class="tile" href="camera.html"><span>📷</span>카메라 세기</a>
    <button class="tile" type="button" data-goto="stats"><span>🔥</span>피로도</button>
    <button class="tile" type="button" data-goto="history"><span>📅</span>지난 기록</button>
  </div>
  <h2 class="section-title">내 루틴</h2>
  ${routines.length
    ? routines.map((r) => `
      <section class="card routine">
        <div class="row between">
          <div class="grow"><h3>${esc(r.name)}</h3>
            <span class="muted small-text">${r.exIds.map((id) => esc(exName(id))).slice(0, 4).join(" · ")}${r.exIds.length > 4 ? ` 외 ${r.exIds.length - 4}개` : ""}</span>
            ${r.lastUsed ? `<span class="muted small-text"> · 최근 ${dateText(r.lastUsed)}</span>` : ""}</div>
          <button class="btn small" type="button" data-routine-edit="${esc(r.id)}" aria-label="루틴 수정">⋯</button>
        </div>
        <button class="btn primary" type="button" data-routine-start="${esc(r.id)}">이 루틴으로 시작</button>
      </section>`).join("")
    : `<section class="card empty">아직 루틴이 없어요.<br>아래 '＋ 추가'로 자주 하는 운동 묶음을 만들어 두세요.</section>`}
  ${state.data.workouts.length ? `
  <section class="card">
    <div class="row between"><h3>몸 상태</h3><button class="btn small" type="button" data-goto="stats">피로도 지도</button></div>
    ${tired.length ? `<div class="chips-line">${tired.map(([m, f]) => `<span class="chip" style="background:${fatigueColor(f.percent)};color:#14100a">${MUSCLES[m].name} ${Math.round(f.percent)}%</span>`).join("")}</div><span class="muted small-text">아직 회복 중인 부위예요</span>` : `<span class="muted small-text">모든 부위가 회복됐어요</span>`}
  </section>` : ""}
  ${last ? `<section class="card"><h3>지난 운동</h3>${workoutCardBody(last)}</section>` : ""}
  <div class="bottom-action two">
    <button class="btn free" type="button" data-action="start">⚡ 자유운동</button>
    <button class="btn add-routine" type="button" data-action="new-routine">＋ 추가</button>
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
    <div class="row between"><h2>${d.id ? "루틴 수정" : "새 루틴"}</h2><button class="btn small" type="button" data-sheet="close">닫기</button></div>
    <input type="text" id="routine-name" placeholder="루틴 이름 (예: 가슴·삼두 날)" maxlength="30" value="${esc(d.name)}">
    <div class="routine-list">${d.exIds.length
      ? d.exIds.map((exId, i) => `<div class="routine-item">${thumb(exOf(exId))}<span class="grow">${i + 1}. ${esc(exName(exId))}</span>
          <button class="btn small" type="button" data-rmove="${i}:-1" ${i === 0 ? "disabled" : ""} aria-label="위로">↑</button>
          <button class="btn small" type="button" data-rmove="${i}:1" ${i === d.exIds.length - 1 ? "disabled" : ""} aria-label="아래로">↓</button>
          <button class="btn small danger" type="button" data-rremove="${i}" aria-label="빼기">✕</button></div>`).join("")
      : `<p class="muted small-text">아직 담은 운동이 없어요.</p>`}</div>
    <button class="btn" type="button" data-sheet="routine-pick">＋ 운동 추가</button>
    <button class="btn primary" type="button" data-sheet="routine-save">저장</button>
    ${d.id ? `<button class="btn small danger" type="button" data-sheet="routine-delete">루틴 삭제</button>` : ""}`);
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
  state.data.workouts.push({ id: newId(), start: Date.now(), end: null, note: "", title: r.name, exercises: [] });
  r.exIds.forEach((exId) => addExercise(exId, false));
  persist(true);
  render();
}

function renderExerciseCard(w, entry, ei, prs) {
  const exercise = exOf(entry.exId);
  const kind = exercise?.kind ?? "weight";
  const prev = previousSets(state.data.workouts, entry.exId, w.id);
  const muscles = exercise ? exercise.primary.map((m) => MUSCLES[m].name).join(" · ") : "";
  const camera = exercise?.camera
    ? `<a class="btn small" href="camera.html?exercise=${encodeURIComponent(exercise.camera)}" title="카메라로 횟수 세기">📷</a>`
    : "";
  const timeRow = kind === "time";
  const header = timeRow
    ? `<div class="set-row time header"><span>세트</span><span>이전</span><span>초</span><span>RIR</span><span>✓</span></div>`
    : `<div class="set-row header"><span>세트</span><span>이전</span><span>${kind === "reps" ? "+kg" : "kg"}</span><span>회</span><span>RIR</span><span>✓</span></div>`;
  let number = 0;
  const rows = entry.sets
    .map((s, si) => {
      if (s.type !== "warmup") number += 1;
      const label = TYPE_LABEL[s.type] ?? number;
      const p = prev[si];
      const prevText = p ? setText(p, kind).replace(" × ", "×") : "";
      const rir = `<select data-field="rir" aria-label="남은 횟수(RIR)">${["", 0, 1, 2, 3, 4, 5]
        .map((v) => `<option value="${v}" ${String(s.rir ?? "") === String(v) ? "selected" : ""}>${v === "" ? "-" : v === 5 ? "5+" : v}</option>`)
        .join("")}</select>`;
      const isPr = prs.has(`${ei}-${si}`);
      const inputs = timeRow
        ? `<input data-field="sec" type="number" inputmode="numeric" min="0" placeholder="${p?.sec ?? "초"}" value="${s.sec ?? ""}">`
        : `<input data-field="kg" type="number" inputmode="decimal" min="0" step="0.5" placeholder="${p?.kg ?? (kind === "reps" ? "0" : "kg")}" value="${kgText(s.kg)}">
           <input data-field="reps" type="number" inputmode="numeric" min="0" placeholder="${p?.reps ?? "회"}" value="${s.reps ?? ""}">`;
      return `<div class="set-row${timeRow ? " time" : ""}${s.done ? " done" : ""}" data-ei="${ei}" data-si="${si}">
        <button class="set-type ${s.type}" type="button" data-action="cycle-type" aria-label="세트 종류: ${TYPE_NAME[s.type]}">${label}</button>
        <span class="prev">${isPr ? '<span class="pr">🏆 PR</span>' : s.cam?.score != null ? `<span class="cam">📷 ${s.cam.score}점</span>` : esc(prevText)}</span>
        ${inputs}${rir}
        <button class="check" type="button" data-action="toggle-done" aria-label="세트 완료" aria-pressed="${s.done}">✓</button>
      </div>`;
    })
    .join("");
  return `
  <section class="card" data-ei="${ei}">
    <div class="ex-head">
      <button class="thumb-btn" type="button" data-show="${esc(entry.exId)}" aria-label="운동 모습 보기">${thumb(exercise)}</button>
      <h3>${esc(exName(entry.exId))} <span class="muted small-text">${esc(muscles)}</span></h3>
      ${camera}
      <button class="btn small" type="button" data-action="remove-exercise" aria-label="종목 삭제">✕</button>
    </div>
    <div class="sets">${header}${rows}</div>
    <div class="row">
      <button class="btn small grow" type="button" data-action="add-set">+ 세트</button>
      <button class="btn small" type="button" data-action="remove-set" ${entry.sets.length ? "" : "disabled"}>− 세트</button>
    </div>
  </section>`;
}

function startWorkout() {
  if (active()) return;
  state.data.workouts.push({ id: newId(), start: Date.now(), end: null, note: "", exercises: [] });
  persist(true);
  render();
  window.scrollTo(0, 0);
}

function addExercise(exId, finish = true) {
  const w = active();
  if (!w) return;
  const prev = previousSets(state.data.workouts, exId, w.id);
  const sets = prev.length
    ? prev.map((s) => normalizeSet({ ...s, done: false, doneAt: undefined }))
    : [normalizeSet({}), normalizeSet({}), normalizeSet({})];
  w.exercises.push({ exId, sets });
  persist(true);
  if (!finish) return;
  closeSheet();
  render();
  // scroll to the new card
  requestAnimationFrame(() => view.querySelector(`.card[data-ei="${w.exercises.length - 1}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

function finishWorkout() {
  const w = active();
  if (!w) return;
  const done = w.exercises.some((e) => e.sets.some((s) => s.done));
  if (!done) {
    if (!confirm("완료한 세트가 없어요. 이 운동을 지울까요?")) return;
    state.data.workouts = state.data.workouts.filter((x) => x !== w);
  } else {
    // keep only finished sets, and drop exercises with none
    w.exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.done) })).filter((e) => e.sets.length);
    w.end = Date.now();
    const prs = personalRecords(state.data.workouts, w).size;
    const sum = workoutSummary(w, exList());
    toast(`수고했어요! ${sum.minutes}분 · ${sum.sets}세트 · ${fmt(sum.volume, 0)}kg${prs ? ` · 🏆 PR ${prs}개` : ""}`, 4000);
  }
  stopRest();
  persist(true);
  render();
}

function onWorkoutClick(target) {
  const action = target.dataset.action;
  const w = active();
  const row = target.closest("[data-si]");
  const card = target.closest(".card[data-ei]");
  const ei = Number((row || card)?.dataset.ei);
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
      return finishWorkout();
    case "cancel-workout":
      if (w && confirm("이 운동 기록을 지울까요? 되돌릴 수 없어요.")) {
        state.data.workouts = state.data.workouts.filter((x) => x !== w);
        stopRest();
        persist(true);
        render();
      }
      return;
    case "remove-exercise":
      if (entry && confirm(`${exName(entry.exId)}을(를) 오늘 운동에서 뺄까요?`)) {
        w.exercises.splice(ei, 1);
        persist(true);
        render();
      }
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
      s.type = SET_TYPES[(SET_TYPES.indexOf(s.type) + 1) % SET_TYPES.length];
      persist(true);
      return render();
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
        if (s.type !== "warmup") startRest();
        if (navigator.vibrate) navigator.vibrate(20);
      } else {
        s.done = false;
        delete s.doneAt;
      }
      persist(true);
      render();
      if (s.done && personalRecords(state.data.workouts, w).has(`${ei}-${si}`)) toast("🏆 개인 기록 달성! (추정 1RM)");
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

function onWorkoutInput(target) {
  const row = target.closest("[data-si]");
  const w = active();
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

// ---- rest timer -----------------------------------------------------------------
let restTimer = null;
let audio = null;
function startRest(seconds = state.data.settings.restSeconds) {
  if (!seconds) return;
  state.rest = { end: Date.now() + seconds * 1000, total: seconds, alerted: false };
  $("rest-bar").hidden = false;
  document.body.classList.add("resting");
  clearInterval(restTimer);
  restTimer = setInterval(tickRest, 250);
  tickRest();
}
function stopRest() {
  state.rest = null;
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
  if (left <= 0 && !r.alerted) {
    r.alerted = true;
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    beep();
  }
  if (left < -120) stopRest(); // forgotten timer: hide it after two minutes
}
function beep() {
  if (!state.data.settings.sound) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    for (const [i, f] of [[0, 880], [1, 1175]]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = f;
      gain.gain.value = 0.1;
      osc.connect(gain).connect(audio.destination);
      osc.start(audio.currentTime + i * 0.18);
      osc.stop(audio.currentTime + i * 0.18 + 0.14);
    }
  } catch (_error) {
    /* no sound */
  }
}
$("rest-time").addEventListener("click", openRestNow);
$("rest-bar").addEventListener("click", (event) => {
  const b = event.target.closest("[data-rest]");
  if (!b || !state.rest) return;
  if (b.dataset.rest === "skip") return stopRest();
  const delta = Number(b.dataset.rest);
  state.rest.end += delta * 1000;
  state.rest.total = Math.max(5, state.rest.total + delta);
  state.rest.alerted = state.rest.end <= Date.now();
  tickRest();
});

// ---- exercise picker ----------------------------------------------------------
function openSheet(html, size = "") {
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

function openPicker(target = "workout", keep = []) {
  state.pickTarget = target;
  state.pickSelected = [...keep];
  openSheet(`
    <div class="picker-top">
      <button class="btn small icon" type="button" data-sheet="close" aria-label="닫기">‹</button>
      <input type="search" id="pick-search" placeholder="종목 검색 (예: 벤치, 스쿼트)" autocomplete="off">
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
    <button class="btn primary pick-add" type="button" data-sheet="add-selected" id="pick-add" hidden></button>`, "tall");
  renderPickFilters();
  renderPickList();
  $("pick-scroll").addEventListener("scroll", (e) => ($("pick-top").hidden = e.target.scrollTop < 400));
}

function renderPickFilters() {
  const row1 = [
    ["전체", "전체"], ["fav", "좋아하는"], ["freq", "자주하는"], ["recent", "최근"], ["mine", "커스텀"],
    ...folders().map((f) => [`f:${f.id}`, `📁 ${esc(f.name)}`]),
  ];
  if (!row1.some(([v]) => v === state.pickPart)) state.pickPart = "전체";
  const chips = (row, current, attr) =>
    row.map(([v, t]) => `<button type="button" class="${v === current ? "on" : ""}" data-${attr}="${esc(v)}">${t}</button>`).join("");
  $("pick-row1").innerHTML = chips(row1, state.pickPart, "part");
  $("pick-row2").innerHTML = chips(["전체", ...Object.keys(MUSCLE_GROUPS)].map((g) => [g, g]), state.pickMuscle, "muscle-group");
  $("pick-row3").innerHTML = chips(["전체", ...EQUIPMENT].map((g) => [g, g]), state.pickEq, "eq");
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
          const order = state.pickSelected.indexOf(e.id);
          return `<div class="pick-row ${order >= 0 ? "picked" : ""}" data-pick="${esc(e.id)}">
            <button type="button" class="fav ${isFavorite(e.id) ? "on" : ""}" data-fav="${esc(e.id)}" aria-label="좋아하는 운동">${isFavorite(e.id) ? "♥" : "♡"}</button>
            <span class="pick-thumb">${thumb(e)}${order >= 0 ? `<b class="pick-order">${order + 1}</b>` : ""}</span>
            <span class="pick-text"><b>${esc(e.name)}${e.camera ? " 📷" : ""}</b>
              <small>${names(e.primary) || "근육 정보 없음"}${e.secondary.length ? ` <i>· ${names(e.secondary)}</i>` : ""}</small>
              <small class="meta">${esc(e.eq ?? "기타")}${used.get(e.id) ? ` · ${used.get(e.id)}번` : ""}</small></span>
            <button type="button" class="more" data-edit="${esc(e.id)}" aria-label="수정·폴더·숨기기">⋯</button>
          </div>`;
        })
        .join("")
    : `<p class="muted pick-empty">${q ? "찾는 종목이 없어요. '커스텀 운동 추가'로 만들어 보세요." : mode.startsWith("f:") ? "이 폴더가 비어 있어요. ⚙에서 폴더에 운동을 담아 보세요." : empty[mode] || "해당하는 종목이 없어요."}</p>`;
  renderPickAdd();
}

function renderPickAdd() {
  const btn = $("pick-add");
  if (!btn) return;
  const n = state.pickSelected.length;
  btn.hidden = n === 0;
  btn.textContent = state.pickTarget === "routine" ? `루틴에 ${n}개 담기` : active() ? `${n}개 운동 추가` : `${n}개로 운동 시작`;
}

function togglePick(id) {
  const i = state.pickSelected.indexOf(id);
  if (i >= 0) state.pickSelected.splice(i, 1);
  else state.pickSelected.push(id);
  renderPickList();
}

function addSelected() {
  if (state.pickTarget === "routine") {
    for (const id of state.pickSelected) if (!state.routineDraft.exIds.includes(id)) state.routineDraft.exIds.push(id);
    state.pickSelected = [];
    return openRoutineEditor();
  }
  if (!active()) state.data.workouts.push({ id: newId(), start: Date.now(), end: null, note: "", exercises: [] });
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
function openManage() {
  openSheet(`
    <div class="row between"><h2>운동 종류 관리</h2><div class="row">
      ${active() ? '<button class="btn small" type="button" data-sheet="picker">뒤로</button>' : ""}
      <button class="btn small" type="button" data-sheet="close">닫기</button></div></div>
    <h3>폴더 <span class="muted small-text">(예: 헬스장 이름별로 할 수 있는 운동 묶기)</span></h3>
    <div class="chips-line">${folders()
      .map((f) => `<button type="button" class="chip on" data-folder="${esc(f.id)}">📁 ${esc(f.name)} ${f.exIds.length}</button>`)
      .join("")}<button type="button" class="chip" data-sheet="new-folder">+ 폴더 만들기</button></div>
    <button class="btn primary" type="button" data-sheet="new">+ 새 운동 만들기</button>
    <input type="search" id="manage-search" placeholder="종목 검색" autocomplete="off">
    <div class="chips-line" id="manage-parts">${["전체", ...PARTS, "내 운동", "숨김"]
      .map((p) => `<button type="button" class="chip ${p === state.managePart ? "on" : ""}" data-mpart="${p}">${p}</button>`)
      .join("")}</div>
    <div class="pick-list" id="manage-list"></div>
    <p class="legend">기본 종목도 이름·부위·근육을 바꾸거나 숨길 수 있어요. 숨겨도 지난 기록은 그대로 남아요.</p>`);
  renderManageList();
}

function renderManageList() {
  const q = ($("manage-search")?.value || "").replace(/\s/g, "").toLowerCase();
  const used = usage();
  const p = state.managePart;
  const list = exList()
    .filter((e) => !(e.mine && e.deleted))
    .filter((e) => q || (p === "숨김" ? e.hidden : p === "전체" ? true : p === "내 운동" ? e.mine : e.part === p))
    .filter((e) => !q || e.name.replace(/\s/g, "").toLowerCase().includes(q));
  $("manage-list").innerHTML = list.length
    ? list
        .map((e) => {
          const tags = [e.mine ? "내 운동" : "", e.edited ? "수정됨" : "", e.hidden ? "숨김" : ""].filter(Boolean);
          return `<button type="button" class="has-thumb" data-edit="${esc(e.id)}" ${e.hidden ? 'style="opacity:.55"' : ""}>${thumb(e)}<span class="pick-text">
            <span>${esc(e.name)} ${tags.map((t) => `<span class="chip">${t}</span>`).join(" ")}</span>
            <small>${e.primary.map((m) => MUSCLES[m]?.name ?? m).join(", ") || "근육 정보 없음"}${used.get(e.id) ? ` · ${used.get(e.id)}번 함` : ""}</small></span></button>`;
        })
        .join("")
    : `<p class="muted">해당하는 종목이 없어요.</p>`;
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
        folders: folders().filter((f) => (id ? f.exIds.includes(id) : state.pickPart === `f:${f.id}`)).map((f) => f.id),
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
    : hasPicture ? thumb(draft, "thumb motion-pic") : `<span class="motion-empty"><b>＋</b>비슷한 운동 모션 추가</span>`;
  const extra = [];
  if (fid && original && e.edited) extra.push(`<button class="btn small" type="button" data-sheet="restore">기본값으로</button>`);
  if (fid && e.hidden) extra.push(`<button class="btn small" type="button" data-sheet="unhide">다시 보이기</button>`);
  else if (fid && original) extra.push(`<button class="btn small danger" type="button" data-sheet="hide">숨기기</button>`);
  if (fid && e.mine) extra.push(`<button class="btn small danger" type="button" data-sheet="delete-exercise">삭제</button>`);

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
    folders: ["폴더", folders().map((f) => `<button type="button" class="opt ${v.folders.includes(f.id) ? "on" : ""}" data-opt="folders" data-v="${esc(f.id)}"><i class="box"></i>${esc(f.name)}</button>`).join("")],
    "motion-list": ["비슷한 운동 모션 고르기", `<input type="search" id="motion-search" placeholder="검색 (예: 로우)" autocomplete="off" value="${esc(state.form.motionQuery ?? "")}"><div id="motion-rows">${motionRows()}</div>`],
    motion: ["비슷한 운동 모션 추가", `
      <button type="button" class="opt" data-sheet="motion-list"><i class="ic">☰</i>운동 목록에서 고르기</button>
      <button type="button" class="opt" data-sheet="pick-media"><i class="ic">🖼</i>갤러리 (사진·GIF)</button>
      ${(fid && mediaUrl(fid)) || v.imgFrom || state.form.pendingMedia ? `<button type="button" class="opt danger" data-sheet="remove-picture"><i class="ic">✕</i>그림 지우기</button>` : ""}`],
  };
  openSheet(`
    <div class="form-top"><button class="btn small icon" type="button" data-sheet="form-back" aria-label="뒤로">‹</button>
      <h2>${fid ? "운동 수정" : "커스텀 운동 추가"}</h2></div>
    <button type="button" class="motion-slot" data-panel="motion">${picture}</button>
    <input type="file" id="media-file" accept="image/*" hidden>
    <input type="text" id="ex-name" class="field-line" placeholder="운동 이름" maxlength="40" value="${esc(v.name)}">
    <div class="two-btn">
      <button type="button" class="field-btn" data-panel="eq">${esc(v.eq)}<small>카테고리</small></button>
      <button type="button" class="field-btn" data-panel="kind">${KINDS.find(([k]) => k === v.kind)?.[1]}<small>기록 방식</small></button>
    </div>
    <div class="two-btn">
      <button type="button" class="field-btn ${v.primary.length ? "" : "empty"}" data-panel="primary">${v.primary.length ? esc(names(v.primary)) : "주 근육"}<small>${v.primary.length ? "주 근육" : "눌러서 고르기"}</small></button>
      <button type="button" class="field-btn ${v.secondary.length ? "" : "empty"}" data-panel="secondary">${v.secondary.length ? esc(names(v.secondary)) : "보조 근육"}<small>${v.secondary.length ? "보조 근육" : "눌러서 고르기"}</small></button>
    </div>
    ${folders().length ? `<button type="button" class="field-btn wide ${v.folders.length ? "" : "empty"}" data-panel="folders">${v.folders.length ? esc(folders().filter((f) => v.folders.includes(f.id)).map((f) => f.name).join(", ")) : "폴더에 담기"}<small>폴더</small></button>` : ""}
    ${used && fid ? `<p class="legend">이 종목은 ${used}번 기록돼 있어요. 바꾸면 지난 기록의 이름·피로도 계산에도 반영돼요.</p>` : ""}
    <button class="btn primary big-start" type="button" data-sheet="save-exercise">${fid ? "저장" : "추가"}</button>
    ${extra.length ? `<div class="row">${extra.join("")}</div>` : ""}
    ${panel ? `<div class="panel-backdrop" data-panel-close></div><div class="bottom-panel"><div class="grip"></div><h3>${panels[panel][0]}</h3><div class="opts">${panels[panel][1]}</div>
      ${["primary", "secondary", "folders"].includes(panel) ? `<button class="btn primary" type="button" data-panel-close>완료</button>` : ""}</div>` : ""}`, "tall");
}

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

function saveExercise() {
  const { id, from } = state.form || {};
  const values = readExerciseForm();
  if (!values.name) return toast("이름을 입력해 주세요");
  const clash = exList().find((e) => e.id !== id && !e.deleted && e.name.replace(/\s/g, "") === values.name.replace(/\s/g, ""));
  if (clash && !confirm(`'${clash.name}'이(가) 이미 있어요. 그래도 저장할까요?`)) return;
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
  const { id, from } = state.form || {};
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

function restoreDefault() {
  const { id } = state.form || {};
  if (!id || !confirm("이 종목을 처음 설정(이름·부위·근육)으로 되돌릴까요?")) return;
  delete state.data.exerciseEdits[id];
  persist(true);
  render();
  toast("기본값으로 되돌렸어요");
  openExerciseForm(id, state.form.from);
}

function deleteExercise() {
  const { id, from } = state.form || {};
  const own = state.data.customExercises.find((e) => e.id === id);
  if (!own) return;
  const used = usage().get(id) || 0;
  if (used) {
    // keep it so old records still show its name, but remove it everywhere else
    if (!confirm(`'${own.name}'은(는) ${used}번 기록돼 있어요. 목록에서 지울까요? 지난 기록은 그대로 남아요.`)) return;
    own.deleted = true;
    state.data.hiddenExercises = [...new Set([...state.data.hiddenExercises, id])];
  } else {
    if (!confirm(`'${own.name}'을(를) 지울까요?`)) return;
    state.data.customExercises = state.data.customExercises.filter((e) => e !== own);
    state.data.hiddenExercises = state.data.hiddenExercises.filter((h) => h !== id);
  }
  persist(true);
  render();
  toast("지웠어요");
  backFromForm();
}

// ---- folders (e.g. one per gym) ----------------------------------------------
function openFolder(folderId) {
  const f = folderId ? folders().find((x) => x.id === folderId) : { id: null, name: "", exIds: [] };
  state.folderDraft = { id: f.id, exIds: new Set(f.exIds) };
  openSheet(`
    <div class="row between"><h2>${f.id ? "폴더 수정" : "새 폴더"}</h2><button class="btn small" type="button" data-sheet="manage">뒤로</button></div>
    <input type="text" id="folder-name" placeholder="폴더 이름 (예: OO헬스 강남점)" maxlength="30" value="${esc(f.name)}">
    <p class="legend">이 헬스장에서 할 수 있는 운동을 골라 담아요. 종목 추가 화면에서 이 폴더를 누르면 담은 운동만 보여요.</p>
    <input type="search" id="folder-search" placeholder="종목 검색" autocomplete="off">
    <div class="row between"><span class="muted small-text" id="folder-count"></span>
      <button class="btn small" type="button" data-sheet="folder-only">담은 것만 보기</button></div>
    <div class="pick-list" id="folder-list"></div>
    <button class="btn primary" type="button" data-sheet="save-folder">저장</button>
    ${f.id ? `<button class="btn small danger" type="button" data-sheet="delete-folder">폴더 삭제 (운동은 그대로)</button>` : ""}`);
  state.folderOnly = false;
  renderFolderList();
}

function renderFolderList() {
  const q = ($("folder-search")?.value || "").replace(/\s/g, "").toLowerCase();
  const chosen = state.folderDraft.exIds;
  const list = exList()
    .filter((e) => !e.hidden)
    .filter((e) => !state.folderOnly || chosen.has(e.id))
    .filter((e) => !q || e.name.replace(/\s/g, "").toLowerCase().includes(q));
  $("folder-count").textContent = `${chosen.size}개 담음`;
  $("folder-list").innerHTML = PARTS.map((part) => {
    const items = list.filter((e) => e.part === part);
    if (!items.length) return "";
    return `<h3 class="muted small-text">${part}</h3>${items
      .map((e) => `<label class="pick-check">${thumb(e)}<span class="grow">${esc(e.name)}</span>
        <input type="checkbox" data-fx="${esc(e.id)}" ${chosen.has(e.id) ? "checked" : ""}></label>`)
      .join("")}`;
  }).join("") || `<p class="muted">해당하는 종목이 없어요.</p>`;
}

function saveFolder() {
  const name = $("folder-name").value.trim();
  if (!name) return toast("폴더 이름을 입력해 주세요");
  const { id, exIds } = state.folderDraft;
  if (id) Object.assign(folders().find((f) => f.id === id), { name, exIds: [...exIds] });
  else state.data.folders.push({ id: newId(), name, exIds: [...exIds] });
  persist(true);
  toast("폴더를 저장했어요");
  openManage();
}

function deleteFolder() {
  const { id } = state.folderDraft;
  const f = folders().find((x) => x.id === id);
  if (!f || !confirm(`'${f.name}' 폴더를 지울까요? 안에 담긴 운동과 기록은 그대로예요.`)) return;
  state.data.folders = folders().filter((x) => x !== f);
  persist(true);
  openManage();
}

/** Big picture of an exercise with its muscles. */
function showExercise(id) {
  const e = exOf(id);
  if (!e) return;
  const names = (list) => list.map((m) => MUSCLES[m]?.name ?? m).join(", ") || "-";
  openSheet(`
    <div class="row between"><h2>${esc(e.name)}</h2><button class="btn small" type="button" data-sheet="close">닫기</button></div>
    ${thumb(e, "thumb hero")}
    <div class="stat-grid" style="grid-template-columns:1fr 1fr">
      <div class="stat"><b style="font-size:.95rem">${names(e.primary)}</b><span>주로 쓰는 근육</span></div>
      <div class="stat"><b style="font-size:.95rem">${names(e.secondary)}</b><span>보조 근육</span></div>
    </div>
    <button class="btn small" type="button" data-edit="${esc(e.id)}">이 운동 수정 · 사진 넣기</button>
    ${e.img && !mediaUrl(e.id) ? `<p class="legend">사진: free-exercise-db (퍼블릭 도메인)</p>` : ""}`);
}

sheetBody.addEventListener("click", (event) => {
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
    renderPickFilters();
    return renderPickList();
  }
  const eq = event.target.closest("[data-eq]");
  if (eq) {
    state.pickEq = eq.dataset.eq;
    renderPickFilters();
    return renderPickList();
  }
  if (event.target.id === "pick-top") return $("pick-scroll").scrollTo({ top: 0, behavior: "smooth" });
  const pickRow = event.target.closest("[data-pick]");
  if (pickRow && !event.target.closest("[data-edit]")) return togglePick(pickRow.dataset.pick);
  const part = event.target.closest("[data-part]");
  if (part) {
    state.pickPart = part.dataset.part;
    state.data.settings.lastPick = state.pickPart;
    persist();
    renderPickFilters();
    return renderPickList();
  }
  const add = event.target.closest("[data-add]");
  if (add) return addExercise(add.dataset.add);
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
  const folder = event.target.closest("[data-folder]");
  if (folder) return openFolder(folder.dataset.folder);
  const mpart = event.target.closest("[data-mpart]");
  if (mpart) {
    state.managePart = mpart.dataset.mpart;
    for (const c of $("manage-parts").children) c.classList.toggle("on", c.dataset.mpart === state.managePart);
    return renderManageList();
  }
  const s = event.target.closest("[data-sheet]");
  if (!s) return;
  const actions = {
    close: () => (state.pickTarget === "routine" && $("pick-list") ? openRoutineEditor() : closeSheet()),
    picker: openPicker,
    manage: openManage,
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
    "routine-pick": () => {
      state.routineDraft.name = $("routine-name").value;
      openPicker("routine");
    },
    "routine-save": saveRoutine,
    "routine-delete": () => {
      const d = state.routineDraft;
      if (!confirm(`'${d.name}' 루틴을 지울까요? 운동 기록은 그대로예요.`)) return;
      state.data.routines = state.data.routines.filter((r) => r.id !== d.id);
      persist(true);
      closeSheet();
      render();
    },
    "new-folder": () => openFolder(null),
    "save-folder": saveFolder,
    "delete-folder": deleteFolder,
    "folder-only": () => {
      state.folderOnly = !state.folderOnly;
      renderFolderList();
    },
    "pick-media": () => $("media-file").click(),
    "remove-media": async () => {
      const { id, from } = state.form || {};
      if (!id || !confirm("내가 넣은 사진을 지울까요?")) return;
      await deleteMedia(id).catch(() => {});
      render();
      openExerciseForm(id, from);
    },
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
    import: () => $("import-file").click(),
    "wipe": wipeAll,
  };
  actions[s.dataset.sheet]?.();
});
sheetBody.addEventListener("input", (event) => {
  if (event.target.id === "pick-search") renderPickList();
  if (event.target.id === "manage-search") renderManageList();
  if (event.target.id === "folder-search") renderFolderList();
  if (event.target.id === "motion-search") {
    state.form.motionQuery = event.target.value;
    $("motion-rows").innerHTML = motionRows();
  }
  if (event.target.dataset.fx) {
    const set = state.folderDraft.exIds;
    event.target.checked ? set.add(event.target.dataset.fx) : set.delete(event.target.dataset.fx);
    $("folder-count").textContent = `${set.size}개 담음`;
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
  if (event.target.id === "set-sound") {
    state.data.settings.sound = event.target.checked;
    persist(true);
  }
});
sheetBody.addEventListener("change", (event) => {
  if (event.target.id === "import-file") importBackup(event.target.files[0]);
  if (event.target.id === "media-file") onMediaChosen(event.target.files[0]);
});

// ---- history tab ----------------------------------------------------------------
function workoutCardBody(w) {
  const sum = workoutSummary(w, exList());
  const prs = personalRecords(state.data.workouts, w);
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
    <div class="row between"><b>${dateText(w.start)}</b><span class="muted small-text">${sum.minutes}분 · ${sum.sets}세트 · ${fmt(sum.volume, 0)}kg</span></div>
    <div class="chips-line">${sum.muscles.map((m) => `<span class="chip">${MUSCLES[m].name}</span>`).join("")}</div>
    <ul class="w-lines">${lines}</ul>`;
}

function renderHistory() {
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
    ].join(" ");
    cells.push(`<button type="button" class="${cls}" data-day="${k}">${d.getDate()}</button>`);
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
  </section>
  <h3 class="muted small-text">${state.calDay ? `${dateText(new Date(state.calDay + "T00:00").getTime())} 기록 <button class="btn small" type="button" data-day="">전체 보기</button>` : "최근 기록"}</h3>
  ${shown.length
    ? shown.map((w) => `<section class="card">${workoutCardBody(w)}
        <div class="row"><button class="btn small danger" type="button" data-delete="${esc(w.id)}">삭제</button></div></section>`).join("")
    : `<section class="card empty">${state.calDay ? "이날은 기록이 없어요" : "아직 기록이 없어요"}</section>`}`;
}

// ---- stats tab ------------------------------------------------------------------
function renderExerciseStats() {
  const finished = state.data.workouts.filter((w) => w.end);
  const usedIds = [...new Set(finished.flatMap((w) => w.exercises.map((e) => e.exId)))];
  if (!usedIds.length) return `<section class="card empty">운동을 기록하면 종목별 그래프가 여기에 나와요.</section>`;
  if (!state.statsEx || !usedIds.includes(state.statsEx)) state.statsEx = usedIds[0];
  const exercise = exOf(state.statsEx);
  const kind = exercise?.kind ?? "weight";
  const hist = exerciseHistory(state.data.workouts, state.statsEx);
  const metrics =
    kind === "time"
      ? { maxSec: "최고 시간(초)" }
      : kind === "reps"
        ? { maxReps: "최고 횟수", volume: "볼륨" }
        : { best1RM: "추정 1RM", maxKg: "최고 무게", volume: "볼륨" };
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
  <section class="card">
    <select id="stats-ex" class="field">${usedIds
      .map((id) => `<option value="${esc(id)}" ${id === state.statsEx ? "selected" : ""}>${esc(exName(id))}</option>`)
      .join("")}</select>
    <div class="stat-grid">${statBoxes}<div class="stat"><b>${hist.length}</b><span>운동한 날</span></div></div>
    <div class="chips-line">${Object.entries(metrics)
      .map(([k, label]) => `<button type="button" class="chip ${k === state.statsMetric ? "on" : ""}" data-metric="${k}">${label}</button>`)
      .join("")}</div>
    ${lineChart(hist, state.statsMetric)}
    ${kind === "weight" ? `<p class="legend">추정 1RM은 한 번에 들 수 있는 최대 무게를 세트 기록으로 계산한 값이에요 (Epley·Brzycki 평균, RIR 반영). 실제로 1RM을 시도할 땐 보조자와 함께 하세요.</p>` : ""}
  </section>`;
}

function lineChart(rows, key) {
  const pts = rows.filter((r) => r[key] !== null && r[key] > 0);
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
  const top = Math.max(...values);
  const grid = [0, 0.5, 1]
    .map((f) => {
      const v = lo + f * (hi - lo);
      return `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.l - 4}" y="${y(v) + 3}" text-anchor="end">${fmt(v, 0)}</text>`;
    })
    .join("");
  const labelEvery = Math.ceil(pts.length / 5);
  const labels = pts
    .map((r, i) => (i % labelEvery === 0 || i === pts.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${new Date(r.date).getMonth() + 1}/${new Date(r.date).getDate()}</text>` : ""))
    .join("");
  const dots = pts
    .map((r, i) => `<circle class="dot ${r[key] === top ? "best" : ""}" cx="${x(i)}" cy="${y(r[key])}" r="${r[key] === top ? 5 : 3.5}"><title>${fmt(r[key])}</title></circle>`)
    .join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="기록 그래프">${grid}<path class="line" d="${path}"/>${dots}${labels}</svg>`;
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
  <section class="card controls">
    <div class="row">
      <select class="pill green" id="st-group" aria-label="부위">${["전체", ...GROUPS].map((g) => `<option ${g === st.group ? "selected" : ""}>${g}</option>`).join("")}</select>
      <select class="pill blue" id="st-metric" aria-label="기준">${Object.entries(METRICS).map(([k, t]) => `<option value="${k}" ${k === st.metric ? "selected" : ""}>${t} 추이</option>`).join("")}</select>
      <span class="grow"></span>
      ${seg("unit", [["week", "주별"], ["month", "월별"]], st.unit)}
    </div>
  </section>
  <section class="card">
    <h2>이번 ${unitName}에</h2>
    ${groupBars(cur, prev)}
    <div class="chart-legend"><span><i class="c-cur"></i>이번 ${unitName}</span><span><i class="c-prev"></i>지난${unitName}</span></div>
  </section>
  <section class="card">
    <p class="headline">${groupLabel}이번 ${unitName}에 <b class="gold">${amount(curRun[today])}</b> ${verb[st.metric]}<br>
      <span class="muted">지난${unitName} ${dayName}보다 ${moreLess(curRun[today] - sameDayPrev)}</span></p>
    ${runChart(curRun, prevRun, today, week, prevDays)}
    <div class="chart-legend"><span><i class="c-cur line"></i>이번 ${unitName}</span><span><i class="c-prev line"></i>지난${unitName}</span></div>
  </section>
  <section class="card">
    <div class="row between"><h2>기간별</h2>${seg("periods", [[3, "3"], [6, "6"], [9, "9"], [12, "12"]], st.periods)}</div>
    <p class="headline">${groupLabel}이번 ${unitName}에 <b class="gold">${amount(series[series.length - 1].value)}</b> ${verb[st.metric]}<br>
      <span class="muted">지난 ${past.length}${week ? "주" : "개월"} 평균보다 ${moreLess(series[series.length - 1].value - average)}</span></p>
    ${periodChart(series, average, week)}
    <div class="chart-legend"><span><i class="c-avg"></i>평균</span></div>
  </section>
  ${radarCard()}`;
}

function fatigueCard() {
  const st = state.st;
  const at = Date.now() + st.fatigueAt * 3600 * 1000;
  const fatigue = muscleFatigue(state.data.workouts, at, exList());
  const picked = state.pickedMuscle && fatigue[state.pickedMuscle];
  const d = new Date(at);
  const label = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]}) ${d.getHours()}시`;
  const list = Object.entries(fatigue).sort((a, b) => b[1].percent - a[1].percent);
  return `
  <section class="card">
    <h2>근육 피로도</h2>
    <div id="fatigue-map">${bodyMapSvg(fatigue, state.data.settings.bodyStyle)}</div>
    <div class="fatigue-legend">${[["회복", 10], ["보통", 40], ["피로", 70], ["매우 피로", 95]]
      .map(([t, p]) => `<span><i style="background:${fatigueColor(p)}"></i>${t}</span>`)
      .join("")}</div>
    <p class="time-label"><b id="fatigue-when">${label}</b> <span class="muted small-text" id="fatigue-rel">${relText(st.fatigueAt)}</span></p>
    <input type="range" class="time-slider" id="fatigue-time" min="-168" max="72" step="1" value="${st.fatigueAt}" aria-label="피로도를 볼 시간">
    <div class="row between small-text muted"><span>7일 전</span><button class="btn small" type="button" data-st="fatigueAt" data-v="0">지금</button><span>3일 뒤</span></div>
    <div id="fatigue-detail">${picked
      ? `<div class="row between"><b>${MUSCLES[state.pickedMuscle].name}</b><span>${Math.round(picked.percent)}% · ${recoverText(picked)}</span></div>`
      : `<span class="muted small-text">그림에서 부위를 누르면 자세히 볼 수 있어요</span>`}</div>
    <details class="tips"><summary>부위별 상태</summary>
      <div class="bars" id="fatigue-bars">${fatigueBars(list)}</div>
      <p class="legend">최근 7일 세트로 계산한 추정치예요. 큰 근육은 약 30시간, 작은 근육은 약 22시간마다 피로가 절반으로 줄어든다고 보고, 주 근육은 1세트, 보조 근육은 0.5세트로 세요. RIR이 낮을수록(힘들게 할수록) 더 쌓여요. 실제 회복은 잠·식사·컨디션에 따라 달라요.</p>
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
  if (state.data.settings.bodyStyle === "drawing") {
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
  if (picked) $("fatigue-detail").innerHTML = `<div class="row between"><b>${MUSCLES[state.pickedMuscle].name}</b><span>${Math.round(picked.percent)}% · ${recoverText(picked)}</span></div>`;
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

function recoverText(f) {
  if (f.percent < FATIGUE.recoveredBelow) return "회복됨";
  const h = Math.ceil(f.hoursToRecover);
  return h >= 24 ? `약 ${Math.floor(h / 24)}일 ${h % 24}시간 뒤 회복` : `약 ${h}시간 뒤 회복`;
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

/** Minutes + seconds wheels for a duration. */
function durationWheels(seconds) {
  const m = Math.min(10, Math.floor(seconds / 60));
  const sec = SECONDS.reduce((best, v) => (Math.abs(v - (seconds % 60)) < Math.abs(best - (seconds % 60)) ? v : best), 0);
  return `<div class="wheel-wrap">${wheel("min", MINUTES, m, "분")}${wheel("sec", SECONDS, sec, "초")}</div>`;
}

/** Make the wheels in the open sheet scrollable; onChange(totalSeconds) after each settle. */
function initWheels(onChange) {
  const wheels = [...sheetBody.querySelectorAll("[data-wheel]")];
  const value = (w) => Number(w.querySelector(".sel")?.dataset.value ?? 0);
  const total = () => {
    const get = (n) => value(wheels.find((w) => w.dataset.wheel === n));
    return get("min") * 60 + get("sec");
  };
  for (const w of wheels) {
    const items = [...w.children];
    const start = Math.max(0, items.findIndex((i) => i.classList.contains("sel")));
    w.scrollTop = start * WHEEL_ITEM;
    let timer = null;
    const pick = (index) => {
      items.forEach((item, i) => {
        item.classList.toggle("sel", i === index);
        if (i === index) item.setAttribute("aria-selected", "true");
        else item.removeAttribute("aria-selected");
      });
    };
    const settle = () => {
      if (!w.isConnected) return; // the sheet changed before the wheel stopped
      const index = Math.max(0, Math.min(items.length - 1, Math.round(w.scrollTop / WHEEL_ITEM)));
      pick(index);
      onChange(total());
    };
    w.addEventListener("scroll", () => {
      pick(Math.max(0, Math.min(items.length - 1, Math.round(w.scrollTop / WHEEL_ITEM))));
      clearTimeout(timer);
      timer = setTimeout(settle, 140);
    });
    // tap an item to jump to it; arrow keys for keyboards
    w.addEventListener("click", (event) => {
      const item = event.target.closest("[data-value]");
      if (item) w.scrollTo({ top: items.indexOf(item) * WHEEL_ITEM, behavior: "smooth" });
    });
    w.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      w.scrollBy({ top: event.key === "ArrowUp" ? -WHEEL_ITEM : WHEEL_ITEM, behavior: "smooth" });
    });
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
function openSettings() {
  const finished = state.data.workouts.filter((w) => w.end).length;
  openSheet(`
    <div class="row between"><h2>설정</h2><button class="btn small" type="button" data-sheet="close">닫기</button></div>
    <div class="row between"><b>기본 휴식 시간</b><span class="muted" id="rest-value">${restText(state.data.settings.restSeconds)}</span></div>
    ${durationWheels(state.data.settings.restSeconds)}
    <p class="legend">세트를 완료하면 이 시간만큼 휴식 타이머가 돌아요. 0분 00초로 두면 타이머를 꺼요. 운동 중에는 아래 타이머 숫자를 눌러 이번 휴식만 바꿀 수 있어요.</p>
    <label class="row between">키 (cm) <input type="number" id="set-height" inputmode="numeric" min="120" max="230" placeholder="175" value="${state.data.settings.heightCm ?? ""}" style="width:90px;text-align:center"></label>
    <p class="legend">카메라 카운터가 이동 거리(cm)와 속도(m/s)를 계산할 때 써요.</p>
    <label class="row between">피로도 지도 그림 <select id="set-body" style="width:auto">
      <option value="photo" ${state.data.settings.bodyStyle !== "drawing" ? "selected" : ""}>실사 (제미나이)</option>
      <option value="drawing" ${state.data.settings.bodyStyle === "drawing" ? "selected" : ""}>단순 그림</option></select></label>
    <label class="row between">휴식 끝 알림 소리 <input type="checkbox" id="set-sound" ${state.data.settings.sound ? "checked" : ""}></label>
    <button class="btn" type="button" data-sheet="manage">운동 종류 · 폴더 관리</button>
    <h3>백업</h3>
    <p class="muted small-text">기록은 이 폰의 브라우저 안에만 있어요 (지금 ${finished}회). 브라우저 데이터를 지우거나 폰을 바꾸면 사라지니 가끔 백업 파일을 저장해 두세요. 내가 넣은 사진·GIF도 백업 파일에 들어가요.${state.persisted ? " 이 브라우저는 기록을 지우지 않도록 설정됐어요." : ""}</p>
    <div class="row">
      <button class="btn grow" type="button" data-sheet="export">백업 파일 저장</button>
      <button class="btn grow" type="button" data-sheet="import">백업 불러오기</button>
    </div>
    <input type="file" id="import-file" accept="application/json,.json" hidden>
    <button class="btn small danger" type="button" data-sheet="wipe">모든 기록 지우기</button>`);
  initWheels((t) => {
    state.data.settings.restSeconds = t;
    const label = $("rest-value");
    if (label) label.textContent = restText(t);
    persist(true);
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

async function importBackup(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const merge = confirm("지금 기록에 합칠까요?\n확인: 합치기 (같은 기록은 한 번만)\n취소: 백업으로 통째로 바꾸기");
    if (!merge && !confirm("지금 기록을 모두 지우고 백업으로 바꿀까요? 되돌릴 수 없어요.")) return;
    state.data = restoreBackup(text, state.data, { merge });
    await importMedia(backupMedia(text));
    persist(true);
    closeSheet();
    render();
    toast(`불러왔어요 (${state.data.workouts.filter((w) => w.end).length}회 기록)`);
  } catch (error) {
    toast(error.message || "불러오지 못했어요", 4000);
  }
}

function wipeAll() {
  if (!confirm("모든 운동 기록과 내 운동을 지울까요?")) return;
  if (!confirm("정말 지울까요? 백업이 없으면 되돌릴 수 없어요.")) return;
  const settings = state.data.settings;
  state.data = load({ getItem: () => null });
  state.data.settings = settings;
  stopRest();
  persist(true);
  closeSheet();
  render();
  toast("모든 기록을 지웠어요");
}

// ---- wiring -------------------------------------------------------------------
$("tabs").addEventListener("click", (event) => {
  const b = event.target.closest("[data-tab]");
  if (b) setTab(b.dataset.tab);
});
$("btn-settings").addEventListener("click", openSettings);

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
  const del = t.closest("[data-delete]");
  if (del && confirm("이 운동 기록을 지울까요? 되돌릴 수 없어요.")) {
    state.data.workouts = state.data.workouts.filter((w) => w.id !== del.dataset.delete);
    persist(true);
    return render();
  }
  const stBtn = t.closest("[data-st]");
  if (stBtn) {
    const key = stBtn.dataset.st;
    const v = stBtn.dataset.v;
    state.st[key] = key === "unit" ? v : Number(v);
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
  if (event.target.id === "fatigue-time") onFatigueTime(Number(event.target.value));
});
view.addEventListener("change", (event) => {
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
// save right away when leaving the page
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") persist(true);
});

askToKeep().then((kept) => (state.persisted = kept));
state.pickPart = state.data.settings.lastPick || null;
setTab("workout");
loadAll().then(render); // the user's own pictures, then draw again with them
