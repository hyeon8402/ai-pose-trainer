/**
 * Gyms (a folder is a gym): where a workout was done, and the small questions asked in a dialog
 * (pick one, type a name).
 */
import { GYM_SCOPED_EQ } from "./calc.js";
import { GEAR_NEEDS } from "./catalog.js";
import { mediaUrl } from "./media.js";
import {
  FOLDER_SVG, esc, exOf, folderColor, folderIcon, folders, persist, render, state, toast,
} from "./core.js";

// ---- gyms: a folder is a gym; a workout remembers where it was done ----------------
export const gymOf = (w) => (w?.gymId ? folders().find((f) => f.id === w.gymId) ?? null : null);
/** Machines / cables: their numbers are compared within one gym. */
export const gymScoped = (exId) => GYM_SCOPED_EQ.includes(exOf(exId)?.eq);
/** The gym to narrow an exercise's history to inside workout w (null = all gyms). */
export const gymFor = (w, exId) => (gymScoped(exId) && gymOf(w) ? w.gymId : null);
/** A new workout starts at the last gym used. */
export const gymInit = () => {
  const id = state.data.settings.lastGym;
  return id && folders().some((f) => f.id === id) ? { gymId: id } : {};
};
export function setGym(w, id) {
  if (!w) return;
  if (id) w.gymId = id;
  else delete w.gymId;
  if (!w.end) state.data.settings.lastGym = id || null;
}
/** The machine a gym has for this exercise ({ gear, name, photo url }), if one was noted. */
export const MACHINE_GEAR = (g) => g.startsWith("m-") || g === "cable";
export function machineFor(f, exId) {
  if (!f?.machines) return null;
  const g = (GEAR_NEEDS[exId] || []).find(MACHINE_GEAR);
  const m = g && f.machines[g];
  if (!m) return null;
  return { gear: g, name: m.name || "", photo: m.photo ? mediaUrl(`m:${f.id}:${g}`) : null };
}
export const gymChip = (w) => {
  const f = gymOf(w);
  return `<button type="button" class="gym-chip ${f ? "" : "none"}" data-action="gym" ${f ? `style="--fc:${esc(folderColor(f))}"` : ""}>
    <span class="gym-pin">${f ? folderIcon(f) : "📍"}</span>${f ? esc(f.name) : "헬스장 고르기"}<i>▾</i></button>`;
};

/** Pick one of a few options in an app-styled dialog; resolves the value or undefined. */
function askPick({ title, desc = "", options, current }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dialog";
    d.innerHTML = `<div class="ask-inner"><h2>${esc(title)}</h2>${desc ? `<p class="ask-desc">${esc(desc)}</p>` : ""}
      <div class="ask-list">${options.map((o, i) => `<button type="button" class="ask-opt ${o.v === current ? "on" : ""}" data-i="${i}">${o.icon ?? ""}<span>${esc(o.label)}</span>${o.v === current ? "<b>✓</b>" : ""}</button>`).join("")}</div>
      <div class="ask-actions one"><button type="button" class="btn ask-cancel">닫기</button></div></div>`;
    document.body.append(d);
    let result;
    d.querySelectorAll(".ask-opt").forEach((b) => b.addEventListener("click", () => { result = options[Number(b.dataset.i)].v; d.close(); }));
    d.querySelector(".ask-cancel").addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    d.showModal();
  });
}

export async function chooseGym(w) {
  if (!w) return;
  if (!folders().length) return toast("종목 관리(⚙)에서 '＋ 폴더'로 헬스장을 먼저 만들어 주세요");
  const v = await askPick({
    title: "어느 헬스장인가요?",
    desc: "머신·케이블 기록은 헬스장별로 따로 쌓여요 (기계마다 무게 느낌이 달라서).",
    options: [...folders().map((f) => ({ v: f.id, label: f.name, icon: folderIcon(f) })), { v: "", label: "정하지 않음" }],
    current: w.gymId ?? "",
  });
  if (v === undefined) return;
  setGym(w, v);
  persist(true);
  render();
}

/**
 * Ask for a short text in an app-styled dialog. Resolves { text, color } or null (취소, back, outside tap).
 * `colors` adds a colour row (folders).
 */
export function askText({ title, desc = "", value = "", placeholder = "", max = 15, ok = "확인", allowEmpty = false, colors = null, color = null, icon = "", remove = "" }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dialog";
    let picked = color || colors?.[0] || null;
    d.innerHTML = `<form method="dialog" class="ask-inner">
      <h2>${icon ? `<span class="ask-ic" style="color:${esc(picked || "")}">${icon}</span>` : ""}${esc(title)}</h2>
      ${desc ? `<p class="ask-desc">${esc(desc)}</p>` : ""}
      <div class="ask-field"><input type="text" maxlength="${max}" placeholder="${esc(placeholder)}" value="${esc(value)}" enterkeyhint="done" autocomplete="off">
        <button type="button" class="ask-clear" aria-label="지우기">✕</button></div>
      <div class="ask-count"><span>0</span> / ${max}자</div>
      ${colors ? `<div class="ask-colors"><span>폴더 색상</span><div>${colors.map((c) => `<button type="button" class="ask-color${c === picked ? " on" : ""}" data-c="${c}" style="--c:${c}" aria-label="색 ${c}">${FOLDER_SVG}</button>`).join("")}</div></div>` : ""}
      <div class="ask-actions"><button type="button" class="btn ask-cancel">취소</button><button type="submit" class="btn primary ask-ok">${esc(ok)}</button></div>
      ${remove ? `<button type="button" class="ask-remove">${esc(remove)}</button>` : ""}
    </form>`;
    document.body.append(d);
    const input = d.querySelector("input"), okBtn = d.querySelector(".ask-ok"), count = d.querySelector(".ask-count span");
    const sync = () => {
      count.textContent = [...input.value].length;
      d.querySelector(".ask-clear").hidden = !input.value;
      okBtn.disabled = !allowEmpty && !input.value.trim();
    };
    let result = null;
    input.addEventListener("input", sync);
    d.querySelector(".ask-clear").addEventListener("click", () => { input.value = ""; sync(); input.focus(); });
    d.querySelector(".ask-cancel").addEventListener("click", () => d.close());
    d.querySelector(".ask-remove")?.addEventListener("click", () => { result = { remove: true }; d.close(); });
    d.querySelectorAll(".ask-color").forEach((b) => b.addEventListener("click", () => {
      picked = b.dataset.c;
      d.querySelectorAll(".ask-color").forEach((x) => x.classList.toggle("on", x === b));
      const ic = d.querySelector(".ask-ic");
      if (ic) ic.style.color = picked;
    }));
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.querySelector("form").addEventListener("submit", (e) => {
      if (okBtn.disabled) return e.preventDefault();
      result = { text: input.value.trim(), color: picked };
    });
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    sync();
    d.showModal();
    setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 50);
  });
}
