/**
 * Numbers over the picture and under it, and the bar drawn into saved videos.
 */
import { speedPercents } from "../set-result.js";
import { EXERCISE_KO, POSTURE, ko } from "./text.js";
import { app, el, fmtTime, n1, setText } from "./state.js";
import { startLabel } from "./ui.js";
import { phoneTilt } from "./tilt.js";

/**
 * The bar drawn into saved videos: exercise, count, clock (+ the red recording time), the
 * last rep's numbers under it, and the coaching message at the bottom.
 */
export function drawHud(r, w, h, { count, clock, rec = "", last = "", message = "" }) {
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

export function render(state, now) {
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
export function lastRepLine() {
  const r = lastRepNumbers();
  if (!r) return "";
  if (!r.full) return "덜 내려감 (안 셈)";
  if (r.check) return "확인 필요 (안 셈)";
  return [r.lower && `내려감 ${r.lower}`, r.speed && `빠르기 ${r.speed}`].filter(Boolean).join(" · ") || "셌어요";
}
