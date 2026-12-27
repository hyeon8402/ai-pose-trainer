/**
 * The live camera: on, off, front or back, and the loop that measures every picture.
 */
import { drawSkeleton } from "../draw.js";
import { explainCameraError } from "./text.js";
import { app, clearSet, ctx, el, newTurn, nowSeconds, stillMine } from "./state.js";
import { celebrateRep, notify, readyText, renderControls, renderModel, setStatus } from "./ui.js";
import { startTiltSensor, upInCamera } from "./tilt.js";
import { ensureDetector, ensureModel } from "./model.js";
import { render } from "./hud.js";
import { drawRecordingFrame, startRecording, stopRecording } from "./record.js";
import { stopSession } from "./session.js";
import { drawFromLog } from "./playback.js";

const IDLE_OFF_SECONDS = 180; // 운동·녹화 중이 아니고 사람도 안 보이면 이만큼 뒤에 카메라를 꺼요

/**
 * Open the camera. `exact` insists on that camera (used when flipping); otherwise it is
 * only a preference, so a laptop with one webcam still works.
 */
async function openStream(facing, turn, exact = false) {
  // Release the current camera FIRST: many phones cannot open a second camera while
  // the first one is still running.
  if (app.stream) {
    app.stream.getTracks().forEach((track) => track.stop());
    app.stream = null;
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: exact ? { exact: facing } : { ideal: facing },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    audio: false,
  });
  if (!stillMine(turn)) {
    stream.getTracks().forEach((track) => track.stop());
    throw new DOMException("closed meanwhile", "AbortError");
  }
  app.stream = stream;
  // another app took the camera, or it was unplugged
  stream.getVideoTracks()[0].addEventListener("ended", () => app.stream === stream && stopCamera("카메라가 꺼졌어요. 다시 켜 주세요."));
  el.video.srcObject = stream;
  await el.video.play();
  if (!el.video.videoWidth) {
    await new Promise((resolve) => el.video.addEventListener("loadedmetadata", resolve, { once: true }));
  }
  if (!stillMine(turn)) throw new DOMException("closed meanwhile", "AbortError"); // stopCamera already closed it

  const { videoWidth: w, videoHeight: h } = el.video;
  el.canvas.width = w;
  el.canvas.height = h;
  el.stage.style.setProperty("--ratio", `${w} / ${h}`);
  el.stage.style.setProperty("--ratio-num", String(w / h));

  const reported = stream.getVideoTracks()[0].getSettings().facingMode;
  el.stage.classList.toggle("mirrored", (reported || facing) !== "environment"); // selfie view
  app.facing = facing;
  app.lastVideoTime = -1;
  app.filter.reset(); // a different picture: forget the old bone lengths
  // switching cameras stops the old stream for a moment, which ends the loop: restart it
  if (app.loopId === null && app.detector && el.splash.hidden) {
    app.loopId = requestAnimationFrame(loop);
  }
}

export async function enableCamera() {
  el.splashError.textContent = "";
  el.splashError.classList.remove("info");
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    el.splashError.textContent =
      "카메라를 쓰려면 보안 연결(https)이 필요해요. https 주소로 열어 주세요.";
    return;
  }
  const turn = newTurn();
  el.btnCamera.disabled = true;
  el.btnCamera.textContent = "불러오는 중...";

  startTiltSensor(); // needs the tap on iPhone, so start it here
  // Audio can only start after a tap, so prepare it here.
  try {
    app.audio = app.audio || new (window.AudioContext || window.webkitAudioContext)();
  } catch (_error) {
    app.audio = null;
  }

  try {
    setStatus(app.detector ? "카메라 켜는 중..." : app.heavy ? "정확도 우선 모델 불러오는 중... (처음엔 오래 걸려요)" : "AI 모델 불러오는 중...");
    try {
      await ensureDetector();
    } catch (error) {
      throw Object.assign(new Error("model"), { cause: error, isModelError: true });
    }
    if (!stillMine(turn)) return;
    // a video analysis leaves the big model loaded: go back to the one chosen for the camera
    await ensureModel(app.heavy ? "heavy" : "full");
    if (!stillMine(turn)) return;
    app.counter.reset();
    clearSet();
    await openStream(app.facing, turn);
  } catch (error) {
    if (!stillMine(turn)) return;
    el.splashError.textContent = error.isModelError
      ? "AI 모델을 불러오지 못했어요. 인터넷 연결을 확인해 주세요 (처음 한 번은 필요해요)."
      : explainCameraError(error);
    el.btnCamera.disabled = false;
    el.btnCamera.textContent = "다시 시도";
    setStatus("카메라 꺼짐");
    return;
  }

  el.splash.hidden = true;
  el.hud.hidden = false;
  for (const button of [el.btnStart, el.btnReset, el.btnFlip, el.btnRec, el.btnModel, el.btnCameraOff]) {
    button.disabled = false;
  }
  const noHeavy = app.heavy && app.detector.modelName !== "heavy";
  if (noHeavy) app.heavy = false; // could not load it: show the switch as off
  renderModel();
  renderControls();
  setStatus(readyText());
  if (noHeavy) notify("정확도 우선 모델을 못 불러와서 기본 모델로 시작했어요", 5000);
  app.lastActive = nowSeconds();
  if (app.loopId === null) app.loopId = requestAnimationFrame(loop);
}

/**
 * Turn the camera off (button, leaving the app, or nobody around for a while). The AI
 * model stays loaded, so turning it back on is quick. A recording is saved first.
 */
export function stopCamera(message = "") {
  newTurn(); // a camera still being opened must not come on after this
  if (app.rec) stopRecording();
  if (app.running) stopSession();
  app.stream?.getTracks().forEach((track) => track.stop());
  app.stream = null;
  el.video.srcObject = null;
  if (app.loopId !== null) cancelAnimationFrame(app.loopId);
  app.loopId = null;
  ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
  for (const button of [el.btnStart, el.btnReset, el.btnFlip, el.btnRec, el.btnModel, el.btnCameraOff]) {
    button.disabled = true;
  }
  el.hud.hidden = true;
  el.splash.hidden = false;
  el.btnCamera.disabled = false;
  el.btnCamera.textContent = "카메라 켜기";
  el.splashError.textContent = message;
  el.splashError.classList.toggle("info", Boolean(message));
  clearTimeout(app.statusTimer);
  setStatus("카메라 꺼짐");
  renderControls();
}

export async function flipCamera() {
  if (app.running) return;
  const turn = newTurn();
  if (app.rec) stopRecording(); // the video size can change with the camera
  const previous = app.facing;
  const target = previous === "user" ? "environment" : "user";
  el.btnFlip.disabled = true;
  setStatus("카메라 바꾸는 중...");
  try {
    await openStream(target, turn, true);
    notify(target === "user" ? "전면 카메라" : "후면 카메라");
  } catch (error) {
    // Go back to the camera that was working, then explain what happened.
    if (!stillMine(turn)) return;
    try {
      await openStream(previous, turn);
    } catch (_ignored) {
      if (stillMine(turn)) stopCamera("카메라를 다시 열지 못했어요. 카메라 켜기를 눌러 주세요.");
      return;
    }
    const noOtherCamera = error && (error.name === "OverconstrainedError" || error.name === "NotFoundError");
    notify(noOtherCamera ? "다른 카메라가 없어요" : "카메라를 바꾸지 못했어요");
  } finally {
    renderControls();
  }
}

export function loop() {
  if (!app.stream && !app.file) {
    app.loopId = null;
    return;
  }
  app.loopId = requestAnimationFrame(loop);
  const video = el.video;
  if (app.file && app.running) return; // runFile() handles the frames itself
  if (video.readyState < 2 || video.currentTime === app.lastVideoTime) return;
  app.lastVideoTime = video.currentTime;
  if (app.file) {
    // play back what was analysed (no new detection)
    if (app.frameLog?.length) drawFromLog(video.currentTime);
    else ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
    return;
  }

  const nowMs = performance.now();
  const dt = nowMs - app.lastFrameMs;
  app.lastFrameMs = nowMs;
  if (dt > 0 && dt < 1000) app.fps = app.fps ? 0.9 * app.fps + 0.1 * (1000 / dt) : 1000 / dt;

  const raw = app.detector.detect(video, nowMs);
  const landmarks = app.filter.apply(raw, nowMs / 1000);
  const nowS = nowMs / 1000;
  if (landmarks || app.running || app.rec) app.lastActive = nowS;
  if (nowS - app.lastActive > IDLE_OFF_SECONDS) {
    stopCamera("한동안 아무도 안 보여서 카메라를 껐어요.");
    return;
  }
  drawSkeleton(ctx, landmarks, el.canvas.width, el.canvas.height);

  const now = nowMs / 1000;
  const up = upInCamera();
  app.counter.setUp(up);
  app.up = up;
  let state;
  if (app.running && now >= app.runStart) {
    state = app.counter.update(landmarks, now);
    if (state.count > app.seenCount) celebrateRep();
    app.seenCount = state.count;
  } else {
    state = {
      count: app.counter.count,
      angle: null,
      feedback: app.running ? "Get ready..." : "Press Start",
      feedbackOk: true,
      torso: null,
    };
  }
  render(state, now);
  if (app.autoRecPending && app.running && now >= app.runStart) {
    app.autoRecPending = false;
    if (!app.rec) startRecording(true);
  }
  if (app.rec) drawRecordingFrame(state, now);
}
