/**
 * 달력 tab: work shifts and family events, and the one-page month to send or print.
 * The rules are in plan.js. (Written for the Korean fork.)
 */
import {
  COLORS, SHIFTS, addDays, autoShift, dateOf, dowOf, holidayOf, isRest, isWeekend, itemsOn, keyOf, mondayOf, monthWeeks,
  planText, readPlan, removeItem, saveItem, setException, setShift, setTurn, setWeekShift, shiftOn, spansOn, weekBars,
} from "./plan.js";
import { newId } from "./store.js";
import { askConfirm } from "../ask.js";

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
const MAX_ROWS = 8;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const timeText = (t) => {
  const h = Number(t.slice(0, 2));
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${t.slice(3)}`;
};
const clock = (t) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)}`;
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
const ui = { month: keyOf(new Date()).slice(0, 7), day: null, form: null, zoom: readZoom(), at: null };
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
      const label = [dayText(day), holidayOf(day), s?.name, ...spansOn(data, day).map((x) => x.name), ...all.map((e) => `${e.it.name}${e.x ? " 취소" : ""}`)].filter(Boolean).join(", ");
      return `<button type="button" class="pl-day${out ? " out" : ""}${day === today ? " today" : ""}" data-pl-day="${day}" aria-label="${esc(label)}">
        <b class="${red(day) ? "red" : dowOf(day) === 6 ? "sat" : ""}">${Number(day.slice(8))}${s ? `<i class="pl-mark" style="--c:${s.color}">${s.mark}</i>` : unknown ? `<i class="pl-mark none">?</i>` : ""}</b>
        ${Array.from({ length: barRows(bars, i) }, (_, row) => {
          const bar = bars.find((x) => x.row === row && x.a === i); // drawn once, from its first day over the others
          return `<span class="pl-band">${bar ? `<span class="pl-bar${bar.start ? " start" : ""}${bar.end ? " end" : ""}" style="--c:${bar.color};--n:${bar.b - bar.a + 1}"><span>${esc(bar.name)}</span></span>` : ""}</span>`;
        }).join("")}
        ${holidayOf(day) ? `<small class="pl-hol">${holidayOf(day)}</small>` : ""}
        ${list.slice(0, list.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS).map((e) => `<span class="pl-item${e.x ? " x" : ""}" style="--c:${e.it.color}"><span>${esc(e.it.name)}</span><em>${[e.it.time ? clock(e.it.time) : "", e.n ? (CIRCLED[e.n - 1] ?? e.n) : ""].filter(Boolean).join(" ")}</em></span>`).join("")}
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
  <div class="pl-two pl-foot"><button class="btn primary" type="button" data-pl="share">한 장으로 보내기</button><button class="btn" type="button" data-pl="list">일정·설정</button></div>`;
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

// ---- sheets ------------------------------------------------------------------------
const head = (title, small = "", back = "") => `
  <div class="set-head">${back ? `<button class="set-back" type="button" data-pl="${back}" aria-label="뒤로">‹</button>` : ""}<h2>${title}${small ? `<small class="pl-sub">${small}</small>` : ""}</h2>
    <button class="sheet-close-x" type="button" data-pl="close" aria-label="닫기">✕</button></div>`;

const whenText = (it) => {
  const time = it.time ? `${timeText(it.time)}${it.end ? ` ~ ${clock(it.end)}` : ""}` : "";
  const when = it.kind === "week" ? `매주 ${DOW[it.dow]}${it.to ? ` (${Number(it.to.slice(5, 7))}/${Number(it.to.slice(8))}까지)` : ""}` : it.kind === "span" ? `${dayText(it.from)} ~ ${dayText(it.to)}` : it.makeup ? "보강" : dayText(it.day);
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
    ${!isWeekend(day) && key && !weekSame ? `<button class="btn" type="button" data-pl="week">이번 주 월~금 모두 ${SHIFTS[key].name}(으)로</button>` : ""}
    ${own ? `<button class="btn ghost" type="button" data-pl="shift" data-shift="">${auto ? `자동(${SHIFTS[auto].name})으로 되돌리기` : "미정으로 되돌리기"}</button>` : ""}
    ${[...spansOn(data, day).map((it) => ({ it })), ...list].map(({ it, x, note, n }) => `
      <button type="button" class="pl-row${x ? " x" : ""}" style="--c:${it.color}" data-pl="item" data-id="${it.id}"><span class="grow"><b>${esc(it.name)}${n ? ` ${CIRCLED[n - 1] ?? n}` : ""}</b><small>${esc([x ? "취소" : "", whenText(it), note].filter(Boolean).join(" · "))}</small></span><span aria-hidden="true">›</span></button>`).join("")}
    <button class="btn" type="button" data-pl="add">+ 일정 추가</button>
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
    ${it.kind === "span" ? "" : `<button class="btn ${e.x ? "" : "danger"}" type="button" data-pl="cancel" data-id="${id}">${e.x ? "취소한 것 되살리기" : "이날만 취소"}</button>
    <button class="btn" type="button" data-pl="makeup" data-id="${id}">보강 날짜 넣기</button>
    <label class="pl-field"><span>이날 메모</span><input id="pl-note" class="field" maxlength="100" value="${esc(e.note)}" placeholder="예: 준비물, 변경된 시간"></label>
    <button class="btn" type="button" data-pl="note" data-id="${id}">메모 저장</button>`}
    <button class="btn ghost" type="button" data-pl="edit" data-id="${id}">일정 자체를 고치기</button>`);
}

function formSheet(item, back) {
  ui.form = { ...item, back };
  const f = ui.form;
  const kinds = [["week", "매주"], ["once", "하루"], ["span", "여러 날"]];
  const field = (label, html) => `<label class="pl-field"><span>${label}</span>${html}</label>`;
  const old = app.data().plan.items.some((i) => i.id === f.id);
  app.openSheet(`
    ${head(old ? "일정 고치기" : f.makeup ? "보강 넣기" : "일정 추가", old && f.kind === "week" ? "고치면 지난 날도 같이 바뀌어요" : "", back)}
    ${f.makeup ? "" : `<div class="pl-seg">${kinds.map(([k, n]) => `<button type="button" class="${f.kind === k ? "on" : ""}" data-pl="kind" data-kind="${k}" aria-pressed="${f.kind === k}">${n}</button>`).join("")}</div>`}
    ${field("이름", `<input id="pf-name" class="field" maxlength="40" value="${esc(f.name || "")}" placeholder="예: 피아노">`)}
    ${f.kind === "week" ? `<div class="pl-seg pl-days">${DOW.map((d, i) => `<button type="button" class="${f.dow === i ? "on" : ""}" data-pl="dow" data-dow="${i}" aria-pressed="${f.dow === i}">${d}</button>`).join("")}</div>` : ""}
    ${f.kind === "once" ? field("날짜", `<input id="pf-day" class="field" type="date" value="${f.day}">`) : ""}
    ${f.kind === "span" ? `<div class="pl-two">${field("첫날", `<input id="pf-from" class="field" type="date" value="${f.from}">`)}${field("마지막 날", `<input id="pf-to" class="field" type="date" value="${f.to}">`)}</div>`
      : `<div class="pl-two">${field("시작", `<input id="pf-time" class="field" type="time" value="${f.time || ""}">`)}${field("끝 (비워도 돼요)", `<input id="pf-end" class="field" type="time" value="${f.end || ""}">`)}</div>`}
    <div class="pl-colors" role="group" aria-label="색">${COLORS.map((c, i) => `<button type="button" class="${f.color === c ? "on" : ""}" style="--c:${c}" data-pl="color" data-color="${c}" aria-label="색 ${i + 1}" aria-pressed="${f.color === c}"></button>`).join("")}</div>
    ${f.kind === "week" ? `<label class="pl-check"><input id="pf-count" type="checkbox" ${f.count ? "checked" : ""}><span>한 달 회차 세기 ①②③ <small class="muted">취소한 날은 빼요</small></span></label>` : ""}
    <button class="btn primary" type="button" data-pl="save">저장</button>
    ${old ? `${f.kind === "week" ? `<button class="btn" type="button" data-pl="stop">${dayText(ui.day)}부터 그만하기</button>` : ""}<button class="btn danger" type="button" data-pl="remove">전부 지우기</button>` : ""}`);
}

/** What is typed so far, so switching 매주/하루 or a colour loses nothing. */
function readForm() {
  const v = (id) => document.getElementById(id)?.value;
  const f = ui.form;
  for (const [k, id] of [["name", "pf-name"], ["day", "pf-day"], ["from", "pf-from"], ["to", "pf-to"], ["time", "pf-time"], ["end", "pf-end"]]) if (v(id) !== undefined) f[k] = v(id);
  const c = document.getElementById("pf-count");
  if (c) f.count = c.checked;
  return f;
}

const newItem = (day) => {
  const used = new Set(app.data().plan.items.map((i) => i.color));
  return { id: newId(), kind: "week", name: "", dow: dowOf(day), day, color: COLORS.find((c) => !used.has(c)) || COLORS[0] };
};

function listSheet() {
  const items = [...app.data().plan.items].sort((a, b) => (a.kind === "week" ? a.dow : 9) - (b.kind === "week" ? b.dow : 9) || ((a.time || a.day || a.from) < (b.time || b.day || b.from) ? -1 : 1));
  const today = keyOf(new Date());
  const live = items.filter((i) => (i.kind === "once" ? i.day : i.to || "9") >= today);
  app.openSheet(`
    ${head("일정·설정")}
    ${live.length ? live.map((it) => `<button type="button" class="pl-row" style="--c:${it.color}" data-pl="edit" data-id="${it.id}" data-back="list"><span class="grow"><b>${esc(it.name)}</b><small>${esc(whenText(it))}${it.makeup ? ` · ${dayText(it.day)}` : ""}</small></span><span aria-hidden="true">›</span></button>`).join("") : `<p class="muted">아직 넣은 일정이 없어요. 달력에서 날짜를 눌러 넣을 수 있어요.</p>`}
    <button class="btn" type="button" data-pl="add" data-back="list">+ 일정 추가</button>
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
    done(`이번 주 평일을 ${SHIFTS[key].name}(으)로 바꿨어요`);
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
    f.kind = b.dataset.kind;
    f.dow ??= dowOf(ui.day);
    f.day ||= ui.day;
    f.from ||= ui.day;
    f.to ||= ui.day;
    formSheet(f, f.back);
  },
  dow: (b) => formSheet({ ...readForm(), dow: Number(b.dataset.dow) }, ui.form.back),
  color: (b) => formSheet({ ...readForm(), color: b.dataset.color }, ui.form.back),
  save: () => {
    const f = { ...readForm() };
    if (!f.name.trim()) return app.toast("일정 이름을 넣어 주세요");
    if (f.kind === "week" && !app.data().plan.items.some((i) => i.id === f.id && i.kind === "week")) {
      f.from = `${ui.day.slice(0, 7)}-01`; // a new weekly event does not fill the months before
      delete f.to;
    }
    if (!saveItem(app.data(), f)) return app.toast(f.kind === "span" ? "첫날과 마지막 날을 확인해 주세요" : "날짜를 확인해 주세요");
    done("일정을 저장했어요", f.back === "list" ? listSheet : daySheet);
  },
  stop: () => {
    removeItem(app.data(), ui.form.id, ui.day);
    done(`${dayText(ui.day)}부터 빠졌어요. 지난 일정은 그대로예요`);
  },
  remove: async () => {
    const { id, name, back } = ui.form;
    if (!(await askConfirm(`'${name}' 일정을 지울까요? 지난 날짜에서도 모두 사라져요.`))) return;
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
    if (day) return daySheet(day.dataset.plDay);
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
  app.sheetBody.addEventListener("change", async (event) => {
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
      const room = Math.floor((y + ch - ty) / 38);
      ty += rows * 38;
      const fits = Math.max(0, room - rows);
      const shown = list.length > fits ? Math.max(0, fits - 1) : list.length;
      for (const e of list.slice(0, shown)) {
        g.globalAlpha = e.x ? 0.5 : 1;
        box(x + 8, ty, cw - 16, 34, mix(e.it.color, 0.36));
        font(23, 600);
        const right = [e.it.time ? clock(e.it.time) : "", e.n ? (CIRCLED[e.n - 1] ?? e.n) : ""].filter(Boolean).join(" ");
        const rw = text(right, x + cw - 16, ty + 18, { align: "right" });
        const tw = text(e.it.name + (e.note ? ` · ${e.note}` : ""), x + 16, ty + 18, { max: cw - 44 - rw });
        if (e.x) {
          g.fillStyle = "#16181d";
          g.fillRect(x + 16, ty + 17, tw, 2.5);
        }
        g.globalAlpha = 1;
        ty += 38;
      }
      if (shown < list.length) {
        font(22, 700);
        text(`+${list.length - shown}개 더`, x + 16, ty + 16, { color: "#5b6270" });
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
