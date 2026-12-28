/**
 * Calendar tab: work shifts and family plans. This file connects the buttons; the parts are in
 * calendar/ and the data rules in plan.js.
 */
import { askConfirm } from "../ask.js";
import {
  COLORS, SHIFTS, dateOf, dowOf, itemsOn, keyOf, mondayOf, normalizeQuick, planText, quickList,
  quickOn, readPlan, removeItem, removeQuick, saveItem, saveQuick, setException, setShift, setTurn,
  setWeekShift, shiftOn, skippedOn, toggleQuick,
} from "./plan.js";
import { newId } from "./store.js";
import { dayText, josa } from "./calendar/text.js";
import { app, keepStep, keepZoom, restore, same, setApp, snapshot, ui } from "./calendar/shared.js";
import { stampDay } from "./calendar/month.js";
import { pickItem, startTool, toolDay } from "./calendar/tools.js";
import { onDate, onTimePair } from "./calendar/fields.js";
import {
  afterQuick, daySheet, done, formSheet, itemSheet, listSheet, newItem, quickForm, quickSheet,
  readForm, readQuick, timeSheet, wipeSheet,
} from "./calendar/sheets.js";
import { grabRow, moveRow, swipeRow } from "./calendar/rows.js";
import { download, monthPdf, monthPicture, shareSheet } from "./calendar/picture.js";

/** Delete, then back to where it was asked: the month (삭제 from the + menu), the list or the day. */
function wiped(change, message, back) {
  const before = snapshot();
  change();
  if (ui.stamp?.tool !== "delete") return done(message, back === "list" ? listSheet : daySheet);
  keepStep(before);
  ui.stamp.said = "지웠어요";
  done(message, () => app.closeSheet());
}

const ACTIONS = {
  menu: () => app.view.querySelector(".pl-menu").showModal(),
  tool: (b) => {
    if (!ui.stamp) ui.undo = [];
    startTool(b.dataset.tool);
  },
  "tool-pick": (b) => {
    app.closeSheet();
    pickItem(b.dataset.id, ui.day);
  },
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
    if (ui.stamp?.said) ui.stamp.said = "되돌렸어요";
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
    wiped(() => setException(app.data(), ui.day, b.dataset.id, { skip: true }), "이날만 지웠어요");
  },
  stop: (b) => {
    wiped(() => removeItem(app.data(), b.dataset.id, ui.day), `${dayText(ui.day)}부터 지웠어요. 지난 일정은 그대로예요`, b.dataset.back);
  },
  remove: async (b) => {
    const { id, back } = b.dataset;
    const it = app.data().plan.items.find((i) => i.id === id);
    if (!(await askConfirm(`'${it.name}' 일정을 지울까요?${it.kind === "week" ? " 지난 날짜에서도 모두 사라져요." : ""}`))) return;
    wiped(() => removeItem(app.data(), id), "일정을 지웠어요", back);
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

export function initCalendar(options) {
  setApp(options);
  const run = (event) => {
    const b = event.target.closest("[data-pl]");
    if (b) ACTIONS[b.dataset.pl]?.(b);
  };
  app.view.addEventListener("click", (event) => {
    event.target.closest(".pl-menu")?.close(); // a choice, ✕ or beside it
    run(event);
    const day = event.target.closest("[data-pl-day]");
    if (day && ui.stamp?.tool) return toolDay(day.dataset.plDay, event);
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
