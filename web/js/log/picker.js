/**
 * Exercise picker: filters, list, ticking several, and putting the choice into the workout.
 */
import { josa } from "./calendar/text.js";
import { lastStrap, previousSets } from "./calc.js";
import { EQUIPMENT, MUSCLES, MUSCLE_GROUPS, inMuscleGroup } from "./catalog.js";
import { newId, normalizeSet } from "./store.js";
import {
  $, closeSheet, cur, esc, exList, exName, folderIcon, folders, guardSheet, openSheet, persist, render,
  sheetBody, state, thumb, toast, view,
} from "./core.js";
import { gymFor, gymInit, machineFor } from "./gyms.js";
import { openRoutineEditor, routineChanged } from "./routines.js";

/** Sets for an exercise newly added to a workout: last time's, or three empty ones. */
function freshSets(exId, beforeId, gymId = null) {
  const prev = previousSets(state.data.workouts, exId, beforeId, gymId);
  return prev.length
    ? prev.map((x) => normalizeSet({ ...x, done: false, doneAt: undefined, cam: undefined }))
    : [normalizeSet({}), normalizeSet({}), normalizeSet({})];
}

export function addExercise(exId, finish = true) {
  const w = cur();
  if (!w) return;
  w.exercises.push({ exId, ...(lastStrap(state.data.workouts, exId) ? { strap: true } : {}), sets: freshSets(exId, w.id, gymFor(w, exId)) });
  persist(true);
  if (!finish) return;
  closeSheet();
  render();
  requestAnimationFrame(() => view.querySelector(`[data-ei="${w.exercises.length - 1}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
}

export function moveExercise(dir) {
  const list = cur()?.exercises;
  const i = state.menuEi;
  if (!list || !list[i + dir]) return;
  [list[i], list[i + dir]] = [list[i + dir], list[i]];
  persist(true);
  closeSheet();
  render();
}

export function openPicker(target = "workout", keep = []) {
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
  if (target === "routine") guardSheet(() => state.pickSelected.length > 0 || routineChanged());
  $("pick-scroll").addEventListener("scroll", (e) => ($("pick-top").hidden = e.target.scrollTop < 400));
}

export function renderPickFilters() {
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
export function markFilters(...rows) {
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

export function renderPickList() {
  const q = ($("pick-search")?.value || "").replace(/\s/g, "").toLowerCase();
  const used = usage();
  const recent = lastDone();
  const mode = state.pickPart;
  let list = exList()
    .filter((e) => !e.hidden)
    .filter((e) => !q || e.name.replace(/\s/g, "").toLowerCase().includes(q));
  if (!q) {
    // a name typed in is looked for everywhere, whatever the rows of filters say
    list = list.filter((e) => inMuscleGroup(e, state.pickMuscle) && (state.pickEq === "전체" || (e.eq ?? "기타") === state.pickEq));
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
  btn.textContent = state.pickTarget === "routine" ? `루틴에 ${n}개 담기` : `＋ 운동 ${n}개 추가`;
}

/** Tap an exercise: it goes to the end of the order — again if it is already there. */
export function togglePick(id) {
  const before = state.pickSelected.filter((x) => x === id).length;
  state.pickSelected.push(id);
  if (before) toast(`${josa(exName(id), "을를")} 한 번 더 담았어요 (${before + 1}번째) · 숫자를 누르면 빠져요`);
  renderPickList();
}

export function addSelected() {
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
export function usage() {
  const used = new Map();
  for (const w of state.data.workouts) for (const e of w.exercises) used.set(e.exId, (used.get(e.exId) || 0) + 1);
  return used;
}
