/**
 * Pieces used by several workout screens: one exercise's card with its set rows, last sessions.
 */
import { previousSets } from "./calc.js";
import { MUSCLES, canStrap } from "./catalog.js";
import { TYPE_LABEL, TYPE_NAME, clock, esc, exName, exOf, fmt, kgText, state, thumb } from "./core.js";
import { gymFor, gymOf } from "./gyms.js";

/** " 2/3" when the same exercise is in today's list more than once (which one this is). */
export function dupTag(w, ei) {
  const id = w.exercises[ei].exId;
  const all = w.exercises.flatMap((x, i) => (x.exId === id ? [i] : []));
  return all.length > 1 ? `<span class="dup-tag">${all.indexOf(ei) + 1}/${all.length}</span>` : "";
}

/** Sets of the last two finished workouts with this exercise, side by side. */
export function recentSessions(exId, beforeId, gymId = null) {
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
        <ol>${sets.map((x) => `<li>${kind === "time" ? `${x.sec ?? 0}초` : `${kind !== "reps" || x.kg ? `${kind === "assist" ? "<small>보조</small> " : ""}${kgText(x.kg ?? 0)}<small>kg</small> ` : ""}${x.reps ?? 0}<small>회</small>`}</li>`).join("")}</ol></div>`;
    })
    .join("");
}

/** 스트랩 on / off, for exercises where the grip only helps. */
export const strapButton = (e, entry) =>
  canStrap(e) ? `<button class="btn small cam-inline-btn info-inline-btn strap-btn" type="button" data-action="strap" aria-pressed="${Boolean(entry.strap)}"><span>${entry.strap ? "✓ " : ""}스트랩</span></button>` : "";

/** One exercise full-screen: picture, sets, this session's numbers, recent sessions. */
/**
 * Volume against last time, as progress: "800 / 1,600kg" with a bar, green once past it.
 * (Before any set it used to read "▾1,600kg" in red, as if the workout had already gone badly.)
 */
export function volumeLine(volume, last) {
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

export function renderExerciseCard(w, entry, ei, prs, bare = false) {
  const exercise = exOf(entry.exId);
  const kind = exercise?.kind ?? "weight";
  const prev = previousSets(state.data.workouts, entry.exId, w.id, gymFor(w, entry.exId));
  const muscles = exercise ? exercise.primary.map((m) => MUSCLES[m].name).join(" · ") : "";
  const camera = exercise?.camera
    ? `<a class="btn small" href="camera.html?exercise=${encodeURIComponent(exercise.camera)}&ex=${encodeURIComponent(exercise.id)}" title="카메라로 횟수 세기">📷</a>`
    : "";
  const timeRow = kind === "time";
  const header = timeRow
    ? `<div class="set-row time header"><span>세트</span><span>초</span><span>완료</span><span></span></div>`
    : `<div class="set-row header"><span>세트</span><span>${{ reps: "+kg", assist: "보조kg" }[kind] ?? "kg"}</span><span>회</span><span>완료</span><span></span></div>`;
  let number = 0;
  const next = bare ? entry.sets.findIndex((x) => !x.done) : -1;
  const rows = entry.sets
    .map((s, si) => {
      if (s.type !== "warmup") number += 1;
      const label = TYPE_LABEL[s.type] ?? number;
      const p = prev[si];
      const isPr = prs.has(`${ei}-${si}`);
      const inputs = timeRow
        ? `<input data-field="sec" type="number" inputmode="numeric" min="0" placeholder="${p?.sec ?? "초"}" value="${s.sec ?? ""}">`
        : `<input data-field="kg" type="number" inputmode="decimal" min="0" step="0.5" placeholder="${p?.kg ?? ({ reps: "0", assist: "보조" }[kind] ?? "kg")}" value="${kgText(s.kg)}">
           <input data-field="reps" type="number" inputmode="numeric" min="0" placeholder="${p?.reps ?? "회"}" value="${s.reps ?? ""}">`;
      return `<div class="swipe-wrap"><span class="swipe-hint add">＋ 세트 추가</span><span class="swipe-hint del">세트 삭제 −</span><div class="set-row${timeRow ? " time" : ""}${s.done ? " done" : ""}${si === next ? " next" : ""}" data-ei="${ei}" data-si="${si}">
        <button class="set-type ${s.type}${isPr ? " is-pr" : ""}" type="button" data-action="cycle-type" aria-label="세트 종류: ${TYPE_NAME[s.type]}${isPr ? " · 개인 기록" : ""}"
          ${s.cam ? 'title="카메라·센서로 잰 세트"' : ""}>${label}${s.cam ? '<i class="cam-dot"></i>' : ""}</button>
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
      ${strapButton(exercise, entry)}
    </div>
  </section>`;
}
export const GRIPS = [
  ["normal", "노멀", "보통 너비로 잡기"],
  ["wide", "와이드", "어깨보다 넓게"],
  ["narrow", "내로우", "좁게"],
  ["under", "언더핸드", "손바닥이 위(나)를 보게, 역그립"],
  ["neutral", "뉴트럴", "손바닥이 마주 보게, 해머 그립"],
  ["mixed", "믹스", "한 손은 오버, 한 손은 언더"],
];
export const GRIP_NAME = Object.fromEntries(GRIPS.map(([k, n]) => [k, n]));

/** A small line under a set row showing what was set in its ⋯ menu (only when something was). */
function setMeta(entry, s, ei, si) {
  const parts = [];
  if (s.grip) parts.push(GRIP_NAME[s.grip]);
  if (s.rir !== null && s.rir !== undefined) parts.push(`RIR ${s.rir >= 5 ? "5+" : s.rir}`);
  if (typeof s.rest === "number" && s.type !== "warmup") parts.push(`⏱ ${s.rest ? clock(s.rest) : "휴식 없음"}`);
  if (!parts.length) return "";
  return `<button type="button" class="set-meta" data-action="set-menu" data-ei="${ei}" data-si="${si}" aria-label="${si + 1}번째 세트 설정: ${parts.join(", ")}">${parts.map(esc).join(" · ")}</button>`;
}
