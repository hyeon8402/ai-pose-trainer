/**
 * AI Pose Trainer (web): camera -> pose landmarks -> rep counting, all in the browser.
 *
 * Phase 1: camera, skeleton, squat and push-up counting, session timer, feedback.
 */
import { askConfirm } from "./ask.js";
import { drawLayers, drawSkeleton } from "./draw.js";
import { EXERCISES, depthLabel } from "./exercises.js";
import { LandmarkFilter } from "./filter.js";
import { ProfileRecorder, loadProfile, saveProfile, clearProfile, VIEW_SECONDS } from "./body-profile.js";
import { findExercise } from "./log/catalog.js";
import { CAMERA_TO_LOG, addCameraSet, load as loadLog, save as saveLog } from "./log/store.js";
import { fixMp4Duration } from "./mp4fix.js";
import { PoseDetector } from "./pose.js";
import { isApp, saveVideo } from "./native.js";
import { barsSvg, compareRows, fixedSince, lastMeasured, repBars, setNumbers } from "./set-result.js";
import { betterHip, rail, timingStatus } from "./machine-motion.js";

const COUNTDOWN_SECONDS = 3;
const IDLE_OFF_SECONDS = 180; // 운동·녹화 중이 아니고 사람도 안 보이면 이만큼 뒤에 카메라를 꺼요

// ---- 한글 표시 --------------------------------------------------------------------
// exercises.js의 영어 메시지는 테스트와 맞추기 위해 그대로 두고, 화면에 보일 때만 바꿔요.
const EXERCISE_KO = { Squat: "스쿼트", "Hack squat": "핵 스쿼트", "Push-up": "팔굽혀펴기", "Bench press": "벤치프레스", "Chest press": "체스트 프레스" };
const FEEDBACK_KO = {
  "No person detected": "사람이 보이지 않아요",
  "Step back: show hips, knees and ankles": "뒤로 물러나서 엉덩이·무릎·발목이 보이게 해 주세요",
  "Show your full body from the side": "몸 전체가 옆에서 보이게 해 주세요",
  "Get into push-up position": "팔굽혀펴기 자세를 잡아 주세요",
  "Go lower": "조금 더 내려가요",
  "Good rep!": "좋아요!",
  "Check this rep": "이 회차는 확인 필요 (안 셈)",
  "Keep your chest up": "가슴을 펴 주세요",
  "Good depth - now stand up": "충분해요, 이제 일어나요",
  "Good depth - push up": "충분해요, 이제 밀어 올려요",
  "Keep going down": "계속 내려가요",
  "Ready - start squatting": "준비됐어요, 앉아 보세요",
  "Keep your body aligned": "몸을 일직선으로 유지해요",
  "Good posture": "자세 좋아요",
  "Get ready...": "준비하세요...",
  "Press Start": "시작을 누르세요",
  "Show your arm and hip from the side": "팔과 엉덩이가 옆에서 보이게 해 주세요",
  "Hold the bar over your chest": "바를 가슴 위로 들어 주세요",
  "Good depth - press up": "충분해요, 이제 밀어 올려요",
  "Hold your arms out in front of your chest": "팔을 가슴 앞으로 뻗어 주세요",
  "Good depth - press": "충분해요, 이제 밀어요",
  "Lower to your chest": "가슴 쪽으로 내려요",
  "Ready - start pressing": "준비됐어요, 시작해 보세요",
  "Hold the handles in front of your chest": "손잡이를 가슴 앞에서 잡아 주세요",
  "Good depth - push forward": "충분해요, 이제 앞으로 밀어요",
  "Bring the handles to your chest": "손잡이를 가슴 쪽으로 당겨요",
  "Lower the bar to your chest": "바를 가슴까지 내려요",
  "Ready - lower the bar": "준비됐어요, 바를 내려 보세요",
  Review: "다시 보기 · 결과에서 회차를 누르면 그 장면으로 가요",
};
const ko = (text) => FEEDBACK_KO[text] ?? text;
const DEPTH_KO = { "below parallel": "패럴렐 아래", parallel: "패럴렐", half: "하프", quarter: "쿼터" };
/** "패럴렐 아래 (-12°)" */
const depthText = (deg) => {
  const label = depthLabel(deg);
  return label ? `${DEPTH_KO[label]} (${deg > 0 ? "+" : ""}${Math.round(deg)}\u00b0)` : "-";
};
const MODEL_KO = { heavy: "정확도 우선", full: "기본", lite: "가벼운" };
const readyText = () =>
  `준비 완료 (${MODEL_KO[app.detector.modelName] ?? app.detector.modelName} 모델 · ${app.detector.delegate === "GPU" ? "GPU" : "CPU"})`;
const $ = (id) => document.getElementById(id);

const el = {
  stage: $("stage"),
  video: $("video"),
  canvas: $("overlay"),
  hud: $("hud"),
  reps: $("reps"),
  clock: $("clock"),
  clockLabel: $("clock-label"),
  countdown: $("countdown"),
  feedback: $("feedback"),
  splash: $("splash"),
  splashError: $("splash-error"),
  status: $("status"),
  picker: $("exercise-picker"),
  btnCamera: $("btn-camera"),
  btnStart: $("btn-start"),
  btnReset: $("btn-reset"),
  btnExport: $("btn-export"),
  btnFlip: $("btn-flip"),
  btnSound: $("btn-sound"),
  btnRec: $("btn-rec"),
  btnModel: $("btn-model"),
  btnProfile: $("btn-profile"),
  btnRegister: $("btn-register"),
  btnCameraOff: $("btn-camera-off"),
  btnFile: $("btn-file"),
  btnFileSplash: $("btn-file-splash"),
  fileInput: $("file-input"),
  guide: $("guide"),
  guideTitle: $("guide-title"),
  rec: $("rec"),
  halfReps: $("half-reps"),
  formWarnings: $("form-warnings"),
  angle: $("angle"),
  fps: $("fps"),
  depth: $("depth"),
  range: $("range"),
  bottom: $("bottom"),
  torso: $("torso"),
  torsoLabel: $("torso-label"),
  sway: $("sway"),
  tilt: $("tilt"),
  exRow: $("ex-row"),
  exName: $("ex-name"),
  lastLine: $("last-line"),
  btnDetail: $("btn-detail"),
  detail: $("detail"),
  settings: $("cam-settings"),
  btnSettings: $("btn-cam-settings"),
  autoRec: $("set-autorec"),
  prep: $("set-prep"),
};
const ctx = el.canvas.getContext("2d");

const app = {
  detector: null,
  stream: null,
  facing: "user",
  exerciseName: Object.keys(EXERCISES)[0],
  counter: null,
  running: false, // a session is active (countdown or counting)
  runStart: 0, // seconds (performance clock) when counting begins
  lastElapsed: 0,
  seenCount: 0,
  muted: false,
  audio: null,
  wakeLock: null,
  lastVideoTime: -1,
  lastFrameMs: 0,
  fps: 0,
  flashTimer: null,
  statusTimer: null,
  rec: null, // { recorder, chunks, canvas, ctx, start, type }
  orientation: null, // { beta, gamma } from the phone's tilt sensor
  filter: null, // drops impossible frames and smooths the jitter (see makeFilter)
  profile: loadProfile(), // "my body" registration, or null
  useProfile: loadSetting("body-profile") === "on", // body-profile correction for the main result
  reg: null, // registration in progress: { rec, view, waitUntil, last }
  frameLog: null, // video analysis: per frame { t, raw, base, profile, est } for comparing
  viewMode: "main", // review drawing: "main" | "base" | "profile" | "both"
  heavy: loadSetting("heavy-model") === "on", // 정확도 우선 모델을 쓸지
  loopId: null, // requestAnimationFrame id while the camera is on
  lastActive: 0, // seconds: last time someone was seen, or a session/recording ran
  file: null, // { url, name } while a video from the gallery is on screen
  reviewing: false, // the file has been analysed: playing it back only draws the skeleton
  repTimes: [], // video time (s) at the end of each attempt, for jumping to a rep
};

function loadSetting(key) {
  try {
    return localStorage.getItem(key);
  } catch (_error) {
    return null;
  }
}
function saveSetting(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (_error) {
    /* private mode etc.: the setting just isn't remembered */
  }
}
/**
 * "base": the filter as it always was. "profile": body-profile mode (the wrong end of an
 * odd bone is dropped instead of both, registered lengths when there are some, and a
 * display-only virtual skeleton). See filter.js and body-profile.js.
 */
function makeFilter(mode) {
  if (mode !== "profile") return new LandmarkFilter();
  // registered lengths are the pose model's own estimates: only used with the same model
  const model = app.detector?.modelName;
  const profile = model && app.profile && model === app.profile.model ? app.profile : null;
  const f = new LandmarkFilter({ pick: true, estimate: true, profile });
  f.profileNote = !app.profile ? "체형 등록 전 (이 영상에서 배운 길이만 사용)" : profile ? `등록값 사용 (${model} 모델)` : `등록값 안 씀: 등록 모델(${app.profile.model ?? "-"})과 지금 모델(${model ?? "-"})이 달라요`;
  return f;
}
const mainMode = () => (app.useProfile ? "profile" : "base");
app.filter = makeFilter(mainMode());

// 운동 기록 화면의 📷 버튼에서 오면 그 운동을 미리 골라 둬요 (?exercise=Bench%20press)
const askedExercise = new URLSearchParams(location.search).get("exercise");
if (askedExercise && EXERCISES[askedExercise]) app.exerciseName = askedExercise;
app.counter = newCounter(app.exerciseName);

/** A counter for the exercise, set to the user's height from the workout log settings. */
function newCounter(name) {
  const c = new EXERCISES[name]();
  const height = loadLog().settings.heightCm;
  if (height) c.setBodyHeight(height);
  return c;
}

// ---- small helpers -----------------------------------------------------------
/** Update text only when it changed (avoids needless layout work every frame). */
function setText(node, value) {
  const text = String(value);
  if (node._text !== text) {
    node.textContent = text;
    node._text = text;
  }
}
const fmtTime = (seconds) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const nowSeconds = () => performance.now() / 1000;

function setStatus(message) {
  setText(el.status, message);
}

// ---- 찍는 법 (종목마다) ----------------------------------------------------------
const GUIDE = {
  Squat: ["폰을 허리 높이에 고정해요 (거치대·물병에 기대기)", "몸 옆에서, 또는 45° 비스듬히 찍어요", "머리부터 발끝까지 다 나오게 (바벨까지)", "한 세트 2~10회, 20초 안쪽이 좋아요"],
  "Hack squat": ["폰을 머신 옆에 무릎~엉덩이 높이로 세워요", "몸 옆면이 보이게 (엉덩이·무릎·발목이 다 나오게)", "원판이 다리를 가리지 않는 쪽에서 찍어요", "한 세트 2~12회"],
  "Push-up": ["폰을 바닥에 세워서 2~3m 떨어뜨려요 (눕히지 말고 세워서)", "몸 옆면이 보이게 엎드려요", "머리부터 발끝까지 다 나오게", "한 세트 2~10회"],
  "Bench press": ["폰을 벤치 옆 1.5~2m, 벤치 높이에 세워요", "어깨·팔꿈치·손목·엉덩이가 옆에서 보이게", "바가 화면 밖으로 나가지 않게", "무거운 무게는 보조자와 함께"],
  "Chest press": ["폰을 머신 옆에 가슴 높이로 세워요", "어깨·팔꿈치·손목·엉덩이가 옆에서 보이게", "손잡이까지 화면에 들어오게", "한 세트 2~12회"],
};
function renderGuide() {
  if (!el.guide) return;
  setText(el.guideTitle, `${EXERCISE_KO[app.exerciseName] ?? app.exerciseName} 찍는 법`);
  el.guide.innerHTML = (GUIDE[app.exerciseName] || []).map((t, i) => `<li><b>${i + 1}</b>${t}</li>`).join("");
}

// ---- exercise picker ---------------------------------------------------------
function buildPicker() {
  el.picker.replaceChildren();
  for (const name of Object.keys(EXERCISES)) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "radio");
    button.textContent = EXERCISE_KO[name] ?? name;
    button.dataset.exercise = name;
    button.setAttribute("aria-checked", String(name === app.exerciseName));
    button.addEventListener("click", () => selectExercise(name));
    el.picker.append(button);
  }
}

function selectExercise(name) {
  if (app.running || name === app.exerciseName) return;
  app.exerciseName = name;
  app.counter = newCounter(name);
  app.seenCount = 0;
  app.lastElapsed = 0;
  for (const button of el.picker.children) {
    button.setAttribute("aria-checked", String(button.dataset.exercise === name));
  }
  setText(el.exName, EXERCISE_KO[name] ?? name);
  toggleExercises(false);
  renderGuide();
}

// ---- camera ------------------------------------------------------------------
function explainCameraError(error) {
  switch (error && error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "카메라 권한이 거부됐어요. 브라우저 설정에서 이 사이트의 카메라를 허용한 뒤 다시 시도해 주세요.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "이 기기에서 카메라를 찾지 못했어요.";
    case "NotReadableError":
      return "다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.";
    case "NotSupportedError":
      return "이 브라우저에서는 카메라를 쓸 수 없어요. 최신 크롬이나 사파리로 열어 주세요.";
    default:
      return `카메라를 켜지 못했어요 (${(error && error.message) || error}).`;
  }
}

/**
 * Open the camera. `exact` insists on that camera (used when flipping); otherwise it is
 * only a preference, so a laptop with one webcam still works.
 */
async function openStream(facing, exact = false) {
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
  app.stream = stream;
  el.video.srcObject = stream;
  await el.video.play();
  if (!el.video.videoWidth) {
    await new Promise((resolve) => el.video.addEventListener("loadedmetadata", resolve, { once: true }));
  }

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

async function enableCamera() {
  el.splashError.textContent = "";
  el.splashError.classList.remove("info");
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    el.splashError.textContent =
      "카메라를 쓰려면 보안 연결(https)이 필요해요. https 주소로 열어 주세요.";
    return;
  }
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
    if (!app.detector) {
      setStatus("AI 모델 불러오는 중...");
      try {
        if (app.heavy) setStatus("정확도 우선 모델 불러오는 중... (처음엔 오래 걸려요)");
        app.detector = await PoseDetector.create(app.heavy ? "heavy" : "full", heavyProgress);
      } catch (error) {
        throw Object.assign(new Error("model"), { cause: error, isModelError: true });
      }
    }
    await openStream(app.facing);
  } catch (error) {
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
  if (app.heavy && app.detector.modelName !== "heavy") {
    app.heavy = false; // could not load it: show the switch as off
    notify("정확도 우선 모델을 못 불러와서 기본 모델로 시작했어요", 5000);
  }
  renderModel();
  renderControls();
  setStatus(readyText());
  app.lastActive = nowSeconds();
  if (app.loopId === null) app.loopId = requestAnimationFrame(loop);
}

/**
 * Turn the camera off (button, leaving the app, or nobody around for a while). The AI
 * model stays loaded, so turning it back on is quick. A recording is saved first.
 */
function stopCamera(message = "") {
  if (!app.stream) return;
  if (app.rec) stopRecording();
  if (app.running) stopSession();
  app.stream.getTracks().forEach((track) => track.stop());
  app.stream = null;
  el.video.srcObject = null;
  if (app.loopId !== null) cancelAnimationFrame(app.loopId);
  app.loopId = null;
  ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
  clearTimeout(app.statusTimer);
  for (const button of [el.btnStart, el.btnReset, el.btnFlip, el.btnRec, el.btnModel, el.btnCameraOff]) {
    button.disabled = true;
  }
  el.hud.hidden = true;
  el.splash.hidden = false;
  el.btnCamera.disabled = false;
  el.btnCamera.textContent = "카메라 켜기";
  el.splashError.textContent = message;
  el.splashError.classList.toggle("info", Boolean(message));
  setStatus("카메라 꺼짐");
  renderControls();
}

// ---- 찍어 둔 영상 분석 --------------------------------------------------------------
/**
 * Analyse a video from the gallery: it plays once at normal speed (so speeds and tempo
 * stay true) while the counter runs, then the set result opens. Afterwards the video can
 * be played back with the skeleton, and tapping a rep in the result jumps to it.
 */
async function analyseFile(file) {
  if (!file) return;
  if (app.stream) stopCamera();
  if (app.file) closeFile(false);
  el.splashError.textContent = "";
  try {
    if (!app.detector) {
      setStatus("AI 모델 불러오는 중...");
      app.detector = await PoseDetector.create(app.heavy ? "heavy" : "full", heavyProgress);
    }
  } catch (_error) {
    el.splashError.textContent = "AI 모델을 불러오지 못했어요. 인터넷 연결을 확인해 주세요 (처음 한 번은 필요해요).";
    return;
  }
  const url = URL.createObjectURL(file);
  app.file = { url, name: file.name };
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
  } catch (_error) {
    closeFile(false);
    el.splashError.textContent = "이 영상을 열지 못했어요. 폰으로 찍은 MP4 영상으로 다시 골라 주세요.";
    return;
  }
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
  app.compare = []; // results of this video per model, to compare them
  if (app.loopId === null) app.loopId = requestAnimationFrame(loop);
  await runFile(FILE_MODEL);
}

// A saved video has no hurry: it is analysed with the most accurate model, frame by frame
// (every frame, none dropped), and the video's own clock is used for all timings.
const FILE_MODEL = "heavy";
const FILE_FPS = 30;

/** The app downloads the "heavy" model once, the first time it is used. */
function heavyProgress(part) {
  setStatus(`정확도 우선 모델을 폰에 받는 중... ${Math.round(part * 100)}% (처음 한 번만)`);
}

/** Switch the pose model if needed; returns the model actually in use. */
async function ensureModel(name) {
  if (app.detector.modelName === name) return name;
  setStatus(name === "heavy" ? "정확도 우선 모델 불러오는 중... (처음엔 오래 걸려요)" : "기본 모델로 바꾸는 중...");
  try {
    await app.detector.useModel(name);
  } catch (_error) {
    notify(`${MODEL_KO[name]} 모델을 못 불러와서 ${MODEL_KO[app.detector.modelName]} 모델로 분석해요`, 5000);
  }
  app.heavy = app.detector.modelName === "heavy";
  renderModel();
  return app.detector.modelName;
}

// ---- "my body" registration --------------------------------------------------
const REG_LIMIT = 90; // s: give up and keep what was collected

async function startReg() {
  if (app.file || app.running) return;
  if (!app.stream) {
    await enableCamera();
    if (!app.stream) return;
  }
  const now = performance.now() / 1000;
  app.reg = { rec: new ProfileRecorder(), view: "front", waitUntil: now + 3, start: now, msg: "" };
  el.hud.hidden = false;
  notify("폰을 세워 고정하고, 머리부터 발끝까지 보이게 서 주세요. 정면 5초 → 옆면 5초", 5000);
  renderControls();
}

/** One camera frame during registration (raw detections: no filter). */
function regStep(raw, t) {
  const r = app.reg;
  const label = r.view === "front" ? "정면" : "옆면";
  if (t < r.waitUntil) {
    r.msg = r.view === "front" ? `정면으로 서서 팔을 몸에서 조금 띄워 주세요 · ${Math.ceil(r.waitUntil - t)}` : `옆으로 돌아서 주세요 · ${Math.ceil(r.waitUntil - t)}`;
    r.rec.prevT = t;
    return;
  }
  const res = r.rec.collectFrame(raw, t, r.view, { width: el.canvas.width, height: el.canvas.height });
  r.msg = `${label} ${Math.min(VIEW_SECONDS, r.rec.time[r.view]).toFixed(1)} / ${VIEW_SECONDS}초 · ${res.ok ? "그대로 멈춰 있어요" : res.reason}`;
  if (r.rec.done(r.view)) {
    if (r.view === "front") {
      r.view = "side";
      r.waitUntil = t + 4;
      r.rec.prev = null;
      beep();
    } else endReg(true);
  } else if (t - r.start > REG_LIMIT) endReg(true);
}

/** Finish (keep = show the result and ask to save) or cancel the registration. */
function endReg(keep) {
  const r = app.reg;
  app.reg = null;
  renderControls();
  if (!keep || !r) return notify("체형 등록을 취소했어요", 3000);
  beep();
  const p = r.rec.buildProfile(app.detector?.modelName ?? null);
  const row = (part, ok) => `<tr><td>${part}</td><td class="${ok ? "r-good" : "r-borderline"}">${ok ? "등록 완료" : "자료 부족"}</td></tr>`;
  const any = Object.values(p.parts).some(Boolean);
  $("result-body").innerHTML = `
    <h2 id="result-title" tabindex="-1">내 체형 등록 결과</h2>
    <table class="rep-table"><tbody>${Object.entries(p.parts).map(([k, v]) => row(k, v)).join("")}</tbody></table>
    <p class="legend-line">정면 ${p.seconds.front.toFixed(1)}초 · 옆면 ${p.seconds.side.toFixed(1)}초 모았어요. 길이는 AI 모델이 추정한 값이라 실제 뼈 길이와는 달라요. 저장되는 건 숫자(중앙값·흩어짐·개수)뿐이고 사진·영상은 저장하지 않아요.</p>
    ${any ? "" : '<p class="legend-line">등록된 부위가 없어요. 전신이 다 보이게, 움직이지 말고 다시 해 주세요.</p>'}
    ${app.profile ? '<p class="legend-line">저장하면 이전 등록을 바꿔요.</p>' : ""}
    <div class="save-row">
      ${any ? '<button class="btn primary" type="button" data-reg="save">저장</button>' : ""}
      <button class="btn" type="button" data-reg="again">다시 등록</button>
      ${app.profile ? '<button class="btn" type="button" data-reg="clear">등록 지우기</button>' : ""}
      <button class="btn" type="button" id="close-result">닫기</button>
    </div>`;
  app.pendingProfile = p;
  $("result").showModal();
}

function regAction(what) {
  $("result").close();
  if (what === "save") {
    if (saveProfile(app.pendingProfile)) {
      app.profile = app.pendingProfile;
      app.filter = makeFilter(mainMode());
      notify("체형을 저장했어요. '체형 보정'을 켜면 써요", 4000);
    } else notify("저장하지 못했어요 (저장 공간이 꽉 찼거나 막혀 있어요)", 5000);
  } else if (what === "again") startReg();
  else if (what === "clear") {
    clearProfile();
    app.profile = null;
    app.filter = makeFilter(mainMode());
    notify("등록한 체형을 지웠어요", 3000);
  }
  app.pendingProfile = null;
  renderControls();
}

/** Video review: draw the analysed frame nearest to time t, the way(s) chosen. */
function drawFromLog(t) {
  const log = app.frameLog;
  const i = Math.max(0, Math.min(log.length - 1, Math.round(t * FILE_FPS)));
  drawFrame(ctx, log[i], el.canvas.width, el.canvas.height);
}

/** One analysed frame's joints on a canvas (the screen, or the saved video's layer). */
function drawFrame(c, fr, w, h) {
  const mode = app.viewMode === "main" ? mainMode() : app.viewMode;
  const layers =
    mode === "both"
      ? [{ lm: fr.base, faded: true }, { lm: fr.profile, est: fr.est }]
      : mode === "profile"
        ? [{ lm: fr.profile, est: fr.est }]
        : [{ lm: fr.base, faded: false }];
  if (mode === "base") drawSkeleton(c, fr.base, w, h);
  else drawLayers(c, layers, w, h);
}

/**
 * The same detections, replayed through the other way (base <-> body profile) with a fresh
 * filter and counter. Same frames and times, so only the correction differs.
 */
function replayOther() {
  const log = app.frameLog;
  const main = mainMode();
  const other = main === "profile" ? "base" : "profile";
  const f = makeFilter(other);
  app.profileNote = (other === "profile" ? f : app.filter).profileNote;
  const c = newCounter(app.exerciseName);
  c.setUp(null);
  for (const fr of log) {
    const now = app.fileBase + fr.t;
    const lm = f.apply(fr.raw, now);
    fr[other] = lm;
    if (other === "profile") fr.est = new Map(f.estimates);
    c.update(lm, now);
  }
  c.finish(app.fileNow);
  app.pipelines = { [main]: pipeStats(app.counter, log, main), [other]: pipeStats(c, log, other) };
}

/** Numbers to compare the two ways on one video. */
function pipeStats(counter, log, mode) {
  const full = counter.attempts.filter((a) => a.full && !a.check);
  let hipRaw = 0;
  let hipLost = 0;
  let est = 0;
  for (const fr of log) {
    const raw = fr.raw;
    const lm = fr[mode];
    if (!raw || !lm) continue;
    if (Math.max(raw[23][2], raw[24][2]) >= 0.4) {
      hipRaw += 1;
      if (Math.max(lm[23][2], lm[24][2]) < 0.4) hipLost += 1;
    }
    if (mode === "profile" && fr.est?.size) est += 1;
  }
  const torso = { both: 0, one: 0, held: 0, missing: 0 };
  for (const a of full) for (const k of Object.keys(torso)) torso[k] += a.torsoSeen?.[k] ?? 0;
  return { mode, s: counter.summary(), full, hipLost: hipRaw ? hipLost / hipRaw : null, hipLostCount: hipLost, hipRawCount: hipRaw, torso, est, frames: log.length };
}

/** Seek the paused video to time t and wait until that frame is ready. */
function seekTo(video, t) {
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

/** Analyse the opened video from the start with the given model. */
async function runFile(model) {
  const video = el.video;
  video.pause();
  video.controls = false;
  app.reviewing = false;
  app.running = true;
  renderControls();
  const used = await ensureModel(model);
  if (!app.file || !app.running) return;
  app.filter = makeFilter(mainMode()); // fresh bone lengths for this video
  app.lastVideoTime = -1;
  app.repTimes = [];
  app.counter.reset();
  app.seenCount = 0;
  app.lastElapsed = 0;
  app.frameLog = []; // the model runs once; the other way is replayed from these frames
  app.pipelines = null;
  const run = Symbol("file run");
  app.fileRun = run;
  const base = performance.now() / 1000 + 1; // timestamps keep increasing across runs
  app.fileBase = base;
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
    const raw = app.detector.detect(video, now * 1000);
    const landmarks = app.filter.apply(raw, now);
    const est = mainMode() === "profile" ? new Map(app.filter.estimates) : null;
    app.frameLog.push({ t, raw, [mainMode()]: landmarks, est });
    if (est) drawLayers(ctx, [{ lm: landmarks, est }], el.canvas.width, el.canvas.height);
    else drawSkeleton(ctx, landmarks, el.canvas.width, el.canvas.height);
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

function onFileEnded() {
  if (!app.file || app.reviewing) return;
  app.fileRun = null;
  if (app.counter.attempts.length || app.running) {
    const s = app.counter.summary();
    app.compare = (app.compare ?? []).filter((x) => x.model !== app.fileModel);
    app.compare.push({ model: app.fileModel, s, full: app.counter.attempts.filter((a) => a.full && !a.check) });
  }
  if (app.running) stopSession();
  app.reviewing = true;
  el.video.controls = true;
  setStatus(app.counter.attempts.length ? "분석 끝" : "반복을 못 찾았어요");
  if (!app.counter.attempts.length) notify("반복을 찾지 못했어요. 옆에서, 머리부터 발끝까지 찍었는지 확인해 주세요", 6000);
  renderControls();
}

/** Back to the start screen (camera off, no file). */
function closeFile(showSplash = true) {
  if (!app.file) return;
  app.exporting?.abort();
  if (app.running) {
    app.running = false;
    app.counter.finish(nowSeconds());
  }
  app.fileRun = null;
  app.compare = [];
  el.video.pause();
  el.video.removeEventListener("ended", onFileEnded);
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
    setStatus("카메라 꺼짐");
    renderControls();
  }
}

/** Jump the analysed video to rep i (a moment before it starts) and play it. */
// ---- 뼈대 영상 저장 (분석한 영상 + 뼈대·횟수를 MP4로) ----------------------------------
/** Press once to make it, again while it runs to cancel. */
async function exportVideo() {
  if (app.exporting) return app.exporting.abort();
  if (!(app.file && app.reviewing && app.frameLog?.length)) return;
  const ac = new AbortController();
  app.exporting = ac;
  const video = el.video;
  const back = video.currentTime;
  video.pause();
  video.controls = false;
  exportLabel(0);
  renderControls();
  try {
    const { exportSkeletonVideo } = await import("./export-video.js");
    const blob = await exportSkeletonVideo({
      video,
      frames: app.frameLog,
      seek: (t) => seekTo(video, t),
      drawOverlay: drawFrame,
      drawHud: (c, fr, w, h, t) => drawHud(c, w, h, { count: fr.count ?? 0, clock: fmtTime(t), last: fr.last ?? "", message: ko(fr.fb || "") }),
      onProgress: exportLabel,
      signal: ac.signal,
    });
    await keepVideo(blob, `${fileStem("-skeleton")}.mp4`, "뼈대 영상을");
  } catch (error) {
    if (error?.name === "AbortError") notify("뼈대 영상 만들기를 멈췄어요", 3000);
    else notify(error?.name === "NotSupportedError" ? error.message : "뼈대 영상을 만들지 못했어요", 5000);
  } finally {
    if (app.file) {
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

function jumpToRep(i) {
  const end = app.repTimes[i];
  const a = app.counter.attempts[i];
  if (end == null || !app.file) return;
  const length = (a?.eccentric ?? 0) + (a?.concentric ?? 0) || 2.5;
  $("result").close();
  el.video.currentTime = Math.max(0, end - length - 0.5);
  el.video.play().catch(() => {});
  el.stage.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Show a short message in the status badge, then go back to the normal status. */
function notify(message, ms = 3500) {
  setStatus(message);
  clearTimeout(app.statusTimer);
  app.statusTimer = setTimeout(() => setStatus(readyText()), ms);
}

async function flipCamera() {
  if (app.running) return;
  if (app.rec) stopRecording(); // the video size can change with the camera
  const previous = app.facing;
  const target = previous === "user" ? "environment" : "user";
  el.btnFlip.disabled = true;
  setStatus("카메라 바꾸는 중...");
  try {
    await openStream(target, true);
    notify(target === "user" ? "전면 카메라" : "후면 카메라");
  } catch (error) {
    // Go back to the camera that was working, then explain what happened.
    try {
      await openStream(previous);
    } catch (_ignored) {
      /* keep going: the message below tells the user */
    }
    const noOtherCamera = error && (error.name === "OverconstrainedError" || error.name === "NotFoundError");
    notify(noOtherCamera ? "다른 카메라가 없어요" : "카메라를 바꾸지 못했어요");
  } finally {
    el.btnFlip.disabled = false;
  }
}

// ---- 폰 기울기 센서 ---------------------------------------------------------------
// 폰이 얼마나 기울어져 세워졌는지 알아야 몸통(등받이) 각도를 '진짜 수직' 기준으로 잴 수 있어요.

/** iPhone needs permission from a tap; Android just starts sending. */
async function startTiltSensor() {
  if (!("DeviceOrientationEvent" in window)) return;
  try {
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const answer = await DeviceOrientationEvent.requestPermission();
      if (answer !== "granted") return;
    }
  } catch (_error) {
    return;
  }
  window.addEventListener("deviceorientation", (event) => {
    if (event.beta === null || event.gamma === null) return;
    app.orientation = { beta: event.beta, gamma: event.gamma };
  });
}

/**
 * True "up" in camera coordinates (x right, y down, z away from the camera), from the
 * W3C device orientation angles. Device axes: x to the right of the screen, y to its top,
 * z out of the screen toward the user.
 */
function upInCamera() {
  const o = app.orientation;
  if (!o) return null;
  const rad = Math.PI / 180;
  const b = o.beta * rad;
  const g = o.gamma * rad;
  const ux = -Math.cos(b) * Math.sin(g);
  const uy = Math.sin(b);
  const uz = Math.cos(b) * Math.cos(g);
  // The camera picture follows the screen when the phone is turned sideways.
  const a = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * rad;
  const sx = ux * Math.cos(a) - uy * Math.sin(a); // toward the right of the picture
  const sy = ux * Math.sin(a) + uy * Math.cos(a); // toward the top of the picture
  // The back camera looks out of the back (-z); the selfie camera looks at the user (+z)
  // and its raw picture is left-right swapped compared with the screen.
  return app.facing === "environment" ? [sx, -sy, -uz] : [-sx, -sy, uz];
}

/** How far the phone is tilted: sideways in the picture, and forward/back. */
function phoneTilt(up) {
  const deg = 180 / Math.PI;
  const side = Math.atan2(up[0], -up[1]) * deg; // 0 = picture is level
  const pitch = Math.asin(Math.max(-1, Math.min(1, up[2]))) * deg; // + = camera looks up
  return { side, pitch };
}

// ---- session -----------------------------------------------------------------
async function keepScreenAwake(on) {
  try {
    if (on && "wakeLock" in navigator) {
      app.wakeLock = await navigator.wakeLock.request("screen");
    } else if (app.wakeLock) {
      await app.wakeLock.release();
      app.wakeLock = null;
    }
  } catch (_error) {
    /* not supported or refused: not important */
  }
}

/** 준비 시간 (s): 시작을 누르고 자리로 갈 시간. 설정에서 0/3/5/10, 처음엔 예전처럼 3초. */
function prepSeconds() {
  const v = Number(loadSetting("prep-seconds"));
  return [0, 3, 5, 10].includes(v) && loadSetting("prep-seconds") !== null ? v : COUNTDOWN_SECONDS;
}
const autoRecOn = () => loadSetting("rec-on-start") === "on";

function startSession() {
  app.counter.reset();
  app.sessionStartedAt = app.measuredFrom = Date.now();
  app.seenCount = 0;
  app.lastElapsed = 0;
  app.runStart = nowSeconds() + (app.file ? COUNTDOWN_SECONDS : prepSeconds());
  // "시작할 때 녹화": starts when the countdown ends; a recording already running is left alone
  app.autoRecPending = !app.file && autoRecOn() && !app.rec;
  app.running = true;
  keepScreenAwake(true);
  renderControls();
}

function stopSession() {
  const now = app.file && app.fileNow != null ? app.fileNow : nowSeconds();
  app.lastElapsed = Math.max(0, now - app.runStart);
  app.running = false;
  app.autoRecPending = false;
  if (app.rec?.auto) stopRecording(); // only the recording the set started; a manual one goes on
  app.counter.finish(now);
  keepScreenAwake(false);
  renderControls();
  if (app.file && app.frameLog?.length) replayOther();
  if (app.counter.attempts.length) showResult();
}

function resetSession() {
  app.autoRecPending = false;
  if (app.rec?.auto) stopRecording();
  if (app.running) {
    app.running = false;
    keepScreenAwake(false);
  }
  app.counter.reset();
  app.seenCount = 0;
  app.lastElapsed = 0;
  renderControls();
}

// ---- 모델 바꾸기 (정확도 우선 = heavy) ----------------------------------------------
function renderModel() {
  el.btnModel.setAttribute("aria-pressed", String(app.heavy));
}

async function toggleModel() {
  if (app.running || !app.detector) return;
  const want = !app.heavy;
  el.btnModel.disabled = true;
  setStatus(want ? "정확도 우선 모델 불러오는 중... (처음엔 오래 걸려요)" : "기본 모델로 바꾸는 중...");
  try {
    await app.detector.useModel(want ? "heavy" : "full");
    app.heavy = want;
    saveSetting("heavy-model", want ? "on" : "off");
    app.filter.reset();
    app.fps = 0; // measure the new model's speed from scratch
    notify(want ? "정확도 우선 모델로 바꿨어요. FPS를 확인해 보세요" : "기본 모델로 바꿨어요", 5000);
  } catch (_error) {
    notify("모델을 바꾸지 못했어요. 인터넷 연결을 확인해 주세요", 5000);
  } finally {
    el.btnModel.disabled = app.running;
    renderModel();
    app.filter = makeFilter(mainMode()); // registered lengths depend on the model
  }
}

function renderControls() {
  const live = Boolean(app.stream) && !app.file;
  // which controls show is decided in CSS from these (GPT review 9)
  const cl = document.body.classList;
  cl.toggle("cam-live", live);
  cl.toggle("cam-file", Boolean(app.file));
  cl.toggle("cam-running", app.running);
  cl.toggle("cam-rec", Boolean(app.rec));
  cl.toggle("cam-review", Boolean(app.file && app.reviewing && app.frameLog?.length));
  cl.toggle("cam-exporting", Boolean(app.exporting));
  if (app.file) el.btnReset.disabled = el.btnStart.disabled = Boolean(app.exporting);
  startLabel();
  el.btnReset.textContent = app.file ? "영상 닫기" : "초기화";
  el.btnStart.classList.toggle("stop", app.running);
  el.btnFlip.disabled = app.running || Boolean(app.file) || Boolean(app.rec); // a recording would split
  el.btnModel.disabled = app.running || !app.detector;
  el.btnProfile.disabled = app.running;
  el.btnRegister.disabled = app.running || Boolean(app.file);
  el.btnFile.disabled = app.running || Boolean(app.rec);
  el.autoRec.disabled = el.prep.disabled = app.running;
  $("cam-settings-lock").hidden = !app.running;
  el.btnProfile.setAttribute("aria-pressed", String(app.useProfile));
  setText($("profile-note"), app.profile
    ? "등록한 내 체형으로 가려진 관절을 가려내요"
    : app.useProfile ? "등록 전이라 이번 영상에서 배운 길이로 가려내요 · 등록하면 더 정확해요" : "가려진 관절을 뼈 길이로 가려내요 · 내 체형을 등록하면 더 정확해요");
  setText($("register-label"), app.reg ? "등록 취소" : app.profile ? "내 체형 다시 등록" : "내 체형 등록");
  for (const button of el.picker.children) button.disabled = app.running;
  el.exRow.disabled = app.running;
  if (app.running) toggleExercises(false);
}

/** 시작 / 취소 (준비 중) / 세트 종료, and "시작 + 녹화" when the set will record. */
function startLabel(now = nowSeconds()) {
  let t;
  if (app.file) t = app.running ? "분석 멈추기" : "결과 보기";
  else if (!app.running) t = autoRecOn() && !app.rec ? "시작 + 녹화" : "시작";
  else if (now < app.runStart) t = `취소 (${Math.ceil(app.runStart - now)})`;
  else t = "세트 종료";
  setText(el.btnStart, t);
}

function toggleExercises(open = el.picker.hidden) {
  el.picker.hidden = !open;
  el.exRow.setAttribute("aria-expanded", String(open));
}

// ---- feedback to the user ----------------------------------------------------
function beep() {
  if (app.muted || !app.audio) return;
  try {
    const osc = app.audio.createOscillator();
    const gain = app.audio.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(app.audio.destination);
    osc.start();
    osc.stop(app.audio.currentTime + 0.09);
  } catch (_error) {
    /* ignore audio problems */
  }
}

function celebrateRep() {
  beep();
  if (navigator.vibrate) navigator.vibrate(40);
  el.stage.classList.add("flash");
  clearTimeout(app.flashTimer);
  app.flashTimer = setTimeout(() => el.stage.classList.remove("flash"), 350);
}

// ---- 녹화 (뼈대·횟수가 그려진 화면을 영상으로 저장) ------------------------------------
// 영상은 폰에만 저장되고 어디에도 올라가지 않아요.
const REC_TYPES = [
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

function startRecording(auto = false) {
  const canRecord =
    window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && el.video.videoWidth;
  if (!canRecord) {
    notify(auto ? "녹화 실패 · 횟수는 계속 세요" : "이 브라우저는 녹화를 지원하지 않아요", 5000);
    return false;
  }
  const scale = Math.min(1, 1280 / el.video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(el.video.videoWidth * scale);
  canvas.height = Math.round(el.video.videoHeight * scale);
  const type = REC_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  let recorder;
  try {
    recorder = new MediaRecorder(canvas.captureStream(30), {
      ...(type ? { mimeType: type } : {}),
      videoBitsPerSecond: 4_000_000,
    });
  } catch (_error) {
    notify(auto ? "녹화 실패 · 횟수는 계속 세요" : "녹화를 시작하지 못했어요", 5000);
    return false;
  }
  const rec = { recorder, chunks: [], canvas, ctx: canvas.getContext("2d"), start: nowSeconds(), type, auto };
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data && event.data.size) rec.chunks.push(event.data);
  });
  recorder.addEventListener("stop", () => saveRecording(rec));
  recorder.start(1000);
  app.rec = rec;
  drawRecordingFrame({ count: app.counter.count, feedback: "" }, nowSeconds());
  renderRecording();
  return true;
}

function stopRecording() {
  const rec = app.rec;
  if (!rec) return;
  app.rec = null;
  try {
    rec.recorder.stop();
  } catch (_error) {
    /* already stopped */
  }
  renderRecording();
}

async function saveRecording(rec) {
  if (!rec.chunks.length) {
    notify("저장할 영상이 없어요");
    return;
  }
  const type = rec.type.split(";")[0] || rec.chunks[0].type || "video/webm";
  let blob = new Blob(rec.chunks, { type });
  // 안드로이드 크롬의 mp4는 전체 길이가 0으로 저장돼서 갤러리가 앞 몇 초만 보여 줘요.
  if (type.includes("mp4")) {
    try {
      blob = new Blob([fixMp4Duration(await blob.arrayBuffer())], { type });
    } catch (_error) {
      /* 고치지 못해도 원본은 그대로 저장해요 */
    }
  }
  await keepVideo(blob, `${fileStem()}.${type.includes("mp4") ? "mp4" : "webm"}`, "영상을");
}

/** In the app: straight into the gallery (or the share sheet); in Chrome: a download. */
async function keepVideo(blob, name, what) {
  if (isApp) {
    try {
      const where = await saveVideo(blob, name);
      if (where === "gallery") notify(`${what} 갤러리에 저장했어요`, 5000);
    } catch (_error) {
      notify(`${what} 저장하지 못했어요`, 5000);
    }
    return;
  }
  saveBlob(blob, name);
  notify(`${what} 저장했어요 (다운로드 폴더)`, 5000);
}

/** workout-squat-20261221-155012 */
function fileStem(extra = "") {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `workout-${app.exerciseName.toLowerCase().replace(/\s+/g, "-")}${extra}-${stamp}`;
}

/** Download (web) — in the app native.js turns this into "save or send" (share sheet). */
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * The bar drawn into saved videos: exercise, count, clock (+ the red recording time), the
 * last rep's numbers under it, and the coaching message at the bottom.
 */
function drawHud(r, w, h, { count, clock, rec = "", last = "", message = "" }) {
  // 1% of the height, but a tall phone video is sized as if it were 16:9 (otherwise the text
  // is too big for its narrow width)
  const u = Math.min(h, (w * 16) / 9) / 100;
  const font = (size, weight = 700) =>
    `${weight} ${Math.round(size * u)}px system-ui, "Noto Sans KR", "Apple SD Gothic Neo", sans-serif`;
  /** Sets a font that fits the width: smaller down to 70%, then cut with "…". Returns the text. */
  const fit = (text, size, weight, max) => {
    r.font = font(size, weight);
    const k = max / r.measureText(text).width;
    if (k >= 1) return text;
    r.font = font(size * Math.max(0.7, k), weight);
    let t = text;
    while (t.length > 1 && r.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return t === text ? t : `${t.trimEnd()}…`;
  };
  r.fillStyle = "rgba(0, 0, 0, 0.55)";
  r.fillRect(0, 0, w, 19 * u);
  r.textBaseline = "top";
  r.fillStyle = "#ffffff";
  r.font = font(5);
  r.fillText(EXERCISE_KO[app.exerciseName] ?? app.exerciseName, 3 * u, 2.5 * u);
  r.fillStyle = "#5be37d";
  r.font = font(10, 800);
  r.fillText(`${count}회`, 3 * u, 8 * u);
  r.textAlign = "right";
  r.fillStyle = "#ffffff";
  r.font = font(5);
  r.fillText(clock, w - 3 * u, 2.5 * u);
  if (rec) {
    r.fillStyle = "#ff5b5b";
    r.fillText(rec, w - 3 * u, 9.5 * u);
  }
  r.textAlign = "left";
  if (last) {
    const text = fit(`마지막: ${last}`, 3.4, 600, w - 6 * u);
    r.fillStyle = "rgba(0, 0, 0, 0.4)";
    r.fillRect(0, 19 * u, w, 6.5 * u);
    r.fillStyle = "#d3d8e2";
    r.fillText(text, 3 * u, 19 * u + 1.5 * u);
  }
  if (message) {
    const text = fit(message, 4.5, 700, w - 8 * u);
    const tw = r.measureText(text).width;
    r.fillStyle = "rgba(0, 0, 0, 0.55)";
    r.fillRect((w - tw) / 2 - 2 * u, h - 11 * u, tw + 4 * u, 8 * u);
    r.fillStyle = "#ffffff";
    r.fillText(text, (w - tw) / 2, h - 9.5 * u);
  }
}

function drawRecordingFrame(state, now) {
  const { canvas, ctx: r } = app.rec;
  const w = canvas.width;
  const h = canvas.height;
  r.save();
  if (el.stage.classList.contains("mirrored")) {
    r.translate(w, 0);
    r.scale(-1, 1);
  }
  r.drawImage(el.video, 0, 0, w, h);
  r.drawImage(el.canvas, 0, 0, w, h);
  r.restore();

  const counting = app.running && now >= app.runStart;
  drawHud(r, w, h, {
    count: state.count,
    clock: fmtTime(counting ? now - app.runStart : app.lastElapsed),
    rec: `● ${fmtTime(now - app.rec.start)}`,
    last: lastRepLine(),
    message: ko(state.feedback || ""),
  });
  setText(el.rec, `● 녹화 ${fmtTime(now - app.rec.start)}`);
}

function renderRecording() {
  const on = Boolean(app.rec);
  el.btnRec.textContent = on ? "녹화 중지" : "● 녹화";
  el.btnRec.classList.toggle("rec-on", on);
  el.btnRec.setAttribute("aria-label", on ? "녹화 중지하고 저장" : "녹화 시작");
  el.rec.hidden = !on;
  renderControls();
}

// ---- main loop ---------------------------------------------------------------
function loop() {
  if (!app.stream && !app.file) {
    app.loopId = null;
    return;
  }
  app.loopId = requestAnimationFrame(loop);
  const video = el.video;
  if (app.file && app.running) return; // runFile() handles the frames itself
  if (video.readyState < 2 || video.currentTime === app.lastVideoTime) return;
  if (app.file && app.reviewing && app.frameLog?.length) {
    // play back what was analysed (no new detection): either way, or both on top
    app.lastVideoTime = video.currentTime;
    drawFromLog(video.currentTime);
    return;
  }
  app.lastVideoTime = video.currentTime;

  const nowMs = performance.now();
  const dt = nowMs - app.lastFrameMs;
  app.lastFrameMs = nowMs;
  if (dt > 0 && dt < 1000) app.fps = app.fps ? 0.9 * app.fps + 0.1 * (1000 / dt) : 1000 / dt;

  const raw = app.detector.detect(video, nowMs);
  if (app.reg) regStep(raw, nowMs / 1000);
  const landmarks = app.filter.apply(raw, nowMs / 1000);
  const nowS = nowMs / 1000;
  if (landmarks || app.running || app.rec) app.lastActive = nowS;
  if (!app.file && nowS - app.lastActive > IDLE_OFF_SECONDS) {
    stopCamera("한동안 아무도 안 보여서 카메라를 껐어요.");
    return;
  }
  if (app.useProfile) drawLayers(ctx, [{ lm: landmarks, est: app.filter.estimates }], el.canvas.width, el.canvas.height);
  else drawSkeleton(ctx, landmarks, el.canvas.width, el.canvas.height);

  const now = nowMs / 1000;
  const up = app.file ? null : upInCamera(); // the phone's tilt now says nothing about a saved video
  app.counter.setUp(up);
  app.up = up;
  let state;
  if (app.running && now >= app.runStart) {
    state = app.counter.update(landmarks, now);
    if (state.count > app.seenCount) celebrateRep();
    app.seenCount = state.count;
    while (app.file && app.repTimes.length < app.counter.attempts.length) app.repTimes.push(video.currentTime);
  } else {
    state = {
      count: app.counter.count,
      angle: null,
      feedback: app.reviewing ? "Review" : app.running ? "Get ready..." : "Press Start",
      feedbackOk: true,
      torso: null,
    };
  }
  render(state, now);
  if (app.rec) drawRecordingFrame(state, now);
}

function render(state, now) {
  setText(el.reps, state.count);
  const lastScore = app.counter.lastRep?.score;
  setText(el.feedback, app.reg ? app.reg.msg : state.feedback === "Good rep!" && lastScore != null ? `좋아요! ${lastScore}점` : ko(state.feedback));
  el.feedback.classList.toggle("warn", !state.feedbackOk);

  const counting = app.running && now >= app.runStart;
  const elapsed = counting ? now - app.runStart : app.lastElapsed;
  setText(el.clock, fmtTime(elapsed));
  setText(el.countdown, app.running && !counting ? Math.ceil(app.runStart - now) : "");
  if (!app.file) startLabel(now);
  if (app.autoRecPending && counting) {
    app.autoRecPending = false;
    if (!app.rec) startRecording(true);
  }

  const attempts = app.counter.attempts;
  setText(el.halfReps, attempts.filter((a) => !a.full).length);
  setText(el.formWarnings, attempts.filter((a) => a.full && a.formIssue).length);
  setText(el.angle, state.angle === null ? "-" : `${Math.round(state.angle)}\u00b0`);
  if (el.fps) setText(el.fps, app.fps ? Math.round(app.fps) : "-");

  // 마지막 반복의 정보
  const last = app.counter.lastRep;
  const deg = (v) => (v === null || v === undefined ? "-" : `${Math.round(v)}\u00b0`);
  setText(el.range, last && last.range !== null ? `${deg(last.range)}` : "-");
  setText(el.bottom, last ? deg(last.minAngle) : "-");
  setText(el.sway, last ? deg(last.torsoSway) : "-");
  setText(el.torsoLabel, torsoLabel());
  setText(el.torso, deg(state.torso));
  if (app.up) {
    const t = phoneTilt(app.up);
    setText(el.tilt, `좌우 ${Math.round(t.side)}\u00b0 · 앞뒤 ${Math.round(t.pitch)}\u00b0 · ${app.fps ? Math.round(app.fps) : "-"} FPS`);
  } else {
    setText(el.tilt, `센서 없음 · ${app.fps ? Math.round(app.fps) : "-"} FPS`);
  }
  setText(el.lastLine, lastRepSummary(last));
  // squat depth: live while squatting, else the last rep's deepest point
  const squat = app.exerciseName === "Squat";
  const liveDepth = squat && app.running && state.depth !== null && state.depth !== undefined ? state.depth : null;
  setText(el.depth, !squat ? "-" : liveDepth !== null && (app.counter._descending || app.counter.stage === "down")
    ? depthText(liveDepth)
    : depthText(last?.depth ?? null));
}

function torsoLabel() {
  const horizontal = app.counter.TORSO_REF === "horizontal";
  const name = app.exerciseName === "Bench press" ? "벤치 각도" : horizontal ? "몸통(수평 기준)" : "몸통(수직 기준)";
  return app.up ? name : `${name}*`;
}

/** The card under the buttons: deepest angle and range (depth first for a squat). */
function lastRepSummary(last) {
  if (!last) return app.running ? "첫 반복을 기다리는 중" : "세트를 시작하면 여기에 나와요";
  const parts = [];
  if (app.exerciseName === "Squat" && last.depth != null) parts.push(`깊이 ${depthText(last.depth)}`);
  if (last.minAngle != null) parts.push(`최소 각도 ${Math.round(last.minAngle)}\u00b0`);
  if (last.range != null) parts.push(`가동 범위 ${Math.round(last.range)}\u00b0`);
  if (last.score != null) parts.push(`${last.score}점`);
  return `${last.full ? "" : "덜 내려감 · "}${parts.join(" · ") || "측정 중"}`;
}

/** One line about the last rep, for the recording. */
function lastRepLine() {
  const last = app.counter.lastRep;
  if (!last) return "";
  const parts = [];
  if (last.range !== null) parts.push(`가동 ${Math.round(last.range)}\u00b0`);
  if (last.minAngle !== null) parts.push(`최저 ${Math.round(last.minAngle)}\u00b0`);
  if (last.torso !== null) parts.push(`몸통 ${Math.round(last.torso)}\u00b0`);
  if (last.torsoSway !== null) parts.push(`흔들림 ${Math.round(last.torsoSway)}\u00b0`);
  if (last.depth !== null && last.depth !== undefined) parts.unshift(`깊이 ${depthText(last.depth)}`);
  if (last.meanVelocity) parts.push(`${last.meanVelocity.toFixed(2)}m/s`);
  if (last.score != null) parts.unshift(`${last.score}점`);
  return `${last.full ? "" : "(덜 내려감) "}${parts.join(" · ")}`;
}

// ---- 세트 결과 화면 --------------------------------------------------------------
const statusClass = (st) => (st ? `r-${st}` : "");
const scoreClass = (v) => (v == null ? "" : v >= 85 ? "r-good" : v >= 70 ? "r-borderline" : "r-error");
const n1 = (v, d = 1) => (v == null ? "-" : (Math.round(v * 10 ** d) / 10 ** d).toString());

/** "지금 → 목표" advice for one weak part, per exercise. */
function fixText(key, value) {
  const ex = app.exerciseName;
  const deg = (v) => `${Math.round(v)}\u00b0`;
  if (key === "depth") {
    if (ex === "Squat") return ["더 깊이 앉기", `평균 ${depthText(value)} → 목표: 허벅지가 바닥과 평행 (0° 이하)`];
    if (ex === "Push-up") return ["더 깊이 내려가기", `팔꿈치 평균 ${deg(value)} → 목표 90° 이하 (가슴이 바닥 가까이)`];
    return ["더 깊이 내리기", `팔꿈치 평균 ${deg(value)} → 목표 ${ex === "Chest press" ? 95 : 90}° 이하`];
  }
  if (key === "form") {
    if (ex === "Squat") return ["상체 세우기", `상체 최대 기울기 평균 ${deg(value)} → 목표 45° 이하`];
    if (ex === "Push-up") return ["몸 일직선 유지", `어깨-엉덩이-발목 평균 ${deg(value)} → 목표 165° 이상 (엉덩이 처지거나 들리지 않게)`];
    return ["몸통 고정", `반복 중 몸통 흔들림 평균 ${deg(value)} → 목표 5° 이하`];
  }
  if (key === "tempo") return ["천천히 내려가기", `내려가는 시간 평균 ${n1(value)}초 → 목표 1초 이상 (툭 떨어지지 않게)`];
  return ["좌우 고르게", `좌우 관절 각도 차이 평균 ${deg(value)} → 목표 5° 이하`];
}

function showResult() {
  const c = app.counter;
  const s = c.summary();
  const full = c.attempts.filter((a) => a.full && !a.check);
  const CHECK_KO = { stand: "무릎 각도와 골반·발목 간격 불일치", cut: "장면이 갑자기 바뀜 (편집·사람 놓침)", stuck: "올라오는 데 6초 넘음 (멈춤·실패?)" };
  const logEx = findExercise(CAMERA_TO_LOG[app.exerciseName]);
  const weighted = logEx && logEx.kind === "weight";
  const lastKg = (() => {
    const data = loadLog();
    const sets = data.workouts.flatMap((w) => w.exercises.filter((e) => e.exId === logEx?.id).flatMap((e) => e.sets)).filter((x) => x.done && x.kg);
    return sets.length ? sets[sets.length - 1].kg : "";
  })();
  const vAvg = full.map((a) => a.meanVelocity).filter(Boolean);
  const ecc = full.map((a) => a.eccentric).filter((v) => v != null);
  const asym = full.map((a) => a.asym).filter((v) => v != null);
  const avg = (arr) => (arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : null);
  const depthCell = (a) =>
    app.exerciseName === "Squat" && a.depth != null ? depthText(a.depth).split(" (")[0] : `${Math.round(a.minAngle)}\u00b0`;
  const rows = c.attempts
    .map((a, i) => a.check
      ? `<tr ${app.file ? `data-rep="${i}" class="jump"` : ""}><td>${app.file ? "▶" : ""}${i + 1}</td><td colspan="5" class="r-borderline">확인 필요 · ${CHECK_KO[a.check]} — 안 셈</td></tr>`
      : a.full
      ? `<tr ${app.file ? `data-rep="${i}" class="jump"` : ""}><td>${app.file ? "▶" : ""}${i + 1}</td><td class="${scoreClass(a.score)}">${a.score ?? "-"}</td>
          <td class="${statusClass(a.parts?.depth.status)}">${depthCell(a)}</td>
          <td class="${statusClass(a.parts?.tempo.status)}">${a.eccentric != null ? `${n1(a.eccentric)}s` : "-"}</td>
          <td>${a.meanVelocity ? n1(a.meanVelocity, 2) : "-"}</td>
          <td class="${statusClass(a.parts?.balance.status)}">${a.asym != null ? `${Math.round(a.asym)}\u00b0` : "-"}</td></tr>`
      : `<tr ${app.file ? `data-rep="${i}" class="jump"` : ""}><td>${app.file ? "▶" : ""}${i + 1}</td><td colspan="5" class="r-error">덜 내려감 (안 셈)</td></tr>`)
    .join("");
  const numbers = setNumbers(s, measuredVia());
  const was = logEx ? lastMeasured(loadLog().workouts, logEx.id, numbers.via, app.measuredFrom) : null;
  $("result-body").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px">
      <div><h2 id="result-title" tabindex="-1" autofocus>${EXERCISE_KO[app.exerciseName] ?? app.exerciseName} 세트 결과</h2>
        <span style="color:#9aa3b2;font-size:.85rem">${s.reps}회${s.halfReps ? ` · 덜 내려간 ${s.halfReps}회` : ""}${s.checkReps ? ` · 확인 필요 ${s.checkReps}회` : ""} · ${fmtTime(app.lastElapsed)}</span></div>
      <div style="text-align:right"><div class="score-big ${scoreClass(s.avgScore)}">${s.avgScore != null ? Math.round(s.avgScore) : "-"}</div>
        <span style="color:#9aa3b2;font-size:.75rem">자세 점수 (참고)</span></div>
    </div>
    ${focusHtml(s, was, full.length)}
    ${full.length ? compareCard(was, numbers) : ""}
    ${logEx && s.reps ? `<div class="save-row">
      <input id="save-kg" type="number" inputmode="decimal" min="0" step="0.5" placeholder="${weighted ? "kg" : "+kg"}" value="${lastKg}" aria-label="무게">
      <button class="btn primary" style="flex:1" type="button" id="save-log">운동 기록에 ${s.reps}회 저장</button></div>` : ""}
    ${barsHtml(c.attempts)}
    <details class="res-more"><summary>숫자로 자세히 보기</summary>
    <div class="r-grid">
      <div><b>${s.velocityLoss != null ? `${Math.round(s.velocityLoss)}%` : "-"}</b><span>속도 저하 (피로)</span></div>
      <div><b>${vAvg.length ? `${n1(avg(vAvg), 2)} m/s` : "-"}</b><span>평균 올라오는 속도</span></div>
      <div><b>${ecc.length ? `${n1(avg(ecc))}초` : "-"}</b><span>평균 내려가는 시간</span></div>
      <div><b>${full.length ? `${Math.round(avg(full.map((a) => a.travelCm).filter(Boolean)) || 0)}cm` : "-"}</b><span>평균 이동 거리</span></div>
      <div><b>${asym.length ? `${Math.round(avg(asym))}\u00b0` : "-"}</b><span>좌우 차이</span></div>
      <div><b>${s.bestDepth != null ? `${Math.round(s.bestDepth)}\u00b0` : "-"}</b><span>가장 깊은 관절 각도</span></div>
    </div>
    <table class="rep-table"><thead><tr><th>#</th><th>점수</th><th>깊이</th><th>내려감</th><th>m/s</th><th>좌우</th></tr></thead><tbody>${rows}</tbody></table>
    </details>
    ${app.file ? '<p class="legend-line">막대나 회차를 누르면 영상이 그 장면으로 가요.</p>' : ""}
    ${app.file && app.frameLog?.length && !app.running ? '<button class="btn" type="button" id="result-export">🎬 뼈대 영상 저장 <small>(뼈대·횟수가 그려진 MP4)</small></button>' : ""}
    ${s.backView ? '<p class="legend-line">좌우 차이는 정면에서 찍은 영상에서만 재요. 옆·대각선·뒤에서는 카메라 하나로 양쪽 다리를 정확히 비교할 수 없어서 뺐어요. 깊이·몸통·템포는 옆이나 앞쪽 대각선 45°가 가장 정확해요.</p>' : ""}
    ${measuredNote(full)}
    ${app.file && app.exerciseName === "Hack squat" ? railHtml() : ""}
    ${app.file ? profileCompareHtml() : ""}
    ${app.file ? compareHtml() : ""}
    ${s.checkReps ? '<p class="legend-line">확인 필요 회차는 횟수·점수에서 뺐어요. 편집된 영상(장면 전환)이거나, 바닥에서 오래 멈췄거나 실패한 반복일 수 있어요.</p>' : ""}
    <p class="legend-line"><span class="r-good">■ 목표</span> · <span class="r-borderline">■ 경계</span> · <span class="r-error">■ 고칠 점</span> · 속도·거리는 키(기록 앱 설정)로 환산한 추정치예요.</p>
    <h3>AI에게 더 물어보기</h3>
    <textarea id="ask-situation" rows="2" maxlength="300" placeholder="내 상황·목표 (예: 무릎이 가끔 시큰해요, 3달 안에 100kg 목표)"></textarea>
    <div class="save-row">
      <button class="btn" style="flex:1" type="button" data-ask="claude">Claude</button>
      <button class="btn" style="flex:1" type="button" data-ask="chatgpt">ChatGPT</button>
      <button class="btn" style="flex:1" type="button" data-ask="gemini">Gemini</button>
    </div>
    <p class="legend-line">누르면 측정값이 담긴 질문을 복사하고 대화를 열어요. Claude·ChatGPT는 질문이 채워져 열리고, Gemini는 공유 창이 뜨면 Gemini를 고르면 질문이 담겨 열려요. 이 단계에서만 측정값과 적은 내용이 그 서비스로 가요.</p>
    <button class="btn" type="button" id="close-result">닫기</button>`;
  if (app.rec) $("result-body").insertAdjacentHTML("afterbegin", '<button class="btn rec-on" type="button" id="result-stop-rec">녹화 중지 (아직 녹화 중이에요)</button>');
  const dialog = $("result");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0; // start at the score, not at the save button
}

/** How this set was measured; only sets measured the same way are compared (set-result.js). */
const measuredVia = () => (app.file ? `file-${app.fileModel}` : `live-${app.detector?.modelName ?? "full"}`);

/** What went right since the last set, the ONE thing to fix next, and the rest folded away. */
function focusHtml(s, was, counted) {
  if (!counted) return '<div class="focus-fix"><span class="focus-tag">다음 세트</span><b>센 반복이 없어요</b><p>목표 깊이까지 내려갔다가 끝까지 올라오면 한 회로 세요.</p></div>';
  const card = (f) => fixText(f.key, f.value);
  const fixed = fixedSince(was?.cam, s);
  const done = fixed ? `<div class="fixed-note"><b>✓ 고쳐졌어요: ${fixText(fixed, 0)[0]}</b><span>지난번에 먼저 고칠 점이었는데, 이번엔 목표 안이에요.</span></div>` : "";
  if (!s.fixes.length) return `${done}<div class="focus-fix good"><span class="focus-tag">다음 세트</span><b>이대로 유지해요</b><p>잴 수 있었던 항목은 모두 목표 안이에요.</p></div>`;
  const [first, ...rest] = s.fixes;
  const [title, detail] = card(first);
  return `${done}<div class="focus-fix"><span class="focus-tag">다음 세트엔 이것 하나만</span><b>${title}</b><p>${detail}</p></div>
    ${rest.length ? `<details class="res-more"><summary>그다음 고칠 점 ${rest.length}개</summary>${rest.map((f) => `<div class="fix"><b>${card(f)[0]}</b><span>${card(f)[1]}</span></div>`).join("")}</details>` : ""}`;
}

function compareCard(was, numbers) {
  const rows = was ? compareRows(was.cam, numbers) : [];
  if (!rows.length) return '<p class="legend-line">이 세트를 운동 기록에 저장하면, 다음 세트부터 지난번과 비교해 드려요.</p>';
  const d = new Date(was.at);
  const today = d.toDateString() === new Date().toDateString();
  const when = `${today ? "오늘" : `${d.getMonth() + 1}/${d.getDate()}`} ${was.kg > 0 ? `${was.kg}kg × ` : ""}${was.reps}회`;
  return `<div class="vs"><h3>지난번과 비교 <small>${when}</small></h3>
    <table><thead><tr><th></th><th>지난번</th><th>이번</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r.name}</th><td>${r.was}</td><td><b>${r.now}</b></td><td class="${r.word === "비슷해요" ? "same" : ""}">${r.word}</td></tr>`).join("")}</tbody></table>
    ${was.cam.depth != null && numbers.depth != null ? '<p class="legend-line">앉은 깊이는 0°가 패럴렐, 작을수록 깊어요.</p>' : ""}</div>`;
}

function barsHtml(attempts) {
  const rows = repBars(attempts);
  if (!rows.length) return "";
  return `<h3>반복별</h3>${rows.map((r) => `<div class="bar-row"><div class="bar-head"><b>${r.title}</b><span>${r.note}</span></div>${barsSvg(r, { jump: Boolean(app.file) })}</div>`).join("")}`;
}

/** When part of the 100 points could not be judged, say what the score covers. */
function measuredNote(full) {
  const w = full.map((a) => a.measuredWeight).filter((v) => v != null);
  if (!w.length) return "";
  const m = Math.round(Math.min(...w));
  if (m >= 100) return "";
  return `<p class="legend-line">점수는 100점 중 평가할 수 있었던 ${m}점 배점(깊이·템포 등)만으로 환산한 값이에요. 몸통·좌우처럼 이 촬영에서 잴 수 없었던 항목은 빠져 있어요.</p>`;
}

/**
 * Hack squat, video analysis only: an experimental second opinion from how far the hip
 * travels along the machine (machine-motion.js), plus, per counted rep, whether the knee's
 * lowest moment lines up with the hip's (GPT review 5: 42066 full rep 8 was 0.43 s off, so
 * that rep's speed and depth come from the wrong moment). Display only: it never changes
 * the count, the scores or the speeds.
 */
function railCheck() {
  const log = app.frameLog;
  if (!app.file || app.exerciseName !== "Hack squat" || !log?.length) return null;
  const lms = log.map((fr) => fr[mainMode()]);
  const hip = betterHip(lms);
  const pts = log.map((fr, i) => [fr.t, lms[i]]).filter(([, lm]) => lm && lm[hip][2] >= 0.4).map(([t, lm]) => [t, lm[hip][0], lm[hip][1]]);
  const r = rail(pts);
  const timing = new Map(app.counter.attempts.map((a) => [a, timingStatus(a, app.fileBase, r.reps)]));
  return { hip, r, timing };
}

function railHtml() {
  const k = railCheck();
  if (!k) return "";
  const { hip, r, timing } = k;
  const knee = app.counter.count;
  const n = r.reps.length;
  const why = { short: "추적된 장면이 너무 짧아요", still: "골반이 거의 움직이지 않았어요", horizontal: "골반이 거의 수평으로만 움직여서 위아래를 구분할 수 없어요" }[r.status];
  if (why) return `<h3>골반 이동으로 본 반복 (실험)</h3><p class="legend-line">분석 불가 — ${why}. 횟수·점수에는 영향 없어요.</p>`;
  const same = n === knee;
  const full = app.counter.attempts.filter((a) => a.full && !a.check);
  const off = full.map((a, i) => [i + 1, timing.get(a)]).filter(([, x]) => x.status === "review");
  const unmatched = full.filter((a) => timing.get(a).status === "unmatched").length;
  return `<h3>골반 이동으로 본 반복 (실험)</h3>
    <p class="legend-line">${n}회 · 바닥 ${r.reps.map((x) => x.bottom.toFixed(1)).join(", ") || "-"}초 (${hip === 24 ? "오른쪽" : "왼쪽"} 골반이 기구를 따라 움직인 거리로 센 값)</p>
    ${r.gaps ? `<p class="legend-line">사람을 놓친 구간 ${r.gaps}곳은 건너뛰고 셌어요 (그 구간을 걸친 반복은 세지 않음).</p>` : ""}
    <p class="legend-line ${same ? "" : "r-borderline"}">${same ? "무릎 각도로 센 횟수와 같아요." : `무릎 각도로 센 ${knee}회와 달라요. 영상을 보면서 실제 횟수를 확인해 주세요.`} 이 값은 참고용이라 횟수·점수에 반영하지 않아요.</p>
    ${off.length ? `<p class="legend-line r-borderline">${off.map(([i, x]) => `${i}회째(${Math.abs(x.gap).toFixed(1)}초)`).join(", ")}: 무릎이 가장 접힌 순간과 골반이 가장 내려간 순간이 어긋나요. 이 회차의 속도·각도는 다른 순간을 잰 값일 수 있어요.</p>` : ""}
    ${unmatched && same ? `<p class="legend-line">${unmatched}회는 골반 기준 바닥과 짝을 지을 수 없어 시각 비교를 못 했어요.</p>` : ""}`;
}

/** The same video, the same detections: the old way vs body-profile correction. */
function profileCompareHtml() {
  const P = app.pipelines;
  if (!P?.base || !P?.profile) return "";
  const avg = (arr) => (arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : null);
  const val = (r, f) => avg(r.full.map(f).filter((v) => v != null));
  const fmt = (v, d = 0, unit = "") => (v == null || Number.isNaN(v) ? "-" : `${Number(v).toFixed(d)}${unit}`);
  const torso = (r) => {
    const n = Object.values(r.torso).reduce((x, y) => x + y, 0);
    if (!n) return "-";
    const p = (k) => Math.round((100 * r.torso[k]) / n);
    return `${p("both")}·${p("one")}·${p("held")}·${p("missing")}`;
  };
  const order = [P.base, P.profile];
  const name = { base: "기존", profile: "체형 보정" };
  const line = (label, get) => `<tr><td>${label}</td>${order.map((r) => `<td>${get(r)}</td>`).join("")}</tr>`;
  const views = [["base", "기존 선"], ["profile", "보정 선"], ["both", "겹쳐 보기"]]
    .map(([v, l]) => `<button class="btn${app.viewMode === v ? " primary" : ""}" type="button" data-view="${v}">${l}</button>`).join("");
  return `<h3>기존 방식 vs 체형 보정</h3>
    <table class="rep-table"><thead><tr><th></th>${order.map((r) => `<th>${name[r.mode]}${r.mode === mainMode() ? " ✓" : ""}</th>`).join("")}</tr></thead><tbody>
    ${line("횟수", (r) => `${r.s.reps}회${r.s.checkReps ? ` (+확인 ${r.s.checkReps})` : ""}${r.s.halfReps ? ` (+덜 ${r.s.halfReps})` : ""}`)}
    ${line("평균 점수", (r) => fmt(r.s.avgScore))}
    ${line("가장 접힌 각도", (r) => fmt(val(r, (a) => a.minAngle), 0, "°"))}
    ${line("앉은 깊이", (r) => fmt(val(r, (a) => a.depth), 0, "°"))}
    ${line("가장 숙인 몸통", (r) => fmt(val(r, (a) => a.formValue), 0, "°"))}
    ${line("몸통 흔들림", (r) => fmt(val(r, (a) => a.torsoSway), 0, "°"))}
    ${line("내려가는 시간", (r) => fmt(val(r, (a) => a.eccentric), 1, "초"))}
    ${line("올라오는 속도", (r) => fmt(val(r, (a) => a.meanVelocity), 2, "m/s"))}
    ${line("골반을 놓친 장면", (r) => (r.hipRawCount ? `${r.hipLostCount}/${r.hipRawCount} (${((100 * r.hipLostCount) / r.hipRawCount).toFixed(2)}%)` : "-"))}
    ${line("몸통 양쪽·한쪽·유지·없음", torso)}
    ${line("추정선 표시 장면", (r) => (r.mode === "profile" ? `${r.est} / ${r.frames}` : "-"))}
    </tbody></table>
    <p class="legend-line">AI 모델은 한 번만 돌리고, 같은 결과를 두 방식에 똑같이 넣어 비교해요. ✓ = 위 결과에 쓰인 방식. "골반을 놓친 장면"은 모델은 골반을 찾았는데 필터가 버린 비율이에요(낮을수록 좋아요). 몸통은 반복 중 장면 비율(%)이에요. 추정선은 화면 표시용이라 점수·횟수에 안 써요. 체형 보정: ${app.profileNote ?? "-"}.</p>
    <p class="legend-line">점수가 올라갔다고 더 정확해진 건 아니에요. 관절선을 보면서 실제 영상과 어느 쪽이 맞는지 확인해 주세요.</p>
    <div class="save-row">${views}</div>`;
}

/** The same video analysed with two models, side by side. */
function compareHtml() {
  const runs = app.compare ?? [];
  const other = app.fileModel === "heavy" ? "full" : "heavy";
  const button = `<button class="btn" type="button" data-rerun="${other}">${MODEL_KO[other]} 모델로 다시 분석해서 비교</button>`;
  if (runs.length < 2) {
    return `<h3>모델 비교</h3><p class="legend-line">지금 결과는 <b>${MODEL_KO[app.fileModel] ?? "-"}</b> 모델이에요. 같은 영상을 다른 모델로 한 번 더 돌려서 값이 얼마나 다른지 볼 수 있어요.</p>${button}`;
  }
  const avg = (arr) => (arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : null);
  const val = (r, f) => avg(r.full.map(f).filter((v) => v != null));
  const fmt = (v, d = 0, unit = "") => (v == null ? "-" : `${Number(v).toFixed(d)}${unit}`);
  const order = ["full", "heavy"].map((m) => runs.find((r) => r.model === m)).filter(Boolean);
  const line = (label, get) => `<tr><td>${label}</td>${order.map((r) => `<td>${get(r)}</td>`).join("")}</tr>`;
  return `<h3>모델 비교</h3>
    <table class="rep-table"><thead><tr><th></th>${order.map((r) => `<th>${MODEL_KO[r.model]}${r.model === app.fileModel ? " ✓" : ""}</th>`).join("")}</tr></thead><tbody>
    ${line("횟수", (r) => `${r.s.reps}회${r.s.checkReps ? ` (+확인 ${r.s.checkReps})` : ""}${r.s.halfReps ? ` (+덜 ${r.s.halfReps})` : ""}`)}
    ${line("평균 점수", (r) => fmt(r.s.avgScore))}
    ${line("가장 접힌 각도", (r) => fmt(val(r, (a) => a.minAngle), 0, "°"))}
    ${line("앉은 깊이", (r) => fmt(val(r, (a) => a.depth), 0, "°"))}
    ${line("몸통", (r) => fmt(val(r, (a) => a.torso), 0, "°"))}
    ${line("몸통 흔들림", (r) => fmt(val(r, (a) => a.torsoSway), 0, "°"))}
    ${line("내려가는 시간", (r) => fmt(val(r, (a) => a.eccentric), 1, "초"))}
    ${line("올라오는 속도", (r) => fmt(val(r, (a) => a.meanVelocity), 2, "m/s"))}
    ${line("좌우 차이", (r) => fmt(val(r, (a) => a.asym), 0, "°"))}
    </tbody></table>
    <p class="legend-line">✓ = 위 결과에 쓰인 모델. 두 값이 크게 다르면 그 항목은 이 영상에서 믿기 어려운 값이에요. 영상 아래 재생 버튼으로 관절선을 보면서 어느 쪽이 맞는지 확인해 보세요.</p>
    ${button}`;
}

/** Copy text synchronously (works inside the tap, before focus leaves the page). */
function copyNow(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  (document.querySelector("dialog[open]") ?? document.body).appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (_error) { ok = false; }
  ta.remove();
  return ok;
}

/** A question for an AI coach with this set's numbers in it (no video, no personal data). */
function askPrompt(situation) {
  const c = app.counter;
  const s = c.summary();
  const ex = EXERCISE_KO[app.exerciseName] ?? app.exerciseName;
  const r = (v, d = 0) => (v == null ? "-" : String(Math.round(v * 10 ** d) / 10 ** d));
  const timing = railCheck()?.timing;
  const offNote = (a) => {
    const x = timing?.get(a);
    return x?.status === "review" ? ` (주의: 무릎이 가장 접힌 순간과 골반이 가장 내려간 순간이 ${Math.abs(x.gap).toFixed(1)}초 어긋나 이 회차의 속도·각도는 믿기 어려움)` : "";
  };
  const lines = c.attempts.map((a, i) => a.check
    ? `${i + 1}회: 앱이 믿기 어려워 뺀 반복 (${a.check === "stand" ? "무릎 각도와 골반·발목 간격 불일치" : a.check === "cut" ? "영상 장면이 갑자기 바뀜" : "바닥에서 올라오는 데 6초 넘게 걸림, 실패했을 수 있음"})`
    : a.full
    ? `${i + 1}회: 점수 ${a.score ?? "-"}, 가장 접힌 각도 ${r(a.minAngle)}°, 가동범위 ${r(a.range)}°${a.depth != null ? `, 앉은 깊이 ${r(a.depth)}°(0=패럴렐, 음수=더 깊음)` : ""}, 몸통 ${r(a.torso)}°, 몸통 흔들림 ${r(a.torsoSway)}°, 내려가는 시간 ${r(a.eccentric, 1)}초, 올라오는 속도 ${r(a.meanVelocity, 2)}m/s, 좌우 차이 ${r(a.asym)}°${offNote(a)}`
    : `${i + 1}회: 덜 내려가서 세지 않음 (가장 접힌 각도 ${r(a.minAngle)}°)`);
  const fixes = s.fixes.map((f) => fixText(f.key, f.value).join(": ")).join(" / ");
  return [
    `아래는 내 ${ex} 한 세트를 폰 카메라(MediaPipe 자세 인식)로 잰 값이야. 관절 각도로 추정한 참고값이라 오차가 있을 수 있어.`,
    `- ${s.reps}회 완료${s.halfReps ? `, 덜 내려간 ${s.halfReps}회` : ""}${s.checkReps ? `, 확인 필요 ${s.checkReps}회` : ""}, 평균 점수 ${r(s.avgScore)}/100 (깊이40·자세25·템포20·좌우균형15)`,
    `- 속도 저하 ${r(s.velocityLoss)}%`,
    ...lines.map((l) => `- ${l}`),
    fixes ? `- 앱이 고르라고 한 점: ${fixes}` : "",
    s.backView ? "- 정면에서 찍은 영상이 아니라 좌우 차이는 재지 않았어 (카메라 하나로는 정면에서만 정확). 좌우 균형은 판단하지 말아 줘." : "",
    situation ? `내 상황·목표: ${situation}` : "",
    "이 값으로 내 자세에서 가장 먼저 고칠 점 2~3가지와, 다음 세트에서 해 볼 구체적인 방법을 알려 줘. 통증이 있으면 멈추고 전문가에게 확인하라는 점도 알려 줘.",
  ].filter(Boolean).join("\n");
}

$("result-body").addEventListener("click", async (event) => {
  if (event.target.id === "close-result") $("result").close();
  if (event.target.closest("#result-export")) {
    $("result").close();
    return exportVideo();
  }
  const reg = event.target.closest("[data-reg]");
  if (reg) return regAction(reg.dataset.reg);
  const view = event.target.closest("[data-view]");
  if (view) {
    app.viewMode = view.dataset.view;
    $("result").close();
    app.lastVideoTime = -1;
    if (app.frameLog?.length) drawFromLog(el.video.currentTime);
    notify({ base: "기존 방식 관절선", profile: "체형 보정 관절선 (점선 = 추정, 화면 표시만)", both: "겹쳐 보기: 흐린 선 = 기존, 진한 선 = 체형 보정" }[app.viewMode], 4000);
    return;
  }
  const rerun = event.target.closest("[data-rerun]");
  if (rerun && app.file) {
    $("result").close();
    return runFile(rerun.dataset.rerun);
  }
  const row = event.target.closest("[data-rep]");
  if (row) return jumpToRep(Number(row.dataset.rep));
  const ask = event.target.closest("[data-ask]");
  if (ask) {
    const text = askPrompt($("ask-situation").value.trim());
    // Claude and ChatGPT take the question in the link; Gemini doesn't, so there it is pasted
    const urls = {
      claude: `https://claude.ai/new?q=${encodeURIComponent(text)}`,
      chatgpt: `https://chatgpt.com/?q=${encodeURIComponent(text)}`,
      gemini: "https://gemini.google.com/app",
    };
    // copy FIRST, while the page still has focus — once the new tab/app opens,
    // Android Chrome refuses clipboard writes (that is why Gemini got nothing)
    const copied = copyNow(text) || await navigator.clipboard?.writeText(text).then(() => true, () => false);
    // Gemini can't take the question in a link → use the phone's share sheet:
    // pick "Gemini" there and the question arrives already typed in
    let shared = false;
    if (ask.dataset.ask === "gemini" && navigator.share) {
      try {
        await navigator.share({ text });
        shared = true;
      } catch (error) {
        shared = error?.name === "AbortError"; // closed the share sheet → don't open anything
      }
    }
    if (!shared) window.open(urls[ask.dataset.ask], "_blank", "noopener");
    const name = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" }[ask.dataset.ask];
    ask.textContent = !copied ? "복사 실패" : ask.dataset.ask === "gemini" ? "복사됨 · 붙여넣기" : "복사됨 ✓";
    clearTimeout(ask._reset);
    ask._reset = setTimeout(() => { ask.textContent = name; }, 2500);
    return;
  }
  if (event.target.id === "save-log") {
    const s = app.counter.summary();
    const kgValue = $("save-kg").value;
    const data = loadLog();
    addCameraSet(data, {
      exId: CAMERA_TO_LOG[app.exerciseName],
      kg: kgValue === "" ? null : Number(kgValue),
      reps: s.reps,
      startedAt: app.sessionStartedAt,
      cam: setNumbers(s, measuredVia()),
    });
    if (saveLog(data)) {
      event.target.textContent = "저장했어요 ✓ (기록 앱의 오늘 운동)";
      event.target.disabled = true;
    } else {
      notify("저장하지 못했어요");
    }
  }
});

// ---- wiring ------------------------------------------------------------------
buildPicker();
el.btnCamera.addEventListener("click", enableCamera);
el.btnStart.addEventListener("click", () => {
  if (app.file) {
    if (app.running) {
      el.video.pause();
      return onFileEnded();
    }
    if (app.counter.attempts.length) return showResult();
    return;
  }
  app.running ? stopSession() : startSession();
});
el.btnReset.addEventListener("click", () => (app.file ? closeFile() : resetSession()));
el.btnFile.addEventListener("click", () => {
  if (el.settings.open) el.settings.close();
  el.fileInput.click();
});
el.btnFileSplash.addEventListener("click", () => el.fileInput.click());
el.fileInput.addEventListener("change", () => {
  const f = el.fileInput.files[0];
  el.fileInput.value = "";
  analyseFile(f);
});
renderGuide();
el.btnFlip.addEventListener("click", flipCamera);
el.btnModel.addEventListener("click", toggleModel);
el.btnProfile.addEventListener("click", () => {
  app.useProfile = !app.useProfile;
  saveSetting("body-profile", app.useProfile ? "on" : "off");
  app.filter = makeFilter(mainMode());
  notify(app.useProfile ? (app.profile ? "체형 보정 켜짐: 등록한 체형으로 가려진 관절을 가려내요" : "체형 보정 켜짐: 등록 전이라 이번 영상에서 배운 길이로 가려내요") : "체형 보정 꺼짐: 기존 방식", 4000);
  renderControls();
});
el.btnRegister.addEventListener("click", () => (app.reg ? endReg(false) : startReg()));
renderModel();
el.btnRec.addEventListener("click", () => (app.rec ? stopRecording() : startRecording()));
el.btnExport.addEventListener("click", exportVideo);
el.btnCameraOff.addEventListener("click", () => stopCamera());
// 탭을 닫거나 다른 앱으로 가면 카메라를 꺼요 (녹화 중이면 거기까지 저장해요).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  if (app.file) {
    if (!app.running) el.video.pause(); // the analysis itself goes on frame by frame
    return;
  }
  stopCamera("다른 화면으로 가서 카메라를 껐어요.");
});
el.btnSound.addEventListener("click", () => {
  app.muted = !app.muted;
  el.btnSound.setAttribute("aria-pressed", String(!app.muted));
  el.btnSound.setAttribute("aria-label", app.muted ? "안내음 켜기" : "안내음 끄기");
  notify(app.muted ? "안내음 꺼짐" : "안내음 켜짐", 1500);
});

// ---- GPT review 9: exercise list, detail, settings sheet, leaving while recording ----------
setText(el.exName, EXERCISE_KO[app.exerciseName] ?? app.exerciseName);
el.exRow.addEventListener("click", () => toggleExercises());
el.btnDetail.addEventListener("click", () => {
  const open = el.detail.hidden;
  el.detail.hidden = !open;
  el.btnDetail.setAttribute("aria-expanded", String(open));
  el.btnDetail.textContent = open ? "접기 ‹" : "상세 ›";
});
el.autoRec.checked = autoRecOn();
el.prep.value = String(prepSeconds());
el.autoRec.addEventListener("change", () => {
  saveSetting("rec-on-start", el.autoRec.checked ? "on" : "off");
  renderControls();
});
el.prep.addEventListener("change", () => saveSetting("prep-seconds", el.prep.value));
el.btnSettings.addEventListener("click", () => {
  renderControls();
  el.settings.showModal();
});
$("cam-settings-close").addEventListener("click", () => el.settings.close());
el.settings.addEventListener("click", (e) => {
  if (e.target === el.settings) el.settings.close(); // tap outside
});
el.btnRegister.addEventListener("click", () => el.settings.close());
// 녹화 중에 뒤로 가면: 저장하고 나갈지 묻기
document.querySelector(".back-link")?.addEventListener("click", async (e) => {
  if (!app.rec) return;
  e.preventDefault();
  const href = e.currentTarget.href;
  if (!(await askConfirm("녹화 중이에요. 녹화를 저장하고 나갈까요?", { cancel: "계속 촬영" }))) return;
  stopRecording();
  setTimeout(() => (location.href = href), 1500); // give the download a moment
});
// 결과 화면에서도 녹화를 멈출 수 있게
$("result").addEventListener("click", (e) => {
  if (e.target.id === "result-stop-rec") {
    stopRecording();
    e.target.remove();
  }
});
renderControls();
