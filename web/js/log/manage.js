/**
 * Exercise list for managing: folders (gyms) and which exercises are in them.
 */
import { askConfirm } from "../ask.js";
import { EQUIPMENT, MUSCLES, MUSCLE_GROUPS, exercisesForGear, inMuscleGroup } from "./catalog.js";
import { deleteMedia } from "./media.js";
import { newId } from "./store.js";
import {
  $, FOLDER_COLORS, FOLDER_SVG, esc, exList, folderColor, folderIcon, folders, openSheet, persist,
  state, thumb, toast,
} from "./core.js";
import { askText } from "./gyms.js";
import { markFilters, usage } from "./picker.js";
import { askGear, saveMachines } from "./gear.js";

// ---- exercise management (add / edit / hide / delete) ------------------------------
/**
 * 운동 종류 관리, laid out like the picker: search, filter rows (전체 · 커스텀 · 숨김 · folders),
 * muscle group and equipment rows, then the list. With a folder chosen, tapping an exercise
 * puts it in or takes it out of that folder right away.
 */
export function openManage(fromPicker) {
  if (fromPicker !== undefined) Object.assign(state, { manageFromPicker: fromPicker, manageFromSettings: false });
  openSheet(`
    <div class="picker-top two">
      <button class="btn small icon" type="button" data-sheet="manage-back" aria-label="뒤로">‹</button>
      <input type="search" id="manage-search" placeholder="종목 검색 (예: 벤치, 스쿼트)" autocomplete="off">
      <button class="btn small icon filter-toggle" type="button" data-sheet="pick-filters" aria-label="필터 (장비)" aria-expanded="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg></button>
    </div>
    <div class="filter-row r1" id="manage-row1"></div>
    <div class="filter-row r2" id="manage-row2"></div>
    <div class="filter-row r3" id="manage-row3"></div>
    <div id="folder-bar"></div>
    <div class="add-row"><button class="add-custom" type="button" data-sheet="new"><span>+</span> 커스텀 운동 추가</button>
      <button class="add-many" type="button" data-sheet="share-open" aria-label="AI에게 부탁해서 운동 추가·정리하기">AI로 추가</button></div>
    <div class="pick-scroll" id="manage-scroll"><div class="pick-rows" id="manage-list"></div></div>`, "tall");
  renderManageFilters();
  renderManageList();
}

const manageFolder = () => (state.managePart.startsWith("f:") ? folders().find((f) => `f:${f.id}` === state.managePart) : null);

export function renderManageFilters() {
  const row1 = [["전체", "전체"], ["mine", "커스텀"], ["hidden", "숨김"], ...folders().map((f) => [`f:${f.id}`, `${folderIcon(f)}${esc(f.name)}`])];
  if (!row1.some(([v]) => v === state.managePart)) state.managePart = "전체";
  const chips = (row, current, attr) =>
    row.map(([v, t]) => `<button type="button" class="${v === current ? "on" : ""}" data-${attr}="${esc(v)}">${t}</button>`).join("");
  $("manage-row1").innerHTML = chips(row1, state.managePart, "mpart") + `<button type="button" class="new-folder" data-sheet="new-folder">＋ 폴더</button>`;
  $("manage-row2").innerHTML = chips(["전체", ...Object.keys(MUSCLE_GROUPS)].map((g) => [g, g]), state.pickMuscle, "muscle-group");
  $("manage-row3").innerHTML = chips(["전체", ...EQUIPMENT].map((g) => [g, g]), state.pickEq, "eq");
  markFilters(["manage-row3", state.pickEq !== "전체"]);
  const f = manageFolder();
  $("manage-list")?.style.setProperty("--fc", folderColor(f));
  $("folder-bar").innerHTML = f
    ? `<div class="folder-bar" style="--fc:${esc(folderColor(f))}">
        <span class="folder-ic" style="color:${esc(folderColor(f))}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></span>
        <div class="grow folder-info">
          <div class="folder-title-line"><b>${esc(f.name)}</b><span class="folder-cnt">${f.exIds.length}종목</span></div>
          <small class="muted">${f.gear?.length ? `기구 ${f.gear.length}개 · 목록을 탭해 담거나 빼요` : "목록을 탭해 폴더에 담거나 뺍니다"}</small>
        </div>
        <div class="folder-acts">
          <button type="button" class="chip folder-filter-btn" data-sheet="folder-gear">기구</button>
          <button type="button" class="chip folder-filter-btn ${state.folderOnly ? "on" : ""}" data-sheet="folder-only">담은 것만</button>
          <button type="button" class="chip folder-filter-btn" data-sheet="folder-ai">AI에게 부탁</button>
          <button class="btn small icon folder-ic-btn" type="button" data-sheet="rename-folder" aria-label="폴더 이름·색 바꾸기, 지우기">✎</button>
        </div>
      </div>`
    : "";
}

export function renderManageList() {
  const q = ($("manage-search")?.value || "").replace(/\s/g, "").toLowerCase();
  const used = usage();
  const mode = state.managePart;
  const folder = manageFolder();
  let list = exList()
    .filter((e) => !(e.mine && e.deleted))
    .filter((e) => (q && !folder) || (mode === "hidden" ? e.hidden : !e.hidden))
    .filter((e) => !q || e.name.replace(/\s/g, "").toLowerCase().includes(q));
  if (!q) {
    // a name typed in is looked for everywhere (hidden ones say so), whatever the filters say
    list = list.filter((e) => inMuscleGroup(e, state.pickMuscle) && (state.pickEq === "전체" || (e.eq ?? "기타") === state.pickEq));
    if (mode === "mine") list = list.filter((e) => e.mine);
    if (folder && state.folderOnly) list = list.filter((e) => folder.exIds.includes(e.id));
  }
  const names = (ms) => ms.map((m) => MUSCLES[m]?.name ?? m).join(", ");
  $("manage-list").innerHTML = list.length
    ? list
        .map((e) => {
          const tags = [e.mine ? "커스텀" : "", e.edited ? "수정됨" : "", e.hidden ? "숨김" : ""].filter(Boolean);
          const inF = folder?.exIds.includes(e.id);
          return `<div class="pick-row ${folder ? "" : "plain"} ${inF ? "picked" : ""}" ${folder ? `data-fx="${esc(e.id)}"` : `data-edit="${esc(e.id)}"`}>
            ${folder ? `<span class="fx-check ${inF ? "on" : ""}">${inF ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>` : ""}</span>` : ""}
            <span class="pick-thumb">${thumb(e)}</span>
            <span class="pick-text"><b>${esc(e.name)}${e.camera ? `<span class="cam-badge" title="AI 카메라 지원"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg></span>` : ""}</b>
              <small>${names(e.primary) || "근육 정보 없음"}${e.secondary.length ? ` <i>· ${names(e.secondary)}</i>` : ""}</small>
              <small class="meta">${esc(e.eq ?? "기타")}${used.get(e.id) ? ` · ${used.get(e.id)}번` : ""}${tags.length ? ` · ${tags.join(" · ")}` : ""}</small></span>
            <button type="button" class="more" data-edit="${esc(e.id)}" aria-label="수정·숨기기">⋯</button>
          </div>`;
        })
        .join("")
    : `<p class="muted pick-empty">${
        q ? "찾는 종목이 없어요. '커스텀 운동 추가'로 만들어 보세요." : mode === "hidden" ? "숨긴 운동이 없어요." : mode === "mine" ? "'커스텀 운동 추가'로 나만의 운동을 만들어 보세요." : folder && state.folderOnly ? "이 폴더가 비어 있어요. '담은 것만'을 끄고 운동을 눌러 담아 보세요." : "해당하는 종목이 없어요."}</p>`;
}

/** Put exercise id in the chosen folder, or take it out. */
export function toggleFolderExercise(id) {
  const f = manageFolder();
  if (!f) return;
  const i = f.exIds.indexOf(id);
  i >= 0 ? f.exIds.splice(i, 1) : f.exIds.push(id);
  persist(true);
  renderManageFilters();
  renderManageList();
}

// ---- folders (e.g. one per gym) ----------------------------------------------
export async function newFolder() {
  const res = await askText({ title: "새 폴더 만들기", desc: "운동을 묶어서 관리할 폴더 이름을 입력해 주세요.", placeholder: "예: 회사 헬스장, OO헬스 강남점", max: 15, ok: "만들기", colors: FOLDER_COLORS, icon: FOLDER_SVG });
  if (!res?.text) return;
  const f = { id: newId(), name: res.text.slice(0, 30), color: res.color, exIds: [] };
  const picked = await askGear(f);
  if (picked) {
    f.gear = picked.gear;
    f.exIds = exercisesForGear(picked.gear);
    await saveMachines(f, picked);
  }
  state.data.folders.push(f);
  persist(true);
  state.managePart = `f:${f.id}`;
  state.folderOnly = false;
  if (!$("manage-list")) return openManage();
  state.folderOnly = Boolean(f.exIds.length);
  renderManageFilters();
  renderManageList();
  toast(f.exIds.length ? `${f.exIds.length}종목을 담았어요. 목록을 눌러 더하거나 빼요` : "이제 이 폴더에 넣을 운동을 눌러 담으세요");
}

/** Re-tick an existing folder's gear: add what it now allows, drop what only the old gear allowed. */
export async function folderGear() {
  const f = manageFolder();
  if (!f) return;
  const res = await askGear(f);
  if (!res) return;
  const gear = res.gear;
  await saveMachines(f, res);
  const before = new Set(exercisesForGear(f.gear ?? []));
  const now = new Set(exercisesForGear(gear));
  const kept = f.exIds.filter((id) => now.has(id) || !before.has(id)); // hand-added ones stay
  const added = [...now].filter((id) => !kept.includes(id));
  const removed = f.exIds.length - kept.length;
  f.exIds = [...kept, ...added];
  f.gear = gear;
  persist(true);
  renderManageFilters();
  renderManageList();
  toast(`${added.length}종목 담고 ${removed}종목 뺐어요`);
}

export async function renameFolder() {
  const f = manageFolder();
  if (!f) return;
  const res = await askText({ title: "폴더 바꾸기", value: f.name, placeholder: "폴더 이름", max: 15, ok: "저장", colors: FOLDER_COLORS, color: folderColor(f), icon: FOLDER_SVG, remove: "폴더 지우기" });
  if (res?.remove) return deleteFolder();
  if (!res?.text) return;
  f.name = res.text.slice(0, 30);
  f.color = res.color;
  persist(true);
  renderManageFilters();
}

async function deleteFolder() {
  const f = manageFolder();
  if (!f || !(await askConfirm(`'${f.name}' 폴더를 지울까요? 운동과 기록은 그대로 있어요.${f.gear?.length || f.dumbbells?.length || Object.keys(f.machines ?? {}).length ? " 이 헬스장에 적은 기구, 기계 이름·사진, 덤벨 무게는 함께 지워져요." : ""}`))) return;
  state.data.folders = folders().filter((x) => x !== f);
  for (const g of Object.keys(f.machines ?? {})) deleteMedia(`m:${f.id}:${g}`).catch(() => {});
  if (state.data.settings.lastGym === f.id) state.data.settings.lastGym = null;
  state.managePart = "전체";
  persist(true);
  renderManageFilters();
  renderManageList();
}
