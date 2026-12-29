/**
 * Adding, editing, hiding and deleting an exercise.
 */
import { askConfirm } from "../ask.js";
import { EQUIPMENT, MUSCLES, builtInExercise, partFor } from "./catalog.js";
import { mediaUrl, putMedia } from "./media.js";
import { newId } from "./store.js";
import {
  $, ICON, esc, exList, exOf, folders, openSheet, persist, render, state, thumb, toast,
} from "./core.js";
import { openPicker, usage } from "./picker.js";
import { openManage } from "./manage.js";

const KINDS = [["weight", "무게 × 횟수"], ["assist", "보조 무게 × 횟수"], ["reps", "오직 횟수만"], ["time", "오직 시간만"]];

/**
 * Form for a new exercise (id null) or an existing one, laid out like the custom-exercise
 * screen: motion picture on top, then name, category, record type and muscles. Opening it
 * again with no id argument redraws the form being edited (after picking a motion etc.).
 */
export function openExerciseForm(id, from = "manage") {
  if (id !== undefined) {
    const e = id ? exOf(id) : null;
    state.form = {
      id,
      from,
      pendingMedia: null,
      panel: null,
      values: {
        name: e?.name ?? "",
        eq: e?.eq ?? (state.pickEq !== "전체" ? state.pickEq : "기타"),
        kind: e?.kind ?? "weight",
        primary: [...(e?.primary ?? [])],
        secondary: [...(e?.secondary ?? [])],
        imgFrom: e?.imgFrom ?? null,
        folders: folders().filter((f) => (id ? f.exIds.includes(id) : [state.pickPart, from === "manage" ? state.managePart : ""].includes(`f:${f.id}`))).map((f) => f.id),
      },
    };
  }
  const { id: fid, values: v, panel } = state.form;
  const e = fid ? exOf(fid) : null;
  const original = fid ? builtInExercise(fid) : null;
  const used = fid ? usage().get(fid) || 0 : 0;
  const names = (ms) => ms.map((m) => MUSCLES[m]?.name ?? m).join(", ");
  const draft = { id: fid, img: original?.img, imgFrom: v.imgFrom };
  const hasPicture = (fid && mediaUrl(fid)) || v.imgFrom || original?.img || state.form.pendingMedia;
  const picture = state.form.pendingMedia
    ? `<span class="thumb motion-pic"><img src="${URL.createObjectURL(state.form.pendingMedia)}" alt=""></span>`
    : hasPicture ? thumb(draft, "thumb motion-pic") : `<span class="motion-empty"><b>＋</b>사진·모션 추가</span>`;
  // ⋯ menu: the rarely used and the hard-to-undo (restore defaults, delete)
  const menu = [];
  if (fid && original && e.edited) menu.push(`<button type="button" class="opt" data-sheet="restore"><i class="ic">↺</i>기본값으로 되돌리기</button>`);
  if (fid && e.mine) menu.push(`<button type="button" class="opt danger" data-sheet="delete-exercise"><i class="ic">🗑</i>이 운동 삭제</button>`);
  const hideBtn = !fid ? "" : e.hidden
    ? `<button class="btn ghost-wide" type="button" data-sheet="unhide">${ICON.eye}다시 보이기</button>`
    : original ? `<button class="btn ghost-wide" type="button" data-sheet="hide">${ICON.eyeOff}숨기기</button>` : "";
  const card = (panelKey, icon, label, value, empty) => `<button type="button" class="field-card ${empty ? "empty" : ""}" data-panel="${panelKey}">
      <span class="fc-label">${icon}${label}</span><span class="fc-value">${value}</span><span class="fc-chev">›</span></button>`;

  // bottom list for the field being chosen
  const radio = (list, current, key) =>
    list.map(([val, text]) => `<button type="button" class="opt ${val === current ? "on" : ""}" data-opt="${key}" data-v="${esc(val)}"><i></i>${text}</button>`).join("");
  const checks = (key, chosen) =>
    Object.entries(MUSCLES).map(([m, info]) => `<button type="button" class="opt ${chosen.includes(m) ? "on" : ""}" data-opt="${key}" data-v="${m}"><i class="box"></i>${info.name}</button>`).join("");
  const panels = {
    eq: ["카테고리", radio(EQUIPMENT.map((q) => [q, q]), v.eq, "eq")],
    kind: ["기록 방식", `${radio(KINDS, v.kind, "kind")}<p class="legend">보조 무게 × 횟수: 어시스트 풀업·딥스처럼 기계가 몸을 받쳐 주는 운동이에요. 기계에 꽂은 무게를 적으면, 든 무게는 몸무게에서 빼서 계산해요.</p>`],
    primary: ["주 근육 (피로도 1세트)", checks("primary", v.primary)],
    secondary: ["보조 근육 (피로도 0.5세트)", checks("secondary", v.secondary)],
    more: ["더 보기", menu.join("")],
    folders: ["폴더", folders().map((f) => `<button type="button" class="opt ${v.folders.includes(f.id) ? "on" : ""}" data-opt="folders" data-v="${esc(f.id)}"><i class="box"></i>${esc(f.name)}</button>`).join("")],
    "motion-list": ["비슷한 운동 모션 고르기", `<input type="search" id="motion-search" placeholder="검색 (예: 로우)" autocomplete="off" value="${esc(state.form.motionQuery ?? "")}"><div id="motion-rows">${motionRows()}</div>`],
    motion: ["비슷한 운동 모션 추가", `
      <button type="button" class="opt" data-sheet="motion-list"><i class="ic">☰</i>운동 목록에서 고르기</button>
      <button type="button" class="opt" data-sheet="pick-media"><i class="ic">🖼</i>갤러리 (사진·GIF)</button>
      ${(fid && mediaUrl(fid)) || v.imgFrom || state.form.pendingMedia ? `<button type="button" class="opt danger" data-sheet="remove-picture"><i class="ic">✕</i>그림 지우기</button>` : ""}`],
  };
  openSheet(`
    <div class="form-top form-top-v2"><button class="btn small icon" type="button" data-sheet="form-back" aria-label="뒤로">‹</button>
      <h2>${fid ? "운동 수정" : "커스텀 운동 추가"}</h2>
      ${menu.length ? `<button class="btn small icon" type="button" data-panel="more" aria-label="더 보기">⋯</button>` : `<span class="form-top-pad"></span>`}</div>
    <button type="button" class="motion-slot motion-slot-v2 ${hasPicture ? "" : "is-empty"}" data-panel="motion">${picture}${hasPicture ? `<span class="photo-chip">${ICON.photo}사진 변경</span>` : ""}</button>
    <input type="file" id="media-file" accept="image/*" hidden>
    <label class="name-card"><span class="fc-label">운동 이름</span>
      <input type="text" id="ex-name" placeholder="예: 케이블 체스트 프레스" maxlength="40" value="${esc(v.name)}"><span class="name-pen" aria-hidden="true">${ICON.pen}</span></label>
    <div class="card-grid">
      ${card("eq", ICON.dumbbell, "카테고리", esc(v.eq))}
      ${card("kind", ICON.weight, "기록 방식", KINDS.find(([k]) => k === v.kind)?.[1] ?? "")}
      ${card("primary", ICON.target, "주 근육", v.primary.length ? esc(names(v.primary)) : "눌러서 고르기", !v.primary.length)}
      ${card("secondary", ICON.arm, "보조 근육", v.secondary.length ? esc(names(v.secondary)) : "없음", false)}
      ${folders().length ? `<div class="card-wide">${card("folders", ICON.folder, "폴더", v.folders.length ? esc(folders().filter((f) => v.folders.includes(f.id)).map((f) => f.name).join(", ")) : "담지 않음", false)}</div>` : ""}
    </div>
    ${used && fid ? `<p class="legend">이 종목은 ${used}번 기록돼 있어요. 바꾸면 지난 기록의 이름·피로도 계산에도 반영돼요.</p>` : ""}
    <button class="btn primary big-start" type="button" data-sheet="save-exercise">${fid ? "저장하기" : "추가하기"}</button>
    ${hideBtn}
    ${panel ? `<div class="panel-backdrop" data-panel-close></div><div class="bottom-panel"><div class="grip"></div><h3>${panels[panel][0]}</h3><div class="opts">${panels[panel][1]}</div>
      ${["primary", "secondary", "folders"].includes(panel) ? `<button class="btn primary" type="button" data-panel-close>완료</button>` : ""}</div>` : ""}`, "tall");
}

/** Built-in exercises that have photos, for "비슷한 운동 모션". */
export function motionRows() {
  const q = (state.form?.motionQuery ?? "").replace(/\s/g, "");
  return exList()
    .filter((e) => e.img && !e.mine && (!q || e.name.replace(/\s/g, "").includes(q)))
    .map((e) => `<button type="button" class="motion-row ${state.form.values.imgFrom === e.id ? "on" : ""}" data-motion="${e.id}">${thumb({ img: e.img }, "thumb")}<span>${esc(e.name)}</span></button>`)
    .join("");
}

/** Where "뒤로" (or finishing) on the exercise form goes. */
export function backFromForm(addId) {
  const f = state.form || {};
  if (f.from === "picker") return openPicker(f.target ?? state.pickTarget, addId ? [...(f.keep ?? []), addId] : f.keep ?? []);
  openManage();
}

/** Keep what was typed when the form is redrawn. */
export function keepFormName() {
  const input = $("ex-name");
  if (input && state.form) state.form.values.name = input.value;
}

export function onFormOption(key, value) {
  const v = state.form.values;
  if (key === "eq" || key === "kind") {
    v[key] = value;
    state.form.panel = null;
  } else {
    const list = v[key];
    const i = list.indexOf(value);
    i >= 0 ? list.splice(i, 1) : list.push(value);
    if (key === "primary") v.secondary = v.secondary.filter((m) => m !== value);
    if (key === "secondary") v.primary = v.primary.filter((m) => m !== value);
  }
  openExerciseForm();
}

/** Put the chosen folders' membership for exercise id. */
function saveFolders(id) {
  const chosen = new Set(state.form?.values?.folders ?? []);
  for (const f of folders()) {
    const has = f.exIds.includes(id);
    if (chosen.has(f.id) && !has) f.exIds.push(id);
    if (!chosen.has(f.id) && has) f.exIds = f.exIds.filter((x) => x !== id);
  }
}

export async function onMediaChosen(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) return toast("사진이나 GIF 파일을 골라 주세요");
  if (file.size > 8 * 1024 * 1024) return toast("8MB보다 작은 파일을 골라 주세요");
  const { id } = state.form || {};
  if (!id) {
    // new exercise: keep it until "저장"
    keepFormName();
    state.form.pendingMedia = file;
    state.form.panel = null;
    openExerciseForm();
    return toast("추가하면 함께 저장돼요");
  }
  try {
    keepFormName();
    await putMedia(id, file);
    toast("사진을 저장했어요");
    render();
    state.form.panel = null;
    openExerciseForm();
  } catch (_error) {
    toast("사진을 저장하지 못했어요");
  }
}

function readExerciseForm() {
  keepFormName();
  const v = state.form.values;
  return {
    name: v.name.trim(),
    part: partFor(v.primary, v.eq),
    eq: v.eq,
    kind: v.kind,
    primary: [...v.primary],
    secondary: [...v.secondary],
    imgFrom: v.imgFrom || undefined,
  };
}

export async function saveExercise() {
  const { id } = state.form || {};
  const values = readExerciseForm();
  if (!values.name) return toast("이름을 입력해 주세요");
  const clash = exList().find((e) => e.id !== id && !e.deleted && e.name.replace(/\s/g, "") === values.name.replace(/\s/g, ""));
  if (clash && !(await askConfirm(`'${clash.name}'이(가) 이미 있어요. 그래도 저장할까요?`))) return;
  if (!id) {
    const exercise = { id: `custom-${newId()}`, ...values };
    state.data.customExercises.push(exercise);
    saveFolders(exercise.id);
    if (state.form.pendingMedia) putMedia(exercise.id, state.form.pendingMedia).then(render, () => toast("사진을 저장하지 못했어요"));
    persist(true);
    toast("새 운동을 만들었어요");
    return backFromForm(exercise.id);
  }
  const own = state.data.customExercises.find((e) => e.id === id);
  if (own) {
    Object.assign(own, values);
  } else {
    // built-in: keep only what differs from the original
    const original = builtInExercise(id);
    const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const edit = {};
    for (const key of ["name", "part", "kind", "eq", "imgFrom"]) if ((values[key] ?? null) !== (original[key] ?? null)) edit[key] = values[key];
    for (const key of ["primary", "secondary"]) if (!same(values[key], original[key])) edit[key] = values[key];
    if (Object.keys(edit).length) state.data.exerciseEdits[id] = edit;
    else delete state.data.exerciseEdits[id];
  }
  saveFolders(id);
  persist(true);
  toast("저장했어요");
  render();
  backFromForm();
}

export function setHidden(hide) {
  const { id } = state.form || {};
  if (!id) return;
  const hidden = new Set(state.data.hiddenExercises);
  hide ? hidden.add(id) : hidden.delete(id);
  state.data.hiddenExercises = [...hidden];
  const own = state.data.customExercises.find((e) => e.id === id);
  if (own && !hide) delete own.deleted;
  persist(true);
  toast(hide ? "숨겼어요. 관리 화면의 '숨김'에서 다시 보이게 할 수 있어요" : "다시 보이게 했어요", 3500);
  backFromForm();
}

export async function restoreDefault() {
  const { id } = state.form || {};
  if (!id || !(await askConfirm("이 종목을 처음 설정(이름·부위·근육)으로 되돌릴까요?"))) return;
  delete state.data.exerciseEdits[id];
  persist(true);
  render();
  toast("기본값으로 되돌렸어요");
  openExerciseForm(id, state.form.from);
}

export async function deleteExercise() {
  const { id } = state.form || {};
  const own = state.data.customExercises.find((e) => e.id === id);
  if (!own) return;
  const used = usage().get(id) || 0;
  if (used) {
    // keep it so old records still show its name, but remove it everywhere else
    if (!(await askConfirm(`'${own.name}'은(는) ${used}번 기록돼 있어요. 목록에서 지울까요? 지난 기록은 그대로 남아요.`))) return;
    own.deleted = true;
    state.data.hiddenExercises = [...new Set([...state.data.hiddenExercises, id])];
  } else {
    if (!(await askConfirm(`'${own.name}'을(를) 지울까요?`))) return;
    state.data.customExercises = state.data.customExercises.filter((e) => e !== own);
    state.data.hiddenExercises = state.data.hiddenExercises.filter((h) => h !== id);
  }
  persist(true);
  render();
  toast("지웠어요");
  backFromForm();
}
