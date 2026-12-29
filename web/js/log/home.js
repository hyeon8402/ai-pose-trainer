/**
 * Home screen before a workout starts.
 */
import { fatigueColor } from "./body.js";
import { FATIGUE, muscleFatigue } from "./calc.js";
import { MUSCLES } from "./catalog.js";
import { dateText, esc, exList, exName, state } from "./core.js";
import { workoutCardBody } from "./history.js";

/**
 * The routine to do today: its main muscles have all recovered, and of those the one left the
 * longest. Null when there is nothing to choose between.
 */
export function suggestRoutine(routines, fatigue, exercises) {
  if (routines.length < 2 || !routines.some((r) => r.lastUsed)) return null;
  const main = (r) => r.exIds.flatMap((id) => exercises.find((e) => e.id === id)?.primary ?? []);
  const rested = routines.filter((r) => r.exIds.length && main(r).every((m) => (fatigue[m]?.percent ?? 0) < FATIGUE.recoveredBelow));
  return rested.sort((a, b) => (a.lastUsed || 0) - (b.lastUsed || 0))[0] ?? null;
}

export function renderHome() {
  const exercises = exList();
  const fatigue = muscleFatigue(state.data.workouts, Date.now(), exercises);
  const tired = Object.entries(fatigue)
    .filter(([, f]) => f.percent >= FATIGUE.recoveredBelow)
    .sort((a, b) => b[1].percent - a[1].percent);
  const last = [...state.data.workouts].filter((w) => w.end).sort((a, b) => b.start - a.start)[0];
  const today = suggestRoutine(state.data.routines || [], fatigue, exercises);
  const routines = [...(state.data.routines || [])].sort((a, b) => (b === today) - (a === today) || (b.lastUsed || 0) - (a.lastUsed || 0));
  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const weekCount = state.data.workouts.filter((w) => w.end && w.start >= monday.getTime()).length;
  const condition = tired.length
    ? `${tired.slice(0, 2).map(([m, f]) => `<em><i class="dot" style="background:${fatigueColor(f.percent)}"></i>${MUSCLES[m].name} ${Math.round(f.percent)}%</em>`).join(" · ")} · ${tired.length > 2 ? `외 ${tired.length - 2}부위` : "나머지는 회복됨"}`
    : "모든 근육이 회복됐어요";

  return `
  ${last ? `<button type="button" class="home-row" data-goto="stats"><b>오늘 몸 상태</b><span>${condition}</span><i class="chev" aria-hidden="true">›</i></button>` : ""}

  <div class="section-head">
    <h2 class="section-title">내 루틴</h2>
    <button class="text-action" type="button" data-action="new-routine">＋ 새 루틴</button>
  </div>

  ${routines.length
    ? `<div class="routine-stack">${routines.map((r) => `
      <section class="card routine">
        <div class="grow">
          <div class="routine-title-row">
            <h3>${esc(r.name)}</h3>${r === today ? '<span class="today-pill">오늘 추천</span>' : ""}
          </div>
          <p class="routine-exs">${r.exIds.map((id) => esc(exName(id))).slice(0, 3).join(" · ")}${r.exIds.length > 3 ? ` 외 ${r.exIds.length - 3}개` : ""}</p>
          <span class="muted small-text">${r.exIds.length}종목${r.lastUsed ? ` · ${dateText(r.lastUsed).split(" (")[0]}` : ""}</span>
        </div>
        <button class="btn routine-go" type="button" data-routine-start="${esc(r.id)}" aria-label="${esc(r.name)} 시작">▶ 시작</button>
        <button class="routine-more" type="button" data-routine-edit="${esc(r.id)}" aria-label="${esc(r.name)} 수정">⋯</button>
      </section>`).join("")}</div>`
    : `<button class="empty-routine-card" type="button" data-action="new-routine">
        <span class="empty-ic">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6.5h11"/><path d="M6.5 17.5h11"/><path d="M6 20v-2a6 6 0 1 1 12 0v2"/><path d="M6 4v2a6 6 0 1 0 12 0V4"/></svg>
        </span>
        <b>나만의 운동 루틴 만들기</b>
        <span>자주 하는 분할 운동을 묶어두고 터치 한 번으로 시작하세요</span>
      </button>`}

  ${last ? `
  <button type="button" class="home-row" data-action="repeat-last" data-id="${esc(last.id)}"><b>지난 운동 다시</b><span>${dateText(last.start)} · ${last.title ? `${esc(last.title)} ` : ""}${last.exercises.length}종목</span><i class="chev" aria-hidden="true">›</i></button>
  <section class="card last-card">
    <div class="row between">
      <h3>최근 완료한 운동 <small class="muted">이번 주 ${weekCount}회</small></h3>
      <button class="btn small ghost" type="button" data-goto="history">전체 기록 ›</button>
    </div>
    ${workoutCardBody(last)}
  </section>` : ""}

  <div class="bottom-action two">
    <button class="btn free" type="button" data-action="start">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
      <span>자유운동</span>
    </button>
    <a class="btn add-routine" href="camera.html" aria-label="카메라로 횟수·속도 재기">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>
      <span>카메라</span>
    </a>
  </div>`;
}
