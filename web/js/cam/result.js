/**
 * The result of a set: count, slowdown, bars, last time, saving into the log.
 */
import { exerciseList, findExercise } from "../log/catalog.js";
import { CAMERA_TO_LOG, load as loadLog, plannedKg } from "../log/store.js";
import { barsSvg, compareRows, lastMeasured, repBars, setNumbers } from "../set-result.js";
import { EXERCISE_KO } from "./text.js";
import { $, app, fmtTime } from "./state.js";

export const SAVED = "저장했어요 ✓ (기록 앱의 오늘 운동)";
export function showResult() {
  const s = app.counter.summary();
  const numbers = setNumbers(s, measuredVia(), app.file?.clip);
  const logEx = findExercise(logExId(), exerciseList(loadLog()));
  const workouts = loadLog().workouts;
  const was = logEx ? lastMeasured(workouts, logEx.id, numbers.via, app.measuredFrom, numbers.clip) : null;
  const lastKg = (logEx && plannedKg(loadLog(), logEx.id)) ?? workouts.flatMap((w) => w.exercises.filter((e) => e.exId === logEx?.id).flatMap((e) => e.sets)).filter((x) => x.done && x.kg).at(-1)?.kg ?? "";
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
      <input id="save-kg" type="number" inputmode="decimal" min="0" step="0.5" placeholder="${{ weight: "kg", assist: "보조kg" }[logEx.kind] ?? "+kg"}" value="${lastKg}" aria-label="무게">
      <button class="btn primary" style="flex:1" type="button" id="save-log" ${app.savedReps === s.reps ? "disabled" : ""}>${app.savedReps === s.reps ? SAVED : `운동 기록에 ${s.reps}회 저장`}</button></div>` : ""}
    ${app.file && app.frameLog?.length && !app.running ? '<button class="btn" type="button" id="result-export">🎬 뼈대 영상 저장</button>' : ""}
    <button class="btn" type="button" id="close-result">닫기</button>`;
  if (app.rec) $("result-body").insertAdjacentHTML("afterbegin", '<button class="btn rec-on" type="button" id="result-stop-rec">녹화 중지 (아직 녹화 중이에요)</button>');
  const dialog = $("result");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

/** The exercise in the log this set belongs to. */
export const logExId = () => app.logEx ?? CAMERA_TO_LOG[app.exerciseName];
/** How this set was measured; only sets measured the same way are compared (set-result.js). */
export const measuredVia = () => (app.file ? `file-${app.fileModel}` : `live-${app.detector?.modelName ?? "full"}`);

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
