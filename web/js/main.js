/**
 * AI Pose Trainer (web): camera -> pose landmarks -> rep counting, all in the browser.
 *
 * This file only connects the buttons; the parts are in cam/ (start with cam/state.js).
 */
import { askConfirm } from "./ask.js";
import { addCameraSet, load as loadLog, save as saveLog } from "./log/store.js";
import { setNumbers } from "./set-result.js";
import { EXERCISE_KO } from "./cam/text.js";
import { $, app, autoRecOn, el, prepSeconds, saveSetting, setText } from "./cam/state.js";
import { buildPicker, notify, renderControls, renderGuide, renderModel, toggleExercises } from "./cam/ui.js";
import { toggleModel } from "./cam/model.js";
import { startRecording, stopRecording } from "./cam/record.js";
import { SAVED, logExId, measuredVia, showResult } from "./cam/result.js";
import { startSession, stopSession } from "./cam/session.js";
import { jumpToRep } from "./cam/playback.js";
import { enableCamera, flipCamera, stopCamera } from "./cam/live.js";
import { FILE_MODEL, analyseFile, closeFile, onFileEnded, runFile } from "./cam/file.js";
import { exportVideo } from "./cam/export.js";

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
    if (Number(kgValue) < 0) return notify("무게는 0 이상으로 넣어 주세요");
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
/** Reps of a live set (counting, or on the result) that are not in the log yet. */
const unsaved = () => !app.file && app.counter?.attempts.length > 0 && app.counter.summary().reps > 0 && app.savedReps !== app.counter.summary().reps;
el.btnStart.addEventListener("click", async () => {
  if (app.file) {
    if (app.running) {
      el.video.pause();
      return onFileEnded();
    }
    return app.counter.attempts.length ? showResult() : runFile(FILE_MODEL);
  }
  if (app.running) return stopSession();
  if (unsaved() && !(await askConfirm("지난 세트를 저장하지 않았어요. 지우고 새 세트를 시작할까요?", { ok: "새 세트 시작", cancel: "결과 보기", danger: true }))) return showResult();
  startSession();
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
  if (!app.rec && !unsaved()) return;
  e.preventDefault();
  const href = e.currentTarget.href;
  if (unsaved() && !(await askConfirm(`센 ${app.counter.summary().reps}회를 저장하지 않았어요. 그냥 나갈까요?`, { ok: "나가기", cancel: "안 나가기", danger: true }))) {
    if (!app.running && !$("result").open) showResult(); // where it can be saved
    return;
  }
  if (!app.rec) return (location.href = href);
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
