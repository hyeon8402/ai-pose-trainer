/**
 * One set: countdown, start, stop, keeping the screen on.
 */
import { app, autoRecOn, clearSet, nowSeconds, prepSeconds } from "./state.js";
import { renderControls } from "./ui.js";
import { stopRecording } from "./record.js";
import { showResult } from "./result.js";

export async function keepScreenAwake(on) {
  try {
    if (on && "wakeLock" in navigator) {
      const lock = await navigator.wakeLock.request("screen");
      if (app.running && !app.wakeLock) app.wakeLock = lock;
      else await lock.release(); // the set was cancelled while asking
    } else if (!on && app.wakeLock) {
      const lock = app.wakeLock;
      app.wakeLock = null;
      await lock.release();
    }
  } catch (_error) {
    /* not supported or refused: not important */
  }
}

export function startSession() {
  if (app.switching || !app.stream) return;
  app.counter.reset();
  clearSet();
  app.sessionStartedAt = app.measuredFrom = Date.now();
  app.runStart = nowSeconds() + prepSeconds();
  // "시작할 때 녹화": starts when the countdown ends; a recording already running is left alone
  app.autoRecPending = autoRecOn() && !app.rec;
  app.running = true;
  keepScreenAwake(true);
  renderControls();
}

export function stopSession() {
  const now = app.file && app.fileNow != null ? app.fileNow : nowSeconds();
  app.lastElapsed = Math.max(0, now - app.runStart);
  app.running = false;
  app.autoRecPending = false;
  if (app.rec?.auto) stopRecording(); // only the recording the set started; a manual one goes on
  app.counter.finish(now);
  // a rep cut off by the end is added by finish(): it needs its place in the video too
  while (app.file && app.repTimes.length < app.counter.attempts.length) app.repTimes.push(Math.max(0, now - app.runStart));
  keepScreenAwake(false);
  renderControls();
  if (app.counter.attempts.length) showResult();
}
