/**
 * The screens of a workout: plan, one exercise full-screen, result.
 */
import { bodyMapSvg } from "./body.js";
import {
  estimate1RM, exerciseHistory, isWorkSet, liftedSets, periodRange, personalRecords, setVolume, workoutSummary,
} from "./calc.js";
import { MUSCLES } from "./catalog.js";
import {
  active, dateText, esc, exList, exName, exOf, fmt, kgText, restOf, state, targetMap, thumb,
  workoutTitle,
} from "./core.js";
import { gymChip, gymFor, gymOf, gymScoped, machineFor } from "./gyms.js";
import { dupTag, recentSessions, renderExerciseCard, volumeLine } from "./workout-parts.js";
import { renderHome } from "./home.js";

export function renderWorkout() {
  if (state.resultId) return renderResult();
  const w = active();
  if (!w) return renderHome();
  if (!w.planned && state.focus !== null && w.exercises[state.focus]) return renderFocus(w, state.focus);
  state.focus = null;
  return renderOverview(w);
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

function renderFocus(w, i) {
  const entry = w.exercises[i];
  const e = exOf(entry.exId);
  const kind = e?.kind ?? "weight";
  const prs = personalRecords(state.data.workouts, w, gymScoped);
  const work = liftedSets(entry.sets.filter(isWorkSet), entry.exId, w.start);
  const volume = work.reduce((sum, x) => sum + setVolume(x), 0);
  const gym = gymFor(w, entry.exId);
  const last = exerciseHistory(state.data.workouts, entry.exId, gym).filter((r) => r.workoutId !== w.id).pop();
  const machine = machineFor(gymOf(w), entry.exId);
  const best1RM = Math.max(0, ...work.map((x) => estimate1RM(x.kg, x.reps, x.rir) ?? 0));
  const maxKg = Math.max(0, ...work.map((x) => x.kg || 0));
  const helps = work.map((x) => x.assist).filter((v) => typeof v === "number");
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
    ? `<a class="btn small cam-inline-btn" href="camera.html?exercise=${encodeURIComponent(e.camera)}&ex=${encodeURIComponent(e.id)}" title="카메라로 횟수 세기"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg><span>AI 카운트</span></a>`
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
    ${kind === "time" ? "" : kind === "assist" && !(state.data.body || []).some((b) => b.kg > 0) ? `<p class="muted small-text">기록 탭에 몸무게를 적으면 든 무게(몸무게 − 보조)와 볼륨도 계산해요.</p>` : volumeLine(volume, last)}
    <details class="memo" ${entry.note ? "open" : ""}><summary>메모</summary>
      <textarea data-note="${i}" rows="2" maxlength="300" placeholder="이 운동 메모 (예: 의자 높이 4, 그립 넓게)">${esc(entry.note ?? "")}</textarea></details>
    ${renderExerciseCard(w, entry, i, prs, true)}
    <div class="focus-btns">
      <button type="button" class="link-btn red add-wide" data-action="add-set">＋ 세트 추가</button>
      <button type="button" class="link-btn green" data-action="all-done">✓ 모든 세트 완료</button>
      <button type="button" class="link-btn next-ex" data-action="next">${i < w.exercises.length - 1 ? "다음 운동 →" : "목록으로 →"}</button>
    </div>
    <h3 class="sub">현재 기록</h3>
    <div class="rec-grid">${kind === "assist"
      ? `<div><b>${helps.length ? kgText(Math.min(...helps)) : "-"}<small>kg</small></b><span>최소 보조</span></div>
         <div><b>${reps}<small>회</small></b><span>총 횟수</span></div>
         <div><b>${volume ? fmt(volume, 0) : "-"}<small>kg</small></b><span>총 볼륨</span></div>`
      : kind === "weight"
      ? `<div><b>${best1RM ? fmt(best1RM, 1) : "-"}<small>kg</small></b><span>1RM 추정</span></div>
         <div><b>${maxKg ? kgText(maxKg) : "-"}<small>kg</small></b><span>최고 무게</span></div>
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
        ${kind === "weight" ? `<small class="muted">최고 무게 ${kgText(top)}kg · 1RM ${fmt(rm, 1)}kg</small>` : ""}
        <div class="chips-sets">${work.map((x) => `<span><b>${kind === "time" ? x.sec ?? 0 : kind === "reps" ? x.reps ?? 0 : `${kind === "assist" ? "보조 " : ""}${kgText(x.kg)}`}</b><small>${kind === "time" ? "초" : kind === "reps" ? "회" : `${x.reps}회`}</small></span>`).join("")}</div>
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
      <span class="nth-badge">${nth}번째 기록</span>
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
  <div class="bottom-action two main-last">
    <button class="btn add-routine" type="button" data-goto="history">기록 보기</button>
    <button class="btn free" type="button" data-action="result-home">→ 홈으로</button>
  </div>`;
}
