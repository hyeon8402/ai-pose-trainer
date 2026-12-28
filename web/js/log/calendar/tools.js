/**
 * 복사 · 옮기기 · 삭제 (from the + menu): tap an event in the month, then the day it goes to.
 * ui.stamp = { tool, id, day, long, made: { day: copy's id }, said } while one is on.
 */
import { askConfirm } from "../../ask.js";
import { copyItem, itemsOn, moveItem, removeItem, spansOn } from "../plan.js";
import { newId } from "../store.js";
import { dayText, esc, josa } from "./text.js";
import { app, keepStep, snapshot, ui } from "./shared.js";
import { barKey } from "./month.js";
import { head, whenText, wipeSheet } from "./sheets.js";

export function startTool(tool) {
  ui.stamp = { tool, id: null, made: {} };
  app.changed(false);
}

/** The bar under the finger. Taps go through bars to the day below, which says which day was meant. */
const barAt = ({ clientX: x, clientY: y }) =>
  [...app.view.querySelectorAll("[data-bar]")].find((el) => {
    const r = el.getBoundingClientRect();
    return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  })?.dataset.bar;

/** A day was tapped, perhaps right on an event. */
export function toolDay(day, event) {
  const s = ui.stamp;
  if (s.id && day === s.day) return startTool(s.tool); // the picked one again: pick another
  if (s.id) return s.tool === "copy" ? putCopy(day) : putMoved(day);
  const id = event.target.closest("[data-item]")?.dataset.item;
  if (id) return pickItem(id, day);
  const data = app.data();
  const all = [...spansOn(data, day), ...itemsOn(data, day).map((e) => e.it)];
  if (!all.length) return app.toast("이날은 일정이 없어요");
  const bar = barAt(event);
  const one = all.length === 1 ? all[0] : bar && all.find((it) => barKey(it) === bar);
  if (one) return pickItem(one.id, day);
  // beside the events, or on "+3": ask which one
  ui.day = day;
  app.openSheet(`${head("어느 일정이에요?", dayText(day))}
    ${all.map((it) => `<button type="button" class="pl-row" style="--c:${it.color}" data-pl="tool-pick" data-id="${it.id}"><span class="grow"><b>${esc(it.name)}</b><small>${esc(whenText(it))}</small></span></button>`).join("")}`);
}

export async function pickItem(id, day) {
  const it = app.data().plan.items.find((i) => i.id === id);
  if (!it) return;
  if (ui.stamp.tool !== "delete") {
    Object.assign(ui.stamp, { id, day, long: it.kind === "span", said: "" });
    return app.changed(false);
  }
  ui.day = day;
  if (it.kind === "week") return wipeSheet(it, "");
  const when = it.kind === "span" ? `${dayText(it.from)}부터 ${dayText(it.to)}까지 모두 사라져요. ` : "";
  if (!(await askConfirm(`${it.kind === "span" ? "" : `${dayText(day)} `}'${it.name}' 일정을 지울까요? ${when}완료를 누르기 전에는 되돌릴 수 있어요.`))) return;
  if (ui.stamp?.tool !== "delete") return;
  const before = snapshot();
  removeItem(app.data(), id);
  keepStep(before);
  ui.stamp.said = `${esc(josa(it.name, "을를"))} 지웠어요`;
  app.changed();
}

const gone = () => {
  app.toast("그 일정이 없어졌어요. 다시 골라 주세요");
  startTool(ui.stamp.tool);
};
const there = (id) => app.data().plan.items.find((i) => i.id === id);

function putCopy(day) {
  const s = ui.stamp;
  if (!there(s.id)) return gone();
  const before = snapshot();
  if (there(s.made[day])) {
    removeItem(app.data(), s.made[day]); // the same day again takes the copy back
    delete s.made[day];
  } else {
    const made = copyItem(app.data(), s.id, day, newId);
    if (!made) return app.toast("이날에는 이미 있어요");
    s.made[day] = made.id;
  }
  keepStep(before);
  navigator.vibrate?.(15);
  app.changed();
}

function putMoved(day) {
  const s = ui.stamp;
  if (!there(s.id)) return gone();
  const before = snapshot();
  const moved = moveItem(app.data(), s.id, s.day, day, newId);
  if (!moved) return app.toast("이날에는 이미 있어요");
  keepStep(before);
  ui.stamp = { tool: "move", id: null, made: { [day]: moved.id }, said: `${dayText(day)}로 옮겼어요` };
  navigator.vibrate?.(15);
  app.changed();
}
