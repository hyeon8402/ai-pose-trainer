// The calendar's rules: shift order, days changed by hand, events, counts, files.
import test from "node:test";
import assert from "node:assert/strict";
import { FIRST_QUICK, autoShift, copyItem, mergePlan, moveItem, moveQuick, quickList, quickOn, removeQuick, setOrder, skippedOn, saveQuick, toggleQuick, holidayOf, itemsOn, monthWeeks, normalizePlan, planText, readPlan, removeItem, saveItem, setException, setShift, setTurn, setWeekShift, shiftOn, spansOn, weekBars } from "../js/log/plan.js";
import { backupText, emptyData, normalize, restoreBackup } from "../js/log/store.js";

const at = (d, day) => shiftOn(d, day).key;
const base = () => {
  const d = emptyData();
  setTurn(d, "2026-12-22", "night"); // a Tuesday: the turn is that week's Monday
  return d;
};

test("weekdays go week by week both ways, over the new year; weekends stay open", () => {
  const d = base();
  assert.deepEqual(d.plan.turns, [{ week: "2026-12-21", shift: "night" }]);
  for (const [day, s] of [["2026-12-21", "night"], ["2026-12-25", "night"], ["2026-12-28", "day"], ["2027-01-01", "day"], ["2027-01-04", "night"], ["2026-12-18", "day"], ["2026-12-07", "night"], ["2026-12-26", null], ["2026-12-27", null]]) assert.equal(at(d, day), s, day);
  assert.equal(at(emptyData(), "2026-12-22"), null);
});

test("a late week by hand: only that week, days off stay, the order goes on", () => {
  const d = base();
  setShift(d, "2027-01-06", "off");
  setWeekShift(d, "2027-01-05", "late");
  assert.deepEqual(["04", "05", "06", "07", "08", "09", "11"].map((x) => at(d, `2027-01-${x}`)), ["late", "late", "off", "late", "late", null, "day"]);
  setShift(d, "2027-01-07", "annual");
  setWeekShift(d, "2027-01-05", "day");
  assert.deepEqual(["04", "06", "07"].map((x) => at(d, `2027-01-${x}`)), ["day", "off", "annual"]);
  setWeekShift(d, "2027-01-05", null);
  assert.deepEqual(d.days, {});
  setShift(d, "2027-01-04", "night"); // what the order gives: nothing to keep
  assert.deepEqual(d.days, {});
});

test("starting the order again leaves the weeks before alone", () => {
  const d = base();
  setTurn(d, "2027-01-06", "day");
  assert.deepEqual(["2026-12-28", "2027-01-04", "2027-01-11"].map((x) => autoShift(d, x)), ["day", "day", "night"]);
  setTurn(d, "2026-12-29", "night");
  assert.equal(d.plan.turns.length, 2);
});

test("events: count skips cancelled days and starts over each month", () => {
  const d = base();
  saveItem(d, { id: "a", kind: "week", name: "수업", dow: 4, time: "09:00", count: true, color: "#2f9e8f" });
  saveItem(d, { id: "b", kind: "once", name: "병원", day: "2026-12-17", time: "08:30" });
  setException(d, "2026-12-10", "a", { x: true });
  const n = (day) => itemsOn(d, day).find((e) => e.it.id === "a").n;
  assert.deepEqual(["2026-12-03", "2026-12-10", "2026-12-17", "2026-12-24", "2027-01-07"].map(n), [1, 0, 2, 3, 1]);
  assert.deepEqual(itemsOn(d, "2026-12-17").map((e) => e.it.id), ["b", "a"]);
  setException(d, "2026-12-10", "a", { x: false });
  assert.deepEqual(d.days, {});
});

test("stopping a weekly event keeps its past; removing it clears its marks", () => {
  const d = base();
  saveItem(d, { id: "a", kind: "week", name: "수업", dow: 4 });
  setException(d, "2026-12-03", "a", { note: "메모" });
  setException(d, "2026-12-24", "a", { x: true });
  removeItem(d, "a", "2026-12-17");
  assert.deepEqual([itemsOn(d, "2026-12-10").length, itemsOn(d, "2026-12-17").length], [1, 0]);
  assert.deepEqual(Object.keys(d.days), ["2026-12-03"]);
  removeItem(d, "a");
  assert.deepEqual([d.plan.items, d.days], [[], {}]);
});

test("bad plans are cleaned; spans need the right order", () => {
  assert.deepEqual(normalizePlan(null), { turns: [], items: [] });
  const p = normalizePlan({ turns: [{ week: "2026-13-40", shift: "day" }, { week: "2026-12-21", shift: "late" }], items: [{ id: "x", kind: "week", name: "a", dow: 9 }, { id: "y", kind: "span", name: "a", from: "2026-12-05", to: "2026-12-01" }, { id: "z", kind: "span", name: "방학", from: "2026-12-28", to: "2027-01-05", color: "red;" }, { id: "<b>", kind: "once", name: "a", day: "2026-12-01" }] });
  assert.deepEqual(p, { turns: [], items: [{ id: "z", kind: "span", name: "방학", color: "#2f9e8f", from: "2026-12-28", to: "2027-01-05" }] });
  assert.equal(spansOn({ plan: p }, "2027-01-01").length, 1);
});

test("the plan is in the backup, merges, and moves as its own file", () => {
  const d = base();
  saveItem(d, { id: "a", kind: "week", name: "수업", dow: 4 });
  setShift(d, "2026-12-26", "off");
  setException(d, "2026-12-24", "a", { x: true });
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(d))).plan, d.plan);
  const m = restoreBackup(backupText(d), emptyData());
  assert.deepEqual([m.plan, m.days], [d.plan, d.days]);
  const e = emptyData();
  assert.deepEqual(readPlan(planText(d), e), { items: 1, days: 2 });
  assert.deepEqual([e.plan, e.days], [d.plan, d.days]);
  assert.throws(() => readPlan("{}", e), /달력 파일이 아니에요/);
});

test("month weeks and holidays", () => {
  const w = monthWeeks("2026-12");
  assert.deepEqual([w.length, w[0][0], w.at(-1)[6]], [5, "2026-11-29", "2027-01-02"]);
  assert.equal(monthWeeks("2027-02").length, 5);
  assert.equal(monthWeeks("2026-02").length, 4);
  assert.deepEqual([holidayOf("2026-12-25"), holidayOf("2027-05-03"), holidayOf("2027-12-27"), holidayOf("2026-12-24")], ["성탄절", "대체공휴일", "대체공휴일", null]);
});

test("days that touch become one bar; it is cut at a new week and a new month", () => {
  const d = base();
  const weeks = monthWeeks("2026-12");
  const short = (w) => weekBars(d, w).bars.map((b) => [b.name, b.a, b.b, b.start, b.end, b.row]);
  saveItem(d, { id: "v", kind: "span", name: "방학", from: "2026-12-24", to: "2027-01-05" });
  assert.deepEqual(short(weeks[3]), [["방학", 4, 6, true, false, 0]]);
  assert.deepEqual(short(weeks[4]), [["방학", 0, 4, false, false, 0], ["방학", 5, 6, false, false, 0]]);
  // one-day events: same name side by side join, a single one or one with a time does not
  for (const [id, day, time] of [["a", "08"], ["b", "09"], ["c", "11"], ["t", "10", "09:00"]]) saveItem(d, { id, kind: "once", name: "여행", day: `2026-12-${day}`, time });
  assert.deepEqual(short(weeks[1]), [["여행", 2, 3, true, true, 0]]);
  assert.deepEqual(weekBars(d, weeks[1]).ids.map((s) => [...s].join()), ["", "", "a", "b", "", "", ""]);
  // two at once take two rows
  saveItem(d, { id: "w", kind: "span", name: "손님", from: "2026-12-25", to: "2026-12-26" });
  assert.deepEqual(short(weeks[3]).map((b) => [b[0], b[5]]), [["방학", 0], ["손님", 1]]);
});

test("quick buttons: put and take away, kept in the plan, empty list stays empty", () => {
  const d = emptyData();
  let n = 0;
  const id = () => `n${++n}`;
  assert.equal(quickList(d), FIRST_QUICK);
  assert.equal(toggleQuick(d, "2026-12-24", FIRST_QUICK[1], id), true);
  assert.deepEqual(quickOn(d, "2026-12-24", "q-dinner"), { id: "n1", kind: "once", name: "회식", color: FIRST_QUICK[1].color, time: "19:00", quick: "q-dinner", day: "2026-12-24" });
  assert.equal(toggleQuick(d, "2026-12-24", FIRST_QUICK[1], id), false);
  assert.deepEqual(d.plan.items, []);
  saveQuick(d, { id: "x", name: " 치과 ", ask: true, time: "10:00", color: "#4b8bd0" });
  moveQuick(d, "x", 3);
  moveQuick(d, "x", 9);
  assert.deepEqual(quickList(d).map((q) => q.name), ["병원", "회식", "가족모임", "치과", "미용실"]);
  assert.deepEqual(quickList(d)[3], { id: "x", name: "치과", color: "#4b8bd0", ask: true });
  assert.equal(saveQuick(d, { id: "y", name: " " }), null);
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(d))).plan, d.plan);
  assert.equal(mergePlan(d.plan, { quick: [{ id: "x", name: "다른" }, { id: "z", name: "새것" }] }).quick.length, 6);
  for (const q of [...quickList(d)]) removeQuick(d, q.id);
  assert.deepEqual(quickList(normalize(JSON.parse(JSON.stringify(d)))), []);
});

test("a day's own order and a weekly event left out for one day", () => {
  const d = base();
  saveItem(d, { id: "a", kind: "week", name: "수업", dow: 4, time: "09:00", count: true });
  saveItem(d, { id: "b", kind: "once", name: "병원", day: "2026-12-24", time: "10:00" });
  saveItem(d, { id: "c", kind: "once", name: "회식", day: "2026-12-24", time: "19:00" });
  const ids = () => itemsOn(d, "2026-12-24").map((e) => e.it.id).join("");
  setOrder(d, "2026-12-24", ["c", "a", "b"]);
  assert.equal(ids(), "cab");
  saveItem(d, { id: "n", kind: "once", name: "새것", day: "2026-12-24", time: "08:00" });
  assert.equal(ids(), "cabn");
  const e = emptyData();
  readPlan(planText(d), e);
  assert.deepEqual(e.days, d.days);
  removeItem(d, "c");
  assert.deepEqual(d.days["2026-12-24"].order, ["a", "b"]);
  removeItem(d, "n");
  setOrder(d, "2026-12-24", ["a", "b"]); // by time anyway: nothing kept
  assert.deepEqual(d.days, {});
  setException(d, "2026-12-17", "a", { skip: true });
  assert.equal(itemsOn(d, "2026-12-17").length, 0);
  assert.equal(itemsOn(d, "2026-12-24")[0].n, 3); // 3rd, 10th, 24th
  assert.deepEqual(skippedOn(d, "2026-12-17").map((i) => i.id), ["a"]);
});

test("a memo stays with its event, in the calendar file too, and marks its bar", () => {
  const d = { days: {}, plan: { turns: [], items: [] } };
  saveItem(d, { id: "m1", kind: "span", name: "여행", color: "#4a8fd4", from: "2026-12-28", to: "2026-12-30", memo: "  숙소 3시\n주차 됨 " });
  saveItem(d, { id: "m2", kind: "once", name: "병원", day: "2026-12-29", memo: "   " });
  assert.equal(d.plan.items[0].memo, "숙소 3시\n주차 됨");
  assert.ok(!("memo" in d.plan.items[1]));
  const other = { days: {}, plan: { turns: [], items: [] } };
  readPlan(planText(d), other);
  assert.equal(other.plan.items[0].memo, "숙소 3시\n주차 됨");
  const { bars } = weekBars(d, monthWeeks("2026-12").at(-1));
  assert.deepEqual(bars.map((b) => [b.name, b.memo]), [["여행", true]]);
});

test("copying and moving an event: one day, a weekly one, several days", () => {
  const d = base();
  let n = 0;
  const id = () => `n${(n += 1)}`;
  const names = (day) => itemsOn(d, day).map((e) => e.it.name).join();
  saveItem(d, { id: "h", kind: "once", day: "2026-12-28", name: "병원", time: "09:00", memo: "금식" });
  saveItem(d, { id: "w", kind: "week", dow: 3, name: "수영", count: true });
  saveItem(d, { id: "s", kind: "span", from: "2026-12-30", to: "2027-01-02", name: "여행" });
  setException(d, "2026-12-28", "h", { note: "보험증" });
  const c = copyItem(d, "h", "2027-01-05", id);
  assert.deepEqual([c.day, c.time, c.memo, c.id], ["2027-01-05", "09:00", "금식", "n1"]);
  assert.equal(copyItem(d, "h", "2026-12-28", id), null, "it is already there");
  assert.equal(copyItem(d, "none", "2026-12-28", id), null);
  assert.equal(copyItem(d, "w", "2026-12-30", id), null, "a weekly event is there every week");
  assert.equal(copyItem(d, "w", "2026-12-25", id).kind, "once");
  const long = copyItem(d, "s", "2027-02-27", id);
  assert.deepEqual([long.from, long.to], ["2027-02-27", "2027-03-02"]);
  moveItem(d, "h", "2026-12-28", "2026-12-31", id);
  assert.equal(names("2026-12-28"), "");
  assert.deepEqual(itemsOn(d, "2026-12-31").map((e) => [e.it.id, e.note]), [["h", "보험증"]]);
  assert.equal(d.days["2026-12-28"]?.ex, undefined, "nothing of it stays behind");
  moveItem(d, "w", "2026-12-23", "2026-12-24", id);
  assert.deepEqual(["2026-12-16", "2026-12-23", "2026-12-24", "2026-12-30"].map(names), ["수영", "", "수영", "수영"]);
  moveItem(d, "s", "2027-01-01", "2027-01-10", id);
  assert.deepEqual(spansOn(d, "2027-01-13").map((x) => x.id), ["s"]);
  assert.equal(spansOn(d, "2027-01-01").length, 0);
});

test("copying and moving never double an event; a cancelled one stays cancelled", () => {
  const d = base();
  let n = 0;
  const id = () => `n${(n += 1)}`;
  saveItem(d, { id: "a", kind: "once", day: "2026-12-10", name: "치과", time: "09:00" });
  saveItem(d, { id: "b", kind: "once", day: "2026-12-15", name: "치과", time: "09:00" });
  assert.equal(moveItem(d, "a", "2026-12-10", "2026-12-15", id), null);
  assert.equal(itemsOn(d, "2026-12-10").length, 1, "it stays where it was");
  saveItem(d, { id: "w", kind: "week", dow: 3, name: "수영" });
  assert.ok(copyItem(d, "w", "2026-12-17", id));
  assert.equal(copyItem(d, "w", "2026-12-17", id), null);
  setException(d, "2026-12-10", "a", { x: true });
  moveItem(d, "a", "2026-12-10", "2026-12-11", id);
  assert.deepEqual(itemsOn(d, "2026-12-11").map((e) => e.x), [true]);
});
