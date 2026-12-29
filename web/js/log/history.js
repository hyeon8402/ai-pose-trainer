/**
 * History tab: calendar, finished workouts, body weight and photos of a day, and editing a record.
 */
import { dayKey, estimate1RM, isWorkSet, liftedSets, personalRecords, workoutSummary } from "./calc.js";
import { MUSCLES } from "./catalog.js";
import { photoCard } from "./photos.js";
import { bodyOn, dayPhotos, setBody } from "./store.js";
import {
  $, DOW, cur, dateText, esc, exList, exName, exOf, fmt, mmdd, persist, render, setText, state,
  toast, workoutTitle,
} from "./core.js";
import { gymChip, gymScoped } from "./gyms.js";
import { renderExerciseCard } from "./workout-parts.js";
import { lineChart } from "./charts.js";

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
  <div class="bottom-action two main-last">
    <button class="btn add-routine" type="button" data-action="pick">＋ 운동 추가</button>
    <button class="btn free" type="button" data-action="edit-done">✓ 수정 완료</button>
  </div>`;
}

// ---- history tab ----------------------------------------------------------------
export function workoutCardBody(w) {
  const sum = workoutSummary(w, exList());
  const prs = personalRecords(state.data.workouts, w, gymScoped);
  const lines = w.exercises
    .map((entry, ei) => {
      const kind = exOf(entry.exId)?.kind ?? "weight";
      const work = liftedSets(entry.sets.filter(isWorkSet), entry.exId, w.start);
      if (!work.length) return "";
      const top = [...work].sort((a, b) => (estimate1RM(b.kg, b.reps, b.rir) ?? b.reps ?? b.sec ?? 0) - (estimate1RM(a.kg, a.reps, a.rir) ?? a.reps ?? a.sec ?? 0))[0];
      const pr = entry.sets.some((_, si) => prs.has(`${ei}-${si}`)) ? " 🏆" : "";
      return `<li><span>${esc(exName(entry.exId))}${pr}</span><span>${setText(top, kind)} · ${work.length}세트</span></li>`;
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

export function renderHistory() {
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
  const records = `
  <div class="day-head"><h3>${state.calDay ? dateText(new Date(state.calDay + "T00:00").getTime()) : "최근 기록"}</h3>${state.calDay ? `<button class="text-action" type="button" data-day="">전체 보기</button>` : ""}</div>
  ${shown.length
    ? shown.map((w) => `<section class="card w-card"><button class="more w-more" type="button" data-wmenu="${esc(w.id)}" aria-label="기록 메뉴">⋯</button>${workoutCardBody(w)}</section>`).join("")
    : `<section class="card empty">${state.calDay ? "이날은 운동 기록이 없어요" : "아직 기록이 없어요"}</section>`}`;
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
  ${state.calDay ? records : ""}
  ${bodyCard(state.calDay || today)}
  ${photoCard(state.data, state.calDay || today, today, !state.calDay || state.calDay === today ? "오늘" : dateText(new Date(state.calDay + "T00:00").getTime()))}
  ${state.calDay ? "" : records}`;
}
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
  const typed = state.bodyDraft?.day === day ? state.bodyDraft : null; // written but not saved yet
  return `
  <section class="card body-card">
    <div class="row between"><h2>몸 기록 <span class="muted small-text">${label}</span></h2>${entry ? `<button class="btn small" type="button" data-body-del="${day}">지우기</button>` : ""}</div>
    <div class="body-inputs">
      <label><span>체중</span><div class="unit-field"><input id="body-kg" class="field" type="number" inputmode="decimal" step="0.1" min="20" max="300" placeholder="${prevKg ? fmt(prevKg.kg, 1) : "75.0"}" value="${esc(typed?.kg ?? entry?.kg ?? "")}"><i>kg</i></div>${bodyChange(entry?.kg, prevKg, "kg")}</label>
      <label><span>골격근량</span><div class="unit-field"><input id="body-smm" class="field" type="number" inputmode="decimal" step="0.1" min="5" max="150" placeholder="${prevSmm ? fmt(prevSmm.smm, 1) : "33.0"}" value="${esc(typed?.smm ?? entry?.smm ?? "")}"><i>kg</i></div>${bodyChange(entry?.smm, prevSmm, "smm")}</label>
      <button class="btn primary body-save" type="button" data-body-save="${day}">${entry ? "수정" : "기록"}</button>
    </div>
    ${ratio ? `<p class="muted small-text">골격근 비율 ${fmt(ratio, 1)}% (골격근량 ÷ 체중)</p>` : ""}
  </section>`;
}

/** What is in the two boxes stays when the screen is drawn again or left for another tab. */
export function keepBodyDraft() {
  const day = document.querySelector("[data-body-save]")?.dataset.bodySave;
  state.bodyDraft = day ? { day, kg: $("body-kg").value, smm: $("body-smm").value } : null;
}

export function onBodySave(day) {
  const kg = $("body-kg").value.trim();
  const smm = $("body-smm").value.trim();
  if (!kg && !smm) return toast("체중이나 골격근량을 넣어 주세요");
  const before = state.data.body;
  const e = setBody(state.data, day, { kg, smm });
  if (!e || (kg && e.kg === null) || (smm && e.smm === null)) {
    state.data.body = before; // nothing half-saved, and what the day had stays
    return toast("숫자를 확인해 주세요 (체중 20~300, 골격근량 5~150 kg)");
  }
  state.bodyDraft = null;
  persist(true);
  toast(`${mmdd(day)} 몸 기록을 저장했어요`);
  render();
}

/** Stats tab: how body weight and skeletal muscle mass changed. */
export function bodyStatsCard() {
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
        ${lineChart(has, key, true)}
        <p class="legend">기록 탭 달력에서 날짜를 눌러 넣거나 고칠 수 있어요. 골격근량은 인바디 같은 체성분 측정기 값을 넣어요 (기계마다 값이 조금씩 달라서 같은 기계로 재는 게 좋아요).</p>`
      : `<p class="muted small-text">기록 탭 달력 아래 <b>몸 기록</b>에서 체중과 골격근량을 넣으면 여기에 변화 그래프가 나와요.</p>`}
  </section>`;
}
