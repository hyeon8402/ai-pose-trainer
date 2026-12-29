/**
 * Swipes and drags on the main screen: next exercise, copy or delete a set, reorder.
 */
import { josa } from "./calendar/text.js";
import { askConfirm } from "../ask.js";
import { normalizeSet } from "./store.js";
import { $, active, cur, exName, persist, render, state, toast, view } from "./core.js";
import { readRow } from "./workout-actions.js";
import { showExercise } from "./exercise-info.js";

// swipe left/right on the focus screen to move between exercises
let touch = null;
view.addEventListener("touchstart", (event) => {
  touch = state.focus !== null && !event.target.closest("input, select, textarea, .dashes, .swipe-wrap") ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
}, { passive: true });
view.addEventListener("touchend", (event) => {
  if (!touch || state.focus === null || state.tab !== "workout") return;
  const dx = event.changedTouches[0].clientX - touch.x;
  const dy = event.changedTouches[0].clientY - touch.y;
  touch = null;
  const w = active();
  if (!w || Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
  const next = state.focus + (dx < 0 ? 1 : -1);
  if (next < 0 || next >= w.exercises.length) return;
  state.focus = next;
  render();
  window.scrollTo(0, 0);
}, { passive: true });

// ---- swipe a set row: → adds a set below it (copy), ← deletes it ----------------
const SWIPE_AT = 80; // px
let rowSwipe = null;
let swipeClickBlock = 0;
view.addEventListener("click", (event) => {
  if (Date.now() < swipeClickBlock) {
    event.stopPropagation();
    event.preventDefault();
  }
}, { capture: true });
// tap the toast after deleting a set to put it back
$("toast").addEventListener("click", () => {
  if (state.undoFn) {
    const fn = state.undoFn;
    state.undoFn = null;
    fn();
    persist(true);
    render();
    return toast("되돌렸어요");
  }
  const u = state.undoSet;
  if (!u) return;
  state.undoSet = null;
  u.entry.sets.splice(Math.min(u.si, u.entry.sets.length), 0, u.set);
  persist(true);
  render();
  toast("되돌렸어요");
});
view.addEventListener("touchstart", (event) => {
  const row = event.target.closest(".swipe-wrap .set-row");
  rowSwipe = row ? { row, x: event.touches[0].clientX, y: event.touches[0].clientY, dx: 0, on: false, dead: false } : null;
}, { passive: true });
view.addEventListener("touchmove", (event) => {
  const g = rowSwipe;
  if (!g || g.dead) return;
  const dx = event.touches[0].clientX - g.x;
  const dy = event.touches[0].clientY - g.y;
  if (!g.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (g.dead = true); // scrolling
    if (Math.abs(dx) < 12) return;
    g.on = true;
    g.row.classList.add("swiping");
    document.activeElement?.blur?.();
  }
  event.preventDefault();
  g.dx = Math.max(-140, Math.min(140, dx));
  g.row.style.transform = `translateX(${g.dx}px)`;
  const wrap = g.row.parentElement;
  wrap.classList.toggle("go-add", g.dx >= SWIPE_AT);
  wrap.classList.toggle("go-del", g.dx <= -SWIPE_AT);
  wrap.classList.toggle("dir-add", g.dx > 0);
  wrap.classList.toggle("dir-del", g.dx < 0);
}, { passive: false });
view.addEventListener("touchend", () => {
  const g = rowSwipe;
  rowSwipe = null;
  if (!g || !g.on) return;
  g.row.classList.remove("swiping");
  g.row.style.transform = "";
  const wrap = g.row.parentElement;
  wrap.classList.remove("go-add", "go-del", "dir-add", "dir-del");
  // a swipe is not a tap: ignore a click that follows right away (✓ or a box under the finger)
  swipeClickBlock = Date.now() + 400;
  if (Math.abs(g.dx) < SWIPE_AT) return;
  const w = cur();
  const entry = w?.exercises[Number(g.row.dataset.ei)];
  const si = Number(g.row.dataset.si);
  if (!entry || !entry.sets[si]) return;
  try {
    localStorage.setItem("ai-pose-trainer.swipeUsed", "1"); // the "밀면 추가·삭제" tip has done its job
  } catch (_e) {}
  if (g.dx > 0) {
    const from = entry.sets[si];
    readRow(g.row, from);
    entry.sets.splice(si + 1, 0, normalizeSet({ ...from, done: false, doneAt: undefined, cam: undefined, type: from.type === "warmup" ? "normal" : from.type }));
    navigator.vibrate?.(15);
    toast(`${si + 2}번째에 세트를 추가했어요`);
  } else {
    const removed = entry.sets.splice(si, 1)[0];
    navigator.vibrate?.(25);
    toast(`${si + 1}번째 세트를 지웠어요 · 여기를 누르면 되돌려요`, 4500);
    state.undoSet = { entry, si, set: removed };
  }
  persist(true);
  render();
});
view.addEventListener("touchcancel", () => {
  if (rowSwipe?.on) {
    rowSwipe.row.style.transform = "";
    rowSwipe.row.classList.remove("swiping");
  }
  rowSwipe = null;
});

// ---- swipe an exercise in the list: ← takes it out, → shows its info ----------
let ovSwipe = null;
view.addEventListener("touchstart", (event) => {
  const row = event.target.closest(".ov-swipe .ov-row");
  ovSwipe = row && !event.target.closest(".drag-handle") ? { row, x: event.touches[0].clientX, y: event.touches[0].clientY, dx: 0, on: false, dead: false } : null;
}, { passive: true });
view.addEventListener("touchmove", (event) => {
  const g = ovSwipe;
  if (!g || g.dead) return;
  const dx = event.touches[0].clientX - g.x;
  const dy = event.touches[0].clientY - g.y;
  if (!g.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (g.dead = true);
    if (Math.abs(dx) < 12) return;
    g.on = true;
    g.row.classList.add("swiping");
  }
  event.preventDefault();
  g.dx = Math.max(-140, Math.min(140, dx));
  g.row.style.transform = `translateX(${g.dx}px)`;
  const wrap = g.row.parentElement;
  wrap.classList.toggle("dir-info", g.dx > 0);
  wrap.classList.toggle("dir-del", g.dx < 0);
  wrap.classList.toggle("go-info", g.dx >= SWIPE_AT);
  wrap.classList.toggle("go-del", g.dx <= -SWIPE_AT);
}, { passive: false });
const endOvSwipe = async () => {
  const g = ovSwipe;
  ovSwipe = null;
  if (!g || !g.on) return;
  g.row.classList.remove("swiping");
  g.row.style.transform = "";
  g.row.parentElement.classList.remove("dir-del", "dir-info", "go-del", "go-info");
  swipeClickBlock = Date.now() + 400;
  if (Math.abs(g.dx) < SWIPE_AT) return;
  const w = cur();
  const ei = Number(g.row.dataset.ei);
  const entry = w?.exercises[ei];
  if (!entry) return;
  if (g.dx > 0) return showExercise(entry.exId); // → 정보, ← 빼기 (same sides as the set rows: ← removes)
  if (entry.sets.some((x) => x.done) && !(await askConfirm(`${exName(entry.exId)}에 완료한 세트가 있어요. 그래도 뺄까요?`))) return;
  w.exercises.splice(ei, 1);
  if (state.focus !== null && state.focus >= w.exercises.length) state.focus = null;
  navigator.vibrate?.(25);
  persist(true);
  render();
  toast(`${josa(exName(entry.exId), "을를")} 뺐어요 · 여기를 누르면 되돌려요`, 4500);
  state.undoFn = () => w.exercises.splice(Math.min(ei, w.exercises.length), 0, entry);
};
view.addEventListener("touchend", endOvSwipe);
view.addEventListener("touchcancel", () => {
  if (ovSwipe?.on) {
    ovSwipe.row.style.transform = "";
    ovSwipe.row.classList.remove("swiping");
    ovSwipe.row.parentElement.classList.remove("dir-del", "dir-info", "go-del", "go-info");
  }
  ovSwipe = null;
});

// ---- drag ⋯ on the exercise list to change the order ----------------------------
let rowDrag = null;
view.addEventListener("pointerdown", (event) => {
  const handle = event.target.closest(".ov-row .drag-handle");
  if (!handle) return;
  const row = handle.closest(".ov-swipe");
  rowDrag = { row, handle, id: event.pointerId, y: event.clientY, on: false, from: Number(row.dataset.ei), to: Number(row.dataset.ei) };
});
view.addEventListener("pointermove", (event) => {
  const g = rowDrag;
  if (!g || event.pointerId !== g.id) return;
  const dy = event.clientY - g.y;
  if (!g.on) {
    if (Math.abs(dy) < 8) return;
    g.on = true;
    g.handle.setPointerCapture?.(event.pointerId);
    g.rows = [...g.row.parentElement.querySelectorAll(".ov-swipe")];
    g.mids = g.rows.map((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; });
    g.h = g.row.getBoundingClientRect().height + 2;
    g.row.classList.add("dragging");
    navigator.vibrate?.(10);
  }
  event.preventDefault();
  g.row.style.transform = `translateY(${dy}px)`;
  const mid = g.mids[g.from] + dy;
  let to = g.from;
  while (to < g.rows.length - 1 && mid > g.mids[to + 1]) to++;
  while (to > 0 && mid < g.mids[to - 1]) to--;
  g.to = to;
  // slide the others out of the way
  g.rows.forEach((r, i) => {
    if (r === g.row) return;
    const shift = g.from < to && i > g.from && i <= to ? -g.h : g.from > to && i < g.from && i >= to ? g.h : 0;
    r.style.transform = shift ? `translateY(${shift}px)` : "";
  });
});
const endRowDrag = (event) => {
  const g = rowDrag;
  if (!g || (event && event.pointerId !== g.id)) return;
  rowDrag = null;
  if (!g.on) return; // a plain tap: the click opens the menu
  g.rows.forEach((r) => (r.style.transform = ""));
  g.row.classList.remove("dragging");
  swipeClickBlock = Date.now() + 400; // the click after a drag must not open the menu
  const w = cur();
  if (!w || g.to === g.from) return;
  const [moved] = w.exercises.splice(g.from, 1);
  w.exercises.splice(g.to, 0, moved);
  if (state.focus === g.from) state.focus = g.to;
  persist(true);
  render();
};
view.addEventListener("pointerup", endRowDrag);
view.addEventListener("pointercancel", endRowDrag);
