/**
 * Recording the live picture with the skeleton, and saving any video on the phone.
 */
import { fixMp4Duration } from "../mp4fix.js";
import { isApp, saveVideo } from "../native.js";
import { ko } from "./text.js";
import { app, el, fmtTime, nowSeconds, setText } from "./state.js";
import { notify, renderControls } from "./ui.js";
import { drawHud, lastRepLine } from "./hud.js";

// 영상은 폰에만 저장되고 어디에도 올라가지 않아요.
const REC_TYPES = [
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

export function startRecording(auto = false) {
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

export function stopRecording() {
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
export async function keepVideo(blob, name, what) {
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
export function fileStem(extra = "") {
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

export function drawRecordingFrame(state, now) {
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
