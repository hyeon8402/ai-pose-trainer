/**
 * The calendar's plans: work shifts and events (no screen here; calendar.js draws them).
 * (Written for the Korean fork.)
 *
 *   data.plan.turns  [{ week: Monday, shift: "day"|"night" }] weekdays go day, night, day, …
 *                    week by week from the last turn; a later turn starts the order again
 *   data.plan.items  events: every week (kind "week", dow, from?, to?), one day ("once", day)
 *                    or several days in a row ("span", from, to)
 *                    (memo: a note on the event itself, up to 300 letters)
 *   data.days[day]   what is different on one day: shift (chosen by hand; also off, annual or monthly leave), ex: { [item id]:
 *                    { x: true (cancelled: struck through), skip: true (left out that day),
 *                    note } }, order: [item ids] when the day's list was put in order by hand
 */
export const SHIFTS = {
  day: { name: "주간", mark: "주", color: "#3b82f6" },
  night: { name: "야간", mark: "야", color: "#e5484d" },
  late: { name: "심야", mark: "심", color: "#8b5cf6" },
  off: { name: "휴무", mark: "휴", color: "#22a06b", rest: true },
  annual: { name: "연차", mark: "연", color: "#d97706", rest: true },
  monthly: { name: "월차", mark: "월", color: "#0e94a8", rest: true },
};
export const isRest = (key) => Boolean(SHIFTS[key]?.rest);
export const COLORS = ["#2f9e8f", "#4b8bd0", "#d0605e", "#8a80d0", "#b266bd", "#c0962f", "#5f9e4a", "#7a8496"];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[\w-]{1,60}$/;
const pad = (n) => String(n).padStart(2, "0");
const isDay = (d) => DAY_RE.test(d) && keyOf(dateOf(d)) === d;

// noon, so a clock change never moves a date
export const dateOf = (day) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 12);
export const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (day, n) => {
  const d = dateOf(day);
  d.setDate(d.getDate() + n);
  return keyOf(d);
};
export const dowOf = (day) => dateOf(day).getDay();
export const mondayOf = (day) => addDays(day, -((dowOf(day) + 6) % 7));
export const isWeekend = (day) => dowOf(day) % 6 === 0;
/** The 5 or 6 weeks (Sunday first) that show a month: [[day × 7], …]. month = "YYYY-MM" */
export function monthWeeks(month) {
  const weeks = [];
  let d = addDays(`${month}-01`, -dowOf(`${month}-01`));
  do {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
    d = addDays(d, 7);
  } while (d.slice(0, 7) === month);
  return weeks;
}

/** Red days with substitutes, as announced for 2026 and 2027; later years: only the fixed dates. */
const FIXED = { "01-01": "새해", "03-01": "삼일절", "05-01": "노동절", "05-05": "어린이날", "06-06": "현충일", "07-17": "제헌절", "08-15": "광복절", "10-03": "개천절", "10-09": "한글날", "12-25": "성탄절" };
const SUB = "대체공휴일";
const MOVING = {
  "2026-02-16": "설 연휴", "2026-02-17": "설날", "2026-02-18": "설 연휴", "2026-03-02": SUB, "2026-05-24": "부처님오신날", "2026-05-25": SUB,
  "2026-08-17": SUB, "2026-09-24": "추석 연휴", "2026-09-25": "추석", "2026-09-26": "추석 연휴", "2026-10-05": SUB,
  "2027-02-06": "설 연휴", "2027-02-07": "설날", "2027-02-08": "설 연휴", "2027-02-09": SUB, "2027-05-03": SUB, "2027-05-13": "부처님오신날", "2027-07-19": SUB,
  "2027-08-16": SUB, "2027-09-14": "추석 연휴", "2027-09-15": "추석", "2027-09-16": "추석 연휴", "2027-10-04": SUB, "2027-10-11": SUB, "2027-12-27": SUB,
};
export const holidayOf = (day) => MOVING[day] || FIXED[day.slice(5)] || null;

/** The quick buttons a new calendar starts with; once the list is changed it is plan.quick. */
export const FIRST_QUICK = [
  { id: "q-hospital", name: "병원", color: COLORS[2], ask: true },
  { id: "q-dinner", name: "회식", color: COLORS[5], time: "19:00" },
  { id: "q-family", name: "가족모임", color: COLORS[0] },
  { id: "q-hair", name: "미용실", color: COLORS[4], ask: true },
];
export const quickList = (data) => data.plan?.quick ?? FIRST_QUICK;

/** A quick button: { id, name, color, time?, end?, ask? } (ask: the time is asked each time). */
export function normalizeQuick(q) {
  const it = normalizeItem({ ...q, kind: "once", day: "2026-01-01" });
  if (!it) return null;
  const { id, name, color, time, end } = it;
  return { id, name, color, ...(q.ask === true ? { ask: true } : { ...(time ? { time } : {}), ...(end ? { end } : {}) }) };
}

export function saveQuick(data, q) {
  const clean = normalizeQuick(q);
  if (!clean) return null;
  const list = quickList(data);
  data.plan = { ...data.plan, quick: list.some((x) => x.id === clean.id) ? list.map((x) => (x.id === clean.id ? clean : x)) : [...list, clean] };
  return clean;
}
export function removeQuick(data, id) {
  data.plan = { ...data.plan, quick: quickList(data).filter((q) => q.id !== id) };
}
/** Move a button to a place in the list (0 = first). */
export function moveQuick(data, id, to) {
  const list = [...quickList(data)];
  const i = list.findIndex((q) => q.id === id);
  if (i < 0 || to < 0 || to >= list.length) return;
  list.splice(to, 0, ...list.splice(i, 1));
  data.plan = { ...data.plan, quick: list };
}

/** The event a quick button put on a day, if it is there. */
export const quickOn = (data, day, id) => (data.plan?.items || []).find((i) => i.kind === "once" && i.day === day && i.quick === id) || null;

/** Press a quick button for a day: puts the event there, or takes it away again. Returns true when put. */
export function toggleQuick(data, day, q, newId) {
  const there = quickOn(data, day, q.id);
  if (there) {
    removeItem(data, there.id);
    return false;
  }
  const { name, color, time, end } = q;
  return Boolean(saveItem(data, { id: newId(), kind: "once", day, name, color, time, end, quick: q.id }));
}

export function normalizePlan(raw) {
  const turns = new Map();
  for (const t of Array.isArray(raw?.turns) ? raw.turns : []) {
    if (t && isDay(t.week) && (t.shift === "day" || t.shift === "night")) turns.set(mondayOf(t.week), t.shift);
  }
  const items = new Map();
  for (const it of Array.isArray(raw?.items) ? raw.items : []) {
    const clean = normalizeItem(it);
    if (clean) items.set(clean.id, clean);
  }
  return {
    turns: [...turns].map(([week, shift]) => ({ week, shift })).sort((a, b) => (a.week < b.week ? -1 : 1)),
    items: [...items.values()],
    ...(Array.isArray(raw?.quick) ? { quick: [...new Map(raw.quick.map(normalizeQuickSafe).filter(Boolean).map((q) => [q.id, q])).values()] } : {}),
  };
}

const normalizeQuickSafe = (q) => (q && typeof q === "object" ? normalizeQuick(q) : null);

/** A clean event, or null when it cannot be shown (no name, no date, wrong order). */
export function normalizeItem(it) {
  if (!it || !ID_RE.test(it.id) || typeof it.name !== "string" || !it.name.trim()) return null;
  const out = {
    id: it.id,
    kind: it.kind,
    name: it.name.trim().slice(0, 40),
    color: COLORS.includes(it.color) ? it.color : COLORS[0],
    ...(typeof it.short === "string" && it.short.trim() ? { short: it.short.trim().slice(0, 8) } : {}),
    ...(TIME_RE.test(it.time) ? { time: it.time } : {}),
    ...(TIME_RE.test(it.time) && TIME_RE.test(it.end) ? { end: it.end } : {}),
    ...(it.count === true && it.kind === "week" ? { count: true } : {}),
    ...(typeof it.memo === "string" && it.memo.trim() ? { memo: it.memo.trim().slice(0, 300) } : {}),
    ...(it.kind === "once" && ID_RE.test(it.quick) ? { quick: it.quick } : {}),
    ...(it.makeup === true && it.kind === "once" ? { makeup: true } : {}),
  };
  const from = isDay(it.from) ? it.from : null;
  const to = isDay(it.to) ? it.to : null;
  if (from && to && from > to) return null;
  if (it.kind === "week" && Number.isInteger(it.dow) && it.dow >= 0 && it.dow <= 6) return { ...out, dow: it.dow, ...(from ? { from } : {}), ...(to ? { to } : {}) };
  if (it.kind === "once" && isDay(it.day)) return { ...out, day: it.day };
  if (it.kind === "span" && from && to) return { ...out, from, to };
  return null;
}

/** Two plans as one; the first wins on the same event or week. */
export function mergePlan(mine, theirs) {
  const quick = mine?.quick || theirs?.quick ? { quick: [...(mine?.quick || []), ...(theirs?.quick || []).filter((q) => !mine?.quick?.some((m) => m.id === q.id))] } : {};
  return normalizePlan({ ...quick, turns: [...(theirs?.turns || []), ...(mine?.turns || [])], items: [...(theirs?.items || []), ...(mine?.items || [])] });
}

/** The shift the weekly order gives (null on weekends, or while no order is set). */
export function autoShift(data, day) {
  const turns = data.plan?.turns || [];
  if (!turns.length || isWeekend(day)) return null;
  const week = mondayOf(day);
  const t = turns.findLast((x) => x.week <= week) || turns[0]; // before the first turn: counted back
  const weeks = Math.round((dateOf(week) - dateOf(t.week)) / 6048e5);
  return weeks % 2 === 0 ? t.shift : t.shift === "day" ? "night" : "day";
}

/** { key: shift or null, own: chosen by hand } */
export function shiftOn(data, day) {
  const own = data.days?.[day]?.shift;
  return SHIFTS[own] ? { key: own, own: true } : { key: autoShift(data, day), own: false };
}

function patchDay(data, day, patch) {
  const d = { ...data.days?.[day], ...patch };
  for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
  data.days = { ...data.days, [day]: d };
  if (!Object.keys(d).length) delete data.days[day];
}

/** Choose a day's shift; null, or what the order gives anyway, goes back to the order. */
export function setShift(data, day, shift) {
  patchDay(data, day, { shift: SHIFTS[shift] && shift !== autoShift(data, day) ? shift : undefined });
}

/** Monday to Friday of a day's week; days off and leave chosen by hand stay. */
export function setWeekShift(data, day, shift) {
  const mon = mondayOf(day);
  for (let i = 0; i < 5; i++) {
    const d = addDays(mon, i);
    if (shift && !isRest(shift) && isRest(data.days?.[d]?.shift)) continue;
    setShift(data, d, shift);
  }
}

/** Start the day/night order again at a day's week. Later restarts are dropped. */
export function setTurn(data, day, shift) {
  const week = mondayOf(day);
  data.plan = normalizePlan({ ...data.plan, turns: [...(data.plan?.turns || []).filter((t) => t.week < week), { week, shift }] });
}

export function happensOn(it, day) {
  if (it.kind === "once") return it.day === day;
  if (it.from && day < it.from) return false;
  if (it.to && day > it.to) return false;
  return it.kind === "span" || dowOf(day) === it.dow;
}

const exOf = (data, day, id) => data.days?.[day]?.ex?.[id] || {};

/** Put a day's events in this order (ids); the order they have by time anyway is not kept. */
export function setOrder(data, day, ids) {
  patchDay(data, day, { order: undefined });
  const plain = itemsOn(data, day).map((e) => e.it.id);
  if (plain.join() !== ids.join()) patchDay(data, day, { order: ids });
}

/** The weekly events left out on a day. */
export const skippedOn = (data, day) => (data.plan?.items || []).filter((it) => it.kind !== "span" && happensOn(it, day) && exOf(data, day, it.id).skip);

/**
 * A day's events by time (or in the order given by hand; new ones then come last): [{ it, x, note, n }]. n = which one of the month it is, for events
 * that are counted; cancelled ones are skipped. Spans are left out (spansOn).
 */
export function itemsOn(data, day) {
  const order = data.days?.[day]?.order;
  const place = (e) => (Array.isArray(order) && order.includes(e.it.id) ? order.indexOf(e.it.id) : 1e4);
  return (data.plan?.items || [])
    .filter((it) => it.kind !== "span" && happensOn(it, day) && !exOf(data, day, it.id).skip)
    .map((it) => {
      const { x = false, note = "" } = exOf(data, day, it.id);
      let n = 0;
      if (it.count && !x) for (let d = `${day.slice(0, 7)}-01`; d <= day; d = addDays(d, 1)) if (happensOn(it, d) && !exOf(data, d, it.id).x && !exOf(data, d, it.id).skip) n += 1;
      return { it, x, note, n };
    })
    .sort((a, b) => place(a) - place(b) || ((a.it.time || "24") + a.it.name < (b.it.time || "24") + b.it.name ? -1 : 1));
}

export const spansOn = (data, day) => (data.plan?.items || []).filter((it) => it.kind === "span" && happensOn(it, day)).sort((a, b) => (a.from + a.id < b.from + b.id ? -1 : 1));

/**
 * The bars of one week (7 days, Sunday first): what goes on over days that touch is one bar.
 * That is every span, and one-day events without a time that have the same name and colour on
 * days side by side (also side by side with such a span). A bar is cut at the end of a month.
 *   bars  [{ name, color, a, b (first and last day, 0-6), start, end (really starts/ends here), row }]
 *   ids   a Set for each day: the events that are in a bar, not to be listed again
 */
export function weekBars(data, week) {
  const plain = (e) => e.it.kind === "once" && !e.it.time && !e.x && !e.note;
  const on = (day) => {
    const m = new Map();
    const add = (it, span) => {
      const key = `${it.color}|${it.name}`;
      const e = m.get(key) || { name: it.name, color: it.color, span: false, memo: false, ids: [] };
      m.set(key, { ...e, span: e.span || span, memo: e.memo || Boolean(it.memo), ids: [...e.ids, it.id] });
    };
    for (const it of spansOn(data, day)) add(it, true);
    for (const e of itemsOn(data, day)) if (plain(e)) add(e.it, false);
    return m;
  };
  const days = [addDays(week[0], -1), ...week, addDays(week[6], 1)].map(on);
  const bars = [];
  const ids = week.map(() => new Set());
  for (let i = 0; i < 7; i++) {
    for (const [key, e] of days[i + 1]) {
      const [before, after] = [days[i].has(key), days[i + 2].has(key)];
      if (!e.span && !before && !after) continue; // a single day on its own stays an ordinary event
      for (const id of e.ids) ids[i].add(id);
      const last = bars.find((b) => b.key === key && b.b === i - 1);
      if (last && week[i].slice(0, 7) === week[i - 1].slice(0, 7)) Object.assign(last, { b: i, end: !after, memo: last.memo || e.memo });
      else bars.push({ key, name: e.name, color: e.color, memo: e.memo, a: i, b: i, start: !before, end: !after });
    }
  }
  bars.sort((x, y) => x.a - y.a || y.b - x.b);
  for (const [i, bar] of bars.entries()) {
    bar.row = 0;
    while (bars.slice(0, i).some((o) => o.row === bar.row && o.a <= bar.b && o.b >= bar.a)) bar.row += 1;
  }
  return { bars, ids };
}

export function setException(data, day, id, { x, note, skip }) {
  const old = exOf(data, day, id);
  const next = { ...((x ?? old.x) ? { x: true } : {}), ...((skip ?? old.skip) ? { skip: true } : {}), ...((note ?? old.note)?.trim() ? { note: (note ?? old.note).trim().slice(0, 100) } : {}) };
  const ex = { ...data.days?.[day]?.ex, [id]: next };
  if (!Object.keys(next).length) delete ex[id];
  patchDay(data, day, { ex: Object.keys(ex).length ? ex : undefined });
}

export function saveItem(data, item) {
  const clean = normalizeItem(item);
  if (!clean) return null;
  const items = data.plan?.items || [];
  data.plan = normalizePlan({ ...data.plan, items: items.some((i) => i.id === clean.id) ? items.map((i) => (i.id === clean.id ? clean : i)) : [...items, clean] });
  return clean;
}

/** Remove an event; with `from`, a weekly one only stops there and its past stays. */
export function removeItem(data, id, from = null) {
  const it = (data.plan?.items || []).find((i) => i.id === id);
  if (!it) return;
  const last = from && addDays(from, -1);
  if (from && it.kind === "week" && (!it.from || it.from <= last)) {
    saveItem(data, { ...it, to: last });
  } else {
    data.plan = { ...data.plan, items: data.plan.items.filter((i) => i.id !== id) };
    from = null;
  }
  for (const day of Object.keys(data.days || {})) if (data.days[day].ex?.[id] && (!from || day >= from)) setException(data, day, id, { x: false, note: "", skip: false });
  for (const day of Object.keys(data.days || {})) {
    const order = data.days[day].order;
    if (order?.includes(id) && (!from || day >= from)) patchDay(data, day, { order: order.length > 1 ? order.filter((i) => i !== id) : undefined });
  }
}

// ---- a calendar as a file ----------------------------------------------------------
const KIND = "ai-pt-calendar";
/** The same event on another day: a weekly one becomes a single day, a long one keeps its length. */
const placed = (data, it, day, id) => {
  const { name, color, short, time, end, memo } = it;
  const same = { id, name, color, short, time, end, memo };
  if (it.kind !== "span") return { ...same, kind: "once", day, quick: it.quick && !quickOn(data, day, it.quick) ? it.quick : undefined };
  const length = Math.round((dateOf(it.to) - dateOf(it.from)) / 864e5);
  return { ...same, kind: "span", from: day, to: addDays(day, length) };
};
/** Is this event, or one just like it, already on that day (a long one: does it start there)? */
const already = (data, it, day) => {
  const twin = (e) => e.id === it.id || (e.name === it.name && e.color === it.color && e.time === it.time && e.end === it.end);
  return it.kind === "span" ? data.plan.items.some((e) => e.kind === "span" && e.from === day && twin(e)) : itemsOn(data, day).some((e) => twin(e.it));
};

/** Put a copy on `day`; gives it back, or null when the event is gone or already there. */
export function copyItem(data, id, day, newId) {
  const it = (data.plan?.items || []).find((i) => i.id === id);
  if (!it || already(data, it, day)) return null;
  return saveItem(data, placed(data, it, day, newId()));
}

/** Move it from the day `from` to `day`; of a weekly event only that one week moves. */
export function moveItem(data, id, from, day, newId) {
  const it = (data.plan?.items || []).find((i) => i.id === id);
  if (!it || already(data, it, day)) return null;
  const { note = "", x = false } = exOf(data, from, id);
  const next = placed(data, it, day, it.kind === "week" ? newId() : id);
  if (it.kind === "week") setException(data, from, id, { x: false, note: "", skip: true });
  else removeItem(data, id);
  const saved = saveItem(data, { ...next, makeup: it.makeup });
  if (note || x) setException(data, day, saved.id, { note, x }); // a cancelled one stays cancelled
  return saved;
}

export function planText(data) {
  const days = {};
  for (const [day, d] of Object.entries(data.days || {})) if (d.shift || d.ex || d.order) days[day] = { ...(d.order ? { order: d.order } : {}), ...(d.shift ? { shift: d.shift } : {}), ...(d.ex ? { ex: d.ex } : {}) };
  return JSON.stringify({ kind: KIND, plan: data.plan, days }, null, 1);
}

/** Put a calendar file into the log; the file wins on the same event, week or day. */
export function readPlan(text, data) {
  let f;
  try {
    f = JSON.parse(text);
  } catch (_error) {
    throw new Error("달력 파일을 읽을 수 없어요");
  }
  if (f?.kind !== KIND) throw new Error("이 앱의 달력 파일이 아니에요");
  const plan = normalizePlan(f.plan);
  data.plan = mergePlan(plan, data.plan);
  let days = 0;
  for (const [day, d] of Object.entries(f.days || {})) {
    if (!isDay(day) || !d) continue;
    if (SHIFTS[d.shift]) setShift(data, day, d.shift);
    for (const [id, e] of Object.entries(d.ex || {})) if (ID_RE.test(id) && e) setException(data, day, id, { x: e.x === true, skip: e.skip === true, note: typeof e.note === "string" ? e.note : "" });
    if (Array.isArray(d.order)) patchDay(data, day, { order: d.order.filter((i) => ID_RE.test(i)) });
    days += 1;
  }
  return { items: plan.items.length, days };
}
