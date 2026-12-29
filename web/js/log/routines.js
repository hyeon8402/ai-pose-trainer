/**
 * Saved routines: the editor sheet.
 */
import { MUSCLES } from "./catalog.js";
import { newId } from "./store.js";
import { $, closeSheet, esc, exName, exOf, guardSheet, openSheet, persist, render, state, thumb, toast } from "./core.js";

/** Anything in the routine being made or changed that is not saved? */
export const routineChanged = () => {
  const d = state.routineDraft;
  return Boolean(d) && JSON.stringify([$("routine-name")?.value ?? d.name, d.exIds]) !== state.routineBefore;
};

// ---- routines -----------------------------------------------------------------
export function openRoutineEditor(id) {
  if (id !== undefined) {
    const r = id ? state.data.routines.find((x) => x.id === id) : null;
    state.routineDraft = r ? { id: r.id, name: r.name, exIds: [...r.exIds] } : { id: null, name: "", exIds: [] };
    state.routineBefore = JSON.stringify([state.routineDraft.name, state.routineDraft.exIds]);
  }
  const d = state.routineDraft;
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card">
      <div class="grow">
        <span class="eyebrow">${d.id ? "ROUTINE EDITOR" : "NEW ROUTINE"}</span>
        <h2>${d.id ? "루틴 수정" : "새 루틴 만들기"}</h2>
      </div>
      <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div class="routine-field-box">
      <label class="routine-field-label" for="routine-name">루틴 이름</label>
      <input type="text" id="routine-name" placeholder="예: 가슴·삼두 날, 하체 루틴" maxlength="30" value="${esc(d.name)}">
    </div>
    <div class="row between">
      <span class="routine-sec-lbl">구성 운동</span>
      <span class="count-pill">${d.exIds.length}종목</span>
    </div>
    <div class="routine-list">${d.exIds.length
      ? d.exIds.map((exId, i) => {
          const exObj = exOf(exId);
          const mTxt = exObj ? exObj.primary.map((m) => MUSCLES[m]?.name ?? m).join(" · ") : "";
          return `<div class="routine-item">
            <span class="r-num">${i + 1}</span>
            ${thumb(exObj)}
            <div class="grow r-meta">
              <b>${esc(exName(exId))}</b>
              ${mTxt ? `<small class="muted">${esc(mTxt)}</small>` : ""}
            </div>
            <div class="r-ctrls">
              <button class="btn small r-act" type="button" data-rmove="${i}:-1" ${i === 0 ? "disabled" : ""} aria-label="위로">↑</button>
              <button class="btn small r-act" type="button" data-rmove="${i}:1" ${i === d.exIds.length - 1 ? "disabled" : ""} aria-label="아래로">↓</button>
              <button class="btn small danger r-act r-del" type="button" data-rremove="${i}" aria-label="빼기">✕</button>
            </div>
          </div>`;
        }).join("")
      : `<div class="routine-empty-box">아직 담은 운동이 없어요.<br><small class="muted">아래 '＋ 운동 추가'로 종목을 담아 보세요.</small></div>`}</div>
    <button class="btn add-custom routine-pick-btn" type="button" data-sheet="routine-pick"><span>+</span> 운동 추가</button>
    <button class="btn primary routine-save-btn" type="button" data-sheet="routine-save">루틴 저장</button>
    ${d.id ? `<button class="btn danger action-sheet-danger" type="button" data-sheet="routine-delete">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
      <span>루틴 삭제</span>
    </button>` : ""}`);
  guardSheet(routineChanged);
}

export function saveRoutine() {
  const d = state.routineDraft;
  d.name = $("routine-name").value.trim();
  if (!d.name) return toast("루틴 이름을 입력해 주세요");
  if (!d.exIds.length) return toast("운동을 하나 이상 담아 주세요");
  state.data.routines = state.data.routines || [];
  const existing = state.data.routines.find((r) => r.id === d.id);
  if (existing) Object.assign(existing, { name: d.name, exIds: d.exIds });
  else state.data.routines.push({ id: newId(), name: d.name, exIds: d.exIds });
  persist(true);
  closeSheet();
  render();
  toast("루틴을 저장했어요");
}
