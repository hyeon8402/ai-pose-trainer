/**
 * What every part of the camera page shares: `app` (what is going on) and `el` (the page's elements).
 * Read app.filter and app.counter each time: both are replaced for a new video or exercise.
 */
import { EXERCISES } from "../exercises.js";
import { LandmarkFilter } from "../filter.js";
import { exerciseList, findExercise } from "../log/catalog.js";
import { load as loadLog } from "../log/store.js";

const COUNTDOWN_SECONDS = 3;
export const $ = (id) => document.getElementById(id);

export const el = {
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
export const ctx = el.canvas.getContext("2d");

export const app = {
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
export function saveSetting(key, value) {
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
export function newCounter(name) {
  const c = new EXERCISES[name]();
  const height = loadLog().settings.heightCm;
  if (height) c.setBodyHeight(height);
  return c;
}

/** Update text only when it changed (avoids needless layout work every frame). */
export function setText(node, value) {
  const text = String(value);
  if (node._text !== text) {
    node.textContent = text;
    node._text = text;
  }
}
export const fmtTime = (seconds) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
export const nowSeconds = () => performance.now() / 1000;

/** Forget the last set's count, times and frames (the counter itself is reset by the caller). */
export function clearSet() {
  app.seenCount = 0;
  app.lastElapsed = 0;
  app.repTimes = [];
  app.frameLog = null;
  app.savedReps = null;
  setText(el.reps, 0);
}

/**
 * Opening the camera or a video waits several times (model, permission, first picture). Take a
 * number first and check it after every wait: when the page was left or something else was
 * opened meanwhile, the number is no longer the newest and the rest must not happen.
 */
export const newTurn = () => (app.turn += 1);
export const stillMine = (turn) => turn === app.turn;

/** 준비 시간 (s): 시작을 누르고 자리로 갈 시간. 설정에서 0/3/5/10, 처음엔 예전처럼 3초. */
export function prepSeconds() {
  const v = Number(loadSetting("prep-seconds"));
  return [0, 3, 5, 10].includes(v) && loadSetting("prep-seconds") !== null ? v : COUNTDOWN_SECONDS;
}
export const autoRecOn = () => loadSetting("rec-on-start") === "on";

export const n1 = (v, d = 1) => (v == null ? "-" : (Math.round(v * 10 ** d) / 10 ** d).toString());
