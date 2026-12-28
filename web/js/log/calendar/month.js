/**
 * The month on the screen: cells, bars over several days, zoom, and the stamp panel.
 */
import {
  SHIFTS, dowOf, holidayOf, isWeekend, itemsOn, keyOf, monthWeeks, quickList, setShift, shiftOn,
  spansOn, toggleQuick, weekBars,
} from "../plan.js";
import { newId } from "../store.js";
import { DOW, besideText, clock, dayText, esc, memoText, monthText, red } from "./text.js";
import { MAX_ZOOM, app, keepZoom, pinch, same, snapshot, ui } from "./shared.js";

const MAX_ROWS = 8;
const GRID_WIDTH = 1096; // the month at zoom 1 (7 × 154 + gaps, log.css)
const FONT = 12.5; // event text at zoom 1
const SMALL = 8; // … and the smallest it is drawn; from there name and time take a line each

/** How many bar rows a day has to leave free: up to the lowest bar that crosses it. */
export const barRows = (bars, i) => Math.max(0, ...bars.filter((b) => b.a <= i && i <= b.b).map((b) => b.row + 1));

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

export const chipTime = (q) => (q.ask ? "" : q.time ? ` ${clock(q.time)}` : "");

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
  ui.undo = [...ui.undo.slice(-29), { before, after: snapshot(), of: data }];
  navigator.vibrate?.(15);
  app.changed();
}
