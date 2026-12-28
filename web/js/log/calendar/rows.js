/**
 * Rows in those sheets: slide left to delete, drag to reorder.
 */
import { itemsOn, moveQuick, quickList, removeItem, removeQuick, setException, setOrder } from "../plan.js";
import { josa } from "./text.js";
import { app, same, snapshot, ui } from "./shared.js";
import { daySheet, quickSheet } from "./sheets.js";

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
export function swipeRow(e) {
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
export function moveRow(row, to, still = false) {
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

export function grabRow(e) {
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
