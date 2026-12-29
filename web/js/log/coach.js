// "AI 코치용 기록": the last few weeks of training written out as Markdown, with a request on
// top, so the user can hand it to any chat AI (GPT, Claude, Gemini) and get trainer-style advice:
// per exercise, add weight / keep / deload / add an accessory. No AI is called from the app.
import { estimate1RM, isWorkSet, liftedSets, dayKey, GYM_SCOPED_EQ } from "./calc.js";
import { MUSCLES, GEAR_GROUPS, findExercise, helpersOf } from "./catalog.js";

export const COACH_GOALS = {
  hypertrophy: "근비대 (근육 키우기)",
  strength: "근력 (더 무겁게)",
  cut: "체지방 감량 (근육은 지키기)",
  maintain: "유지",
};
export const COACH_WEEKS = [4, 8, 12];

const DAY = 864e5;
const round1 = (v) => Math.round(v * 10) / 10;
const kgText = (v) => `${round1(v)}`.replace(/\.0$/, "");
const md = (s) => String(s ?? "").replace(/[|\n]/g, " ").trim();
const mmdd = (ms) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

/**
 * Sorted dumbbell weights → "1~10kg (1kg씩), 12~40kg (2kg씩)". Runs of three or more with one
 * step become a range; anything else is listed as is.
 */
export function weightRanges(list) {
  const w = [...new Set(list)].filter((v) => v > 0).sort((a, b) => a - b);
  const out = [];
  let i = 0;
  while (i < w.length) {
    let j = i + 1;
    const step = w[j] - w[i];
    while (j + 1 < w.length && Math.abs(w[j + 1] - w[j] - step) < 1e-9) j++;
    if (j - i >= 2) {
      out.push(`${kgText(w[i])}~${kgText(w[j])}kg (${kgText(step)}kg씩)`);
      i = j + 1;
    } else {
      out.push(`${kgText(w[i])}kg`);
      i++;
    }
  }
  return out.join(", ");
}

/** Weights from `from` to `to` every `step` (what the gear page's "채우기" adds). */
export function weightRange(from, to, step) {
  if (!(from > 0) || !(to >= from) || !(step > 0) || (to - from) / step > 200) return [];
  const out = [];
  for (let v = from; v <= to + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function setText(s, kind) {
  let t;
  if (s.sec > 0 && !(s.reps > 0)) t = s.sec >= 120 ? `${round1(s.sec / 60)}분` : `${s.sec}초`;
  else if (kind === "assist") t = `보조${kgText(s.kg ?? 0)}×${s.reps || 0}`;
  else t = `${s.kg > 0 ? kgText(s.kg) : "맨몸"}×${s.reps || 0}`;
  if (s.type === "failure") t += " @실패";
  else if (String(s.rir ?? "").trim() !== "" && Number.isFinite(Number(s.rir))) t += ` @${s.rir}`;
  return t;
}

/** "80×8 영상: 내려감 1.4초, 속도 저하 18%"; "" when the set was not measured. */
function formText(s, kind) {
  const c = s.cam;
  if (!c) return "";
  const t = [];
  if (c.lower != null) t.push(`내려감 ${round1(c.lower)}초`);
  if (c.velocityLoss != null) t.push(`속도 저하 ${Math.round(c.velocityLoss)}%`);
  return t.length ? `${setText(s, kind)}${c.via ? (c.via.startsWith("file") ? " 영상" : " 실시간") : ""}: ${t.join(", ")}` : "";
}

const GEAR_NAME = Object.fromEntries(GEAR_GROUPS.flatMap(([, items]) => items));

/**
 * The report. `data` is the stored log ({ workouts, folders, settings, body }); `exercises` the
 * exercise list in use (built-ins with the user's edits plus custom ones).
 */
export function coachReport({ data, exercises = [], now = Date.now(), weeks = 4, goal = "hypertrophy" }) {
  const from = now - weeks * 7 * DAY;
  const all = (data.workouts || []).filter((w) => w.end);
  const recent = all.filter((w) => w.start >= from).sort((a, b) => a.start - b.start);
  const folders = data.folders || [];
  const gymName = (id) => folders.find((f) => f.id === id)?.name ?? "";
  const ex = (id) => findExercise(id, exercises);
  const st = data.settings || {};
  const L = [];

  L.push(`# AI 코치 요청: 내 운동 기록 (최근 ${weeks}주)`);
  L.push("");
  L.push(`만든 날: ${dayKey(now)} · 기록 앱: AI PT`);
  L.push("");
  L.push("## 부탁");
  L.push("너는 내 퍼스널 트레이너야. 아래 기록을 보고 다음을 알려줘.");
  L.push("");
  L.push("1. 종목마다 다음 운동에서 **증량 / 유지 / 디로드 / 보강 운동 추가** 중 하나를 골라, 무게·횟수·세트를 구체적으로 정하고 이유를 한 줄로 써줘.");
  L.push("2. 부위별로 너무 많이 하거나 부족한 곳이 있으면 짚어줘.");
  L.push("3. 다음 1주 운동 계획을 짜줘. 내가 다니는 헬스장 기구로 할 수 있는 운동만 넣어줘.");
  L.push("");
  L.push(`- 내 목표: **${COACH_GOALS[goal] ?? COACH_GOALS.hypertrophy}**`);
  L.push("- 덤벨은 헬스장마다 적힌 무게만 있어. 그 사이 무게는 권하지 마.");
  L.push("- 머신·케이블은 헬스장마다 무게 느낌이 달라서, 같은 헬스장 기록끼리만 비교해줘.");
  L.push("- 세트 표기: 무게×횟수 @RIR (RIR = 더 할 수 있었던 횟수, 0이면 한계까지). @가 없으면 RIR을 안 적은 세트야.");
  if (recent.some((w) => (w.exercises || []).some((e) => ex(e.exId)?.kind === "assist"))) L.push("- '보조40×8'은 어시스트 머신이 40kg을 받쳐 준 세트야. 보조가 줄수록 잘한 거고, 추정 1RM은 몸무게에서 보조를 뺀 무게로 계산했어.");
  L.push("- 추정 1RM은 앱이 세트 기록으로 계산한 값이라 참고만 해줘.");
  if (recent.some((w) => (w.exercises || []).some((e) => (e.sets || []).some((s) => isWorkSet(s) && formText(s))))) {
    L.push("- 속도 측정은 폰 카메라·센서로 잰 참고값이야. 속도 저하는 세트 처음보다 마지막 반복이 느려진 정도야.");
  }
  L.push("- 정보가 모자라면 추측하지 말고 무엇이 더 필요한지 물어봐줘.");
  L.push("- 답은 종목별 표 하나와 짧은 설명으로 정리해줘.");
  L.push("");

  // ---- me
  L.push("## 나");
  const me = [];
  if (st.heightCm) me.push(`키 ${st.heightCm}cm`);
  const body = [...(data.body || [])].filter((b) => b.kg > 0 || b.smm > 0).sort((a, b) => (a.day < b.day ? 1 : -1))[0];
  if (body?.kg > 0) me.push(`몸무게 ${kgText(body.kg)}kg (${body.day.slice(5).replace("-", "/")})`);
  if (body?.smm > 0) me.push(`골격근 ${kgText(body.smm)}kg`);
  if (me.length) L.push(`- ${me.join(" · ")}`);
  const days = new Set(recent.map((w) => dayKey(w.start))).size;
  L.push(`- 최근 ${weeks}주 운동 ${days}일 (주 평균 ${round1(days / weeks)}일)`);
  if (recent.length) {
    const mins = recent.map((w) => (w.end - w.start) / 60000).filter((m) => m > 0 && m < 600);
    if (mins.length) L.push(`- 한 번에 평균 ${Math.round(mins.reduce((a, b) => a + b, 0) / mins.length)}분`);
  }
  L.push("");

  // ---- gyms
  const used = new Map();
  for (const w of recent) if (w.gymId) used.set(w.gymId, (used.get(w.gymId) || 0) + 1);
  const gyms = folders.filter((f) => f.gear || f.dumbbells || f.machines || used.has(f.id));
  if (gyms.length) {
    L.push("## 헬스장");
    for (const f of gyms) {
      L.push(`### ${md(f.name)}${used.has(f.id) ? ` (최근 ${used.get(f.id)}회)` : ""}`);
      if (f.gear?.length) L.push(`- 기구: ${f.gear.map((g) => GEAR_NAME[g] ?? g).join(", ")}`);
      if (f.dumbbells?.length) L.push(`- 덤벨 무게: ${weightRanges(f.dumbbells)}`);
      for (const [g, m] of Object.entries(f.machines || {})) if (m.name) L.push(`- ${GEAR_NAME[g] ?? g} 기계: ${md(m.name)}`);
    }
    const none = recent.filter((w) => !w.gymId).length;
    if (none) L.push(`- 장소를 안 적은 운동: ${none}회`);
    L.push("");
  }

  // ---- per exercise
  const byEx = new Map();
  for (const w of recent) {
    for (const e of w.exercises || []) {
      const sets = (e.sets || []).filter(isWorkSet);
      if (!sets.length) continue;
      if (!byEx.has(e.exId)) byEx.set(e.exId, []);
      const rows = byEx.get(e.exId);
      const last = rows[rows.length - 1];
      if (last?.w === w) last.sets.push(...sets);
      else rows.push({ w, strap: e.strap, sets: [...sets] });
    }
  }
  L.push("## 종목별 기록");
  if (!byEx.size) L.push("이 기간에 완료한 세트가 없어요.");
  const order = [...byEx.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [exId, rows] of order) {
    const e = ex(exId);
    const names = (list) => (list || []).map((m) => MUSCLES[m]?.name).filter(Boolean).join(", ");
    const tag = [e?.eq, names(e?.primary) && `주동근 ${names(e.primary)}`, names(e?.secondary) && `보조 ${names(e.secondary)}`].filter(Boolean).join(" · ");
    L.push(`### ${md(e?.name ?? "삭제된 운동")}${tag ? ` (${tag})` : ""}`);
    const maxKg = Math.max(0, ...rows.flatMap((r) => r.sets.map((s) => s.kg || 0)));
    const facts = [`${rows.length}회`];
    // machines feel different per gym: their numbers are told per gym, never across gyms
    const scoped = GYM_SCOPED_EQ.includes(e?.eq);
    const groups = scoped ? [...new Set(rows.map((r) => r.w.gymId ?? ""))] : [null];
    if (maxKg > 0 && groups.length === 1) facts.push(`최고 무게 ${kgText(maxKg)}kg`);
    L.push(`- ${facts.join(" · ")}`);
    for (const g of groups) {
      const mine = g === null ? rows : rows.filter((r) => (r.w.gymId ?? "") === g);
      const best = mine.map((r) => Math.max(0, ...liftedSets(r.sets, exId, r.w.start).map((s) => estimate1RM(s.kg, s.reps, s.rir) ?? 0)));
      const firstB = best.find((v) => v > 0);
      const lastB = [...best].reverse().find((v) => v > 0);
      if (!lastB) continue;
      const parts = [];
      const top = Math.max(0, ...mine.flatMap((r) => liftedSets(r.sets, exId, r.w.start).map((s) => s.kg || 0)));
      if (groups.length > 1 && top > 0) parts.push(`최고 무게 ${kgText(top)}kg`);
      if (firstB && mine.length > 1) {
        const pct = ((lastB - firstB) / firstB) * 100;
        parts.push(`추정 1RM ${kgText(firstB)} → ${kgText(lastB)}kg (${pct >= 0 ? "+" : ""}${round1(pct)}%)`);
      } else parts.push(`추정 1RM ${kgText(lastB)}kg`);
      // since when it has not gone up (all of history, not just this window)
      let peak = 0;
      let peakAt = 0;
      for (const w of all.filter((x) => x.start <= now && (g === null || (x.gymId ?? "") === g)).sort((x, y) => x.start - y.start)) {
        const sets = (w.exercises || []).filter((x) => x.exId === exId).flatMap((x) => x.sets || []).filter(isWorkSet);
        const v = Math.max(0, ...liftedSets(sets, exId, w.start).map((s) => estimate1RM(s.kg, s.reps, s.rir) ?? 0));
        if (v > peak + 1e-9) {
          peak = v;
          peakAt = w.start;
        }
      }
      const ago = Math.floor((now - peakAt) / DAY);
      if (peakAt) parts.push(ago >= 14 ? `최고 기록이 ${Math.floor(ago / 7)}주째 그대로 (${mmdd(peakAt)})` : `최고 기록 ${mmdd(peakAt)}`);
      L.push(`- ${groups.length > 1 || (scoped && g) ? `${md(gymName(g) || "장소 모름")}: ` : ""}${parts.join(" · ")}`);
    }

    const many = new Set(rows.map((r) => r.w.gymId ?? "")).size > 1;
    L.push("");
    L.push(`| 날짜 |${many ? " 헬스장 |" : ""} 세트 |`);
    L.push(`|---|${many ? "---|" : ""}---|`);
    for (const r of rows.slice(-6)) {
      L.push(`| ${mmdd(r.w.start)} |${many ? ` ${md(gymName(r.w.gymId) || "모름")} |` : ""} ${r.sets.map((s) => setText(s, ex(exId)?.kind)).join(", ")} |`);
    }
    if (rows.length > 6) L.push(`(그 전 ${rows.length - 6}회 생략)`);
    const form = rows.slice(-6).map((r) => [mmdd(r.w.start), r.sets.map((s) => formText(s, ex(exId)?.kind)).filter(Boolean)]).filter(([, t]) => t.length);
    if (form.length) {
      L.push("");
      L.push("속도 측정 (카메라·센서, 세트마다):");
      for (const [day, t] of form) L.push(`- ${day}: ${t.join(" / ")}`);
    }
    L.push("");
  }

  // ---- sets per muscle per week
  const load = {};
  for (const [exId, rows] of byEx) {
    const e = ex(exId);
    if (!e) continue;
    for (const r of rows) {
      const shares = new Map();
      for (const m of helpersOf(e, r)) shares.set(m, 0.5);
      for (const m of e.primary || []) shares.set(m, 1);
      for (const [m, k] of shares) load[m] = (load[m] || 0) + r.sets.length * k;
    }
  }
  const loads = Object.entries(load).filter(([m]) => MUSCLES[m]).sort((a, b) => b[1] - a[1]);
  L.push("## 부위별 주당 세트");
  L.push("주동근 1세트, 보조근 0.5세트로 센 값이야.");
  L.push("");
  L.push("| 부위 | 주당 세트 |");
  L.push("|---|---|");
  for (const [m, v] of loads) L.push(`| ${MUSCLES[m].name} | ${round1(v / weeks)} |`);
  const zero = Object.keys(MUSCLES).filter((m) => !load[m]);
  if (zero.length) L.push(`| 안 한 부위 | ${zero.map((m) => MUSCLES[m].name).join(", ")} |`);
  L.push("");
  return L.join("\n");
}
