/**
 * Sheet with one exercise's motion and muscles.
 */
import { MUSCLES } from "./catalog.js";
import { mediaUrl } from "./media.js";
import { esc, exOf, openSheet, thumb } from "./core.js";

/** Big picture of an exercise with its muscles. */
export function showExercise(id) {
  const e = exOf(id);
  if (!e) return;
  const names = (list) => list.map((m) => MUSCLES[m]?.name ?? m).join(", ") || "-";
  openSheet(`
    <div class="sheet-grip"></div>
    <div class="sheet-head-card">
      <div class="grow">
        <span class="eyebrow">EXERCISE GUIDE · ${esc(e.eq ?? "기타")}</span>
        <h2>${esc(e.name)}</h2>
      </div>
      <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div class="ex-hero-frame">${thumb(e, "thumb hero")}</div>
    <div class="ex-muscle-grid">
      <div class="ex-m-card primary">
        <span class="ex-m-tag"><i class="dot-pri"></i>주동근 · 주로 쓰는 근육</span>
        <b>${esc(names(e.primary))}</b>
      </div>
      <div class="ex-m-card secondary">
        <span class="ex-m-tag"><i class="dot-sec"></i>보조근 · 보조 근육</span>
        <b>${esc(names(e.secondary))}</b>
      </div>
    </div>
    <button class="btn ex-edit-btn" type="button" data-edit="${esc(e.id)}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
      <span>이 운동 수정 · 사진 등록</span>
    </button>
    ${e.img && !mediaUrl(e.id) ? `<p class="legend ex-credit">사진 출처: free-exercise-db (퍼블릭 도메인)</p>` : ""}`);
}
