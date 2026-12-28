/**
 * The month on the screen: cells, bars over several days, zoom, and the stamp panel.
 */
import {
  SHIFTS, dowOf, holidayOf, isWeekend, itemsOn, keyOf, monthWeeks, quickList, setShift, shiftOn,
  spansOn, toggleQuick, weekBars,
} from "../plan.js";
import { newId } from "../store.js";
import { DOW, besideText, clock, dayText, esc, memoText, monthText, red } from "./text.js";
import { MAX_ZOOM, app, keepStep, keepZoom, pinch, same, snapshot, ui } from "./shared.js";

const MAX_ROWS = 8;
const GRID_WIDTH = 1096; // the month at zoom 1 (7 × 154 + gaps, log.css)
const FONT = 12.5; // event text at zoom 1
const SMALL = 8; // … and the smallest it is drawn; from there name and time take a line each

/** How many bar rows a day has to leave free: up to the lowest bar that crosses it. */
export const barRows = (bars, i) => Math.max(0, ...bars.filter((b) => b.a <= i && i <= b.b).map((b) => b.row + 1));

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** What the + button opens: [action, tool, name, icon]. */
const MENU = [
  ["stamp", "", "빠른 입력", '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>'],
  ["tool", "copy", "복사", '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>'],
  ["tool", "move", "옮기기", '<path d="M4 12h15M13 6l6 6-6 6"/>'],
  ["tool", "delete", "삭제", '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'],
  ["share", "", "보내기·인쇄", '<path d="M12 15V4M8 8l4-4 4 4M5 14v6h14v-6"/>'],
  ["list", "", "일정·설정", '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'],
];
const menu = () => `<button class="pl-fab" type="button" data-pl="menu" aria-label="달력 메뉴 열기" aria-haspopup="dialog">${svg('<path d="M12 5v14M5 12h14"/>')}</button>
  <dialog class="pl-menu" aria-label="달력 메뉴"><div>${MENU.map(([a, tool, name, d]) => `<button type="button" data-pl="${a}"${tool ? ` data-tool="${tool}"` : ""}>${svg(d)}${name}</button>`).join("")}</div>
    <button class="pl-fab" type="button" aria-label="메뉴 닫기">${svg('<path d="M6 6l12 12M18 6 6 18"/>')}</button></dialog>`;

/** How an event is marked while a tool is on: the picked one, and those just put there. */
const toolMark = (id, day) => {
  const s = ui.stamp;
  if (!s?.tool) return "";
  if (s.id === id && (s.day === day || s.long)) return " picked";
  return Object.values(s.made || {}).includes(id) ? " fresh" : "";
};

/** A bar can be several one-day events in a row, so only a long event marks its whole bar. */
export const barKey = (it) => `${it.color}|${it.name}`;
const barMark = (data, bar) => {
  const long = ui.stamp?.tool ? data.plan.items.filter((i) => i.kind === "span" && barKey(i) === bar.key).map((i) => toolMark(i.id)) : [];
  return long.find(Boolean) || "";
};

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
          return `<span class="pl-band">${bar ? `<span class="pl-bar${bar.start ? " start" : ""}${bar.end ? " end" : ""}${bar.memo ? " memo" : ""}${barMark(data, bar)}" data-bar="${esc(bar.key)}" style="--c:${bar.color};--n:${bar.b - bar.a + 1}"><span>${esc(bar.name)}</span></span>` : ""}</span>`;
        }).join("")}
        ${holidayOf(day) ? `<small class="pl-hol">${holidayOf(day)}</small>` : ""}
        ${list.slice(0, list.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS).map((e) => `<span class="pl-item${e.x ? " x" : ""}${memoText(e) ? " memo" : ""}${toolMark(e.it.id, day)}" data-item="${e.it.id}" style="--c:${e.it.color}"><span>${esc(e.it.name)}</span><em>${besideText(e)}</em></span>`).join("")}
        ${list.length > MAX_ROWS ? `<span class="pl-more">+${list.length - MAX_ROWS + 1}</span>` : ""}
      </button>`;
    }).join("");
  });
  return `
  ${data.plan.turns.length || ui.stamp ? "" : `<section class="card pl-first"><h2>이번 주는 어느 조예요?</h2>
    <p class="muted small-text">평일을 1주씩 번갈아 자동으로 채워요. 심야·휴무는 날짜를 눌러 바꿔요.</p>
    <div class="pl-two"><button class="btn" type="button" data-pl="turn" data-day="${today}" data-shift="day">주간</button><button class="btn" type="button" data-pl="turn" data-day="${today}" data-shift="night">야간</button></div></section>`}
  <section class="pl">
    <div class="pl-head"><button class="btn small" type="button" data-pl-move="-1" aria-label="이전 달">◀</button>
      <button class="pl-title" type="button" data-pl-move="0" aria-label="이번 달로">${monthText(ui.month)}</button>
      <button class="btn small" type="button" data-pl-move="1" aria-label="다음 달">▶</button>
      <button class="btn small pl-size" type="button" data-pl="size">한눈에</button></div>
    <div class="pl-scroll${ui.stamp ? "" : " free"}"><div class="pl-grid${ui.stamp?.tool && !ui.stamp.id ? " pick" : ""}">${DOW.map((d, i) => `<span class="pl-dow ${i === 0 ? "red" : i === 6 ? "sat" : ""}">${d}</span>`).join("")}${weeks.join("")}</div></div>
  </section>
  ${ui.stamp ? (ui.stamp.tool ? toolPanel(data) : stampPanel(data)) : menu()}`;
}

/**
 * After every drawing: the big month gets the room between the title and the buttons, and
 * stays where it was; a month opened anew shows today (or its first week) at the left.
 */
export function placeCalendar() {
  const box = app.view.querySelector(".pl-scroll");
  if (!box) return;
  const foot = app.view.querySelector(".pl-foot");
  document.body.style.setProperty("--pl-foot", `${foot ? foot.offsetHeight + 8 : 76}px`); // messages come above it
  const below = (foot ? foot.offsetHeight + 28 : 8) + document.getElementById("tabs").offsetHeight;
  box.style.height = `${Math.max(ui.stamp ? 150 : 300, innerHeight - (box.getBoundingClientRect().top + scrollY) - below)}px`;
  const grid = box.querySelector(".pl-grid");
  const least = () => Math.min(1, box.clientWidth / GRID_WIDTH); // the whole week in the width
  const size = app.view.querySelector(".pl-size");
  const apply = (z) => {
    ui.zoom = z;
    grid.style.zoom = z;
    grid.style.setProperty("--z", z);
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
    if (cell && ui.zoom > least() * 1.02) {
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

export const chipTime = (q) => (q.ask ? "" : q.time ? ` ${clock(q.time)}` : "");

const panelTop = (title, small) => `<div class="pl-stamp-top"><b>${title}<small>${small}</small></b>
      <button class="btn small pl-undo" type="button" data-pl="undo" aria-label="되돌리기" ${ui.undo.length ? "" : "disabled"}>${svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>')}</button><button class="btn small primary" type="button" data-pl="stamp-end">완료</button></div>`;

/** 복사 · 옮기기 · 삭제: one low bar that says what to tap next (tools.js does the work). */
function toolPanel(data) {
  const s = ui.stamp;
  const it = s.id && data.plan.items.find((i) => i.id === s.id);
  const [verb, ask] = { copy: ["복사", "복사할 일정을 누르세요"], move: ["옮기기", "옮길 일정을 누르세요"], delete: ["삭제", "지울 일정을 누르세요"] }[s.tool];
  const top = !it ? [s.said || verb, ask] : s.tool === "copy" ? [`${esc(it.name)} 복사 중`, "넣을 날짜를 누르세요 (여러 날)"] : [`${esc(it.name)} 옮기기`, "옮길 날짜를 누르세요"];
  return `<div class="pl-foot pl-stamp">${panelTop(...top)}</div>`;
}

/** 빠른 입력: pick a shift or an event here, then every day tapped gets it. */
function stampPanel(data) {
  const s = ui.stamp;
  const what = s.kind === "shift" ? SHIFTS[s.id].name : s.kind === "quick" ? `${s.q.name}${s.q.time ? ` ${clock(s.q.time)}` : ""}` : "";
  return `<div class="pl-foot pl-stamp">
    ${what ? panelTop(esc(what), "넣을 날짜를 누르세요") : panelTop("빠른 입력", "넣을 것을 고르세요")}
    <div class="pl-chips">${Object.entries(SHIFTS).map(([k, x]) => `<button type="button" class="pl-pick${same("shift", k) ? " on" : ""}" style="--c:${x.color}" data-pl="pick-shift" data-shift="${k}" aria-pressed="${same("shift", k)}" aria-label="${x.name}"><i class="pl-mark" style="--c:${x.color}">${x.mark}</i></button>`).join("")}</div>
    <div class="pl-chips scroll">${quickList(data).map((q) => `<button type="button" class="pl-chip${same("quick", q.id) ? " on" : ""}" style="--c:${q.color}" data-pl="pick-quick" data-id="${q.id}" aria-pressed="${same("quick", q.id)}">${esc(q.name)}${chipTime(q)}</button>`).join("")}<button type="button" class="pl-chip new" data-pl="quick-new" data-back="close">+ 버튼</button></div>
  </div>`;
}

export function stampDay(day) {
  const data = app.data();
  const s = ui.stamp;
  if (!s.kind) return app.toast("아래에서 넣을 것을 먼저 고르세요");
  const before = snapshot();
  if (s.kind === "shift") {
    const now = shiftOn(data, day);
    if (now.key === s.id && !now.own) return app.toast(`이미 ${SHIFTS[s.id].name}이에요`);
    setShift(data, day, now.key === s.id ? null : s.id);
  } else toggleQuick(data, day, s.q, newId);
  keepStep(before);
  navigator.vibrate?.(15);
  app.changed();
}
