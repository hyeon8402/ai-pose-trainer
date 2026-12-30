/**
 * Rest timer between sets: the bar at the bottom, its sheet, and the alarm (which also rings with
 * the screen off or in another app: in our app Android rings it, in Chrome a sound file does).
 */
import { restAlarm } from "../native.js";
import { $, active, clock, exName, openSheet, state, toast } from "./core.js";
import { nextStep } from "./dock.js";
import { durationWheels, initWheels } from "./wheels.js";

// ---- rest timer -----------------------------------------------------------------
let restTimer = null;
let audio = null;
const REST_KEY = "ai-pose-trainer.rest"; // { end, total } of the rest going on: it outlives the page
const FORGOTTEN = 120; // seconds past the end when it goes away by itself
function keepRest() {
  try {
    if (state.rest) localStorage.setItem(REST_KEY, JSON.stringify({ end: state.rest.end, total: state.rest.total }));
    else localStorage.removeItem(REST_KEY);
  } catch (_error) {
    /* storage full: only this page knows it */
  }
}

/** `set`: the set this rest follows; unticking it stops the rest again. */
export function startRest(seconds = state.data.settings.restSeconds, set = null) {
  if (!seconds) return;
  unlockAudio();
  begin({ end: Date.now() + seconds * 1000, total: seconds, alerted: false, set });
  restAlarm?.ask();
}

/** The page was opened again (new screens, back from the camera or the sensor): the rest goes on. */
export function resumeRest() {
  let r = null;
  try {
    r = JSON.parse(localStorage.getItem(REST_KEY));
  } catch (_error) {
    /* not readable: none */
  }
  if (!r) return;
  const left = (r.end - Date.now()) / 1000;
  const resting = state.data.workouts.some((w) => w.end === null && !w.planned);
  if (!resting || !(r.total > 0) || !(left > -FORGOTTEN) || left > 3600) return localStorage.removeItem(REST_KEY);
  begin({ end: r.end, total: r.total, alerted: left <= 0 });
  // Chrome plays no sound before the first tap on a page
  document.addEventListener("pointerdown", () => {
    if (state.rest && !state.rest.bg && !state.rest.alerted) playRestSound((state.rest.end - Date.now()) / 1000);
  }, { once: true });
}

function begin(rest) {
  state.rest = rest;
  keepRest();
  if (!rest.alerted) playRestSound((rest.end - Date.now()) / 1000);
  $("rest-bar").hidden = false;
  document.body.classList.add("resting");
  clearInterval(restTimer);
  restTimer = setInterval(tickRest, 250);
  tickRest();
}
export function stopRest() {
  state.rest = null;
  keepRest();
  stopRestSound();
  clearInterval(restTimer);
  $("rest-bar").hidden = true;
  $("rest-bar").classList.remove("over");
  document.body.classList.remove("resting");
}
function tickRest() {
  const r = state.rest;
  if (!r) return;
  const left = (r.end - Date.now()) / 1000;
  $("rest-time").textContent = left >= 0 ? clock(Math.ceil(left)) : `+${clock(-left)}`;
  $("rest-progress").style.width = `${Math.max(0, Math.min(100, (1 - left / r.total) * 100))}%`;
  $("rest-bar").classList.toggle("over", left < 0);
  const whole = Math.ceil(left);
  // when the background sound file is playing it already holds the ticks and the alarm
  if (left > 0 && whole <= 3 && r.ticked !== whole && !r.alerted) {
    r.ticked = whole;
    if (!r.bg || r.native) tick();
  }
  if (left <= 0 && !r.alerted) {
    r.alerted = true;
    // r.native: Android rings and vibrates
    if (!r.native && !alarmOff() && navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 400]);
    if (!r.bg) beep();
  }
  if (left < -FORGOTTEN) stopRest(); // forgotten timer: hide it after two minutes
}
// ---- rest alarm sound -----------------------------------------------------------
// Phones only let a page play sound after a tap, so the sound is switched on when a rest
// starts (always from a tap) and then plays by itself when the rest ends.
const ALARM_LEVELS = { low: 0.35, mid: 0.7, high: 1 };
/** 끔 (neither sound nor vibration); without a sound it still vibrates otherwise. */
const alarmOff = () => Boolean(state.data.settings.alarmOff) && !state.data.settings.sound;
function alarmLevel() {
  if (!state.data.settings.sound) return 0;
  return ALARM_LEVELS[state.data.settings.alarmVolume] ?? ALARM_LEVELS.high;
}
function unlockAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch (_error) {
    audio = null;
  }
}
/** Play notes [[startSec, freq, lengthSec], ...] at the alarm volume. */
function playNotes(notes, scale = 1) {
  const level = alarmLevel() * scale;
  if (!level) return;
  unlockAudio();
  if (!audio) return;
  try {
    // a limiter lets the tones be loud without crackling
    const limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 12;
    limiter.connect(audio.destination);
    const t0 = audio.currentTime + 0.02;
    for (const [at, f, len] of notes) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = level >= 0.9 ? "square" : "triangle"; // square sounds much louder at the same level
      osc.frequency.value = f;
      // short fade in and out so each tone is a clean beep
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(level, t0 + at + 0.01);
      gain.gain.setValueAtTime(level, t0 + at + len - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(limiter);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.02);
    }
  } catch (_error) {
    /* no sound */
  }
}
/** Rest is over: three rising three-tone chirps, about two seconds. */
export function beep() {
  const notes = [];
  for (let r = 0; r < 3; r += 1) {
    [880, 1175, 1568].forEach((f, i) => notes.push([r * 0.7 + i * 0.16, f, 0.14]));
  }
  playNotes(notes);
}
// ---- alarm that still rings with the screen off or in another app ---------------------
// A phone stops a page's timers in the background, but keeps playing its sound. So when a
// rest starts, the page makes one sound file: silence for the whole rest, then the 3·2·1
// ticks and the alarm, and starts playing it. It rings on time even if the page is asleep.
const restSound = new Audio();
let restSoundUrl = null;

function buildAlarmWav(secondsLeft, level) {
  const rate = 8000;
  const end = Math.max(0, secondsLeft);
  const n = Math.ceil((end + 2.4) * rate);
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const text = (at, str) => [...str].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true); // 8-bit
  text(36, "data");
  v.setUint32(40, n, true);
  const pcm = new Uint8Array(buf, 44);
  pcm.fill(128); // silence
  const drive = 0.6 + level * 1.4; // louder levels are driven harder (clipped, brighter)
  const tone = (at, f, len, amp) => {
    if (at < 0) return;
    const start = Math.round(at * rate);
    const count = Math.round(len * rate);
    for (let i = 0; i < count && start + i < n; i += 1) {
      const t = i / rate;
      const fade = Math.min(1, i / 40, (count - i) / 40);
      let x = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * 3 * f * t);
      x = Math.max(-1, Math.min(1, x * drive)) * amp * fade;
      pcm[start + i] = Math.round(128 + x * 127);
    }
  };
  for (const k of [3, 2, 1]) if (end - k >= 0.2) tone(end - k, 1046, 0.09, 0.6 * level);
  for (let r = 0; r < 3; r += 1) [880, 1175, 1568].forEach((f, i) => tone(end + r * 0.7 + i * 0.16, f, 0.14, level));
  return new Blob([buf], { type: "audio/wav" });
}

/** For the notification: "벤치프레스 2세트 · 60kg × 8". */
function nextText() {
  const w = active();
  if (!w || state.focus === null || !w.exercises[state.focus]) return "";
  const step = nextStep(w, state.focus);
  if (step.action === "finish") return "모든 세트를 마쳤어요";
  if (step.action === "focus") return `다음: ${exName(w.exercises[step.ei].exId)}`;
  return `다음: ${exName(w.exercises[state.focus].exId)} ${step.label.replace(/^✓ | 완료$/g, "")}${step.small ? ` · ${step.small}` : ""}`;
}

/** Android rings it, whatever happens to this page. */
function setNativeAlarm(secondsLeft, level) {
  const rest = state.rest;
  rest.bg = rest.native = true;
  restAlarm.set({ inMs: Math.max(1, secondsLeft * 1000), level, vibrate: true, title: "휴식 끝", text: nextText() }).then(
    (r) => {
      if (level && r?.volume === 0) toast("폰의 알람 음량이 0이라 소리가 안 나요. 볼륨 버튼 → 알람 음량을 올려 주세요", 5000);
    },
    () => {
      if (state.rest !== rest) return;
      rest.native = false; // this page has to do it
      rest.bg = false;
    },
  );
}

function playRestSound(secondsLeft) {
  stopRestSound();
  const level = alarmLevel();
  if (restAlarm && state.rest) {
    if (!alarmOff()) setNativeAlarm(secondsLeft, level);
    return;
  }
  if (!level || !state.data.settings.bgAlarm || !state.rest) return;
  try {
    restSoundUrl = URL.createObjectURL(buildAlarmWav(secondsLeft, level));
    restSound.src = restSoundUrl;
    restSound.volume = 1;
    const rest = state.rest;
    restSound.play().then(
      () => {
        if (state.rest === rest) rest.bg = true;
      },
      () => {
        if (state.rest === rest) rest.bg = false; // could not play: the page beeps instead
      },
    );
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: "휴식 타이머", artist: "AI 운동 기록" });
      navigator.mediaSession.setActionHandler("pause", () => stopRest());
      navigator.mediaSession.setActionHandler("stop", () => stopRest());
    }
  } catch (_error) {
    /* the page beeps instead */
  }
}

function stopRestSound() {
  if (state.rest) state.rest.bg = state.rest.native = false;
  restAlarm?.cancel();
  restSound.pause();
  restSound.removeAttribute("src");
  restSound.load();
  if (restSoundUrl) URL.revokeObjectURL(restSoundUrl);
  restSoundUrl = null;
}

/** The sound was changed in the settings while a rest is going on. */
export function refreshAlarm() {
  if (state.rest && !state.rest.alerted) playRestSound((state.rest.end - Date.now()) / 1000);
}

/** 설정 → ▶ 듣기: what the end of a rest will be like. */
export function testAlarm() {
  if (alarmOff()) return;
  if (!restAlarm) return alarmLevel() ? beep() : navigator.vibrate?.([400, 150, 400, 150, 400]);
  restAlarm.test({ level: alarmLevel(), vibrate: true }).then(
    (r) => alarmLevel() && r?.volume === 0 && toast("폰의 알람 음량이 0이에요. 볼륨 버튼 → 알람 음량을 올려 주세요", 5000),
    () => beep(),
  );
}

/** 3, 2, 1 seconds left: one short tick each. */
const tick = () => playNotes([[0, 1046, 0.09]], 0.6);

$("rest-time").addEventListener("click", openRestNow);
$("rest-bar").addEventListener("click", (event) => {
  const b = event.target.closest("[data-rest]");
  if (!b || !state.rest) return;
  if (b.dataset.rest === "skip") return stopRest();
  const delta = Number(b.dataset.rest);
  state.rest.end += delta * 1000;
  state.rest.total = Math.max(5, state.rest.total + delta);
  state.rest.alerted = state.rest.end <= Date.now();
  keepRest();
  if (!state.rest.alerted) playRestSound((state.rest.end - Date.now()) / 1000);
  else stopRestSound();
  tickRest();
});

/** Tap the timer while resting: change just this rest. */
function openRestNow() {
  if (!state.rest) return;
  const left = Math.max(0, Math.round((state.rest.end - Date.now()) / 1000));
  let chosen = left;
  openSheet(`
    <div class="row between"><h2>이번 휴식 시간</h2><button class="btn small" type="button" data-sheet="close">닫기</button></div>
    <p class="muted small-text">위아래로 끌어서 남은 시간을 정해요.</p>
    ${durationWheels(left)}
    <div class="row">
      <button class="btn grow" type="button" data-sheet="rest-default">기본값으로 저장</button>
      <button class="btn primary grow" type="button" data-sheet="rest-apply">적용</button>
    </div>`);
  initWheels((t) => (chosen = t));
  state.restChoice = () => chosen;
}
