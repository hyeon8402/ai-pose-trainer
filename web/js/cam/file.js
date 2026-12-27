/**
 * Analysing a video from the gallery, picture by picture.
 */
import { drawSkeleton } from "../draw.js";
import { LandmarkFilter } from "../filter.js";
import { MODEL_KO } from "./text.js";
import { app, clearSet, ctx, el, newTurn, stillMine } from "./state.js";
import { celebrateRep, notify, renderControls, setStatus } from "./ui.js";
import { ensureDetector, ensureModel } from "./model.js";
import { lastRepLine, render } from "./hud.js";
import { keepScreenAwake, stopSession } from "./session.js";
import { FILE_FPS, knowDuration, seekTo } from "./playback.js";
import { loop, stopCamera } from "./live.js";

/**
 * Analyse a video from the gallery: it plays once at normal speed (so speeds and tempo
 * stay true) while the counter runs, then the set result opens. Afterwards the video can
 * be played back with the skeleton, and tapping a rep in the result jumps to it.
 */
export async function analyseFile(file) {
  if (!file) return;
  stopCamera(); // also one that is still being opened
  if (app.file) closeFile(false);
  const turn = newTurn();
  try {
    if (!app.detector) setStatus("AI 모델 불러오는 중...");
    await ensureDetector();
  } catch (_error) {
    if (!stillMine(turn)) return;
    setStatus("카메라 꺼짐");
    el.splashError.textContent = "AI 모델을 불러오지 못했어요. 인터넷 연결을 확인해 주세요 (처음 한 번은 필요해요).";
    return;
  }
  if (!stillMine(turn)) return;
  const url = URL.createObjectURL(file);
  // clip: the same video analysed again is not "the last set" to compare with (set-result.js)
  app.file = { url, name: file.name, clip: `${file.lastModified || 0}-${file.size}` };
  app.counter.reset();
  clearSet();
  const video = el.video;
  video.srcObject = null;
  video.loop = false;
  video.muted = true;
  video.controls = false;
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      video.addEventListener("loadeddata", resolve, { once: true });
      video.addEventListener("error", () => reject(video.error), { once: true });
    });
    await knowDuration(video);
  } catch (_error) {
    if (!stillMine(turn)) return;
    closeFile();
    el.splashError.textContent = "이 영상을 열지 못했어요. 폰으로 찍은 MP4 영상으로 다시 골라 주세요.";
    return;
  }
  if (!stillMine(turn)) return;
  const { videoWidth: w, videoHeight: h } = video;
  el.canvas.width = w;
  el.canvas.height = h;
  el.stage.style.setProperty("--ratio", `${w} / ${h}`);
  el.stage.style.setProperty("--ratio-num", String(w / h));
  el.stage.classList.remove("mirrored");
  el.stage.classList.add("file");
  el.splash.hidden = true;
  el.hud.hidden = false;
  for (const button of [el.btnFlip, el.btnRec, el.btnCameraOff]) button.disabled = true;
  el.btnReset.disabled = false;
  el.btnStart.disabled = false;
  app.measuredFrom = Date.now();
  app.sessionStartedAt = file.lastModified && Date.now() - file.lastModified < 6 * 3600e3 ? file.lastModified : Date.now();
  if (app.loopId === null) app.loopId = requestAnimationFrame(loop);
  await runFile(FILE_MODEL);
}

// A saved video has no hurry: it is analysed with the most accurate model, frame by frame
// (every frame, none dropped), and the video's own clock is used for all timings.
export const FILE_MODEL = "heavy";

/** Analyse the opened video from the start with the given model. */
export async function runFile(model) {
  const video = el.video;
  video.pause();
  video.controls = false;
  app.reviewing = false;
  app.running = true;
  // the last video's numbers go first: a stop while the model loads must not show them
  app.counter.reset();
  clearSet();
  const run = Symbol("file run");
  app.fileRun = run;
  keepScreenAwake(true);
  renderControls();
  const used = await ensureModel(model);
  if (app.fileRun !== run || !app.file || !app.running) return;
  app.filter = new LandmarkFilter(); // fresh bone lengths for this video
  app.lastVideoTime = -1;
  app.frameLog = [];
  const base = performance.now() / 1000 + 1; // timestamps keep increasing across runs
  app.fileModel = used;
  app.runStart = base;
  app.fileNow = base;
  const duration = video.duration || 0;
  const frames = Math.max(1, Math.floor(duration * FILE_FPS));
  for (let i = 0; i <= frames; i++) {
    if (app.fileRun !== run || !app.file || !app.running) return;
    const t = Math.min(duration, i / FILE_FPS);
    await seekTo(video, t);
    if (app.fileRun !== run || !app.file || !app.running) return;
    const now = base + t;
    app.fileNow = now;
    let raw = app.detector.detect(video, now * 1000);
    if (app.detector.switching) {
      await app.detector.switching; // the GPU failed: this frame again on the CPU
      if (app.fileRun !== run || !app.file || !app.running) return;
      raw = app.detector.detect(video, now * 1000);
    }
    const landmarks = app.filter.apply(raw, now);
    app.frameLog.push({ t, lm: landmarks });
    drawSkeleton(ctx, landmarks, el.canvas.width, el.canvas.height);
    app.counter.setUp(null); // the phone's tilt says nothing about a saved video
    app.up = null;
    const state = app.counter.update(landmarks, now);
    if (state.count > app.seenCount) celebrateRep();
    app.seenCount = state.count;
    while (app.repTimes.length < app.counter.attempts.length) app.repTimes.push(t);
    render(state, now);
    Object.assign(app.frameLog[app.frameLog.length - 1], { count: state.count, fb: state.feedback || "", last: lastRepLine() });
    if (i % 10 === 0) setStatus(`영상 분석 중 ${Math.round((100 * i) / frames)}% · ${MODEL_KO[used]} 모델`);
  }
  if (app.fileRun === run) onFileEnded();
}

export function onFileEnded() {
  if (!app.file || app.reviewing) return;
  const analysed = Boolean(app.frameLog?.length);
  app.fileRun = null;
  if (app.running) stopSession();
  app.reviewing = true;
  el.video.controls = true;
  const found = app.counter.attempts.length;
  setStatus(!analysed ? "분석을 멈췄어요" : found ? "분석 끝" : "반복을 못 찾았어요");
  if (analysed && !found) notify("반복을 찾지 못했어요. 옆에서, 머리부터 발끝까지 찍었는지 확인해 주세요", 6000);
  renderControls();
}

/** Back to the start screen (camera off, no file). */
export function closeFile(showSplash = true) {
  if (!app.file) return;
  app.exporting?.abort();
  if (app.running) {
    app.running = false;
    keepScreenAwake(false);
  }
  newTurn();
  app.fileRun = null;
  app.counter.reset(); // nothing of this video stays on the screen or in the next set
  clearSet();
  el.video.pause();
  el.video.removeAttribute("src");
  el.video.controls = false;
  el.video.load();
  URL.revokeObjectURL(app.file.url);
  app.file = null;
  app.reviewing = false;
  el.stage.classList.remove("file");
  if (app.loopId !== null) cancelAnimationFrame(app.loopId);
  app.loopId = null;
  ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
  if (showSplash) {
    el.hud.hidden = true;
    el.splash.hidden = false;
    for (const button of [el.btnStart, el.btnReset, el.btnFlip, el.btnRec, el.btnModel, el.btnCameraOff]) button.disabled = true;
    el.btnCamera.disabled = false;
    el.btnCamera.textContent = "카메라 켜기";
    el.splashError.textContent = "";
    clearTimeout(app.statusTimer);
    setStatus("카메라 꺼짐");
    renderControls();
  }
}
