/**
 * What every part of the calendar shares: `app` (the log around it, see calendar-tab.js) and `ui`
 * (month, zoom, open form, stamp, undo steps).
 */
import { keyOf } from "../plan.js";
import { picture, undoStep } from "../undo.js";
import { esc } from "./text.js";

export let app; // { view, sheet, sheetBody, openSheet, closeSheet, data(), changed(), toast, openRecords(day) }
export const setApp = (a) => {
  app = a;
};
const ZOOM_KEY = "ai-pose-trainer.calendarZoom";
export const MAX_ZOOM = 1.6;
const readZoom = () => {
  try {
    return Math.min(MAX_ZOOM, Math.max(0, Number(localStorage.getItem(ZOOM_KEY) ?? 1)));
  } catch (_error) {
    return 1;
  }
};
// zoom 0 = the whole month on the screen, whatever its width (placeCalendar)
export const ui = { month: keyOf(new Date()).slice(0, 7), day: null, form: null, zoom: readZoom(), at: null, stamp: null, undo: [], quickForm: null };
export const keepZoom = () => {
  try {
    localStorage.setItem(ZOOM_KEY, ui.zoom.toFixed(3));
  } catch (_error) {
    /* only for this time */
  }
};

/**
 * Two fingers on a box that scrolls: zoom around the point between them (and move with it).
 * apply(zoom) redraws the content at that size; one finger scrolls as always.
 */
export function pinch(box, { get, apply, min, max, end = () => {} }) {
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
export const same = (kind, id) => ui.stamp?.kind === kind && ui.stamp?.id === id;

export const snapshot = () => picture(app.data());
/** Remember what just changed since `before`, for 되돌리기. */
export const keepStep = (before) => {
  ui.undo = [...ui.undo.slice(-29), { before, after: snapshot(), of: app.data() }];
};
/** Take back one step, unless a backup or another page has replaced the whole data since. */
export const restore = (step) => step.of === app.data() && undoStep(step.of, step);

/** What a swipe just deleted from this list: { at, html } to show in its place, once. */
export function takeGone(list) {
  const g = ui.gone?.list === list ? ui.gone : null;
  ui.gone = null;
  ui.back = g;
  return g && { at: g.at, html: `<div class="pl-gone"><span class="grow">${esc(g.text)}</span><button class="btn small" type="button" data-pl="gone-back">되돌리기</button></div>` };
}
