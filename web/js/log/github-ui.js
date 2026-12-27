/**
 * GitHub backup as the user sees it: automatic backups, retries, the connect box. The requests
 * themselves are in ghbackup.js.
 */
import { DEFAULT_REPO, checkRepo, ghConfig, ghReady, pushBackup, saveGhConfig } from "./ghbackup.js";
import { exportMedia, getMedia } from "./media.js";
import { allPhotos, backupText } from "./store.js";
import { $, IN_APP, esc, state, toast } from "./core.js";

export const counts = (d) => ({
  workouts: d.workouts.filter((w) => w.end).length,
  routines: (d.routines || []).length,
  custom: (d.customExercises || []).filter((e) => !e.deleted).length,
  photos: allPhotos(d).length,
});

// ---- GitHub 자동 백업 (private repo; see ghbackup.js) ----------------------------
let ghBusy = false;
let ghAgain = false;
/** Back up to GitHub if it is set up. Quiet on success unless asked; a failure is retried later. */
export async function ghAutoBackup(label, { loud = false } = {}) {
  if (!ghReady()) return;
  if (ghBusy) {
    ghAgain = true; // something changed while the last one was going out
    return;
  }
  if (!navigator.onLine) {
    saveGhConfig({ pending: true });
    if (loud) toast("인터넷이 연결되면 백업할게요");
    return;
  }
  ghBusy = true;
  try {
    const media = await exportMedia((id) => !id.startsWith("d:")); // calendar photos go one by one
    const { dirty } = ghConfig();
    const dataText = backupText(state.data, {});
    const mediaText = Object.keys(media).length ? JSON.stringify(media) : null;
    await pushBackup({ dataText, mediaText, label, photos: allPhotos(state.data), getPhoto: (id) => getMedia(`d:${id}`) });
    if (dirty && ghConfig().dirty === dirty) saveGhConfig({ dirty: 0 });
    toast(loud ? "GitHub에 백업했어요" : "☁ GitHub 자동 백업 완료", loud ? 2500 : 1600);
  } catch (error) {
    saveGhConfig({ pending: true, lastError: error.message || "백업 실패" });
    toast(`GitHub 백업 실패: ${error.message || "알 수 없는 오류"} · 다음에 다시 시도해요`, 4500);
  } finally {
    ghBusy = false;
    if ($("gh-box")) renderGhBox();
    if (ghAgain) {
      ghAgain = false;
      if (!ghConfig().pending) ghAutoBackup(label);
    }
  }
}

/**
 * The calendar is changed in many small steps: one backup a minute after the last one, or when
 * the app is left. `dirty` (when it last changed) stays until a backup that has the change
 * went out, so one cut off by closing the app goes out the next time.
 */
let calTimer = 0;
export function calendarBackup() {
  if (!ghReady()) return;
  saveGhConfig({ dirty: Math.max(Date.now(), (ghConfig().dirty || 0) + 1) });
  clearTimeout(calTimer);
  calTimer = setTimeout(sendCalendar, 60000);
}
export function sendCalendar() {
  clearTimeout(calTimer);
  if (ghConfig().dirty) ghAutoBackup("달력");
}

export const agoText = (t) => {
  if (!t) return "아직 없음";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
};

export function renderGhBox() {
  const box = $("gh-box");
  if (!box) return;
  const c = ghConfig();
  const ready = ghReady(c);
  box.innerHTML = `
    <div class="gh-head">
      <span class="gh-ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.29-1.69-1.29-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5z"/></svg></span>
      <div class="grow"><b>GitHub 자동 백업</b><span class="muted small-text">${ready ? esc(c.repo) + " (비공개)" : "운동을 마치거나 달력을 고치면 내 비공개 저장소에 저장"}</span></div>
      <span class="backup-badge ${ready ? (c.pending ? "local" : "safe") : "local"}">${ready ? (c.pending ? "다시 시도 대기" : "연결됨") : "꺼짐"}</span>
    </div>
    ${ready
      ? `<p class="gh-status">마지막 백업: <b>${agoText(c.lastAt)}</b>${c.lastError && c.pending ? `<br><span class="gh-err">${esc(c.lastError)}</span>` : ""}</p>
         <div class="backup-actions">
           <button class="btn primary" type="button" data-sheet="gh-push">지금 백업</button>
           <button class="btn" type="button" data-sheet="gh-restore">불러오기</button>
         </div>
         <button class="btn small gh-off" type="button" data-sheet="gh-off">연결 해제 (여기서 열쇠 지우기)</button>`
      : !state.ghOpen
      ? `<button class="btn" type="button" data-sheet="gh-open">자동 백업 설정하기</button>`
      : `<label class="gh-field"><span>저장소</span><input type="text" id="gh-repo" value="${esc(c.repo || DEFAULT_REPO)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
         <label class="gh-field"><span>열쇠 (토큰)</span><input type="password" id="gh-token" placeholder="github_pat_..." autocomplete="off" autocapitalize="off" spellcheck="false"></label>
         <button class="btn primary" type="button" data-sheet="gh-connect">연결 확인</button>
         <p class="legend">열쇠는 저장소 하나에만 쓰기 권한이 있는 "Fine-grained token"으로 만들어 주세요. ${IN_APP() ? "토큰은 이 앱에 저장되며" : "토큰은 이 브라우저에 저장되며"} 백업 파일에는 포함되지 않아요.</p>`}`;
}

export async function ghConnect() {
  const repo = $("gh-repo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
  const token = $("gh-token").value.trim();
  if (!token) return toast("열쇠(토큰)를 붙여 넣어 주세요");
  const c = { ...ghConfig(), repo, token };
  toast("연결 확인 중...", 8000);
  try {
    await checkRepo(c);
  } catch (error) {
    return toast(error.message || "연결하지 못했어요", 5000);
  }
  saveGhConfig({ repo, token, lastError: null, mediaHash: null, photosDone: [] });
  renderGhBox();
  await ghAutoBackup("첫 백업", { loud: true });
}

// a GitHub backup that failed (no signal at the gym) is retried later
export const retryGh = () => {
  if (ghBusy) return;
  if (ghConfig().pending) ghAutoBackup("밀린 백업");
  else sendCalendar();
};
window.addEventListener("online", retryGh);
setTimeout(retryGh, 4000);
