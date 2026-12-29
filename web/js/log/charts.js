/**
 * Charts drawn as SVG text, and the number words around them.
 */
import { GROUPS } from "./calc.js";
import { fmt, state } from "./core.js";

/** `form`: camera/sensor and body numbers, where 0 and below are real values and no day is "the best". */
export function lineChart(rows, key, form = false) {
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
  lo = Math.min(...values) >= 0 ? Math.max(0, lo - span * 0.1) : lo - span * 0.1; // no "-4 kg" on the axis
  hi += span * 0.1;
  const x = (i) => pad.l + (i / (pts.length - 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const path = pts.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join("");
  const top = form ? null : Math.max(...values);
  const axis = (v) => fmt(v, hi - lo < 10 ? 1 : 0); // 77.5 is not 78
  const grid = [0, 0.5, 1]
    .map((f) => {
      const v = lo + f * (hi - lo);
      return `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.l - 4}" y="${y(v) + 3}" text-anchor="end">${axis(v)}</text>`;
    })
    .join("");
  const labelEvery = Math.ceil(pts.length / 5);
  const labels = pts
    .map((r, i) => ((i % labelEvery === 0 && x(pts.length - 1) - x(i) > 50) || i === pts.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === pts.length - 1 ? "end" : "middle"}">${new Date(r.date).getMonth() + 1}/${new Date(r.date).getDate()}</text>` : ""))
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
export const amount = (v, metric = state.st.metric) => `${Math.round(v).toLocaleString("ko-KR")}${UNIT[metric]}`;
export const verb = { volume: "들었어요", sets: "했어요", reps: "했어요" };
/** "지난주보다 3kg 더" but "지난주와 똑같이". */
export const than = (diff) => (Math.abs(diff) < 0.5 ? "과" : "보다");
export function moreLess(diff, metric = state.st.metric) {
  if (Math.abs(diff) < 0.5) return `<b>똑같이</b> ${verb[metric]}`;
  return diff > 0
    ? `<b class="up">${amount(diff, metric)} 더</b> ${verb[metric]}`
    : `<b class="down">${amount(-diff, metric)} 덜</b> ${verb[metric]}`;
}
export function seg(name, options, current) {
  return `<div class="seg" role="group">${options
    .map(([v, t]) => `<button type="button" data-st="${name}" data-v="${v}" class="${String(v) === String(current) ? "on" : ""}">${t}</button>`)
    .join("")}</div>`;
}

/** Bars per body group: this period next to the previous one. */
export function groupBars(cur, prev) {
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
export function runChart(cur, prev, today, week, prevDays) {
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
export function periodChart(series, average, week) {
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
    // week of the month by its Thursday (ISO style), e.g. "12월 3주"
    const thu = new Date(p.start + 3 * 86400000);
    return [`${thu.getMonth() + 1}월`, `${Math.ceil(thu.getDate() / 7)}주`];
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
