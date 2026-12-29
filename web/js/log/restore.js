/**
 * Backup files, restoring them (merge or replace) and wiping everything.
 */
import { sendFile } from "../native.js";
import { dayKey } from "./calc.js";
import { DATA_PATH, MEDIA_PATH, fetchFile, fetchPhoto, ghConfig, listBackups } from "./ghbackup.js";
import { exportMedia, importMedia, mediaUrl, putMedia } from "./media.js";
import { allPhotos, backupMedia, backupText, load, restoreBackup } from "./store.js";
import { chev, closeSheet, esc, openSheet, persist, render, sheet, sheetBody, state, toast } from "./core.js";
import { stopRest } from "./rest.js";
import { counts } from "./github-ui.js";
import { dropLoosePhotos, markFileBackup, openSettings, pageHead } from "./settings.js";

/** @returns false when it was not saved (the phone's share sheet was closed) */
export async function exportBackup() {
  const name = `운동기록-백업-${dayKey(Date.now())}.json`;
  let sent = false;
  try {
    const blob = new Blob([backupText(state.data, await exportMedia())], { type: "application/json" });
    sent = await sendFile(blob, name); // null outside the app
    if (sent === null) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    }
  } catch (error) {
    toast(`백업하지 못했어요: ${error.message || error}`, 5000);
    return false;
  }
  if (sent === false) {
    toast("백업하지 않았어요. 다시 누르면 저장할 곳을 고를 수 있어요", 4000);
    return false;
  }
  markFileBackup();
  if (sheet.open && state.settingsPage === "data" && sheetBody.querySelector(".backup-card")) openSettings("data"); // the date
  toast(sent ? "백업 파일을 보냈어요" : "백업 파일을 저장했어요 (다운로드 폴더)");
  return true;
}

/**
 * Ask in the sheet and wait for one of its [data-choice] buttons; closing the sheet (back,
 * outside tap, ✕) answers null.
 */
function askSheet(html) {
  return new Promise((resolve) => {
    const done = (v) => {
      sheetBody.removeEventListener("click", onClick);
      sheet.removeEventListener("close", onClose);
      resolve(v);
    };
    const onClick = (e) => {
      const c = e.target.closest("[data-choice]");
      if (c) done(c.dataset.choice);
    };
    const onClose = () => done(null);
    openSheet(html);
    sheetBody.addEventListener("click", onClick);
    sheet.addEventListener("close", onClose);
  });
}

/** 합치기 / 전체 교체 / 취소, as three plain buttons. Anything else leaves the records alone. */
async function chooseRestoreMode(now, merged, backup) {
  return askSheet(`
    <div class="set-head"><h2>백업 불러오기</h2><button class="sheet-close-x" type="button" data-choice="cancel" aria-label="취소">✕</button></div>
    <div class="restore-compare"><div><small>지금</small><b>${now.workouts}회</b></div><div><small>백업</small><b>${backup.workouts}회</b></div></div>
    <div class="set-list">
      <button class="menu-row" type="button" data-choice="merge"><span class="grow"><b>기존 기록에 합치기</b><small>합치면 ${merged.workouts}회 · 같은 기록은 한 번만</small></span>${chev}</button>
      <button class="menu-row" type="button" data-choice="replace"><span class="grow"><b>백업으로 전체 교체</b><small>지금 기록을 지우고 백업 내용만 남겨요</small></span>${chev}</button>
    </div>
    <button class="btn" type="button" data-choice="cancel">취소</button>`);
}

async function confirmReplace(now, backup) {
  for (;;) {
    const c = await askSheet(`
      <div class="set-head"><h2>전체 교체할까요?</h2><button class="sheet-close-x" type="button" data-choice="cancel" aria-label="취소">✕</button></div>
      <div class="restore-compare"><div><small>지금 (지워져요)</small><b>${now.workouts}회</b><small>루틴 ${now.routines} · 종목 ${now.custom} · 눈바디 ${now.photos}장</small></div>
        <div><small>백업</small><b>${backup.workouts}회</b><small>루틴 ${backup.routines} · 종목 ${backup.custom} · 눈바디 ${backup.photos}장</small></div></div>
      <p class="legend">되돌릴 수 없어요. 달력의 근무·일정과 설정(휴식 시간·키 등)도 백업 때 것으로 바뀌어요. 불안하면 지금 기록을 먼저 백업 파일로 저장해 두세요.</p>
      <button class="btn" type="button" data-choice="backup">지금 기록 먼저 백업 저장</button>
      <div class="row"><button class="btn grow" type="button" data-choice="cancel">취소</button>
        <button class="btn grow set-danger-solid" type="button" data-choice="replace">전체 교체</button></div>`);
    if (c === "backup") {
      await exportBackup();
      continue;
    }
    return c === "replace";
  }
}

/** Put a backup's text (and photos) into the app. Cancel, back or outside tap change nothing. */
async function applyBackup(text, media) {
  const backup = restoreBackup(text, state.data, { merge: false }); // throws on a bad file, before asking
  const now = counts(state.data);
  const mode = await chooseRestoreMode(now, counts(restoreBackup(text, state.data, { merge: true })), counts(backup));
  if (mode !== "merge" && mode !== "replace") return back();
  if (mode === "replace" && !(await confirmReplace(now, counts(backup)))) return back();
  const merge = mode === "merge";
  state.data = restoreBackup(text, state.data, { merge });
  const lost = await importMedia(media ?? backupMedia(text));
  const kept = persist(true);
  if (!merge) await dropLoosePhotos();
  if (!merge) stopRest();
  closeSheet();
  render();
  toast(`불러왔어요 (${state.data.workouts.filter((w) => w.end).length}회 기록${lost ? ` · 사진 ${lost}장은 못 넣었어요` : ""})`, lost ? 4500 : 2500);
  return kept;
  function back() {
    toast("불러오기를 취소했어요. 기록은 그대로예요");
    if (sheet.open) openSettings("data"); // ✕/취소 → back to 백업과 복원; back or outside tap just closes
    return false;
  }
}

export async function importBackup(file) {
  if (!file) return;
  try {
    await applyBackup(await file.text());
  } catch (error) {
    toast(error.message || "불러오지 못했어요", 4000);
  }
}

export async function ghRestoreList() {
  let list;
  try {
    toast("백업 목록을 가져오는 중...", 8000);
    list = await listBackups(30);
  } catch (error) {
    return toast(error.message || "목록을 가져오지 못했어요", 5000);
  }
  toast("목록을 가져왔어요", 800);
  const when = (d) => new Date(d).toLocaleString("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card"><div class="grow"><span class="eyebrow">GITHUB BACKUPS</span><h2>어느 백업으로 불러올까요?</h2>
      <small class="muted">${esc(ghConfig().repo)} · 최근 ${list.length}개</small></div>
      <button class="sheet-close-x" type="button" data-sheet="settings" aria-label="닫기">✕</button></div>
    ${list.length
      ? `<div class="action-sheet-group gh-list">${list.map((b, i) => `<button class="btn action-sheet-item" type="button" data-ghsha="${esc(b.sha)}">
          <span class="act-label"><b>${when(b.date)}</b>${i === 0 ? ' <span class="backup-badge safe">최신</span>' : ""}<br><small class="muted">${esc(b.message.replace(/^백업: /, ""))}</small></span><span class="act-chev">›</span></button>`).join("")}</div>`
      : `<p class="muted">아직 백업이 없어요.</p>`}`);
}

/** Calendar photos the restored days mention but this phone does not have. */
async function ghFetchPhotos() {
  const todo = allPhotos(state.data).filter((p) => !mediaUrl(`d:${p.id}`));
  let missing = 0;
  for (const [i, p] of todo.entries()) {
    toast(`눈바디 사진을 받는 중... ${i + 1}/${todo.length}`, 20000);
    const blob = await fetchPhoto(p);
    if (blob) await putMedia(`d:${p.id}`, blob);
    else missing += 1;
  }
  if (!todo.length) return;
  render();
  toast(missing ? `사진 ${todo.length - missing}장을 받았어요 · ${missing}장은 백업에 없어요` : `눈바디 사진 ${todo.length}장도 불러왔어요`, 4000);
}

export async function ghRestore(sha) {
  try {
    toast("백업을 받는 중...", 8000);
    const text = await fetchFile(DATA_PATH, sha);
    if (!text) return toast("그 백업을 찾지 못했어요", 4000);
    const mediaText = await fetchFile(MEDIA_PATH);
    if (await applyBackup(text, mediaText ? JSON.parse(mediaText) : {})) await ghFetchPhotos();
  } catch (error) {
    toast(error.message || "불러오지 못했어요", 5000);
  }
}

/** 기록 삭제 관리: what goes, what stays, back up first, then a deliberate second tap. */
export async function wipeAll() {
  const n = counts(state.data);
  let armed = false;
  for (;;) {
    const c = await askSheet(`
      ${pageHead("기록 삭제")}
      <div class="settings-card">
        <b>지워지는 것</b>
        <p class="legend" style="margin:0">운동 기록 ${n.workouts}회, 저장 루틴 ${n.routines}개, 커스텀 종목 ${n.custom}개, 몸무게·골격근량 기록, 눈바디 사진 ${n.photos}장, 즐겨찾기·폴더, 종목 편집·숨김, <b>달력의 근무와 일정 전부</b></p>
        <b class="setting-line">남는 것</b>
        <p class="legend" style="margin:0">설정(휴식 시간·소리·키), GitHub 연결과 저장소에 있는 백업</p>
      </div>
      <button class="btn" type="button" data-choice="backup">먼저 백업 저장</button>
      <div class="row"><button class="btn grow" type="button" data-choice="cancel">취소</button>
        <button class="btn grow set-danger-solid" type="button" data-choice="wipe">${armed ? "한 번 더 누르면 지워져요" : "기록 삭제"}</button></div>`);
    if (c === "backup") {
      await exportBackup();
      continue;
    }
    if (c === "wipe" && !armed) {
      armed = true;
      continue;
    }
    if (c !== "wipe") {
      if (c === "cancel") openSettings("data");
      return;
    }
    break;
  }
  const settings = state.data.settings;
  state.data = load({ getItem: () => null });
  state.data.settings = settings;
  stopRest();
  persist(true);
  await dropLoosePhotos();
  closeSheet();
  render();
  toast("모든 기록을 지웠어요");
}
