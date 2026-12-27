/**
 * An analysed video: seeking, drawing its skeleton again, jumping to a rep.
 */
import { drawSkeleton } from "../draw.js";
import { $, app, ctx, el } from "./state.js";

export const FILE_FPS = 30;

/** Video review: draw the analysed frame nearest to time t, the way(s) chosen. */
export function drawFromLog(t) {
  const log = app.frameLog;
  const i = Math.max(0, Math.min(log.length - 1, Math.round(t * FILE_FPS)));
  drawSkeleton(ctx, log[i].lm, el.canvas.width, el.canvas.height);
}

/** A recording made by a browser may not say how long it is: jump to its end to find out. */
export async function knowDuration(video) {
  if (Number.isFinite(video.duration) && video.duration > 0) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 4000);
    video.addEventListener("durationchange", () => {
      if (!Number.isFinite(video.duration)) return;
      clearTimeout(timer);
      resolve();
    });
    video.currentTime = 1e7;
  });
  if (!Number.isFinite(video.duration)) throw new Error("no duration");
}

/** Seek the paused video to time t and wait until that frame is ready. */
export function seekTo(video, t) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 1e-4) return resolve();
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 1500); // never hang on a frame the browser can't find
    video.addEventListener("seeked", done, { once: true });
    video.currentTime = t;
  });
}

/** Jump the analysed video to rep i (a moment before it starts) and play it. */
export function jumpToRep(i) {
  const end = app.repTimes[i];
  const a = app.counter.attempts[i];
  if (end == null || !app.file) return;
  const length = (a?.eccentric ?? 0) + (a?.concentric ?? 0) || 2.5;
  $("result").close();
  el.video.currentTime = Math.max(0, end - length - 0.5);
  el.video.play().catch(() => {});
  el.stage.scrollIntoView({ behavior: "smooth", block: "start" });
}
