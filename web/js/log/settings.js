/**
 * Settings sheet, the sensor badge in the header and the AI coach text.
 */
import { COACH_GOALS, COACH_WEEKS, coachReport } from "./coach.js";
import { restAlarm } from "../native.js";
import { ghConfig, ghReady } from "./ghbackup.js";
import { deleteMedia, mediaIds } from "./media.js";
import { allPhotos } from "./store.js";
import { $, IN_APP, chev, dateText, exList, openSheet, persist, restText, state } from "./core.js";
import { durationWheels, initWheels } from "./wheels.js";
import { agoText, counts, renderGhBox } from "./github-ui.js";

const FILE_KEY = "ai-pose-trainer.fileBackup"; // when a backup file was last made on this phone
export function markFileBackup() {
  try {
    localStorage.setItem(FILE_KEY, String(Date.now()));
  } catch (_error) {
    /* only the date is not kept */
  }
}
function lastFileBackup() {
  const at = Number(localStorage.getItem(FILE_KEY));
  return at ? `${agoText(at)} (${dateText(at)})` : "아직 없음";
}
const WHERE = () => (IN_APP() ? "이 앱에 저장" : "이 브라우저에 저장");
const SOUND_NAME = { off: "소리 끔", vibrate: "진동만", low: "소리 작게", mid: "소리 보통", high: "소리 크게" };
const soundKey = () => (state.data.settings.sound ? state.data.settings.alarmVolume ?? "high" : state.data.settings.alarmOff ? "off" : "vibrate");
/** Calendar pictures no day points at any more (after 전체 교체 or 기록 삭제). */
export async function dropLoosePhotos() {
  const used = new Set(allPhotos(state.data).map((p) => `d:${p.id}`));
  for (const id of mediaIds()) if (id.startsWith("d:") && !used.has(id)) await deleteMedia(id).catch(() => {});
}
function ghSummary() {
  const c = ghConfig();
  if (!ghReady(c)) return "자동 백업 꺼짐";
  if (c.pending) return "자동 백업 실패 · 다시 시도 대기";
  return c.lastAt ? `자동 백업 ${agoText(c.lastAt)}` : "자동 백업 켜짐";
}
export const pageHead = (title, back = "settings") => `
  <div class="set-head"><button class="set-back" type="button" data-sheet="${back}" aria-label="뒤로">‹</button><h2>${title}</h2>
    <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">✕</button></div>`;

export function openSettings(page = "list") {
  if (typeof page !== "string") page = "list";
  state.settingsPage = page;
  const st = state.data.settings;
  if (page === "rest") {
    openSheet(`${pageHead("휴식과 알림")}
    <div class="settings-card">
      <div class="row between"><b>기본 휴식 시간</b><span class="rest-val-pill" id="rest-value">${restText(st.restSeconds)}</span></div>
      ${durationWheels(st.restSeconds)}
      <p class="legend">세트를 완료하면 이 시간만큼 휴식 타이머가 돌아요. 0분 00초로 두면 타이머를 꺼요. 지금 운동의 이번 휴식만 바꾸려면 운동 화면 아래 휴식 시간을 누르세요.</p>
      <div class="row between setting-line"><span>휴식 끝 알림 소리</span>
        <span class="row" style="gap:6px"><select id="set-alarm" style="width:auto">${[["off", "끔"], ["vibrate", "진동만"], ["low", "작게"], ["mid", "보통"], ["high", "크게"]]
          .map(([v, n]) => `<option value="${v}" ${soundKey() === v ? "selected" : ""}>${n}</option>`).join("")}</select>
        <button class="btn small" type="button" data-sheet="alarm-test">▶ 듣기</button></span></div>
      ${restAlarm ? `<p class="legend">폰의 <b>알람 음량</b>을 따라가요. 무음 모드여도 소리가 날 수 있으니 조용히 쓰려면 "진동만"을 골라 주세요.</p>
      <p class="legend">화면이 꺼지거나 다른 앱에 있어도 폰이 직접 울려 주고, 알림을 누르면 하던 운동으로 돌아와요. 안 울리면 폰 설정 → 애플리케이션 → AI PT → 배터리를 "제한 없음"으로 바꿔 보세요.</p>` : `<p class="legend">폰의 미디어 볼륨을 따라가요. 소리가 작으면 폰 옆 볼륨 버튼으로 미디어 볼륨도 올려 주세요.</p>
      <label class="row between setting-line"><span>화면이 꺼져도 알림</span><input type="checkbox" class="toggle-switch" id="set-bg-alarm" ${st.bgAlarm !== false ? "checked" : ""}></label>
      <p class="legend">휴식하는 동안 조용한 소리를 틀어 두는 방식이라, 화면이 꺼지거나 다른 앱에 있어도 알림이 울려요. 다른 앱에서 듣던 음악이 휴식 동안 멈추거나 작아질 수 있어요. 그게 불편하면 꺼 주세요.</p>`}
    </div>`);
    initWheels((t) => {
      state.data.settings.restSeconds = t;
      const label = $("rest-value");
      if (label) label.textContent = restText(t);
      persist(true);
    });
    return;
  }
  if (page === "me") {
    openSheet(`${pageHead("내 정보와 표시")}
    <div class="settings-card">
      <label class="row between"><span>키 (cm)</span><input type="number" id="set-height" inputmode="numeric" min="120" max="230" placeholder="175" value="${st.heightCm ?? ""}" style="width:88px;text-align:center"></label>
      <p class="legend">카메라 거리·속도 계산에 써요 (이동 거리 cm, 속도 m/s).</p>
      <label class="row between setting-line"><span>피로도 지도 그림</span><select id="set-body" style="width:auto">
        <option value="3d" ${(st.bodyStyle ?? "3d") === "3d" ? "selected" : ""}>3D (돌려 보기)</option>
        <option value="photo" ${st.bodyStyle === "photo" ? "selected" : ""}>실사 (제미나이)</option>
        <option value="drawing" ${st.bodyStyle === "drawing" ? "selected" : ""}>단순 그림</option></select></label>
    </div>`);
    return;
  }
  const row = (attrs, title, sub, id = "") =>
    `<${attrs.startsWith("href") ? "a" : "button type=\"button\""} class="menu-row" ${attrs}><span class="grow"><b>${title}</b><small ${id ? `id="${id}"` : ""}>${sub}</small></span>${chev}</${attrs.startsWith("href") ? "a" : "button"}>`;
  if (page === "ai") {
    openSheet(`${pageHead("AI에게 부탁하기")}
    <p class="legend">Gemini·ChatGPT·Claude에 붙여넣을 글을 만들어요. 보내는 것은 직접 해요.</p>
    <div class="set-list">
      ${row('data-sheet="set-coach"', "운동 코치 받기", "내 기록을 보내고 증량·유지·보강 추천받기")}
      ${row('data-sheet="share-open-set"', "운동과 폴더 추가 부탁하기", "운동 목록을 보내고, 받은 답을 앱에 넣기")}
    </div>`);
    return;
  }
  if (page === "coach") {
    const weeks = COACH_WEEKS.includes(st.coachWeeks) ? st.coachWeeks : 4;
    const goal = COACH_GOALS[st.coachGoal] ? st.coachGoal : "hypertrophy";
    const seg = (key, list, cur) => `<div class="seg coach-seg">${list.map(([v, t]) => `<button type="button" class="${v === cur ? "on" : ""}" data-sheet="coach-set" data-k="${key}" data-v="${v}">${t}</button>`).join("")}</div>`;
    openSheet(`${pageHead("운동 코치 받기", "set-ai")}
    <div class="settings-card coach-card">
      <p class="coach-lead">내 운동 기록을 정리한 .md 파일을 만들어요. GPT·Claude·Gemini에 올리면 트레이너처럼 종목마다 <b>증량 / 유지 / 디로드 / 보강</b>을 골라 줘요.</p>
      <b class="coach-label">기간</b>${seg("coachWeeks", COACH_WEEKS.map((w) => [w, `${w}주`]), weeks)}
      <b class="coach-label">목표</b>${seg("coachGoal", Object.entries(COACH_GOALS).map(([k, t]) => [k, t.split(" (")[0]]), goal)}
      <p class="legend">들어가는 것: 부탁 글, 키·최근 몸무게, 헬스장 기구·덤벨 무게·기계 이름, 종목별 세트(무게·횟수·RIR)와 추정 1RM 변화, 부위별 주당 세트. 사진·운동 메모는 들어가지 않아요.</p>
      <div class="coach-actions"><button type="button" class="btn" data-sheet="coach-copy">글 복사</button><button type="button" class="btn primary" data-sheet="coach-export">파일로 내보내기</button></div>
    </div>`);
    return;
  }
  if (page === "data") {
    const n = counts(state.data);
    openSheet(`${pageHead("백업과 복원")}
    <section class="backup-card">
      <div class="backup-head">
        <span class="backup-ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
        <div class="grow"><h3>${WHERE()}</h3><span class="muted small-text">${ghSummary()}<br>마지막 파일 백업: ${lastFileBackup()}</span></div>
      </div>
      <div class="backup-stats">
        <div><b>${n.workouts}회</b><span>완료 운동</span></div>
        <div><b>${n.routines}개</b><span>저장 루틴</span></div>
        <div><b>${n.custom}개</b><span>커스텀 종목</span></div>
      </div>
      <p class="backup-note">${IN_APP()
        ? "앱과 Chrome의 기록은 따로 저장돼요. 앱을 삭제하거나 폰을 바꾸기 전에 백업해 주세요."
        : "이 브라우저와 AI PT 앱의 기록은 따로 저장돼요. 사이트 데이터를 지우거나 폰을 바꾸기 전에 백업해 주세요."}</p>
      <div class="backup-actions">
        <button class="btn primary backup-save" type="button" data-sheet="export">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>백업 저장</span>
        </button>
        <button class="btn backup-load" type="button" data-sheet="import">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          <span>불러오기</span>
        </button>
      </div>
      <input type="file" id="import-file" accept="application/json,.json" hidden>
      <div class="gh-box" id="gh-box"></div>
    </section>
    <div class="set-list"><button class="menu-row" type="button" data-sheet="share-open-data"><span class="grow"><b>운동과 폴더만 내보내기·불러오기</b><small>글이나 사진과 함께 · AI에게 부탁할 때도 써요</small></span>${chev}</button></div>
    <div class="set-danger">
      <button class="btn set-danger-btn" type="button" data-sheet="wipe">기록 삭제 관리…</button>
    </div>`);
    renderGhBox();
    return;
  }
  if (page === "app") {
    openSheet(`${pageHead("앱 정보")}
    <div class="settings-card">
      ${IN_APP()
        ? `<div class="row between"><span>AI PT 앱</span><b id="app-build">버전 확인 중</b></div>
           <button class="btn primary" type="button" data-app-update>앱 업데이트 확인</button>
           <p class="legend">화면은 인터넷이 될 때 저절로 새로 받아요. 블루투스 같은 앱 자체가 바뀌면 여기서 업데이트해요.</p>`
        : `<div class="row between"><span>웹으로 쓰는 중</span><b>Chrome</b></div>
           <p class="legend">안드로이드 앱(AI PT)으로 쓰면 화면을 옮기거나 꺼도 센서 연결이 유지돼요. 기록은 웹과 따로라 백업 저장 → 앱에서 불러오기로 옮겨요.</p>
           <a class="btn" href="https://github.com/hyeon8402/ai-pose-trainer/releases" target="_blank" rel="noopener">안드로이드 앱 받기</a>`}
    </div>
    <p class="legend credits">3D 근육 모델: 앱의 근육 그림을 바탕으로 Tripo AI로 만듦 · 3D 표시: three.js (MIT)</p>`);
    globalThis.Capacitor?.Plugins?.App?.getInfo?.().then((i) => {
      const el = $("app-build");
      if (el) el.textContent = `버전 ${i.build}`;
    }).catch(() => {});
    return;
  }
  // the list
  openSheet(`
    <div class="set-head"><h2>설정</h2><button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">✕</button></div>
    <div class="set-list">
      ${row('data-sheet="set-rest"', "휴식과 알림", `${restText(st.restSeconds)} · ${SOUND_NAME[soundKey()]}`)}
      ${row('href="sensor-setup.html"', "센서 설정", `${sensorBadge.text || "연결"} · 보정 · 센서 업데이트`, "set-sensor-sub")}
      ${row('data-sheet="manage"', "운동 종류와 폴더", "종목 편집과 폴더 관리")}
      ${row('data-sheet="set-me"', "내 정보와 표시", `키 ${st.heightCm ? st.heightCm + "cm" : "미입력"} · 피로도 ${{ drawing: "단순 그림", photo: "실사" }[st.bodyStyle] ?? "3D"}`)}
      ${row('data-sheet="set-ai"', "AI에게 부탁하기", "운동 코치 받기 · 운동과 폴더 추가")}
      ${row('data-sheet="set-data"', "백업과 복원", `${WHERE()} · ${ghSummary()}`)}
      ${row('data-sheet="set-app"', "앱 정보", IN_APP() ? "AI PT 앱 업데이트 확인" : "웹으로 쓰는 중 · 안드로이드 앱")}
    </div>`);
}

// ---- sensor status in the header (GPT review 8 §4) ----------------------------
// Shown once a sensor was set up. Never opens a new connection: in the app the link lives on
// across screens, so it asks which sensors are connected now and reads the battery once.
const sensorBadge = { text: "", wasConnected: false };
export async function updateSensorBadge() {
  const el = $("sensor-badge");
  if (!el) return;
  let known = null;
  try {
    known = JSON.parse(localStorage.getItem("ai-pose-trainer.sensorDevice") || "null");
  } catch (_e) {}
  if (!known) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const set = (cls, html, text) => {
    el.className = `sensor-badge ${cls}`;
    el.innerHTML = `${html} <span aria-hidden="true">›</span>`;
    sensorBadge.text = text;
    const sub = $("set-sensor-sub");
    if (sub) sub.textContent = `${text} · 보정 · 센서 업데이트`;
  };
  const bt = navigator.bluetooth;
  if (!bt?.native) {
    // Chrome: the connection belongs to the sensor page, so there is nothing to show here
    set("off", "센서 연결", "연결");
    return;
  }
  if (!sensorBadge.text) set("wait", "확인 중", "확인 중");
  let ids = [];
  try {
    ids = await bt.connectedIds();
  } catch (_e) {}
  // the phone's list holds every Bluetooth device connected right now (a watch, earbuds…):
  // only our sensor counts — the one set up in this app, or one named "AI PT"
  const ours = (d) => d.id === known.id || /AI PT/i.test(d.name || "");
  const dev = ids.length ? (await bt.getDevices()).find((d) => ids.includes(d.id) && ours(d)) : null;
  if (!dev) {
    if (sensorBadge.wasConnected) set("lost", "끊김 · 재연결", "끊김");
    else set("off", "센서 연결", "연결 안 됨");
    return;
  }
  sensorBadge.wasConnected = true;
  let battery = null;
  try {
    const { SVC_UUID, STATUS_UUID, parseStatus } = await import("../imu.js");
    const svc = await dev.gatt.getPrimaryService(SVC_UUID);
    const v = await (await svc.getCharacteristic(STATUS_UUID)).readValue();
    if (v?.byteLength) battery = parseStatus(v).battery;
  } catch (_e) {}
  set("on", `<span class="dot">●</span> 연결됨${battery != null ? ` ${battery}%` : ""}`, battery != null ? `연결됨 ${battery}%` : "연결됨");
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") updateSensorBadge();
});
setInterval(() => {
  if (document.visibilityState === "visible") updateSensorBadge();
}, 20000);

/** The AI-coach Markdown with the chosen period and goal. */
export function coachText() {
  const st = state.data.settings;
  return coachReport({
    data: state.data,
    exercises: exList(),
    weeks: COACH_WEEKS.includes(st.coachWeeks) ? st.coachWeeks : 4,
    goal: COACH_GOALS[st.coachGoal] ? st.coachGoal : "hypertrophy",
  });
}
