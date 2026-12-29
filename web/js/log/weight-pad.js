/**
 * Tapping a set's weight: − / ＋ in big buttons, the last weights used, and the same weight for
 * the sets still to do. Tapping the number itself opens the keypad.
 */
import {
  $, closeSheet, cur, esc, exName, exOf, kgText, openSheet, persist, render, sheetBody, state, toast,
} from "./core.js";
import { gymFor, gymOf } from "./gyms.js";
import { previousSets } from "./calc.js";

const STEP = 2.5;
const MAX = 999;
let pad = null; // { ei, si, editId, racks: [kg] | null }

const round = (kg) => Math.round(kg * 100) / 100;
const typed = () => {
  const v = $("wp-kg").value.trim().replace(",", ".");
  return v === "" ? null : Number(v);
};
const valid = (kg) => kg !== null && kg >= 0 && kg <= MAX;

/** One step up or down: the gym's own dumbbells when they are listed, else to the next 2.5 kg. */
export function stepKg(kg, dir, racks = null) {
  if (racks?.length) {
    const next = dir > 0 ? racks.find((x) => x > kg) : [...racks].reverse().find((x) => x < kg);
    return next ?? kg;
  }
  return Math.max(0, Math.min(MAX, round(kg + dir * STEP)));
}

/** Weights done with this exercise lately, newest first, each once. */
export function lastWeights(workouts, exId, gymId, n = 4) {
  const out = new Set();
  const list = workouts.filter((w) => w.end && (!gymId || w.gymId === gymId)).sort((a, b) => b.start - a.start);
  for (const w of list) {
    for (const e of w.exercises) if (e.exId === exId) for (const s of [...e.sets].reverse()) if (s.done && s.type !== "warmup" && s.kg > 0) out.add(s.kg);
    if (out.size >= n) break;
  }
  return [...out].slice(0, n).sort((a, b) => a - b);
}

export function openWeightPad(ei, si) {
  const w = cur();
  const entry = w?.exercises[ei];
  const s = entry?.sets[si];
  if (!s) return;
  const e = exOf(entry.exId);
  const kind = e?.kind ?? "weight";
  const gym = gymOf(w);
  const last = previousSets(state.data.workouts, entry.exId, w.id, gymFor(w, entry.exId))[si];
  pad = { ei, si, editId: state.editId, racks: e?.eq === "덤벨" && gym?.dumbbells?.length ? [...gym.dumbbells].sort((a, b) => a - b) : null };
  const start = s.kg ?? last?.kg ?? entry.sets.slice(0, si).findLast((x) => x.kg !== null)?.kg ?? null;
  const number = entry.sets.slice(0, si + 1).filter((x) => x.type !== "warmup").length;
  const later = s.type === "warmup" || state.editId ? [] : laterSets(entry, si);
  const what = { assist: "보조 무게", reps: "더한 무게" }[kind] ?? "무게";
  const chips = lastWeights(state.data.workouts, entry.exId, gymFor(w, entry.exId));
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="wp-head"><h2>${s.type === "warmup" ? "웜업" : `${number}세트`} ${what}</h2>
      <small class="muted">${esc(exName(entry.exId))}${typeof last?.kg === "number" ? ` · 지난번 ${kgText(last.kg)}kg` : ""}</small></div>
    <div class="wp-step">
      <button type="button" data-sheet="wp-down" aria-label="${pad.racks ? "한 단계 가볍게" : `${STEP}kg 줄이기`}">−</button>
      <label class="wp-num"><input id="wp-kg" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" maxlength="6" aria-label="${what} (kg), 누르면 직접 써요" value="${kgText(start)}" placeholder="0"><i>kg</i></label>
      <button type="button" data-sheet="wp-up" aria-label="${pad.racks ? "한 단계 무겁게" : `${STEP}kg 늘리기`}">＋</button>
    </div>
    <p class="wp-tip">${pad.racks ? `${esc(gym.name)}에 있는 덤벨 순서로 바뀌어요 · ` : ""}숫자를 누르면 직접 쓸 수 있어요</p>
    ${chips.length ? `<div class="wp-chips" role="group" aria-label="최근에 든 무게">${chips.map((kg) => `<button type="button" data-wp="${kg}">${kgText(kg)}</button>`).join("")}</div>` : ""}
    ${later.length ? `<label class="wp-all"><input type="checkbox" id="wp-all" ${later.every((x) => x.kg === s.kg) ? "checked" : ""}><span>남은 세트 ${later.length}개도 같은 무게로</span></label>` : ""}
    <button class="btn primary wp-ok" type="button" data-sheet="wp-ok">확인</button>`);
  const input = $("wp-kg");
  input.addEventListener("focus", () => input.select());
  input.addEventListener("input", mark);
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    apply();
  });
  mark();
}

const laterSets = (entry, si) => entry.sets.slice(si + 1).filter((x) => !x.done && x.type !== "warmup");

/** The chip of the weight that is shown. */
function mark() {
  const kg = typed();
  $("wp-kg").style.width = `${Math.max(2, $("wp-kg").value.length) + 0.3}ch`; // the number and "kg" stay together in the middle
  sheetBody.querySelectorAll("[data-wp]").forEach((b) => b.classList.toggle("on", Number(b.dataset.wp) === kg));
}
function show(kg) {
  $("wp-kg").value = kgText(kg);
  mark();
}
const step = (dir) => {
  const kg = typed();
  show(stepKg(valid(kg) ? kg : 0, dir, pad?.racks));
  navigator.vibrate?.(10);
};

function apply() {
  const kg = typed();
  if (kg !== null && !valid(kg)) return toast("무게를 확인해 주세요 (0~999kg)");
  const entry = pad && pad.editId === state.editId ? cur()?.exercises[pad.ei] : null;
  const s = entry?.sets[pad.si];
  const all = $("wp-all")?.checked;
  closeSheet();
  if (!s) return;
  for (const x of all ? [s, ...laterSets(entry, pad.si)] : [s]) x.kg = kg === null ? null : round(kg);
  persist(true);
  render();
}

sheetBody.addEventListener("click", (event) => {
  const b = event.target.closest("[data-wp]");
  if (b) show(Number(b.dataset.wp));
});
export const weightPadActions = { "wp-down": () => step(-1), "wp-up": () => step(1), "wp-ok": apply };
