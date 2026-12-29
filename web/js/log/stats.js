/**
 * Statistics tab and the per-exercise records tab.
 */
import {
  GROUPS, METRICS, cumulativeByDay, estimate1RM, exerciseHistory, groupTotals, isWorkSet, periodRange, periodTotals,
} from "./calc.js";
import { MUSCLES } from "./catalog.js";
import { dateText, esc, exList, exName, exOf, fmt, folders, setText, state } from "./core.js";
import { gymScoped } from "./gyms.js";
import { bodyStatsCard } from "./history.js";
import { amount, groupBars, lineChart, moreLess, periodChart, runChart, seg, than, verb } from "./charts.js";
import { fatigueCard } from "./fatigue.js";

const MANAGE_ROW = `<button type="button" class="home-row" data-action="manage"><b>운동 종류·폴더 관리</b><span>추가 · 고치기 · 헬스장 폴더</span><i class="chev" aria-hidden="true">›</i></button>`;

/** "오늘", "어제", else the date. */
function dayAgo(ms) {
  const mid = (t) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((mid(Date.now()) - mid(ms)) / 86400000);
  return days === 0 ? "오늘" : days === 1 ? "어제" : dateText(ms);
}

/** Every exercise done so far, the latest first, with the best set of that day. */
function exerciseIndex(finished, ids) {
  const last = new Map();
  for (const w of [...finished].sort((a, b) => a.start - b.start)) for (const e of w.exercises) if (e.sets.some(isWorkSet)) last.set(e.exId, { at: w.start, sets: e.sets.filter(isWorkSet) });
  const rows = ids.filter((id) => last.has(id)).sort((a, b) => last.get(b).at - last.get(a).at).map((id) => {
    const e = exOf(id);
    const kind = e?.kind ?? "weight";
    const { at, sets } = last.get(id);
    const rate = (x) => (kind === "assist" ? -(x.kg ?? 0) : kind === "time" ? x.sec ?? 0 : kind === "reps" ? x.reps ?? 0 : estimate1RM(x.kg, x.reps, x.rir) ?? 0);
    const top = [...sets].sort((a, b) => rate(b) - rate(a))[0];
    return `<button type="button" class="ex-line" data-exstat="${esc(id)}"><span class="grow"><b>${esc(exName(id))}</b><small>${dayAgo(at)}${e?.primary.length ? ` · ${e.primary.map((m) => MUSCLES[m]?.name).filter(Boolean).join(", ")}` : ""}</small></span><span class="ex-top">${setText(top, kind)}</span><i class="chev" aria-hidden="true">›</i></button>`;
  });
  return `${MANAGE_ROW}
  <div class="section-head"><h2 class="section-title">최근 한 운동</h2></div>
  <section class="card ex-index">${rows.join("")}</section>`;
}

// ---- stats tab ------------------------------------------------------------------
export function renderExerciseStats() {
  const finished = state.data.workouts.filter((w) => w.end);
  const usedIds = [...new Set(finished.flatMap((w) => w.exercises.map((e) => e.exId)))];
  if (!usedIds.length) return `${MANAGE_ROW}<section class="card empty">운동을 기록하면 종목별 그래프가 여기에 나와요.</section>`;
  if (!state.statsEx || !usedIds.includes(state.statsEx)) return exerciseIndex(finished, usedIds);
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
      : kind === "assist"
        ? { minAssist: "최소 보조", maxReps: "최고 횟수", volume: "볼륨" }
      : kind === "reps"
        ? { maxReps: "최고 횟수", volume: "볼륨" }
        : { best1RM: "추정 1RM", maxKg: "최고 무게", volume: "볼륨" };
  // measured with the camera or the sensor: only offered when there is something to draw
  if (hist.some((r) => r.lower !== null)) metrics.lower = "내려가는 시간";
  if (hist.some((r) => r.loss !== null)) metrics.loss = "속도 저하";
  const FORM_NOTE = {
    minAssist: "그날 가장 적게 받은 보조 무게 (kg). 줄어들수록 실력이 는 거예요.",
    lower: "카메라로 잰 내려가는 시간의 평균 (초).",
    loss: "세트 처음보다 마지막 반복이 느려진 정도의 평균 (%). 클수록 한계에 가까운 세트예요.",
  };
  if (!(state.statsMetric in metrics)) state.statsMetric = Object.keys(metrics)[0];
  const best = (key) => (hist.length ? Math.max(...hist.map((r) => r[key] ?? 0)) : null);
  const helps = hist.map((r) => r.minAssist).filter((v) => v !== null);
  const statBoxes =
    kind === "assist"
      ? `<div class="stat"><b>${helps.length ? fmt(Math.min(...helps), 2) : "-"}</b><span>최소 보조 (kg)</span></div><div class="stat"><b>${best("maxReps")}</b><span>최고 횟수</span></div>`
      : kind === "weight"
      ? `<div class="stat"><b>${fmt(best("best1RM"))}</b><span>최고 추정 1RM (kg)</span></div>
         <div class="stat"><b>${fmt(best("maxKg"), 2)}</b><span>최고 무게 (kg)</span></div>`
      : kind === "reps"
        ? `<div class="stat"><b>${best("maxReps")}</b><span>최고 횟수</span></div><div class="stat"><b>${fmt(best("volume"), 0)}</b><span>최고 볼륨</span></div>`
        : `<div class="stat"><b>${best("maxSec")}</b><span>최고 시간 (초)</span></div><div class="stat"><b>${hist.reduce((n, r) => n + r.sets, 0)}</b><span>총 세트</span></div>`;
  return `
  <section class="card ex-stat-card">
    <button type="button" class="text-action ex-back" data-exstat="">‹ 운동 목록</button>
    <select id="stats-ex" class="field">${usedIds
      .map((id) => `<option value="${esc(id)}" ${id === state.statsEx ? "selected" : ""}>${esc(exName(id))}</option>`)
      .join("")}</select>
    ${gymLine}
    <div class="stat-grid">${statBoxes}<div class="stat"><b>${hist.length}</b><span>운동한 날</span></div></div>
    <div class="chips-line">${Object.entries(metrics)
      .map(([k, label]) => `<button type="button" class="chip ${k === state.statsMetric ? "on" : ""}" data-metric="${k}">${label}</button>`)
      .join("")}</div>
    ${FORM_NOTE[state.statsMetric]
      ? `${lineChart(hist, state.statsMetric, true)}<p class="legend">${FORM_NOTE[state.statsMetric]}</p>`
      : lineChart(hist, state.statsMetric)}
    ${kind === "weight" && !FORM_NOTE[state.statsMetric] ? `<p class="legend">추정 1RM은 한 번에 들 수 있는 최대 무게를 세트 기록으로 계산한 값이에요 (Epley·Brzycki 평균, RIR 반영). 실제로 1RM을 시도할 땐 보조자와 함께 하세요.</p>` : ""}
  </section>`;
}

export function renderStats() {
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
    <h2>이번 ${unitName} 누적</h2>
    <p class="headline">${groupLabel}이번 ${unitName}에 <b class="gold">${amount(curRun[today])}</b> ${verb[st.metric]}<br>
      <span class="muted">지난${unitName} ${dayName}${than(curRun[today] - sameDayPrev)} ${moreLess(curRun[today] - sameDayPrev)}</span></p>
    ${runChart(curRun, prevRun, today, week, prevDays)}
    <div class="chart-legend"><span><i class="c-cur line"></i>이번 ${unitName}</span><span><i class="c-prev line"></i>지난${unitName}</span></div>
  </section>
  <section class="card">
    <div class="row between"><h2>기간별 추이</h2>${seg("periods", [[3, "3"], [6, "6"], [9, "9"], [12, "12"]], st.periods)}</div>
    <p class="headline">${groupLabel}이번 ${unitName}에 <b class="gold">${amount(series[series.length - 1].value)}</b> ${verb[st.metric]}<br>
      <span class="muted">지난 ${past.length}${week ? "주" : "개월"} 평균${than(series[series.length - 1].value - average)} ${moreLess(series[series.length - 1].value - average)}</span></p>
    ${periodChart(series, average, week)}
    <div class="chart-legend"><span><i class="c-avg"></i>평균</span></div>
  </section>
  ${radarCard()}
  ${bodyStatsCard()}`;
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
