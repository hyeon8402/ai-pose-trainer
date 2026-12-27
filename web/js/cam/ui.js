/**
 * Status line, which buttons can be pressed, exercise list, sound and flash at a rep.
 */
import { EXERCISES } from "../exercises.js";
import { EXERCISE_KO, GUIDE, MODEL_KO } from "./text.js";
import { $, app, autoRecOn, clearSet, el, newCounter, nowSeconds, setText } from "./state.js";

export const readyText = () =>
  `준비 완료 (${MODEL_KO[app.detector.modelName] ?? app.detector.modelName} 모델 · ${app.detector.delegate === "GPU" ? "GPU" : "CPU"})`;

export function setStatus(message) {
  setText(el.status, message);
}
export function renderGuide() {
  if (!el.guide) return;
  setText(el.guideTitle, `${EXERCISE_KO[app.exerciseName] ?? app.exerciseName} 찍는 법`);
  el.guide.innerHTML = (GUIDE[app.exerciseName] || []).map((t, i) => `<li><b>${i + 1}</b>${t}</li>`).join("");
}

export function buildPicker() {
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

/** Show a short message in the status badge, then go back to the normal status. */
export function notify(message, ms = 3500) {
  setStatus(message);
  clearTimeout(app.statusTimer);
  app.statusTimer = setTimeout(() => setStatus(app.stream ? readyText() : app.file ? (app.reviewing ? "분석 끝" : "") : "카메라 꺼짐"), ms);
}

export function renderModel() {
  el.btnModel.setAttribute("aria-pressed", String(app.heavy));
}

export function renderControls() {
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
export function startLabel(now = nowSeconds()) {
  let t;
  if (app.file) t = app.running ? "분석 멈추기" : app.counter.attempts.length ? "결과 보기" : "다시 분석";
  else if (!app.running) t = autoRecOn() && !app.rec ? "시작 + 녹화" : "시작";
  else if (now < app.runStart) t = `취소 (${Math.ceil(app.runStart - now)})`;
  else t = "세트 종료";
  setText(el.btnStart, t);
}

export function toggleExercises(open = el.picker.hidden) {
  el.picker.hidden = !open;
  el.exRow.setAttribute("aria-expanded", String(open));
}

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

export function celebrateRep() {
  beep();
  if (navigator.vibrate) navigator.vibrate(40);
  el.stage.classList.add("flash");
  clearTimeout(app.flashTimer);
  app.flashTimer = setTimeout(() => el.stage.classList.remove("flash"), 350);
}
