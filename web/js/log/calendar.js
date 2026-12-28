/**
 * 달력 tab: work shifts and family events, and the one-page month to send or print.
 * The rules are in plan.js. (Written for the Korean fork.)
 */
import {
  COLORS, SHIFTS, addDays, autoShift, dateOf, dowOf, holidayOf, isRest, isWeekend, itemsOn, keyOf, mondayOf, monthWeeks,
  planText, readPlan, removeItem, saveItem, setException, setOrder, setShift, setTurn, setWeekShift, shiftOn, skippedOn, spansOn, weekBars,
} from "./plan.js";
import { moveQuick, normalizeQuick, quickList, quickOn, removeQuick, saveQuick, toggleQuick } from "./plan.js";
import { newId } from "./store.js";
import { picture, undoStep } from "./undo.js";
import { askConfirm } from "../ask.js";

/** The right particle after a Korean word: josa("회식", "을를") = "회식을". */
const josa = (word, pair) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  const last = c >= 0 && c < 11172 ? c % 28 : -1; // -1: not Hangul
  if (last < 0) return `${word}${pair === "으로" ? "(으)로" : `${pair[0]}(${pair[1]})`}`;
  if (pair === "으로") return `${word}${last && last !== 8 ? "으로" : "로"}`;
  return `${word}${last ? pair[0] : pair[1]}`;
};
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
const MAX_ROWS = 8;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const timeText = (t) => {
  const h = Number(t.slice(0, 2));
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${t.slice(3)}`;
};
const clock = (t) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)}`;
/** What stands by an event in the month: "9:00~9:50 ②". */
const besideText = ({ it, n }) => [it.time ? `${clock(it.time)}${it.end ? `~${clock(it.end)}` : ""}` : "", n ? (CIRCLED[n - 1] ?? n) : ""].filter(Boolean).join(" ");
/** An event's own memo and that day's, one under the other. */
const memoText = ({ it, note }) => [it.memo, note].filter(Boolean).join("\n");
const memoField = (id, name, value, hint) => `<label class="pl-field"><span>${name}</span><textarea id="${id}" class="field pl-memo" maxlength="300" rows="2" placeholder="${hint}">${esc(value || "")}</textarea></label>`;
const dayText = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일 (${DOW[dowOf(day)]})`;
const monthText = (m) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`;
const red = (day) => dowOf(day) === 0 || holidayOf(day);

let app; // { view, sheet, sheetBody, openSheet, closeSheet, data(), changed(), toast, openRecords(day) }
const ZOOM_KEY = "ai-pose-trainer.calendarZoom";
const GRID_WIDTH = 1096; // the month at zoom 1 (7 × 154 + gaps, log.css)
const MAX_ZOOM = 1.6;
const FONT = 12.5; // event text at zoom 1
const SMALL = 8; // … and the smallest it is drawn; from there name and time take a line each
const readZoom = () => {
  try {
    return Math.min(MAX_ZOOM, Math.max(0, Number(localStorage.getItem(ZOOM_KEY) ?? 1)));
  } catch (_error) {
    return 1;
  }
};
// zoom 0 = the whole month on the screen, whatever its width (placeCalendar)
const ui = { month: keyOf(new Date()).slice(0, 7), day: null, form: null, zoom: readZoom(), at: null, stamp: null, undo: [], quickForm: null };
const keepZoom = () => {
  try {
    localStorage.setItem(ZOOM_KEY, ui.zoom.toFixed(3));
  } catch (_error) {
    /* only for this time */
  }
};

// ---- the month ---------------------------------------------------------------------
/** How many bar rows a day has to leave free: up to the lowest bar that crosses it. */
const barRows = (bars, i) => Math.max(0, ...bars.filter((b) => b.a <= i && i <= b.b).map((b) => b.row + 1));

export function renderCalendar(data) {
  const today = keyOf(new Date());
  const weeks = monthWeeks(ui.month).map((week) => {
    const { bars, ids } = weekBars(data, week);
    return week.map((day, i) => {
      const out = day.slice(0, 7) !== ui.month;
      const { key } = shiftOn(data, day);
      const all = itemsOn(data, day);
      const list = all.filter((e) => !ids[i].has(e.it.id));
      const s = SHIFTS[key];
      const unknown = !key && isWeekend(day) && data.plan.turns.length > 0;
      const label = [dayText(day), holidayOf(day), s?.name, ...spansOn(data, day).map((x) => x.name), ...all.map((e) => `${e.it.name}${e.x ? " 취소" : ""}${memoText(e) ? " 메모 있음" : ""}`)].filter(Boolean).join(", ");
      return `<button type="button" class="pl-day${out ? " out" : ""}${day === today ? " today" : ""}" data-pl-day="${day}" aria-label="${esc(label)}">
        <b class="${red(day) ? "red" : dowOf(day) === 6 ? "sat" : ""}">${Number(day.slice(8))}${s ? `<i class="pl-mark" style="--c:${s.color}">${s.mark}</i>` : unknown ? `<i class="pl-mark none">?</i>` : ""}</b>
        ${Array.from({ length: barRows(bars, i) }, (_, row) => {
          const bar = bars.find((x) => x.row === row && x.a === i); // drawn once, from its first day over the others
          return `<span class="pl-band">${bar ? `<span class="pl-bar${bar.start ? " start" : ""}${bar.end ? " end" : ""}${bar.memo ? " memo" : ""}" style="--c:${bar.color};--n:${bar.b - bar.a + 1}"><span>${esc(bar.name)}</span></span>` : ""}</span>`;
        }).join("")}
        ${holidayOf(day) ? `<small class="pl-hol">${holidayOf(day)}</small>` : ""}
        ${list.slice(0, list.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS).map((e) => `<span class="pl-item${e.x ? " x" : ""}${memoText(e) ? " memo" : ""}" style="--c:${e.it.color}"><span>${esc(e.it.name)}</span><em>${besideText(e)}</em></span>`).join("")}
        ${list.length > MAX_ROWS ? `<span class="pl-more">+${list.length - MAX_ROWS + 1}</span>` : ""}
      </button>`;
    }).join("");
  });
  return `
  ${data.plan.turns.length ? "" : `<section class="card pl-first"><h2>이번 주는 어느 조예요?</h2>
    <p class="muted small-text">평일을 1주씩 번갈아 자동으로 채워요. 심야·휴무는 날짜를 눌러 바꿔요.</p>
    <div class="pl-two"><button class="btn" type="button" data-pl="turn" data-day="${today}" data-shift="day">주간</button><button class="btn" type="button" data-pl="turn" data-day="${today}" data-shift="night">야간</button></div></section>`}
  <section class="pl">
    <div class="pl-head"><button class="btn small" type="button" data-pl-move="-1" aria-label="이전 달">◀</button>
      <button class="pl-title" type="button" data-pl-move="0" aria-label="이번 달로">${monthText(ui.month)}</button>
      <button class="btn small" type="button" data-pl-move="1" aria-label="다음 달">▶</button>
      <button class="btn small pl-size" type="button" data-pl="size">한눈에</button></div>
    <div class="pl-scroll"><div class="pl-grid">${DOW.map((d, i) => `<span class="pl-dow ${i === 0 ? "red" : i === 6 ? "sat" : ""}">${d}</span>`).join("")}${weeks.join("")}</div></div>
  </section>
  ${ui.stamp ? stampPanel(data) : `<div class="pl-three pl-foot"><button class="btn primary" type="button" data-pl="stamp">빠른 입력</button><button class="btn" type="button" data-pl="share">보내기·인쇄</button><button class="btn" type="button" data-pl="list">일정·설정</button></div>`}`;
}

/**
 * Two fingers on a box that scrolls: zoom around the point between them (and move with it).
 * apply(zoom) redraws the content at that size; one finger scrolls as always.
 */
function pinch(box, { get, apply, min, max, end = () => {} }) {
  let from = null;
  const read = (e) => {
    const [a, b] = e.touches;
    const r = box.getBoundingClientRect();
    return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top };
  };
  box.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 2) return;
    const p = read(e);
    from = { d: Math.max(20, p.d), z: get(), cx: (box.scrollLeft + p.x) / get(), cy: (box.scrollTop + p.y) / get() };
    e.preventDefault();
  }, { passive: false });
  box.addEventListener("touchmove", (e) => {
    if (!from || e.touches.length !== 2) return;
    e.preventDefault();
    const p = read(e);
    const z = Math.min(max, Math.max(min(), (from.z * p.d) / from.d));
    apply(z);
    box.scrollLeft = from.cx * z - p.x;
    box.scrollTop = from.cy * z - p.y;
  }, { passive: false });
  const stop = (e) => {
    if (!from || e.touches.length > 1) return;
    from = null;
    end();
  };
  box.addEventListener("touchend", stop);
  box.addEventListener("touchcancel", stop);
}

/**
 * After every drawing: the big month gets the room between the title and the buttons, and
 * stays where it was; a month opened anew shows today (or its first week) at the left.
 */
export function placeCalendar() {
  const box = app.view.querySelector(".pl-scroll");
  if (!box) return;
  const below = app.view.querySelector(".pl-foot").offsetHeight + 28 + document.getElementById("tabs").offsetHeight;
  box.style.height = `${Math.max(300, innerHeight - (box.getBoundingClientRect().top + scrollY) - below)}px`;
  const grid = box.querySelector(".pl-grid");
  const least = () => Math.min(1, box.clientWidth / GRID_WIDTH); // the whole week in the width
  const size = app.view.querySelector(".pl-size");
  const apply = (z) => {
    ui.zoom = z;
    grid.style.zoom = z;
    // the letters shrink with the cells down to SMALL; from there they keep to the cell's
    // width instead, with the time on its own line, and the weeks share the box's height
    const small = FONT * z < SMALL;
    grid.style.setProperty("--f", `${small ? SMALL / z : FONT}px`);
    grid.classList.toggle("small", small);
    grid.style.minHeight = `${Math.floor(box.clientHeight / z)}px`;
    size.textContent = z <= least() * 1.02 ? "크게" : "한눈에";
  };
  apply(Math.max(least(), ui.zoom));
  if (ui.at?.month === ui.month) {
    box.scrollLeft = ui.at.x;
    box.scrollTop = ui.at.y;
  } else {
    const cell = box.querySelector(".pl-day.today:not(.out)");
    if (cell) {
      const [c, b] = [cell.getBoundingClientRect(), box.getBoundingClientRect()];
      box.scrollLeft += c.left - b.left - (b.width - c.width) / 2;
      box.scrollTop += c.top - b.top - (b.height - c.height) / 2;
    }
  }
  const keep = () => (ui.at = { month: ui.month, x: box.scrollLeft, y: box.scrollTop });
  keep();
  box.addEventListener("scroll", keep, { passive: true });
  pinch(box, {
    get: () => ui.zoom,
    apply,
    min: least,
    max: MAX_ZOOM,
    end: () => {
      keep();
      keepZoom();
    },
  });
}

// ---- quick buttons -----------------------------------------------------------------
const chipTime = (q) => (q.ask ? "" : q.time ? ` ${clock(q.time)}` : "");
const same = (kind, id) => ui.stamp?.kind === kind && ui.stamp?.id === id;

/** 빠른 입력: pick a shift or an event here, then every day tapped gets it. */
function stampPanel(data) {
  const s = ui.stamp;
  const what = s.kind === "shift" ? SHIFTS[s.id].name : s.kind === "quick" ? `${s.q.name}${s.q.time ? ` ${clock(s.q.time)}` : ""}` : "";
  return `<div class="pl-foot pl-stamp">
    <div class="pl-stamp-top"><b>${what ? `${esc(what)} · 날짜를 누르세요` : "넣을 것을 고르세요"}</b>
      <button class="btn small" type="button" data-pl="undo" ${ui.undo.length ? "" : "disabled"}>되돌리기</button><button class="btn small primary" type="button" data-pl="stamp-end">완료</button></div>
    <div class="pl-chips">${Object.entries(SHIFTS).map(([k, x]) => `<button type="button" class="pl-pick${same("shift", k) ? " on" : ""}" style="--c:${x.color}" data-pl="pick-shift" data-shift="${k}" aria-pressed="${same("shift", k)}" aria-label="${x.name}"><i class="pl-mark" style="--c:${x.color}">${x.mark}</i></button>`).join("")}</div>
    <div class="pl-chips scroll">${quickList(data).map((q) => `<button type="button" class="pl-chip${same("quick", q.id) ? " on" : ""}" style="--c:${q.color}" data-pl="pick-quick" data-id="${q.id}" aria-pressed="${same("quick", q.id)}">${esc(q.name)}${chipTime(q)}</button>`).join("")}<button type="button" class="pl-chip new" data-pl="quick-new" data-back="close">+ 버튼</button></div>
  </div>`;
}

function stampDay(day) {
  const data = app.data();
  const s = ui.stamp;
  if (!s.kind) return app.toast("아래에서 넣을 것을 먼저 고르세요");
  const before = snapshot();
  if (s.kind === "shift") {
    const now = shiftOn(data, day);
    if (now.key === s.id && !now.own) return app.toast(`이미 ${SHIFTS[s.id].name}이에요`);
    setShift(data, day, now.key === s.id ? null : s.id);
  } else toggleQuick(data, day, s.q, newId);
  ui.undo = [...ui.undo.slice(-29), { before, after: snapshot(), of: data }];
  navigator.vibrate?.(15);
  app.changed();
}

/**
 * 시작 | 끝: each opens its list of hours and minutes right below. The values are in two hidden
 * inputs with the given ids ("" = none), read like any other field.
 */
function timePair(startId, endId, start = "", end = "") {
  const one = (which, id, name, v) => `<button type="button" class="pl-tbtn" data-tp="${which}" aria-expanded="false"><small>${name}</small><b>${v ? timeText(v) : "없음"}</b></button><input type="hidden" id="${id}" data-tv="${which}" value="${v}">`;
  return `<div class="pl-tpair">${one("start", startId, "시작 시간", start || "")}${one("end", endId, "끝나는 시간", end || "")}<div class="pl-drop" hidden></div></div>`;
}

/**
 * A date as our own text (the browser's field is wider than half the screen with large letters);
 * the real field lies over it unseen, so a tap opens the phone's date picker.
 */
const dateText = (day) => (day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8))} (${DOW[dowOf(day)]})` : "고르기");
const dateField = (id, name, day) => `<label class="pl-tbtn pl-date"><small>${name}</small><b>${dateText(day)}</b><input id="${id}" type="date" value="${day}" data-was="${day}" aria-label="${name}"></label>`;

function onDate(input) {
  const show = (x) => (x.previousElementSibling.textContent = dateText(x.value));
  const other = document.getElementById({ "pf-from": "pf-to", "pf-to": "pf-from" }[input.id]);
  if (other && input.value && other.value) {
    const days = Math.round((dateOf(other.value) - dateOf(input.dataset.was || input.value)) / 864e5);
    // the first day moved: the last one goes along; the last day before the first: they meet
    if (input.id === "pf-from" && input.dataset.was) other.value = addDays(input.value, Math.max(0, days));
    else if (input.id === "pf-to" && input.value < other.value) other.value = input.value;
    other.dataset.was = other.value;
    show(other);
  }
  input.dataset.was = input.value;
  show(input);
}

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const toTime = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function onTimePair(e) {
  const pair = e.target.closest(".pl-tpair");
  if (!pair) return;
  const drop = pair.querySelector(".pl-drop");
  const val = (which) => pair.querySelector(`[data-tv="${which}"]`);
  const show = () => {
    for (const which of ["start", "end"]) pair.querySelector(`[data-tp="${which}"] b`).textContent = val(which).value ? timeText(val(which).value) : "없음";
  };
  const open = (which) => {
    drop.hidden = !which;
    drop.dataset.for = which || "";
    for (const b of pair.querySelectorAll("[data-tp]")) b.setAttribute("aria-expanded", String(b.dataset.tp === which));
    if (!which) return;
    const v = val(which).value;
    const cell = (kind, n, text) => `<button type="button" data-th="${kind}" data-n="${n}">${text}</button>`;
    drop.innerHTML = `<button type="button" class="pl-tnone" data-th="none">시간 없음</button>
      <div class="pl-tcols"><div class="pl-tcol">${Array.from({ length: 24 }, (_, h) => cell("h", h, `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시`)).join("")}</div>
      <div class="pl-tcol">${Array.from({ length: 12 }, (_, k) => cell("m", k * 5, `${String(k * 5).padStart(2, "0")}분`)).join("")}</div></div>`;
    mark(v);
    // the list starts at what is chosen; else at the start time (for the end), else at 9
    const from = v || (which === "end" && val("start").value) || "09:00";
    const [hours, mins] = drop.querySelectorAll(".pl-tcol");
    hours.scrollTop = hours.children[Number(from.slice(0, 2))].offsetTop;
    mins.scrollTop = v ? mins.children[Math.floor(Number(v.slice(3)) / 5)].offsetTop : 0;
    drop.scrollIntoView({ block: "nearest" });
  };
  const mark = (v) => {
    for (const b of drop.querySelectorAll("[data-th]")) b.classList.toggle("on", v ? (b.dataset.th === "h" ? Number(v.slice(0, 2)) : Number(v.slice(3))) === Number(b.dataset.n) : b.dataset.th === "none");
  };
  const tab = e.target.closest("[data-tp]");
  if (tab) return open(drop.dataset.for === tab.dataset.tp ? null : tab.dataset.tp);
  const pick = e.target.closest("[data-th]");
  if (!pick) return;
  const which = drop.dataset.for;
  const old = val(which).value;
  const { th, n } = pick.dataset;
  const next = th === "none" ? "" : th === "h" ? `${String(n).padStart(2, "0")}:${old ? old.slice(3) : "00"}` : `${old ? old.slice(0, 2) : (which === "end" && val("start").value.slice(0, 2)) || "09"}:${String(n).padStart(2, "0")}`;
  val(which).value = next;
  if (which === "start") {
    // the end moves along, so the event stays as long as it was; no end without a start
    const end = val("end");
    if (!next) end.value = "";
    else if (old && end.value) end.value = toTime((toMin(end.value) - toMin(old) + toMin(next) + 1440) % 1440);
  }
  show();
  mark(next);
  if (th !== "h") open(null); // the minute is the last thing picked
}

/** Ask only for a time; then({ time, end }). */
function timeSheet(q, then) {
  ui.then = then;
  app.openSheet(`${head(`${esc(q.name)}, 몇 시예요?`)}
    ${timePair("pq-time", "pq-until")}
    <button class="btn primary" type="button" data-pl="time">넣기</button>
    <button class="btn ghost" type="button" data-pl="time" data-none="1">시간 없이 넣기</button>`);
  app.sheetBody.querySelector('[data-tp="start"]').click();
}

const snapshot = () => picture(app.data());
/** Take back one step, unless a backup or another page has replaced the whole data since. */
const restore = (step) => step.of === app.data() && undoStep(step.of, step);

/** What a swipe just deleted from this list: { at, html } to show in its place, once. */
function takeGone(list) {
  const g = ui.gone?.list === list ? ui.gone : null;
  ui.gone = null;
  ui.back = g;
  return g && { at: g.at, html: `<div class="pl-gone"><span class="grow">${esc(g.text)}</span><button class="btn small" type="button" data-pl="gone-back">되돌리기</button></div>` };
}
const grip = (id, name, i) => `<button type="button" class="pl-grab" data-grab="${id}" aria-label="${esc(name)} 순서 바꾸기, ${i + 1}번째. 위아래 화살표 키로도 옮겨요"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>`;
/** Rows with the undo line among them. */
const withGone = (rows, gone) => (gone ? [...rows.slice(0, gone.at), gone.html, ...rows.slice(gone.at)] : rows).join("");

function quickSheet() {
  const list = quickList(app.data());
  const gone = takeGone("quick");
  app.openSheet(`${head("빠른 버튼", "≡ 를 끌면 순서 바꾸기 · 왼쪽으로 밀면 삭제", "list")}
    ${withGone(list.map((q, i) => `<div class="pl-qrow mv" data-list="quick" data-id="${q.id}"><span class="pl-del" aria-hidden="true">삭제</span><button type="button" class="pl-row grow" style="--c:${q.color}" data-pl="quick-edit" data-id="${q.id}"><span class="grow"><b>${esc(q.name)}</b><small>${q.ask ? "누를 때 시간 물어보기" : q.time ? `${timeText(q.time)}${q.end ? ` ~ ${clock(q.end)}` : ""}` : "시간 없음"}</small></span></button>
      ${grip(q.id, q.name, i)}</div>`), gone) || `<p class="muted">버튼이 없어요. 아래에서 만들어 보세요.</p>`}
    <button class="btn primary" type="button" data-pl="quick-new">+ 버튼 만들기</button>`);
}

/** Delete what a row stands for; returns what to say about it. */
function deleteRow(list, id) {
  const data = app.data();
  if (list === "quick") {
    const { name } = quickList(data).find((q) => q.id === id);
    removeQuick(data, id);
    if (same("quick", id)) ui.stamp = { kind: null };
    return `'${name}' 버튼을 지웠어요`;
  }
  const it = data.plan.items.find((i) => i.id === id);
  if (it.kind === "week") {
    setException(data, ui.day, id, { skip: true });
    return `${josa(it.name, "을를")} 이날만 지웠어요`;
  }
  removeItem(data, id);
  return `${josa(it.name, "을를")} ${it.kind === "span" ? "모든 날에서 " : ""}지웠어요`;
}

const SWIPE = 110; // px to the left that delete when let go
/** Slide a button's row to the left to delete it; up and down still scrolls. */
function swipeRow(e) {
  const face = e.target.closest(".pl-qrow .pl-row");
  if (!face || e.button > 0) return;
  const row = face.parentElement;
  const [x0, y0] = [e.clientX, e.clientY];
  let dx = 0;
  let on = false;
  const move = (ev) => {
    dx = Math.min(0, ev.clientX - x0);
    if (!on) {
      if (dx > -10 || Math.abs(ev.clientY - y0) > -dx) return;
      on = true;
      face.setPointerCapture(e.pointerId);
      row.classList.add("swipe");
    }
    face.style.transform = `translateX(${dx}px)`;
    row.classList.toggle("ready", dx <= -SWIPE);
  };
  const stop = (ev) => {
    for (const t of ["pointermove", "pointerup", "pointercancel"]) face.removeEventListener(t, t === "pointermove" ? move : stop);
    if (!on) return;
    // the click that follows a slide is not a tap on the button
    face.addEventListener("click", (c) => (c.stopPropagation(), c.preventDefault()), { once: true, capture: true });
    if (ev.type === "pointerup" && dx <= -SWIPE) {
      navigator.vibrate?.(15);
      const { list, id } = row.dataset;
      const before = snapshot();
      const at = [...app.sheetBody.querySelectorAll(".pl-qrow")].indexOf(row);
      const text = deleteRow(list, id);
      ui.gone = { list, at, text, before, after: snapshot(), of: app.data() };
      app.changed();
      setTimeout(list === "quick" ? quickSheet : daySheet); // after the click above
      return;
    }
    face.style.transform = "";
    row.classList.remove("ready");
    setTimeout(() => row.classList.remove("swipe"), 180);
  };
  face.addEventListener("pointermove", move);
  face.addEventListener("pointerup", stop);
  face.addEventListener("pointercancel", stop);
}

/** Drag a button's ≡ up or down. The others step aside; the order is kept when let go. */
function moveRow(row, to, still = false) {
  const { list, id } = row.dataset;
  if (!still) {
    if (list === "quick") moveQuick(app.data(), id, to);
    else {
      const ids = itemsOn(app.data(), ui.day).map((e) => e.it.id).filter((x) => x !== id);
      ids.splice(to, 0, id);
      setOrder(app.data(), ui.day, ids);
    }
    app.changed();
  }
  if (list === "quick") quickSheet();
  else daySheet();
}

function grabRow(e) {
  const grip = e.target.closest("[data-grab]");
  if (!grip || e.button > 0) return;
  e.preventDefault();
  const row = grip.parentElement;
  const box = app.sheetBody;
  const rows = () => [...box.querySelectorAll(".pl-qrow.mv")];
  const scroller = [box, box.parentElement].find((x) => x.scrollHeight > x.clientHeight + 1);
  const first = rows().indexOf(row);
  let y = e.clientY;
  let grabbedAt = y - row.getBoundingClientRect().top;
  let frame = 0;
  grip.setPointerCapture(e.pointerId);
  row.classList.add("drag");
  navigator.vibrate?.(15);
  const place = () => {
    row.style.transform = "";
    // the neighbours move in the page, never the dragged row: moving it would let go of the finger
    for (;;) {
      const r = row.getBoundingClientRect();
      const mid = y - grabbedAt + r.height / 2;
      const [up, down] = [row.previousElementSibling, row.nextElementSibling];
      const half = (x) => x.getBoundingClientRect().top + x.offsetHeight / 2;
      if (up?.matches(".pl-qrow.mv") && mid < half(up)) row.after(up);
      else if (down?.matches(".pl-qrow.mv") && mid > half(down)) row.before(down);
      else break;
    }
    row.style.transform = `translateY(${y - grabbedAt - row.getBoundingClientRect().top}px)`;
  };
  const edge = () => {
    // near the top or bottom of a long list: roll it on
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      const by = y < r.top + 70 ? -7 : y > Math.min(r.bottom, innerHeight) - 70 ? 7 : 0;
      if (by) {
        scroller.scrollTop += by;
        place();
      }
    }
    frame = requestAnimationFrame(edge);
  };
  const move = (ev) => {
    y = ev.clientY;
    place();
  };
  const stop = (ev) => {
    cancelAnimationFrame(frame);
    grip.removeEventListener("pointermove", move);
    grip.removeEventListener("pointerup", stop);
    grip.removeEventListener("pointercancel", stop);
    const to = ev.type === "pointerup" ? rows().indexOf(row) : first;
    const at = scroller?.scrollTop;
    moveRow(row, to, to === first);
    if (scroller) scroller.scrollTop = at;
  };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", stop);
  grip.addEventListener("pointercancel", stop);
  frame = requestAnimationFrame(edge);
}

function quickForm(q, back = "quick-list") {
  ui.quickForm = { ...q, back };
  const old = quickList(app.data()).some((x) => x.id === q.id);
  app.openSheet(`${head(old ? "버튼 고치기" : "버튼 만들기", old ? "이미 넣은 일정은 바뀌지 않아요" : "", back)}
    <label class="pl-field"><span>이름</span><input id="pq-name" class="field" maxlength="40" value="${esc(q.name || "")}" placeholder="예: 치과"></label>
    <label class="pl-check"><input id="pq-ask" type="checkbox" ${q.ask ? "checked" : ""}><span>누를 때마다 시간 물어보기</span></label>
    <div id="pq-times" ${q.ask ? "hidden" : ""}>${timePair("pq-start", "pq-end", q.time, q.end)}</div>
    <div class="pl-colors" role="group" aria-label="색">${COLORS.map((c, i) => `<button type="button" class="${q.color === c ? "on" : ""}" style="--c:${c}" data-pl="quick-color" data-color="${c}" aria-label="색 ${i + 1}" aria-pressed="${q.color === c}"></button>`).join("")}</div>
    <button class="btn primary" type="button" data-pl="quick-save">저장</button>
    ${old ? `<button class="btn danger" type="button" data-pl="quick-remove">버튼 지우기</button>` : ""}`);
}
const readQuick = () => {
  const v = (id) => document.getElementById(id);
  return { ...ui.quickForm, name: v("pq-name").value, ask: v("pq-ask").checked, time: v("pq-start").value, end: v("pq-end").value };
};
const afterQuick = (back) => (back === "close" ? app.closeSheet() : back === "day" ? daySheet() : quickSheet());

// ---- sheets ------------------------------------------------------------------------
const head = (title, small = "", back = "") => `
  <div class="set-head">${back ? `<button class="set-back" type="button" data-pl="${back}" aria-label="뒤로">‹</button>` : ""}<h2>${title}${small ? `<small class="pl-sub">${small}</small>` : ""}</h2>
    <button class="sheet-close-x" type="button" data-pl="close" aria-label="닫기">✕</button></div>`;

const whenText = (it) => {
  const time = it.time ? `${timeText(it.time)}${it.end ? ` ~ ${clock(it.end)}` : ""}` : "";
  const when = it.kind === "week" ? `매주 ${DOW[it.dow]}${it.to ? ` (${Number(it.to.slice(5, 7))}/${Number(it.to.slice(8))}까지)` : ""}` : it.kind === "span" ? `${dayText(it.from)} ~ ${dayText(it.to)}` : it.makeup ? "보강" : "";
  return [time, when].filter(Boolean).join(" · ");
};

function daySheet(day = ui.day) {
  ui.day = day;
  const data = app.data();
  const { key, own } = shiftOn(data, day);
  const auto = autoShift(data, day);
  const list = itemsOn(data, day);
  const weekSame = [0, 1, 2, 3, 4].every((i) => {
    const k = shiftOn(data, addDays(mondayOf(day), i)).key;
    return k === key || isRest(k);
  });
  app.openSheet(`
    ${head(dayText(day), [holidayOf(day), own ? "직접 바꿈" : auto ? "자동" : ""].filter(Boolean).join(" · "))}
    <div class="pl-seg pl-shifts" role="group" aria-label="근무">${Object.entries(SHIFTS).map(([k, s]) => `<button type="button" class="${k === key ? "on" : ""}" style="--c:${s.color}" data-pl="shift" data-shift="${k}" aria-pressed="${k === key}"><i class="pl-mark" style="--c:${s.color}">${s.mark}</i>${s.name}</button>`).join("")}</div>
    ${!isWeekend(day) && key && !weekSame ? `<button class="btn" type="button" data-pl="week">이번 주 월~금 모두 ${josa(SHIFTS[key].name, "으로")}</button>` : ""}
    ${own ? `<button class="btn ghost" type="button" data-pl="shift" data-shift="">${auto ? `자동(${SHIFTS[auto].name})으로 되돌리기` : "미정으로 되돌리기"}</button>` : ""}
    ${withGone([...spansOn(data, day).map((it) => ({ it })), ...list].map(({ it, x, note, n }) => { const fixed = it.kind === "span"; return `<div class="pl-qrow${fixed ? "" : " mv"}" data-list="day" data-id="${it.id}"><span class="pl-del" aria-hidden="true">${it.kind === "week" ? "이날만 삭제" : fixed ? "모든 날 삭제" : "삭제"}</span>
      <button type="button" class="pl-row grow${x ? " x" : ""}" style="--c:${it.color}" data-pl="item" data-id="${it.id}"><span class="grow"><b>${esc(it.name)}${n ? ` ${CIRCLED[n - 1] ?? n}` : ""}</b><small>${esc([x ? "취소" : "", whenText(it)].filter(Boolean).join(" · "))}</small>${memoText({ it, note }) ? `<small class="pl-says">${esc(memoText({ it, note }))}</small>` : ""}</span></button>
      ${fixed ? `<span class="pl-nograb"></span>` : grip(it.id, it.name, list.findIndex((e) => e.it.id === it.id))}</div>`; }), takeGone("day"))}
    ${skippedOn(data, day).length && !ui.back ? `<button class="btn ghost" type="button" data-pl="unskip">이날 지운 매주 일정 ${skippedOn(data, day).length}개 되살리기</button>` : ""}
    <div class="pl-chips wrap" role="group" aria-label="빠른 버튼">${quickList(data).map((q) => { const on = Boolean(quickOn(data, day, q.id)); return `<button type="button" class="pl-chip${on ? " on" : ""}" style="--c:${q.color}" data-pl="quick" data-id="${q.id}" aria-pressed="${on}">${on ? "✓ " : "+ "}${esc(q.name)}${chipTime(q)}</button>`; }).join("")}</div>
    <button class="btn" type="button" data-pl="add">+ 직접 입력</button>
    ${day <= keyOf(new Date()) ? `<button class="btn ghost" type="button" data-pl="records">이날의 운동·눈바디 보기</button>` : ""}
    ${isWeekend(day) ? "" : `<details class="pl-order"><summary>근무 순서가 밀렸나요?</summary>
      <p class="legend">이 주부터 1주씩 번갈아 도는 순서를 다시 시작해요. 직접 바꾼 날은 그대로 둬요.</p>
      <div class="pl-two"><button class="btn" type="button" data-pl="turn" data-day="${day}" data-shift="day">이 주를 주간으로</button><button class="btn" type="button" data-pl="turn" data-day="${day}" data-shift="night">이 주를 야간으로</button></div></details>`}`);
}

function itemSheet(id) {
  const data = app.data();
  const it = data.plan.items.find((i) => i.id === id);
  if (!it) return daySheet();
  const e = itemsOn(data, ui.day).find((x) => x.it.id === id);
  app.openSheet(`
    ${head(esc(it.name), esc(`${dayText(ui.day)} · ${whenText(it)}`), "day")}
    ${it.memo ? `<p class="pl-says">${esc(it.memo)}</p>` : ""}
    ${it.kind === "span" ? "" : `<button class="btn ${e.x ? "" : "danger"}" type="button" data-pl="cancel" data-id="${id}">${e.x ? "취소한 것 되살리기" : "이날만 취소"}</button>
    <button class="btn" type="button" data-pl="makeup" data-id="${id}">보강 날짜 넣기</button>
    ${it.kind === "once" && !e.note ? "" : `<label class="pl-field"><span>이날 메모</span><input id="pl-note" class="field" maxlength="100" value="${esc(e.note)}" placeholder="예: 준비물, 변경된 시간"></label>
    <button class="btn" type="button" data-pl="note" data-id="${id}">메모 저장</button>`}`}
    <div class="pl-two"><button class="btn" type="button" data-pl="edit" data-id="${id}">일정 고치기</button><button class="btn danger" type="button" data-pl="wipe" data-id="${id}">일정 지우기</button></div>
    ${it.kind === "span" || quickList(data).some((q) => q.name === it.name) ? "" : `<button class="btn ghost" type="button" data-pl="quick-from" data-id="${id}">빠른 버튼으로 저장</button>`}`);
}

function formSheet(item, back) {
  ui.form = { ...item, back };
  const f = ui.form;
  const kinds = [["week", "매주"], ["once", "하루"], ["span", "여러 날"]];
  const field = (label, html) => `<label class="pl-field"><span>${label}</span>${html}</label>`;
  const old = app.data().plan.items.some((i) => i.id === f.id);
  app.openSheet(`
    ${head(old ? "일정 고치기" : f.makeup ? "보강 넣기" : "일정 추가", old && f.kind === "week" ? "고치면 시작 날짜부터 모두 바뀌어요" : "", back)}
    ${f.makeup ? "" : `<div class="pl-seg">${kinds.map(([k, n]) => `<button type="button" class="${f.kind === k ? "on" : ""}" data-pl="kind" data-kind="${k}" aria-pressed="${f.kind === k}">${n}</button>`).join("")}</div>`}
    ${field("이름", `<input id="pf-name" class="field" maxlength="40" value="${esc(f.name || "")}" placeholder="예: 피아노">`)}
    ${f.kind === "week" ? `<div class="pl-seg pl-days">${DOW.map((d, i) => `<button type="button" class="${f.dow === i ? "on" : ""}" data-pl="dow" data-dow="${i}" aria-pressed="${f.dow === i}">${d}</button>`).join("")}</div>` : ""}
    ${f.kind === "week" ? dateField("pf-from", "시작 날짜 (이날부터 매주)", f.from || "") : ""}
    ${f.kind === "once" ? dateField("pf-day", "날짜", f.day) : ""}
    ${f.kind === "span" ? `<div class="pl-two">${dateField("pf-from", "첫날", f.from)}${dateField("pf-to", "마지막 날", f.to)}</div>`
      : timePair("pf-time", "pf-end", f.time, f.end)}
    ${memoField("pf-memo", f.kind === "week" ? "메모 (매주 같이 보여요)" : "메모", f.memo, "예: 준비물, 장소, 연락처")}
    <div class="pl-colors" role="group" aria-label="색">${COLORS.map((c, i) => `<button type="button" class="${f.color === c ? "on" : ""}" style="--c:${c}" data-pl="color" data-color="${c}" aria-label="색 ${i + 1}" aria-pressed="${f.color === c}"></button>`).join("")}</div>
    ${f.kind === "week" ? `<label class="pl-check"><input id="pf-count" type="checkbox" ${f.count ? "checked" : ""}><span>한 달 회차 세기 ①②③ <small class="muted">취소한 날은 빼요</small></span></label>` : ""}
    <button class="btn primary" type="button" data-pl="save">저장</button>
    ${old ? `<button class="btn danger" type="button" data-pl="wipe" data-id="${f.id}" data-back="${back}">일정 지우기</button>` : ""}`);
}

/** What is typed so far, so switching 매주/하루 or a colour loses nothing. */
/** A weekly event: which of its days to delete. */
function wipeSheet(it, back) {
  const on = itemsOn(app.data(), ui.day).some((e) => e.it.id === it.id);
  const row = (action, name, small) => `<button class="btn danger pl-wipe" type="button" data-pl="${action}" data-id="${it.id}" data-back="${back}"><b>${name}</b><small>${small}</small></button>`;
  app.openSheet(`
    ${head(`${esc(it.name)} 지우기`, `${whenText(it)}`, back)}
    ${on ? row("wipe-day", "이날만 지우기", `${dayText(ui.day)} 하루만 빠져요`) : ""}
    ${row("stop", "이날부터 뒤로 모두 지우기", `${dayText(ui.day)}부터 빠지고, 지난 날은 남아요`)}
    ${row("remove", "전부 지우기", "지난 날까지 모두 사라져요")}`);
}
function readForm() {
  const v = (id) => document.getElementById(id)?.value;
  const f = ui.form;
  for (const [k, id] of [["name", "pf-name"], ["day", "pf-day"], ["from", "pf-from"], ["to", "pf-to"], ["time", "pf-time"], ["end", "pf-end"], ["memo", "pf-memo"]]) if (v(id) !== undefined) f[k] = v(id);
  const c = document.getElementById("pf-count");
  if (c) f.count = c.checked;
  return f;
}

const newItem = (day) => {
  const used = new Set(app.data().plan.items.map((i) => i.color));
  return { id: newId(), kind: "week", name: "", dow: dowOf(day), day, from: day, color: COLORS.find((c) => !used.has(c)) || COLORS[0] };
};

function listSheet() {
  const items = [...app.data().plan.items].sort((a, b) => (a.kind === "week" ? a.dow : 9) - (b.kind === "week" ? b.dow : 9) || ((a.time || a.day || a.from) < (b.time || b.day || b.from) ? -1 : 1));
  const today = keyOf(new Date());
  const live = items.filter((i) => (i.kind === "once" ? i.day : i.to || "9") >= today);
  app.openSheet(`
    ${head("일정·설정")}
    ${live.length ? live.map((it) => `<button type="button" class="pl-row" style="--c:${it.color}" data-pl="edit" data-id="${it.id}" data-back="list"><span class="grow"><b>${esc(it.name)}</b><small>${esc([whenText(it), it.kind === "once" ? dayText(it.day) : ""].filter(Boolean).join(" · "))}</small></span><span aria-hidden="true">›</span></button>`).join("") : `<p class="muted">아직 넣은 일정이 없어요. 달력에서 날짜를 눌러 넣을 수 있어요.</p>`}
    <button class="btn" type="button" data-pl="add" data-back="list">+ 일정 추가</button>
    <button class="btn" type="button" data-pl="quick-list">빠른 버튼 만들기·고치기</button>
    <label class="btn pl-file">달력 파일 불러오기<input type="file" id="pl-import"></label>
    <button class="btn ghost" type="button" data-pl="export">달력 파일로 저장</button>
    <p class="legend">앱 전체 백업(설정 → 백업과 복원)에도 달력이 같이 들어가요.</p>`);
}

function done(message, next = daySheet) {
  app.changed();
  next();
  if (message) app.toast(message);
}

const ACTIONS = {
  stamp: () => {
    Object.assign(ui, { stamp: { kind: null }, undo: [] });
    app.changed(false);
  },
  "stamp-end": () => {
    Object.assign(ui, { stamp: null, undo: [] });
    app.changed(false);
  },
  "pick-shift": (b) => {
    ui.stamp = { kind: "shift", id: b.dataset.shift };
    app.changed(false);
  },
  "pick-quick": (b) => {
    const q = quickList(app.data()).find((x) => x.id === b.dataset.id);
    const pick = (at) => {
      ui.stamp = { kind: "quick", id: q.id, q: q.ask ? { ...q, ask: false, ...at } : q };
      app.closeSheet();
      app.changed(false);
    };
    if (q.ask) timeSheet(q, pick);
    else pick();
  },
  undo: () => {
    const last = ui.undo.pop();
    if (last) restore(last);
    app.changed();
  },
  time: (b) => {
    const v = (id) => document.getElementById(id).value || undefined;
    if (b.dataset.none) return ui.then({});
    if (!v("pq-time")) return app.toast("시작 시간을 골라 주세요");
    ui.then({ time: v("pq-time"), end: v("pq-until") });
  },
  quick: (b) => {
    const q = quickList(app.data()).find((x) => x.id === b.dataset.id);
    const put = (at) => {
      const on = toggleQuick(app.data(), ui.day, q.ask ? { ...q, ...at } : q, newId);
      done(`${josa(q.name, "을를")} ${on ? "넣었어요" : "뺐어요"}`);
    };
    if (q.ask && !quickOn(app.data(), ui.day, q.id)) timeSheet(q, put);
    else put();
  },
  "quick-list": () => quickSheet(),
  "quick-new": (b) => {
    const used = new Set(quickList(app.data()).map((q) => q.color));
    quickForm({ id: newId(), name: "", color: COLORS.find((c) => !used.has(c)) || COLORS[0] }, b.dataset.back);
  },
  "quick-edit": (b) => quickForm(quickList(app.data()).find((q) => q.id === b.dataset.id)),
  "quick-from": (b) => {
    const { name, color, time, end } = app.data().plan.items.find((i) => i.id === b.dataset.id);
    quickForm({ id: newId(), name, color, time, end }, "day");
  },
  "quick-color": (b) => quickForm({ ...readQuick(), color: b.dataset.color }, ui.quickForm.back),
  "quick-save": () => {
    const q = readQuick();
    if (!normalizeQuick(q)) return app.toast("이름을 넣어 주세요");
    saveQuick(app.data(), q);
    done("버튼을 저장했어요", () => afterQuick(q.back));
  },
  "gone-back": () => {
    const step = ui.back;
    restore(step);
    done("", step.list === "quick" ? quickSheet : daySheet);
  },
  unskip: () => {
    for (const it of skippedOn(app.data(), ui.day)) setException(app.data(), ui.day, it.id, { skip: false });
    done("되살렸어요");
  },
  "quick-remove": async () => {
    const { id, name } = ui.quickForm;
    if (!(await askConfirm(`'${name}' 버튼을 지울까요? 이미 넣은 일정은 그대로 있어요.`))) return;
    removeQuick(app.data(), id);
    if (same("quick", id)) ui.stamp = { kind: null };
    done("버튼을 지웠어요", quickSheet);
  },
  size: () => {
    ui.zoom = document.querySelector(".pl-size").textContent === "크게" ? 1 : 0;
    ui.at = null;
    keepZoom();
    app.changed(false);
  },
  close: () => app.closeSheet(),
  day: () => daySheet(),
  list: () => {
    ui.day ??= keyOf(new Date());
    listSheet();
  },
  shift: (b) => {
    setShift(app.data(), ui.day, b.dataset.shift || null);
    done();
  },
  week: () => {
    const key = shiftOn(app.data(), ui.day).key;
    setWeekShift(app.data(), ui.day, key);
    done(`이번 주 평일을 ${josa(SHIFTS[key].name, "으로")} 바꿨어요`);
  },
  turn: (b) => {
    setTurn(app.data(), b.dataset.day, b.dataset.shift);
    done(`${dayText(mondayOf(b.dataset.day))} 주부터 ${SHIFTS[b.dataset.shift].name}으로 시작해요`, () => app.closeSheet());
  },
  item: (b) => itemSheet(b.dataset.id),
  add: (b) => formSheet(newItem(ui.day), b.dataset.back || "day"),
  edit: (b) => formSheet(app.data().plan.items.find((i) => i.id === b.dataset.id), b.dataset.back || "day"),
  cancel: (b) => {
    const e = itemsOn(app.data(), ui.day).find((x) => x.it.id === b.dataset.id);
    setException(app.data(), ui.day, b.dataset.id, { x: !e.x });
    done(e.x ? "되살렸어요" : "이날만 취소했어요");
  },
  note: (b) => {
    setException(app.data(), ui.day, b.dataset.id, { note: document.getElementById("pl-note").value });
    done("메모를 저장했어요");
  },
  makeup: (b) => {
    const { name, color, time, end } = app.data().plan.items.find((i) => i.id === b.dataset.id);
    formSheet({ id: newId(), kind: "once", makeup: true, name: name.endsWith("보강") ? name : `${name} 보강`, color, time, end, day: ui.day }, "day");
  },
  kind: (b) => {
    const f = readForm();
    if (f.kind === "once" && b.dataset.kind === "week" && f.day) Object.assign(f, { from: f.day, dow: dowOf(f.day) });
    f.kind = b.dataset.kind;
    f.dow ??= dowOf(ui.day);
    f.day ||= ui.day;
    f.from ||= ui.day;
    f.to ||= ui.day;
    if (f.kind === "span" && f.to < f.from) f.to = f.from;
    formSheet(f, f.back);
  },
  dow: (b) => formSheet({ ...readForm(), dow: Number(b.dataset.dow) }, ui.form.back),
  color: (b) => formSheet({ ...readForm(), color: b.dataset.color }, ui.form.back),
  save: () => {
    const f = { ...readForm() };
    if (!f.name.trim()) return app.toast("일정 이름을 넣어 주세요");
    // a new weekly event starts on the day it was made for, and has no last day (the form had the span's)
    if (f.kind === "week" && !app.data().plan.items.some((i) => i.id === f.id && i.kind === "week")) delete f.to;
    if (!saveItem(app.data(), f)) return app.toast(f.kind === "span" ? "첫날과 마지막 날을 확인해 주세요" : "날짜를 확인해 주세요");
    done("일정을 저장했어요", f.back === "list" ? listSheet : daySheet);
  },
  wipe: (b) => {
    const it = app.data().plan.items.find((i) => i.id === b.dataset.id);
    if (b.dataset.back === "list") ui.day = keyOf(new Date()); // the list is not about a day
    if (it.kind === "week") return wipeSheet(it, b.dataset.back || "day");
    return ACTIONS.remove(b);
  },
  "wipe-day": (b) => {
    setException(app.data(), ui.day, b.dataset.id, { skip: true });
    done("이날만 지웠어요");
  },
  stop: (b) => {
    removeItem(app.data(), b.dataset.id, ui.day);
    done(`${dayText(ui.day)}부터 지웠어요. 지난 일정은 그대로예요`, b.dataset.back === "list" ? listSheet : daySheet);
  },
  remove: async (b) => {
    const { id, back } = b.dataset;
    const it = app.data().plan.items.find((i) => i.id === id);
    if (!(await askConfirm(`'${it.name}' 일정을 지울까요?${it.kind === "week" ? " 지난 날짜에서도 모두 사라져요." : ""}`))) return;
    removeItem(app.data(), id);
    done("일정을 지웠어요", back === "list" ? listSheet : daySheet);
  },
  records: () => {
    app.closeSheet();
    app.openRecords(ui.day);
  },
  export: () => download(new Blob([planText(app.data())], { type: "application/json" }), `AI-PT-달력-${keyOf(new Date())}.json`),
  share: () => shareSheet(),
  send: async () => download(await monthPicture(app.data(), ui.month), `${ui.month}-달력.png`),
  pdf: async () => download(await monthPdf(app.data(), ui.month), `${ui.month}-달력-인쇄용.pdf`),
};

/** In the app native.js turns this into the "저장하거나 보낼 곳" sheet; in Chrome it is a download. */
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

async function shareSheet() {
  const url = URL.createObjectURL(await monthPicture(app.data(), ui.month));
  app.openSheet(`${head(monthText(ui.month), "가족에게 보내거나 인쇄할 한 장")}
    <div class="pl-paper"><img src="${url}" alt="${monthText(ui.month)} 달력"></div>
    <p class="legend">한 손가락으로 밀고, 두 손가락으로 확대·축소해요. 보낼 때는 한 장 전체가 가요.</p>
    <button class="btn primary" type="button" data-pl="send">그림으로 보내기</button>
    <button class="btn" type="button" data-pl="pdf">인쇄용 PDF (A4 가로)</button>`);
  const box = app.sheetBody.querySelector(".pl-paper");
  const pic = box.querySelector("img");
  await pic.decode().catch(() => {});
  const ratio = pic.naturalWidth / pic.naturalHeight;
  let zoom = 1.35; // picture height ÷ box height
  const apply = (z) => {
    zoom = z;
    pic.style.height = `${box.clientHeight * z}px`;
  };
  apply(zoom);
  pinch(box, { get: () => zoom, apply, min: () => box.clientWidth / (box.clientHeight * ratio), max: 4 });
}

export function initCalendar(options) {
  app = options;
  const run = (event) => {
    const b = event.target.closest("[data-pl]");
    if (b) ACTIONS[b.dataset.pl]?.(b);
  };
  app.view.addEventListener("click", (event) => {
    run(event);
    const day = event.target.closest("[data-pl-day]");
    if (day) return ui.stamp ? stampDay(day.dataset.plDay) : daySheet(day.dataset.plDay);
    const move = event.target.closest("[data-pl-move]");
    if (!move) return;
    const n = Number(move.dataset.plMove);
    const d = dateOf(`${ui.month}-01`);
    d.setMonth(d.getMonth() + n);
    ui.month = keyOf(n ? d : new Date()).slice(0, 7);
    ui.at = null;
    app.changed(false);
  });
  app.sheetBody.addEventListener("click", run);
  app.sheetBody.addEventListener("click", onTimePair);
  app.sheetBody.addEventListener("click", (event) => {
    if (!event.target.matches(".pl-date input")) return;
    try {
      event.target.showPicker(); // on a computer only the small icon would open it
    } catch (_error) {
      /* already open, or an older browser */
    }
  });
  app.sheetBody.addEventListener("pointerdown", grabRow);
  app.sheetBody.addEventListener("pointerdown", swipeRow);
  app.sheetBody.addEventListener("keydown", (event) => {
    const id = event.target.closest("[data-grab]")?.dataset.grab;
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!id || !by) return;
    event.preventDefault();
    const row = event.target.closest(".pl-qrow");
    const all = [...app.sheetBody.querySelectorAll(".pl-qrow.mv")];
    const to = all.indexOf(row) + by;
    moveRow(row, to, !all[to]);
    app.sheetBody.querySelector(`[data-grab="${id}"]`).focus();
  });
  app.sheetBody.addEventListener("change", async (event) => {
    if (event.target.closest(".pl-date")) return onDate(event.target);
    if (event.target.id === "pq-ask") document.getElementById("pq-times").hidden = event.target.checked;
    if (event.target.id !== "pl-import" || !event.target.files[0]) return;
    try {
      const r = readPlan(await event.target.files[0].text(), app.data());
      done(`일정 ${r.items}개, 바뀐 날 ${r.days}일을 넣었어요`, () => app.closeSheet());
    } catch (error) {
      app.toast(error.message, 4000);
    }
  });
}

// ---- one page ----------------------------------------------------------------------
const mix = (hex, k) => `rgb(${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * k)).join(",")})`;

/** The month on a white A4 page, sideways, at 250 dpi. */
function drawMonth(data, month) {
  const W = 2340; // drawn on this size, kept 1.25 times as fine
  const H = 1654;
  const M = 60;
  const c = document.createElement("canvas");
  c.width = W * 1.25;
  c.height = Math.round(H * 1.25);
  const g = c.getContext("2d");
  g.scale(1.25, 1.25);
  const font = (px, w = 600) => (g.font = `${w} ${px}px "Noto Sans KR", "Noto Sans CJK KR", system-ui, sans-serif`);
  const text = (s, x, y, { max = 1e4, color = "#16181d", align = "left" } = {}) => {
    let t = String(s);
    while (t.length > 1 && g.measureText(t).width > max) t = `${t.replace(/…$/, "").slice(0, -1)}…`;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(t, x, y);
    return g.measureText(t).width;
  };
  const box = (x, y, w, h, color, r = 8) => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, H);
  g.textBaseline = "middle";
  font(64, 800);
  text(monthText(month), W / 2, 82, { align: "center" });
  const weeks = monthWeeks(month);
  const cw = (W - 2 * M) / 7;
  const top = 200;
  const ch = (H - top - M) / weeks.length;
  g.fillStyle = "#e9ecf1";
  g.fillRect(M, 150, W - 2 * M, 50);
  font(28, 700);
  DOW.forEach((d, i) => text(d, M + cw * (i + 0.5), 176, { align: "center", color: i === 0 ? "#c62828" : i === 6 ? "#1e5fae" : "#333" }));
  const allBars = []; // drawn last, over the lines between the days
  weeks.forEach((week, wi) => {
    const { bars, ids } = weekBars(data, week);
    for (const b of bars) if (week[b.a].slice(0, 7) === month) allBars.push({ ...b, y: top + ch * wi + 62 + b.row * 38 });
    week.forEach((day, di) => {
      const x = M + cw * di;
      const y = top + ch * wi;
      const out = day.slice(0, 7) !== month;
      g.globalAlpha = out ? 0.35 : 1;
      font(36, 800);
      const left = x + 26 + text(Number(day.slice(8)), x + 14, y + 32, { color: red(day) ? "#c62828" : di === 6 ? "#1e5fae" : "#16181d" });
      if (out) return (g.globalAlpha = 1);
      const s = SHIFTS[shiftOn(data, day).key];
      let right = x + cw - 12;
      if (s || (isWeekend(day) && data.plan.turns.length)) {
        font(27, 800);
        box(right - 76, y + 12, 76, 40, s ? mix(s.color, 0.32) : "#d9dce2");
        text(s?.name ?? "미정", right - 38, y + 33, { align: "center", color: "#20242c" });
        right -= 88;
      }
      const hol = holidayOf(day);
      if (hol) {
        font(22, 700);
        text(hol, left, y + 34, { color: "#c62828", max: right - left });
      }
      let ty = y + 62;
      const rows = barRows(bars, di);
      const list = itemsOn(data, day).filter((e) => !ids[di].has(e.it.id));
      ty += rows * 38;
      // one line each: name and time; two when they do not fit side by side
      font(23, 600);
      const wide = (t) => g.measureText(t).width;
      const lines = list.map((e) => {
        const name = e.it.name + (e.note ? ` · ${e.note}` : "");
        const right = besideText(e);
        return { e, name, right, two: Boolean(right) && wide(name) + wide(right) + 12 > cw - 32 };
      });
      const end = y + ch - 4;
      let left2 = lines.length;
      for (const { e, name, right, two } of lines) {
        const h = two ? 60 : 34;
        const more = left2 > 1 ? 30 : 0; // room for "+n개 더" unless this is the last one
        if (ty + h + more > end && !(left2 === 1 && ty + h <= end)) break;
        g.globalAlpha = e.x ? 0.5 : 1;
        box(x + 8, ty, cw - 16, h, mix(e.it.color, 0.36));
        font(23, 600);
        const rw = right ? text(right, x + cw - 16, ty + (two ? 44 : 18), { align: "right" }) : 0;
        const tw = text(name, x + 16, ty + 18, { max: two ? cw - 32 : cw - 44 - rw });
        if (e.x) {
          g.fillStyle = "#16181d";
          g.fillRect(x + 16, ty + 17, tw, 2.5);
        }
        g.globalAlpha = 1;
        ty += h + 4;
        left2 -= 1;
      }
      if (left2) {
        font(22, 700);
        text(`+${left2}개 더`, x + 16, ty + 14, { color: "#5b6270" });
      }
    });
  });
  g.strokeStyle = "#b4bac4";
  g.lineWidth = 2;
  for (let i = 0; i <= 7; i++) g.strokeRect(M + cw * i, 150, 0, H - 150 - M);
  for (let i = 0; i <= weeks.length; i++) g.strokeRect(M, top + ch * i, W - 2 * M, 0);
  for (const b of allBars) {
    const x = M + cw * b.a + (b.start ? 8 : 0);
    const w = cw * (b.b - b.a + 1) - (b.start ? 8 : 0) - (b.end ? 8 : 0);
    g.fillStyle = mix(b.color, 0.45);
    g.beginPath();
    g.roundRect(x, b.y, w, 34, [b.start ? 8 : 0, b.end ? 8 : 0, b.end ? 8 : 0, b.start ? 8 : 0]);
    g.fill();
    font(24, 700);
    text(b.name, x + 10, b.y + 18, { max: w - 20 });
  }
  return c;
}

const blobOf = (canvas, type, quality) => new Promise((r) => canvas.toBlob(r, type, quality));
export const monthPicture = (data, month) => blobOf(drawMonth(data, month), "image/png");

/** The same page as a PDF of one A4 sheet lying sideways, so a printer app cannot turn or shrink it. */
export async function monthPdf(data, month) {
  const c = drawMonth(data, month);
  const jpeg = new Uint8Array(await (await blobOf(c, "image/jpeg", 0.95)).arrayBuffer());
  const [w, h] = [841.89, 595.28];
  const draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
  const objects = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`],
    [`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream"],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
  ];
  const parts = [];
  let at = 0;
  const put = (x) => {
    const b = typeof x === "string" ? new TextEncoder().encode(x) : x;
    parts.push(b);
    at += b.length;
  };
  put("%PDF-1.4\n");
  const starts = objects.map((o, i) => {
    const start = at;
    put(`${i + 1} 0 obj\n`);
    o.forEach(put);
    put("\nendobj\n");
    return start;
  });
  const xref = at;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
