/**
 * AI Pose Trainer (web): camera -> pose landmarks -> rep counting, all in the browser.
 *
 * Phase 1: camera, skeleton, squat and push-up counting, session timer, feedback.
 */
import { askConfirm } from "./ask.js";
import { drawSkeleton } from "./draw.js";
import { EXERCISES } from "./exercises.js";
import { LandmarkFilter } from "./filter.js";
import { exerciseList, findExercise } from "./log/catalog.js";
import { CAMERA_TO_LOG, addCameraSet, load as loadLog, save as saveLog } from "./log/store.js";
import { fixMp4Duration } from "./mp4fix.js";
import { PoseDetector } from "./pose.js";
import { isApp, saveVideo } from "./native.js";
import { barsSvg, compareRows, lastMeasured, repBars, setNumbers, speedPercents } from "./set-result.js";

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
  "Keep your chest up": "세는 중",
  "Good depth - now stand up": "충분해요, 이제 일어나요",
  "Good depth - push up": "충분해요, 이제 밀어 올려요",
  "Keep going down": "계속 내려가요",
  "Ready - start squatting": "준비됐어요, 앉아 보세요",
  "Keep your body aligned": "세는 중",
  "Good posture": "세는 중",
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
};
// the counters also judge posture; the app counts only, so those messages are not shown as warnings
const POSTURE = new Set(["Keep your chest up", "Keep your body aligned"]);
const ko = (text) => FEEDBACK_KO[text] ?? text;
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
  btnCameraOff: $("btn-camera-off"),
  btnFile: $("btn-file"),
  btnFileSplash: $("btn-file-splash"),
  fileInput: $("file-input"),
  guide: $("guide"),
  guideTitle: $("guide-title"),
  rec: $("rec"),
  halfReps: $("half-reps"),
  lowerTime: $("lower-time"),
  liftSpeed: $("lift-speed"),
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
  filter: null, // drops impossible frames and smooths the jitter (filter.js)
  frameLog: null, // video analysis: per frame { t, lm }, for playing it back
  heavy: loadSetting("heavy-model") === "on", // 정확도 우선 모델을 쓸지
  loopId: null, // requestAnimationFrame id while the camera is on
  lastActive: 0, // seconds: last time someone was seen, or a session/recording ran
  file: null, // { url, name } while a video from the gallery is on screen
  reviewing: false, // the file has been analysed: playing it back only draws the skeleton
  turn: 0, // goes up whenever the camera or a video is opened or closed; see stillMine()
  switching: false, // the AI model is being changed: a set can't start on half of each
  savedReps: null, // the result on screen is already in the log
  logEx: null, // the log's exercise the camera was opened for (front squat, incline bench…)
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
app.filter = new LandmarkFilter();

// 운동 기록 화면의 📷 버튼에서 오면 그 운동을 미리 골라 둬요 (?exercise=Bench%20press)
const askedExercise = new URLSearchParams(location.search).get("exercise");
if (askedExercise && EXERCISES[askedExercise]) app.exerciseName = askedExercise;
// &ex=front-squat: the same camera counter serves several exercises of the log
const askedLogEx = new URLSearchParams(location.search).get("ex");
if (askedLogEx && findExercise(askedLogEx, exerciseList(loadLog()))?.camera === app.exerciseName) app.logEx = askedLogEx;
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

/** Forget the last set's count, times and frames (the counter itself is reset by the caller). */
function clearSet() {
  app.seenCount = 0;
  app.lastElapsed = 0;
  app.repTimes = [];
  app.frameLog = null;
  app.savedReps = null;
  setText(el.reps, 0);
}

function selectExercise(name) {
  if (app.running || name === app.exerciseName) return;
  app.exerciseName = name;
  app.logEx = null;
  app.counter = newCounter(name);
  clearSet();
  for (const button of el.picker.children) {
    button.setAttribute("aria-checked", String(button.dataset.exercise === name));
  }
  setText(el.exName, EXERCISE_KO[name] ?? name);
  toggleExercises(false);
  renderGuide();
  renderControls(); // an analysed video now has to be analysed again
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
 * Opening the camera or a video waits several times (model, permission, first picture). Take a
 * number first and check it after every wait: when the page was left or something else was
 * opened meanwhile, the number is no longer the newest and the rest must not happen.
 */
const newTurn = () => (app.turn += 1);
const stillMine = (turn) => turn === app.turn;

/** The AI model, loaded once: two buttons pressed in a row share one load. */
let loadingDetector = null;
async function ensureDetector() {
  if (app.detector) return app.detector;
  loadingDetector ??= PoseDetector.create(app.heavy ? "heavy" : "full", heavyProgress).finally(() => (loadingDetector = null));
  app.detector = await loadingDetector;
  return app.detector;
}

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

async function enableCamera() {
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
function stopCamera(message = "") {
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

// ---- 찍어 둔 영상 분석 --------------------------------------------------------------
/**
 * Analyse a video from the gallery: it plays once at normal speed (so speeds and tempo
 * stay true) while the counter runs, then the set result opens. Afterwards the video can
 * be played back with the skeleton, and tapping a rep in the result jumps to it.
 */
async function analyseFile(file) {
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
    notify(`${MODEL_KO[name]} 모델을 못 불러와서 ${MODEL_KO[app.detector.modelName]} 모델을 써요`, 5000);
  }
  return app.detector.modelName;
}

/** Video review: draw the analysed frame nearest to time t, the way(s) chosen. */
function drawFromLog(t) {
  const log = app.frameLog;
  const i = Math.max(0, Math.min(log.length - 1, Math.round(t * FILE_FPS)));
  drawSkeleton(ctx, log[i].lm, el.canvas.width, el.canvas.height);
}

/** A recording made by a browser may not say how long it is: jump to its end to find out. */
async function knowDuration(video) {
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

function onFileEnded() {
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
function closeFile(showSplash = true) {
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

// ---- 뼈대 영상 저장 (분석한 영상 + 뼈대·횟수를 MP4로) ----------------------------------
/** Press once to make it, again while it runs to cancel. */
async function exportVideo() {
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
    const { exportSkeletonVideo } = await import("./export-video.js");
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

/** Jump the analysed video to rep i (a moment before it starts) and play it. */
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
  app.statusTimer = setTimeout(() => setStatus(app.stream ? readyText() : app.file ? (app.reviewing ? "분석 끝" : "") : "카메라 꺼짐"), ms);
}

async function flipCamera() {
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

// ---- 폰 기울기 센서 ---------------------------------------------------------------
// 폰이 얼마나 기울어져 세워졌는지 알아야 몸통(등받이) 각도를 '진짜 수직' 기준으로 잴 수 있어요.

/** iPhone needs permission from a tap; Android just starts sending. */
let tiltOn = false; // one listener for the page, however often the camera is turned on
async function startTiltSensor() {
  if (tiltOn) return;
  if (!("DeviceOrientationEvent" in window)) return;
  try {
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const answer = await DeviceOrientationEvent.requestPermission();
      if (answer !== "granted") return;
    }
  } catch (_error) {
    return;
  }
  if (tiltOn) return;
  tiltOn = true;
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

/** 준비 시간 (s): 시작을 누르고 자리로 갈 시간. 설정에서 0/3/5/10, 처음엔 예전처럼 3초. */
function prepSeconds() {
  const v = Number(loadSetting("prep-seconds"));
  return [0, 3, 5, 10].includes(v) && loadSetting("prep-seconds") !== null ? v : COUNTDOWN_SECONDS;
}
const autoRecOn = () => loadSetting("rec-on-start") === "on";

function startSession() {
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

function stopSession() {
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


// ---- 모델 바꾸기 (정확도 우선 = heavy) ----------------------------------------------
function renderModel() {
  el.btnModel.setAttribute("aria-pressed", String(app.heavy));
}

async function toggleModel() {
  if (app.running || app.switching || !app.detector) return;
  const want = !app.heavy;
  app.switching = true;
  renderControls();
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
    app.switching = false;
    renderModel();
    renderControls();
    app.filter = new LandmarkFilter(); // bone lengths differ between the models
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
  else el.btnStart.disabled = !app.stream || app.switching;
  startLabel();
  el.btnStart.classList.toggle("stop", app.running);
  el.btnFlip.disabled = app.running || !app.stream || Boolean(app.rec); // a recording would split
  el.btnModel.disabled = app.running || app.switching || !app.stream;
  el.btnFile.disabled = app.running || Boolean(app.rec);
  el.autoRec.disabled = el.prep.disabled = app.running;
  $("cam-settings-lock").hidden = !app.running;
  for (const button of el.picker.children) button.disabled = app.running;
  el.exRow.disabled = app.running;
  if (app.running) toggleExercises(false);
}

/** 시작 / 취소 (준비 중) / 세트 종료, and "시작 + 녹화" when the set will record. */
function startLabel(now = nowSeconds()) {
  let t;
  if (app.file) t = app.running ? "분석 멈추기" : app.counter.attempts.length ? "결과 보기" : "다시 분석";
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

function render(state, now) {
  setText(el.reps, state.count);
  setText(el.feedback, ko(state.feedback));
  el.feedback.classList.toggle("warn", !state.feedbackOk && !POSTURE.has(state.feedback));

  const counting = app.running && now >= app.runStart;
  const elapsed = counting ? now - app.runStart : app.lastElapsed;
  setText(el.clock, fmtTime(elapsed));
  setText(el.countdown, app.running && !counting ? Math.ceil(app.runStart - now) : "");
  if (!app.file) startLabel(now);

  const attempts = app.counter.attempts;
  setText(el.halfReps, attempts.filter((a) => !a.full).length);

  // 마지막 반복의 정보
  const last = lastRepNumbers();
  setText(el.lowerTime, last?.lower ?? "-");
  setText(el.liftSpeed, last?.speed ?? "-");
  if (app.up) {
    const t = phoneTilt(app.up);
    setText(el.tilt, `좌우 ${Math.round(t.side)}\u00b0 · 앞뒤 ${Math.round(t.pitch)}\u00b0 · ${app.fps ? Math.round(app.fps) : "-"} FPS`);
  } else {
    setText(el.tilt, `센서 없음 · ${app.fps ? Math.round(app.fps) : "-"} FPS`);
  }
  setText(el.lastLine, last ? lastRepLine() : app.running ? "첫 반복을 기다리는 중" : "세트를 시작하면 여기에 나와요");
}

/** The last rep: { full, check, lower: "1.5초", speed: "92%" }, null before the first one. */
function lastRepNumbers() {
  const attempts = app.counter.attempts;
  const a = attempts[attempts.length - 1];
  if (!a) return null;
  const pct = speedPercents(attempts)[attempts.length - 1];
  return { full: a.full, check: a.check, lower: a.full && a.eccentric != null ? `${n1(a.eccentric)}초` : null, speed: pct == null ? null : `${pct}%` };
}

/** One line about the last rep, for the card and the recording. */
function lastRepLine() {
  const r = lastRepNumbers();
  if (!r) return "";
  if (!r.full) return "덜 내려감 (안 셈)";
  if (r.check) return "확인 필요 (안 셈)";
  return [r.lower && `내려감 ${r.lower}`, r.speed && `빠르기 ${r.speed}`].filter(Boolean).join(" · ") || "셌어요";
}

// ---- 세트 결과 화면 --------------------------------------------------------------
const n1 = (v, d = 1) => (v == null ? "-" : (Math.round(v * 10 ** d) / 10 ** d).toString());

const SAVED = "저장했어요 ✓ (기록 앱의 오늘 운동)";
function showResult() {
  const s = app.counter.summary();
  const numbers = setNumbers(s, measuredVia(), app.file?.clip);
  const logEx = findExercise(logExId(), exerciseList(loadLog()));
  const workouts = loadLog().workouts;
  const was = logEx ? lastMeasured(workouts, logEx.id, numbers.via, app.measuredFrom, numbers.clip) : null;
  const lastKg = workouts.flatMap((w) => w.exercises.filter((e) => e.exId === logEx?.id).flatMap((e) => e.sets)).filter((x) => x.done && x.kg).at(-1)?.kg ?? "";
  const loss = numbers.velocityLoss;
  const notes = [s.halfReps && `덜 내려간 ${s.halfReps}회`, s.checkReps && `확인 필요 ${s.checkReps}회`].filter(Boolean).join(" · ");
  $("result-body").innerHTML = `
    <div class="res-head"><h2 id="result-title" tabindex="-1" autofocus>${logEx?.name ?? EXERCISE_KO[app.exerciseName]}</h2><span>${fmtTime(app.lastElapsed)}</span></div>
    <div class="res-main">
      <div><b>${s.reps}<small>회</small></b><span>${notes || "완료"}</span></div>
      <div><b>${loss == null ? "-" : `${loss}<small>%</small>`}</b><span>${loss == null ? (s.reps < 3 ? "속도 저하 (3회부터)" : "빠르기를 못 쟀어요") : "처음보다 느려짐"}</span></div>
    </div>
    ${barsHtml(app.counter.attempts)}
    ${s.reps ? compareCard(was, numbers) : '<p class="legend-line">센 반복이 없어요. 끝까지 내려갔다가 끝까지 올라오면 한 회로 세요.</p>'}
    ${s.checkReps ? '<p class="legend-line">? = 확인 필요. 장면이 갑자기 바뀌었거나 올라오는 데 너무 오래 걸려서 세지 않았어요.</p>' : ""}
    ${logEx && s.reps ? `<div class="save-row">
      <input id="save-kg" type="number" inputmode="decimal" min="0" step="0.5" placeholder="${logEx.kind === "weight" ? "kg" : "+kg"}" value="${lastKg}" aria-label="무게">
      <button class="btn primary" style="flex:1" type="button" id="save-log" ${app.savedReps === s.reps ? "disabled" : ""}>${app.savedReps === s.reps ? SAVED : `운동 기록에 ${s.reps}회 저장`}</button></div>` : ""}
    ${app.file && app.frameLog?.length && !app.running ? '<button class="btn" type="button" id="result-export">🎬 뼈대 영상 저장</button>' : ""}
    <button class="btn" type="button" id="close-result">닫기</button>`;
  if (app.rec) $("result-body").insertAdjacentHTML("afterbegin", '<button class="btn rec-on" type="button" id="result-stop-rec">녹화 중지 (아직 녹화 중이에요)</button>');
  const dialog = $("result");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

/** The exercise in the log this set belongs to. */
const logExId = () => app.logEx ?? CAMERA_TO_LOG[app.exerciseName];
/** How this set was measured; only sets measured the same way are compared (set-result.js). */
const measuredVia = () => (app.file ? `file-${app.fileModel}` : `live-${app.detector?.modelName ?? "full"}`);

function compareCard(was, numbers) {
  const rows = was ? compareRows(was.cam, numbers) : [];
  if (!rows.length) return '<p class="legend-line">저장하면 다음 세트부터 지난번과 비교해 드려요.</p>';
  const d = new Date(was.at);
  const today = d.toDateString() === new Date().toDateString();
  const when = `${today ? "오늘" : `${d.getMonth() + 1}/${d.getDate()}`} ${was.kg > 0 ? `${was.kg}kg × ` : ""}${was.reps}회`;
  return `<div class="vs"><h3>지난번과 비교 <small>${when}</small></h3>
    <table><thead><tr><th></th><th>지난번</th><th>이번</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r.name}</th><td>${r.was}</td><td><b>${r.now}</b></td><td class="${r.word === "비슷해요" ? "same" : ""}">${r.word}</td></tr>`).join("")}</tbody></table></div>`;
}

function barsHtml(attempts) {
  const rows = repBars(attempts);
  if (!rows.length) return "";
  return rows.map((r) => `<div class="bar-row"><div class="bar-head"><b>${r.title}</b><span>${r.note}</span></div>${barsSvg(r, { jump: Boolean(app.file) })}</div>`).join("") + (app.file ? '<p class="legend-line">막대를 누르면 영상이 그 장면으로 가요.</p>' : "");
}

$("result-body").addEventListener("click", async (event) => {
  if (event.target.id === "close-result") $("result").close();
  if (event.target.closest("#result-export")) {
    $("result").close();
    return exportVideo();
  }
  const row = event.target.closest("[data-rep]");
  if (row) return jumpToRep(Number(row.dataset.rep));
  if (event.target.id === "save-log") {
    const s = app.counter.summary();
    const kgValue = $("save-kg").value;
    const data = loadLog();
    addCameraSet(data, {
      exId: logExId(),
      kg: kgValue === "" ? null : Number(kgValue),
      reps: s.reps,
      startedAt: app.sessionStartedAt,
      cam: setNumbers(s, measuredVia(), app.file?.clip),
    });
    if (saveLog(data)) {
      app.savedReps = s.reps; // opening the result again must not offer it a second time
      event.target.textContent = SAVED;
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
    return app.counter.attempts.length ? showResult() : runFile(FILE_MODEL);
  }
  app.running ? stopSession() : startSession();
});
el.btnReset.addEventListener("click", () => closeFile());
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
renderModel();
el.btnRec.addEventListener("click", () => (app.rec ? stopRecording() : startRecording()));
el.btnExport.addEventListener("click", exportVideo);
el.btnCameraOff.addEventListener("click", () => stopCamera());
// 탭을 닫거나 다른 앱으로 가면 카메라를 꺼요 (녹화 중이면 거기까지 저장해요).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  if (app.file && !app.stream) {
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
