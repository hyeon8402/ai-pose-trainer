/**
 * Date and time fields of the calendar's sheets.
 */
import { addDays, dateOf, dowOf } from "../plan.js";
import { DOW, timeText } from "./text.js";

/**
 * 시작 | 끝: each opens its list of hours and minutes right below. The values are in two hidden
 * inputs with the given ids ("" = none), read like any other field.
 */
export function timePair(startId, endId, start = "", end = "") {
  const one = (which, id, name, v) => `<button type="button" class="pl-tbtn" data-tp="${which}" aria-expanded="false"><small>${name}</small><b>${v ? timeText(v) : "없음"}</b></button><input type="hidden" id="${id}" data-tv="${which}" value="${v}">`;
  return `<div class="pl-tpair">${one("start", startId, "시작 시간", start || "")}${one("end", endId, "끝나는 시간", end || "")}<div class="pl-drop" hidden></div></div>`;
}

/**
 * A date as our own text (the browser's field is wider than half the screen with large letters);
 * the real field lies over it unseen, so a tap opens the phone's date picker.
 */
const dateText = (day) => (day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8))} (${DOW[dowOf(day)]})` : "고르기");
export const dateField = (id, name, day) => `<label class="pl-tbtn pl-date"><small>${name}</small><b>${dateText(day)}</b><input id="${id}" type="date" value="${day}" data-was="${day}" aria-label="${name}"></label>`;

export function onDate(input) {
  const show = (x) => (x.previousElementSibling.textContent = dateText(x.value));
  const other = document.getElementById({ "pf-from": "pf-to", "pf-to": "pf-from" }[input.id]);
  if (other && input.value && other.value) {
    const days = Math.round((dateOf(other.value) - dateOf(input.dataset.was || input.value)) / 864e5);
    // the first day moved: the last one goes along; the last day before the first: they meet
    if (input.id === "pf-from" && input.dataset.was) other.value = addDays(input.value, Math.max(0, days));
    else if (input.id === "pf-to" && input.value < other.value) other.value = input.value;
    other.dataset.was = other.value;
    show(other);
  }
  input.dataset.was = input.value;
  show(input);
}

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const toTime = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function onTimePair(e) {
  const pair = e.target.closest(".pl-tpair");
  if (!pair) return;
  const drop = pair.querySelector(".pl-drop");
  const val = (which) => pair.querySelector(`[data-tv="${which}"]`);
  const show = () => {
    for (const which of ["start", "end"]) pair.querySelector(`[data-tp="${which}"] b`).textContent = val(which).value ? timeText(val(which).value) : "없음";
  };
  const open = (which) => {
    drop.hidden = !which;
    drop.dataset.for = which || "";
    for (const b of pair.querySelectorAll("[data-tp]")) b.setAttribute("aria-expanded", String(b.dataset.tp === which));
    if (!which) return;
    const v = val(which).value;
    const cell = (kind, n, text) => `<button type="button" data-th="${kind}" data-n="${n}">${text}</button>`;
    drop.innerHTML = `<button type="button" class="pl-tnone" data-th="none">시간 없음</button>
      <div class="pl-tcols"><div class="pl-tcol">${Array.from({ length: 24 }, (_, h) => cell("h", h, `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시`)).join("")}</div>
      <div class="pl-tcol">${Array.from({ length: 12 }, (_, k) => cell("m", k * 5, `${String(k * 5).padStart(2, "0")}분`)).join("")}</div></div>`;
    mark(v);
    // the list starts at what is chosen; else at the start time (for the end), else at 9
    const from = v || (which === "end" && val("start").value) || "09:00";
    const [hours, mins] = drop.querySelectorAll(".pl-tcol");
    hours.scrollTop = hours.children[Number(from.slice(0, 2))].offsetTop;
    mins.scrollTop = v ? mins.children[Math.floor(Number(v.slice(3)) / 5)].offsetTop : 0;
    drop.scrollIntoView({ block: "nearest" });
  };
  const mark = (v) => {
    for (const b of drop.querySelectorAll("[data-th]")) b.classList.toggle("on", v ? (b.dataset.th === "h" ? Number(v.slice(0, 2)) : Number(v.slice(3))) === Number(b.dataset.n) : b.dataset.th === "none");
  };
  const tab = e.target.closest("[data-tp]");
  if (tab) return open(drop.dataset.for === tab.dataset.tp ? null : tab.dataset.tp);
  const pick = e.target.closest("[data-th]");
  if (!pick) return;
  const which = drop.dataset.for;
  const old = val(which).value;
  const { th, n } = pick.dataset;
  const next = th === "none" ? "" : th === "h" ? `${String(n).padStart(2, "0")}:${old ? old.slice(3) : "00"}` : `${old ? old.slice(0, 2) : (which === "end" && val("start").value.slice(0, 2)) || "09"}:${String(n).padStart(2, "0")}`;
  val(which).value = next;
  if (which === "start") {
    // the end moves along, so the event stays as long as it was; no end without a start
    const end = val("end");
    if (!next) end.value = "";
    else if (old && end.value) end.value = toTime((toMin(end.value) - toMin(old) + toMin(next) + 1440) % 1440);
  }
  show();
  mark(next);
  if (th !== "h") open(null); // the minute is the last thing picked
}
