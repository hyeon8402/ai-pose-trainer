/**
 * The calendar's sheets: a day, one entry, the form, quick buttons, the list.
 */
import {
  COLORS, SHIFTS, addDays, autoShift, dowOf, holidayOf, isRest, isWeekend, itemsOn, keyOf,
  mondayOf, quickList, quickOn, shiftOn, skippedOn, spansOn,
} from "../plan.js";
import { newId } from "../store.js";
import { CIRCLED, DOW, clock, dayText, esc, josa, memoField, memoText, timeText } from "./text.js";
import { app, takeGone, ui } from "./shared.js";
import { chipTime } from "./month.js";
import { dateField, timePair } from "./fields.js";

/** Ask only for a time; then({ time, end }). */
export function timeSheet(q, then) {
  ui.then = then;
  app.openSheet(`${head(`${esc(q.name)}, 몇 시예요?`)}
    ${timePair("pq-time", "pq-until")}
    <button class="btn primary" type="button" data-pl="time">넣기</button>
    <button class="btn ghost" type="button" data-pl="time" data-none="1">시간 없이 넣기</button>`);
  app.sheetBody.querySelector('[data-tp="start"]').click();
}
const grip = (id, name, i) => `<button type="button" class="pl-grab" data-grab="${id}" aria-label="${esc(name)} 순서 바꾸기, ${i + 1}번째. 위아래 화살표 키로도 옮겨요"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>`;
/** Rows with the undo line among them. */
const withGone = (rows, gone) => (gone ? [...rows.slice(0, gone.at), gone.html, ...rows.slice(gone.at)] : rows).join("");

export function quickSheet() {
  const list = quickList(app.data());
  const gone = takeGone("quick");
  app.openSheet(`${head("빠른 버튼", "≡ 를 끌면 순서 바꾸기 · 왼쪽으로 밀면 삭제", "list")}
    ${withGone(list.map((q, i) => `<div class="pl-qrow mv" data-list="quick" data-id="${q.id}"><span class="pl-del" aria-hidden="true">삭제</span><button type="button" class="pl-row grow" style="--c:${q.color}" data-pl="quick-edit" data-id="${q.id}"><span class="grow"><b>${esc(q.name)}</b><small>${q.ask ? "누를 때 시간 물어보기" : q.time ? `${timeText(q.time)}${q.end ? ` ~ ${clock(q.end)}` : ""}` : "시간 없음"}</small></span></button>
      ${grip(q.id, q.name, i)}</div>`), gone) || `<p class="muted">버튼이 없어요. 아래에서 만들어 보세요.</p>`}
    <button class="btn primary" type="button" data-pl="quick-new">+ 버튼 만들기</button>`);
}

export function quickForm(q, back = "quick-list") {
  ui.quickForm = { ...q, back };
  const old = quickList(app.data()).some((x) => x.id === q.id);
  app.openSheet(`${head(old ? "버튼 고치기" : "버튼 만들기", old ? "이미 넣은 일정은 바뀌지 않아요" : "", back)}
    <label class="pl-field"><span>이름</span><input id="pq-name" class="field" maxlength="40" value="${esc(q.name || "")}" placeholder="예: 치과"></label>
    <label class="pl-check"><input id="pq-ask" type="checkbox" ${q.ask ? "checked" : ""}><span>누를 때마다 시간 물어보기</span></label>
    <div id="pq-times" ${q.ask ? "hidden" : ""}>${timePair("pq-start", "pq-end", q.time, q.end)}</div>
    <div class="pl-colors" role="group" aria-label="색">${COLORS.map((c, i) => `<button type="button" class="${q.color === c ? "on" : ""}" style="--c:${c}" data-pl="quick-color" data-color="${c}" aria-label="색 ${i + 1}" aria-pressed="${q.color === c}"></button>`).join("")}</div>
    <button class="btn primary" type="button" data-pl="quick-save">저장</button>
    ${old ? `<button class="btn danger" type="button" data-pl="quick-remove">버튼 지우기</button>` : ""}`);
  app.guard(() => quickKey(readQuick()) !== ui.first);
}
const quickKey = (q) => JSON.stringify([q.name || "", q.time || "", q.end || "", Boolean(q.ask)]);
export function openQuick(q, back) {
  ui.first = quickKey(q);
  quickForm(q, back);
}
export const readQuick = () => {
  const v = (id) => document.getElementById(id);
  return { ...ui.quickForm, name: v("pq-name").value, ask: v("pq-ask").checked, time: v("pq-start").value, end: v("pq-end").value };
};
export const afterQuick = (back) => (back === "close" ? app.closeSheet() : back === "day" ? daySheet() : quickSheet());

export const head = (title, small = "", back = "") => `
  <div class="set-head">${back ? `<button class="set-back" type="button" data-pl="${back}" aria-label="뒤로">‹</button>` : ""}<h2>${title}${small ? `<small class="pl-sub">${small}</small>` : ""}</h2>
    <button class="sheet-close-x" type="button" data-pl="close" aria-label="닫기">✕</button></div>`;

export const whenText = (it) => {
  const time = it.time ? `${timeText(it.time)}${it.end ? ` ~ ${clock(it.end)}` : ""}` : "";
  const when = it.kind === "week" ? `매주 ${DOW[it.dow]}${it.to ? ` (${Number(it.to.slice(5, 7))}/${Number(it.to.slice(8))}까지)` : ""}` : it.kind === "span" ? `${dayText(it.from)} ~ ${dayText(it.to)}` : it.makeup ? "보강" : "";
  return [time, when].filter(Boolean).join(" · ");
};

export function daySheet(day = ui.day) {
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

export function itemSheet(id) {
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

export function formSheet(item, back) {
  ui.form = { ...item, back };
  const f = ui.form;
  const kinds = [["once", "하루"], ["week", "매주"], ["span", "여러 날"]];
  const field = (label, html) => `<label class="pl-field"><span>${label}</span>${html}</label>`;
  const old = app.data().plan.items.some((i) => i.id === f.id);
  app.openSheet(`
    ${head(old ? "일정 고치기" : f.makeup ? "보강 넣기" : "일정 추가", old && f.kind === "week" ? "고치면 시작 날짜부터 모두 바뀌어요" : "", back)}
    ${f.makeup ? "" : `<div class="pl-seg">${kinds.map(([k, n]) => `<button type="button" class="${f.kind === k ? "on" : ""}" data-pl="kind" data-kind="${k}" aria-pressed="${f.kind === k}">${n}</button>`).join("")}</div>`}
    ${field("이름", `<input id="pf-name" class="field" maxlength="40" value="${esc(f.name || "")}" placeholder="예: 피아노">`)}
    ${old || f.makeup ? "" : reuseChips()}
    ${f.kind === "week" ? `<div class="pl-seg pl-days">${DOW.map((d, i) => `<button type="button" class="${f.dow === i ? "on" : ""}" data-pl="dow" data-dow="${i}" aria-pressed="${f.dow === i}">${d}</button>`).join("")}</div>` : ""}
    ${f.kind === "week" ? dateField("pf-from", "시작 날짜 (이날부터 매주)", f.from || "") : ""}
    ${f.kind === "week" && f.to ? `<div class="pl-two">${dateField("pf-to", "마지막 날", f.to)}<button class="btn" type="button" data-pl="no-end">끝없이 계속</button></div>` : ""}
    ${f.kind === "once" ? dateField("pf-day", "날짜", f.day) : ""}
    ${f.kind === "span" ? `<div class="pl-two">${dateField("pf-from", "첫날", f.from)}${dateField("pf-to", "마지막 날", f.to)}</div>`
      : timePair("pf-time", "pf-end", f.time, f.end)}
    ${memoField("pf-memo", f.kind === "week" ? "메모 (매주 같이 보여요)" : "메모", f.memo, "예: 준비물, 장소, 연락처")}
    <div class="pl-colors" role="group" aria-label="색">${COLORS.map((c, i) => `<button type="button" class="${f.color === c ? "on" : ""}" style="--c:${c}" data-pl="color" data-color="${c}" aria-label="색 ${i + 1}" aria-pressed="${f.color === c}"></button>`).join("")}</div>
    ${f.kind === "week" ? `<label class="pl-check"><input id="pf-count" type="checkbox" ${f.count ? "checked" : ""}><span>한 달 회차 세기 ①②③ <small class="muted">취소한 날은 빼요</small></span></label>` : ""}
    <button class="btn primary" type="button" data-pl="save" id="pf-save">${saveLabel(f)}</button>
    ${old ? `<button class="btn danger" type="button" data-pl="wipe" data-id="${f.id}" data-back="${back}">일정 지우기</button>` : ""}`);
  app.guard(() => formKey(readForm()) !== ui.first);
}

const isOld = (f) => app.data().plan.items.some((i) => i.id === f.id);
/** What would be lost by closing the form: for a new event what was written, for an old one any change. */
const formKey = (f) => JSON.stringify([f.name || "", f.time || "", f.end || "", f.memo || "", isOld(f) ? [f.kind, f.day || "", f.from || "", f.to || "", f.dow ?? "", f.color, Boolean(f.count)] : 0]);
/** Open the form for something else than before (kind, colour… only draw it again). */
export function openForm(item, back) {
  ui.first = formKey(item);
  formSheet(item, back);
}

/** "12월 30일에 저장", "매주 수요일로 저장": where it goes is on the button. */
export const saveLabel = (f) => (f.kind === "once" && f.day ? `${Number(f.day.slice(5, 7))}월 ${Number(f.day.slice(8))}일에 저장` : f.kind === "week" ? `매주 ${DOW[f.dow]}요일로 저장` : "저장");

/** The last few events by name: a tap fills in the name, the time and the colour. */
function reuseChips() {
  const seen = new Map();
  for (const it of [...app.data().plan.items].reverse()) if (!it.makeup && !seen.has(it.name)) seen.set(it.name, it);
  const last = [...seen.values()].slice(0, 4);
  return last.length ? `<div class="pl-chips wrap pl-reuse" role="group" aria-label="최근 일정">${last.map((it) => `<button type="button" class="pl-chip" style="--c:${it.color}" data-pl="reuse" data-id="${it.id}">${esc(it.name)}${chipTime(it)}</button>`).join("")}</div>` : "";
}

/** What is typed so far, so switching 매주/하루 or a colour loses nothing. */
/** A weekly event: which of its days to delete. */
export function wipeSheet(it, back) {
  const on = itemsOn(app.data(), ui.day).some((e) => e.it.id === it.id);
  const row = (action, name, small) => `<button class="btn danger pl-wipe" type="button" data-pl="${action}" data-id="${it.id}" data-back="${back}"><b>${name}</b><small>${small}</small></button>`;
  app.openSheet(`
    ${head(`${esc(it.name)} 지우기`, `${whenText(it)}`, back)}
    ${on ? row("wipe-day", "이날만 지우기", `${dayText(ui.day)} 하루만 빠져요`) : ""}
    ${row("stop", "이날부터 뒤로 모두 지우기", `${dayText(ui.day)}부터 빠지고, 지난 날은 남아요`)}
    ${row("remove", "전부 지우기", "지난 날까지 모두 사라져요")}`);
}
export function readForm() {
  const v = (id) => document.getElementById(id)?.value;
  const f = ui.form;
  for (const [k, id] of [["name", "pf-name"], ["day", "pf-day"], ["from", "pf-from"], ["to", "pf-to"], ["time", "pf-time"], ["end", "pf-end"], ["memo", "pf-memo"]]) if (v(id) !== undefined) f[k] = v(id);
  const c = document.getElementById("pf-count");
  if (c) f.count = c.checked;
  return f;
}

export const newItem = (day) => {
  const used = new Set(app.data().plan.items.map((i) => i.color));
  return { id: newId(), kind: "once", name: "", dow: dowOf(day), day, from: day, color: COLORS.find((c) => !used.has(c)) || COLORS[0] };
};

export function listSheet() {
  const items = [...app.data().plan.items].sort((a, b) => (a.kind === "week" ? a.dow : 9) - (b.kind === "week" ? b.dow : 9) || ((a.time || a.day || a.from) < (b.time || b.day || b.from) ? -1 : 1));
  const today = keyOf(new Date());
  const live = items.filter((i) => (i.kind === "once" ? i.day : i.to || "9") >= today);
  app.openSheet(`
    ${head("일정·설정")}
    ${takeGone("all")?.html ?? ""}
    ${live.length ? live.map((it) => `<button type="button" class="pl-row" style="--c:${it.color}" data-pl="edit" data-id="${it.id}" data-back="list"><span class="grow"><b>${esc(it.name)}</b><small>${esc([whenText(it), it.kind === "once" ? dayText(it.day) : ""].filter(Boolean).join(" · "))}</small></span><span aria-hidden="true">›</span></button>`).join("") : `<p class="muted">아직 넣은 일정이 없어요. 달력에서 날짜를 눌러 넣을 수 있어요.</p>`}
    <button class="btn" type="button" data-pl="add" data-back="list">+ 일정 추가</button>
    <button class="btn" type="button" data-pl="quick-list">빠른 버튼 만들기·고치기</button>
    <label class="btn pl-file">달력 파일 불러오기<input type="file" id="pl-import"></label>
    <button class="btn ghost" type="button" data-pl="export">달력 파일로 저장</button>
    <p class="legend">앱 전체 백업(설정 → 백업과 복원)에도 달력이 같이 들어가요.</p>`);
}

export function done(message, next = daySheet) {
  app.changed();
  next();
  if (message) app.toast(message);
}
