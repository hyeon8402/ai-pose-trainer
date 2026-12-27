/**
 * Saving the analysed video with its skeleton as an MP4 (export-video.js does the encoding).
 */
import { drawSkeleton } from "../draw.js";
import { ko } from "./text.js";
import { app, el, fmtTime, setText } from "./state.js";
import { notify, renderControls } from "./ui.js";
import { drawHud } from "./hud.js";
import { fileStem, keepVideo } from "./record.js";
import { seekTo } from "./playback.js";

/** Press once to make it, again while it runs to cancel. */
export async function exportVideo() {
  if (app.exporting) return app.exporting.abort();
  if (!(app.file && app.reviewing && app.frameLog?.length)) return;
  const ac = new AbortController();
  app.exporting = ac;
  const video = el.video;
  const file = app.file;
  const back = video.currentTime;
  video.pause();
  video.controls = false;
  exportLabel(0);
  renderControls();
  try {
    const { exportSkeletonVideo } = await import("../export-video.js");
    const blob = await exportSkeletonVideo({
      video,
      frames: app.frameLog,
      seek: (t) => seekTo(video, t),
      drawOverlay: (c, fr, w, h) => drawSkeleton(c, fr.lm, w, h),
      drawHud: (c, fr, w, h, t) => drawHud(c, w, h, { count: fr.count ?? 0, clock: fmtTime(t), last: fr.last ?? "", message: ko(fr.fb || "") }),
      onProgress: exportLabel,
      signal: ac.signal,
    });
    await keepVideo(blob, `${fileStem("-skeleton")}.mp4`, "뼈대 영상을");
  } catch (error) {
    if (error?.name === "AbortError") notify("뼈대 영상 만들기를 멈췄어요", 3000);
    else notify(error?.name === "NotSupportedError" ? error.message : "뼈대 영상을 만들지 못했어요", 5000);
  } finally {
    if (app.file === file) { // another video may be open by now
      await seekTo(video, back);
      video.controls = true;
      app.lastVideoTime = -1;
    }
    app.exporting = null;
    exportLabel(null);
    renderControls();
  }
}

function exportLabel(p) {
  setText(el.btnExport, p == null ? "뼈대 영상 저장" : `만드는 중 ${Math.round(p * 100)}% · 취소`);
  el.btnExport.setAttribute("aria-label", p == null ? "뼈대와 횟수가 그려진 영상으로 저장" : "뼈대 영상 만들기 취소");
}
