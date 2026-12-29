/**
 * Words and small texts of the calendar: times, dates, which particle follows a name.
 */
import { dowOf, holidayOf } from "../plan.js";

/** The right particle after a Korean word: josa("회식", "을를") = "회식을". */
export const josa = (word, pair) => {
  const c = (word.replace(/['")\]]+$/, "").at(-1) ?? "").charCodeAt(0) - 0xac00; // the sign after it is not read out
  const last = c >= 0 && c < 11172 ? c % 28 : -1; // -1: not Hangul
  if (last < 0) return `${word}${pair === "으로" ? "(으)로" : `${pair[0]}(${pair[1]})`}`;
  if (pair === "으로") return `${word}${last && last !== 8 ? "으로" : "로"}`;
  return `${word}${last ? pair[0] : pair[1]}`;
};
export const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const timeText = (t) => {
  const h = Number(t.slice(0, 2));
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${t.slice(3)}`;
};
export const clock = (t) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)}`;
/** What stands by an event in the month: "9:00~9:50 ②". */
export const besideText = ({ it, n }) => [it.time ? `${clock(it.time)}${it.end ? `~${clock(it.end)}` : ""}` : "", n ? (CIRCLED[n - 1] ?? n) : ""].filter(Boolean).join(" ");
/** An event's own memo and that day's, one under the other. */
export const memoText = ({ it, note }) => [it.memo, note].filter(Boolean).join("\n");
export const memoField = (id, name, value, hint) => `<label class="pl-field"><span>${name}</span><textarea id="${id}" class="field pl-memo" maxlength="300" rows="2" placeholder="${hint}">${esc(value || "")}</textarea></label>`;
export const dayText = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일 (${DOW[dowOf(day)]})`;
export const monthText = (m) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`;
export const red = (day) => dowOf(day) === 0 || holidayOf(day);
