/**
 * The ⋯ menu of one set: type, grip, RIR, rest, insert, delete.
 */
import { normalizeSet } from "./store.js";
import {
  SET_TYPE_LIST, TYPE_NAME, closeSheet, cur, esc, exName, exOf, kgText, openSheet, persist, render,
  restAfter, restOf, restText, state, toast,
} from "./core.js";
import { durationWheels, initWheels } from "./wheels.js";
import { GRIPS, GRIP_NAME } from "./workout-parts.js";

// ---- rest after each set ----------------------------------------------------------
/** The number shown for a set (warm-ups are not counted), as in the set rows. */
function setNumber(entry, si) {
  return entry.sets.slice(0, si + 1).filter((x) => x.type !== "warmup").length || si + 1;
}
const rirText = (rir) => (rir === null || rir === undefined ? "-" : `RIR ${rir >= 5 ? "5+" : rir} · RPE ${Math.max(5, 10 - rir)}`);

function setMenuItem(key, icon, label, value = "", danger = false) {
  return `<button class="btn action-sheet-item${danger ? " danger-item" : ""}" type="button" data-sheet="${key}">
    <span class="act-ic">${icon}</span>
    <span class="act-label">${label}${value ? `<small class="act-val">${value}</small>` : ""}</span>
    <span class="act-chev">›</span></button>`;
}

/** ⋯ on a set row: set type, grip, effort, rest after the set, delete, add one above. */
export function openSetMenu(ei, si) {
  const entry = cur()?.exercises[ei];
  const s = entry?.sets[si];
  if (!s) return;
  state.setMenu = { ei, si };
  const kind = exOf(entry.exId)?.kind ?? "weight";
  const what = kind === "time" ? (s.sec ? `${s.sec}초` : "") : [s.kg ? `${kind === "assist" ? "보조 " : ""}${kgText(s.kg)}kg` : "", s.reps ? `${s.reps}회` : ""].filter(Boolean).join(" × ");
  const sv = (d) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card">
      <div class="grow">
        <span class="eyebrow">SET OPTIONS</span>
        <h2>${esc(exName(entry.exId))} ${s.type === "warmup" ? "웜업" : `${setNumber(entry, si)}세트`}</h2>
        ${what ? `<small class="muted">${what}</small>` : ""}
      </div>
      <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">${sv('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>')}</button>
    </div>
    <div class="action-sheet-group">
      ${setMenuItem("sm-type", sv('<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>'), "세트 타입", TYPE_NAME[s.type])}
      ${kind !== "time" ? setMenuItem("sm-grip", sv('<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>'), "그립 타입", GRIP_NAME[s.grip ?? "normal"]) : ""}
      ${setMenuItem("sm-rir", sv('<path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4"/><circle cx="12" cy="12" r="3"/>'), "운동자각도", rirText(s.rir))}
      ${s.type === "warmup" ? "" : setMenuItem("sm-rest", sv('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>'), "세트별 휴식 타이머", `${restText(restAfter(entry, s))}${typeof s.rest === "number" ? " (이 세트만)" : " (기본)"}`)}
    </div>
    <div class="action-sheet-group">
      ${setMenuItem("sm-insert", sv('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'), "위에 세트 추가", "이 세트를 복사해서 바로 위에")}
    </div>
    <button class="btn danger action-sheet-danger" type="button" data-sheet="sm-delete">
      ${sv('<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>')}
      <span>이 세트 삭제</span>
    </button>`);
}

export function openSetRest(ei, si) {
  const entry = cur()?.exercises[ei];
  const s = entry?.sets[si];
  if (!s) return;
  state.setRestTarget = { ei, si, editId: state.editId };
  let chosen = restAfter(entry, s);
  openSheet(`
    <div class="row between"><h2>${setNumber(entry, si)}세트 뒤 휴식</h2><button class="btn small" type="button" data-sheet="close">닫기</button></div>
    <p class="muted small-text">이 세트를 마친 뒤 쉴 시간이에요. 위아래로 끌어서 정해요. 0분 00초는 휴식 없이 바로 다음 세트예요.</p>
    ${durationWheels(chosen)}
    <div class="row">
      <button class="btn grow" type="button" data-sheet="set-rest-after">이 세트부터 끝까지</button>
      <button class="btn primary grow" type="button" data-sheet="set-rest-one">이 세트만</button>
    </div>
    ${typeof s.rest === "number" ? `<button class="btn grow" type="button" data-sheet="set-rest-clear" style="width:100%;margin-top:8px">기본값(${restText(restOf(entry))})으로 되돌리기</button>` : ""}`);
  initWheels((t) => (chosen = t));
  state.restChoice = () => chosen;
}

function openGripSheet() {
  const s = menuSet();
  if (!s) return;
  openSheet(`
    <h2 class="type-title">그립 타입</h2>
    <div class="type-list">${GRIPS.map(([k, name, desc]) => `
      <button type="button" class="type-opt ${(s.grip ?? "normal") === k ? "on" : ""}" data-grip="${k}">
        <i class="radio"></i><span class="type-txt"><b>${name}</b><small>${desc}</small></span></button>`).join("")}</div>`);
}

function openRirSheet() {
  const s = menuSet();
  if (!s) return;
  const opts = [["", "-", "기록 안 함"], [0, "0", "더는 못 함 (RPE 10)"], [1, "1", "1개 더 가능 (RPE 9)"], [2, "2", "2개 더 가능 (RPE 8)"], [3, "3", "3개 더 가능 (RPE 7)"], [4, "4", "4개 더 가능 (RPE 6)"], [5, "5+", "5개 이상 더 가능"]];
  openSheet(`
    <h2 class="type-title">운동자각도 <small class="muted">몇 개 더 할 수 있었나요?</small></h2>
    <div class="type-list">${opts.map(([v, lab, desc]) => `
      <button type="button" class="type-opt ${String(s.rir ?? "") === String(v) ? "on" : ""}" data-rir="${v}">
        <i class="radio"></i><span class="type-badge">${lab}</span><span class="type-txt"><b>RIR ${lab}</b><small>${desc}</small></span></button>`).join("")}</div>
    <p class="legend">RIR은 세트를 끝냈을 때 남은 횟수예요. 1RM 추정에도 쓰여요.</p>`);
}

export const menuSet = () => {
  const m = state.setMenu;
  return m ? cur()?.exercises[m.ei]?.sets[m.si] ?? null : null;
};

export function setMenuAction(key) {
  const m = state.setMenu;
  const entry = m ? cur()?.exercises[m.ei] : null;
  const s = entry?.sets[m.si];
  if (!s) return closeSheet();
  switch (key) {
    case "sm-type":
      state.typeTarget = { ei: m.ei, si: m.si, editId: state.editId };
      return openSheet(`
        <h2 class="type-title">세트 타입 <small class="muted">${m.si + 1}번째 세트</small></h2>
        <div class="type-list">${SET_TYPE_LIST.map(([t, name, desc, lab]) => `
          <button type="button" class="type-opt ${s.type === t ? "on" : ""}" data-settype="${t}">
            <i class="radio"></i><span class="type-badge ${t}">${lab ?? m.si + 1}</span>
            <span class="type-txt"><b>${name}</b><small>${desc}</small></span></button>`).join("")}</div>`);
    case "sm-grip":
      return openGripSheet();
    case "sm-rir":
      return openRirSheet();
    case "sm-rest":
      return openSetRest(m.ei, m.si);
    case "sm-insert":
      entry.sets.splice(m.si, 0, normalizeSet({ ...s, done: false, doneAt: undefined, cam: undefined }));
      break;
    case "sm-delete": {
      const [set] = entry.sets.splice(m.si, 1);
      toast(`${m.si + 1}번째 세트를 지웠어요 · 여기를 누르면 되돌려요`, 4500);
      state.undoSet = { entry, si: m.si, set };
      break;
    }
  }
  state.setMenu = null;
  closeSheet();
  persist(true);
  render();
}

export function applySetRest(mode) {
  const target = state.setRestTarget;
  state.setRestTarget = null;
  const w = cur();
  const entry = target && w ? w.exercises[target.ei] : null;
  const t = state.restChoice?.() ?? 0;
  closeSheet();
  if (!entry || !entry.sets[target.si]) return;
  const sets = mode === "after" ? entry.sets.slice(target.si) : [entry.sets[target.si]];
  for (const s of sets) {
    if (mode === "clear") delete s.rest;
    else s.rest = t;
  }
  // a rest that is counting down right now for this set follows the new time
  persist(true);
  render();
  if (mode === "after" && sets.length > 1) toast(`${setNumber(entry, target.si)}세트부터 끝까지 휴식 ${restText(t)}`);
}
