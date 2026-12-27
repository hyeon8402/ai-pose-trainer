/**
 * Home screen before a workout starts.
 */
import { fatigueColor } from "./body.js";
import { FATIGUE, muscleFatigue } from "./calc.js";
import { MUSCLES } from "./catalog.js";
import { dateText, esc, exList, exName, state } from "./core.js";
import { workoutCardBody } from "./history.js";

export function renderHome() {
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
