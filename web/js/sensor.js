// AI PT 센서 page: connects to the M5StickC Plus2 over Web Bluetooth, counts reps and
// measures lifting speed (js/imu.js), and saves the set to the workout log.

import { CTRL_UUID, DATA_UUID, ImuProcessor, STATUS_UUID, SVC_UUID, parsePacket, parseStatus, samplesCsv } from "./imu.js?v=20261218c";
import { ThighProcessor, depthWord, THIGH_DEFAULTS } from "./thigh.js?v=20261218c";
import { Corrector, FACES, FaceCalibrator, clearCal, loadCal, saveCal } from "./calib.js?v=20261219a";
import { exerciseList, findExercise } from "./log/catalog.js";
import { addCameraSet, load as loadLog, save as saveLog } from "./log/store.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const PULL = /pulldown|pushdown|pull-down|push-down|풀다운|푸시다운/i;

const st = {
  device: null,
  ctrl: null,
  proc: new ImuProcessor(),
  corr: new Corrector(null), // six-face calibration (per sensor) + automatic gyro offset
  cal: null,
  calib: null, // a FaceCalibrator while calibrating
  thigh: new ThighProcessor(),
  mode: (() => {
    try {
      return localStorage.getItem("ai-pose-trainer.sensorMode") === "thigh" ? "thigh" : "wrist";
    } catch (_e) {
      return "wrist";
    }
  })(),
  samples: [], // this set's raw samples (for the CSV)
  trace: [], // [t, v] for the graph
  startedAt: Date.now(),
  lastSeq: null,
  lost: 0,
  battery: null,
  rate: 0,
  rateCount: 0,
  rateT: performance.now(),
  exId: params.get("ex") || null,
};

function toast(msg, ms = 2500) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), ms);
}

// ---- exercise and direction --------------------------------------------------------
function initExercise() {
  const data = loadLog();
  const list = exerciseList(data).filter((e) => !e.hidden && !(e.mine && e.deleted) && e.kind !== "time");
  const sel = $("ex-select");
  sel.innerHTML = list.map((e) => `<option value="${e.id}">${e.name}</option>`).join("");
  if (!st.exId || !list.some((e) => e.id === st.exId)) st.exId = list.find((e) => e.id === "bench")?.id || list[0]?.id;
  sel.value = st.exId;
  setDirection(PULL.test(st.exId) || PULL.test(findExercise(st.exId, list)?.name || "") ? -1 : 1);
  sel.addEventListener("change", () => {
    st.exId = sel.value;
    const e = findExercise(st.exId, list);
    setDirection(PULL.test(st.exId) || PULL.test(e?.name || "") ? -1 : 1);
  });
}

function setDirection(d) {
  st.proc.o.direction = d;
  for (const b of $("dir-seg").children) b.classList.toggle("on", Number(b.dataset.dir) === d);
}
$("dir-seg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-dir]");
  if (b) setDirection(Number(b.dataset.dir));
});

// ---- where the sensor is worn ---------------------------------------------------------
function setMode(m) {
  st.mode = m;
  try {
    localStorage.setItem("ai-pose-trainer.sensorMode", m);
  } catch (_e) {}
  for (const b of $("mode-seg").children) b.classList.toggle("on", b.dataset.mode === m);
  $("dir-seg").hidden = m === "thigh";
  $("mode-note-wrist").hidden = m === "thigh";
  $("mode-note-thigh").hidden = m !== "thigh";
  if (m === "thigh") {
    const sel = $("ex-select");
    if ([...sel.options].some((o) => o.value === "squat")) sel.value = st.exId = "squat";
  }
  renderReps();
  scheduleDraw();
}
$("mode-seg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mode]");
  if (b) setMode(b.dataset.mode);
});

// ---- calibration (web/js/calib.js) ------------------------------------------------------
const calId = () => st.device?.id || st.device?.name || "sensor";
const fmtCal = (c) => `가속도 오차 ${c.offset.map((x) => Math.round(x * 1000)).join(" / ")} mg · 배율 ${c.scale.map((x) => (x * 100).toFixed(1)).join(" / ")}% · 자이로 ${c.gyroBias.map((x) => x.toFixed(1)).join(" / ")} °/s`;
function renderCal() {
  const on = st.device?.gatt?.connected;
  $("cal-card").hidden = !on;
  if (!on) return;
  const running = Boolean(st.calib);
  $("cal-run").hidden = !running;
  $("btn-cal").textContent = running ? "그만하기" : st.cal ? "다시 하기" : "캘리브레이션 시작";
  $("btn-cal-clear").hidden = running || !st.cal;
  $("cal-state").textContent = running ? `${Object.keys(st.calib.faces).length}/6` : st.cal ? "완료" : "안 함";
  $("cal-state").classList.toggle("on", Boolean(st.cal) && !running);
  $("cal-note").innerHTML = st.cal && !running
    ? `${new Date(st.cal.at).toLocaleDateString("ko-KR")}에 한 값을 쓰고 있어요.<br><span class="muted">${fmtCal(st.cal)}</span>`
    : "센서마다 조금씩 다른 오차를 한 번 재서 이 폰에 저장해요 (30초쯤). <b>센서마다 처음 한 번만</b> 하면 돼요.";
  if (running) {
    const c = st.calib;
    $("cal-faces").innerHTML = FACES.map((f) => {
      const ok = c.faces[f.key];
      const now = c.current === f.key && !ok;
      return `<div class="${ok ? "ok" : now ? "now" : ""}">${ok ? "✓" : f.key.toUpperCase()}${now ? `<i style="width:${Math.round(c.progress * 100)}%"></i>` : ""}</div>`;
    }).join("");
    const cur = c.current && c.faces[c.current] ? "이 면은 끝났어요. 다른 면으로 돌려 주세요" : c.current ? "좋아요, 그대로 두세요…" : "센서를 책상에 놓아 주세요";
    $("cal-now").textContent = cur;
  }
}
let calDrawn = 0;
function onCalSample(raw) {
  const e = st.calib.push(raw);
  if (e === "captured") {
    navigator.vibrate?.(40);
    if (st.calib.done) return finishCal();
  }
  const now = performance.now();
  if (e === "captured" || now - calDrawn > 150) {
    calDrawn = now;
    renderCal();
  }
}
function finishCal() {
  try {
    const cal = st.calib.result();
    st.calib = null;
    st.cal = cal;
    saveCal(calId(), cal);
    st.corr = new Corrector(cal);
    newSet(false);
    toast("캘리브레이션을 저장했어요. 이제 이 센서는 이 값으로 재요", 3500);
  } catch (error) {
    st.calib = null;
    toast(error.message, 5000);
  }
  renderCal();
}
$("btn-cal").addEventListener("click", () => {
  st.calib = st.calib ? null : new FaceCalibrator();
  renderCal();
});
$("btn-cal-clear").addEventListener("click", () => {
  clearCal(calId());
  st.cal = null;
  st.corr = new Corrector(null);
  newSet(false);
  renderCal();
  toast("캘리브레이션을 지웠어요");
});

// ---- Bluetooth --------------------------------------------------------------------
async function connect() {
  if (!navigator.bluetooth) return toast("이 브라우저는 블루투스를 못 써요. 안드로이드 크롬에서 열어 주세요", 4000);
  try {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC_UUID] }], optionalServices: [SVC_UUID] });
    st.device = device;
    device.addEventListener("gattserverdisconnected", onDisconnected);
    await openGatt();
  } catch (error) {
    if (error && error.name === "NotFoundError") return; // closed the chooser
    toast(`연결하지 못했어요: ${error.message || error}`, 4000);
    renderConn();
  }
}

async function openGatt() {
  $("dev-line").innerHTML = `<b>${st.device.name || "AI PT Sensor"}</b> <span class="muted">연결 중...</span>`;
  const server = await st.device.gatt.connect();
  const svc = await server.getPrimaryService(SVC_UUID);
  const data = await svc.getCharacteristic(DATA_UUID);
  const status = await svc.getCharacteristic(STATUS_UUID);
  st.ctrl = await svc.getCharacteristic(CTRL_UUID);
  status.addEventListener("characteristicvaluechanged", (e) => onStatus(e.target.value));
  await status.startNotifications().catch(() => {});
  onStatus(await status.readValue().catch(() => null));
  data.addEventListener("characteristicvaluechanged", (e) => onData(e.target.value));
  await data.startNotifications();
  st.lastSeq = null;
  st.cal = loadCal(calId());
  st.corr = new Corrector(st.cal);
  newSet(false);
  renderConn();
  renderCal();
  toast("센서가 연결됐어요. 자세를 잡으면 저절로 준비돼요");
}

function onDisconnected() {
  renderConn();
  if (st.wantDisconnect) {
    st.wantDisconnect = false;
    return;
  }
  toast("센서 연결이 끊겼어요. 다시 연결하는 중...", 3000);
  // try to come back a few times (out of range for a moment, etc.)
  let tries = 0;
  const again = async () => {
    if (!st.device || st.device.gatt.connected || tries++ > 4) return;
    try {
      await openGatt();
    } catch (_error) {
      setTimeout(again, 1500);
    }
  };
  setTimeout(again, 800);
}

function onStatus(view) {
  if (!view || view.byteLength < 1) return;
  const s = parseStatus(view);
  st.battery = s;
  renderConn();
}

async function sendCtrl(ch) {
  if (!st.ctrl) return;
  try {
    await st.ctrl.writeValueWithoutResponse(new TextEncoder().encode(ch));
  } catch (_error) {
    await st.ctrl.writeValue(new TextEncoder().encode(ch)).catch(() => {});
  }
}

function renderConn() {
  const on = Boolean(st.device && st.device.gatt && st.device.gatt.connected);
  if (!on) st.calib = null;
  renderCal();
  $("conn-pill").textContent = on ? "연결됨" : "연결 안 됨";
  $("conn-pill").classList.toggle("on", on);
  $("btn-connect").hidden = on;
  $("dev-actions").hidden = !on;
  const b = st.battery;
  $("dev-line").innerHTML = on
    ? `<b>${st.device.name || "AI PT Sensor"}</b> <span class="muted">· 배터리 ${b ? b.battery + "%" + (b.charging ? " (충전 중)" : "") : "-"} · ${st.rate ? st.rate + "Hz" : "받는 중"}</span>`
    : `<b>M5StickC Plus2</b> <span class="muted">연결 안 됨</span>`;
}

// ---- data → reps ------------------------------------------------------------------
function onData(view) {
  const p = parsePacket(view);
  if (!p) return;
  if (st.lastSeq !== null) {
    const gap = (p.seq - st.lastSeq - 1 + 65536) % 65536;
    if (gap && gap < 1000) st.lost += gap;
  }
  st.lastSeq = p.seq;
  let changed = false;
  for (const raw of p.samples) {
    st.samples.push(raw); // the CSV keeps what the sensor sent
    if (st.calib) onCalSample(raw);
    const s = st.corr.apply(raw);
    // both run all the time, so switching the mode mid-set loses nothing
    const ev = st.proc.push(s);
    const evT = st.thigh.push(s);
    const e = st.mode === "thigh" ? evT : ev;
    if (ev || evT) changed = true;
    if (e === "rep") navigator.vibrate?.(30);
    st.trace.push([s.t, st.proc.v, st.thigh.angle]);
  }
  const cutoff = p.samples[p.samples.length - 1].t - 8;
  while (st.trace.length && st.trace[0][0] < cutoff) st.trace.shift();
  st.rateCount += p.samples.length;
  const now = performance.now();
  if (now - st.rateT > 2000) {
    st.rate = Math.round((st.rateCount * 1000) / (now - st.rateT));
    st.rateCount = 0;
    st.rateT = now;
    renderConn();
  }
  if (changed) renderReps();
  scheduleDraw();
}

function renderReps() {
  const f = (x, d = 2) => (x == null || !Number.isFinite(x) ? "-" : x.toFixed(d));
  $("btn-csv").disabled = !st.samples.length;
  if (st.mode === "thigh") {
    const reps = st.thigh.reps;
    const s = st.thigh.summary();
    $("v-reps").textContent = reps.length;
    $("v-last-label").textContent = "마지막 깊이";
    $("v-loss-label").textContent = "일어서기 속도 저하";
    $("v-last").innerHTML = s.reps ? `${Math.round(reps[reps.length - 1].depth)}<small>°</small>` : "-<small>°</small>";
    $("v-loss").innerHTML = s.reps > 1 ? `${s.speedLoss}<small>%</small>` : "-<small>%</small>";
    $("result").hidden = !reps.length && !s.halfReps;
    $("rep-head").innerHTML = "<th>#</th><th>깊이°</th><th>판정</th><th>내림 s</th><th>바닥 s</th><th>올림 s</th><th>올림 °/s</th>";
    $("rep-rows").innerHTML = st.thigh.attempts
      .map((r) => `<tr${r.full ? "" : ' class="muted"'}><td>${r.full ? r.n : "-"}</td><td><b>${Math.round(r.depth)}</b></td><td>${r.full ? depthWord(r.depth) : "얕음 (안 셈)"}</td><td>${f(r.eccentric, 1)}</td><td>${f(r.pause, 1)}</td><td>${f(r.concentric, 1)}</td><td>${f(r.upSpeed, 0)}</td></tr>`)
      .join("");
    $("result-note").textContent = `깊이는 서 있을 때 대비 허벅지가 돌아간 각도예요 (약 ${THIGH_DEFAULTS.parallel}° = 평행). 서 있을 때 허벅지가 살짝 기운 만큼 ±5° 정도 오차가 있어요. 올림 °/s가 세트 끝으로 갈수록 떨어지면 지친 거예요.`;
    return;
  }
  const reps = st.proc.reps;
  const s = st.proc.summary();
  $("v-reps").textContent = reps.length;
  $("v-last-label").textContent = "마지막 속도";
  $("v-loss-label").textContent = "속도 저하";
  $("v-last").innerHTML = s.reps ? `${s.lastVelocity.toFixed(2)}<small>m/s</small>` : "-<small>m/s</small>";
  $("v-loss").innerHTML = s.reps > 1 ? `${s.velocityLoss}<small>%</small>` : "-<small>%</small>";
  $("result").hidden = !reps.length;
  $("rep-head").innerHTML = "<th>#</th><th>평균 m/s</th><th>최고 m/s</th><th>이동 cm</th><th>올림 s</th><th>내림 s</th>";
  $("rep-rows").innerHTML = reps
    .map((r) => `<tr><td>${r.n}</td><td><b>${f(r.meanVelocity)}</b></td><td>${f(r.peakVelocity)}</td><td>${f(r.travelCm, 0)}</td><td>${f(r.concentric, 1)}</td><td>${f(r.eccentric, 1)}</td></tr>`)
    .join("");
  $("result-note").textContent = "속도는 센서 값을 적분해서 구한 추정치예요. 잠깐이라도 멈춘 순간(맨 위, 세트 끝)에 숫자가 바로잡혀요. 시작 전에 '준비됨'이 안 떴다면 처음 몇 회 속도가 낮게 나올 수 있어요.";
}

function newSet(ask = true) {
  if (ask && st.proc.reps.length && !confirm("지금 세트 기록을 지우고 새로 시작할까요? (저장 안 한 반복은 사라져요)")) return;
  st.proc.startSet();
  st.thigh.startSet();
  st.samples = [];
  st.trace = [];
  st.startedAt = Date.now();
  renderReps();
  scheduleDraw();
}

// ---- graph --------------------------------------------------------------------------
let drawPending = false;
function scheduleDraw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(draw);
}

function draw() {
  drawPending = false;
  const c = $("graph");
  const ctx = c.getContext("2d");
  const W = c.width, H = c.height;
  ctx.clearRect(0, 0, W, H);
  const thigh = st.mode === "thigh";
  // wrist: speed -1.2..1.2 m/s around the middle; thigh: angle 0 (top) .. 120° (bottom)
  const y = thigh ? (deg) => 12 + (Math.min(deg, 120) / 120) * (H - 24) : (v) => H / 2 - (v / 1.2) * (H / 2 - 12);
  const lines = thigh ? [0, 45, THIGH_DEFAULTS.parallel, 120] : [-1, -0.5, 0, 0.5, 1];
  ctx.lineWidth = 2;
  for (const v of lines) {
    ctx.strokeStyle = thigh && v === THIGH_DEFAULTS.parallel ? "rgba(52,211,153,.45)" : "rgba(255,255,255,.08)";
    ctx.beginPath();
    ctx.moveTo(0, y(v));
    ctx.lineTo(W, y(v));
    ctx.stroke();
  }
  ctx.fillStyle = "#8b95a5";
  ctx.font = "22px system-ui";
  if (thigh) {
    ctx.fillText("서 있음 0°", 8, y(0) + 22);
    ctx.fillText(`평행 ${THIGH_DEFAULTS.parallel}°`, 8, y(THIGH_DEFAULTS.parallel) - 6);
  } else {
    ctx.fillText("+1 m/s", 8, y(1) - 6);
    ctx.fillText("0", 8, y(0) - 6);
  }
  const tr = st.trace;
  if (tr.length > 1) {
    const t1 = tr[tr.length - 1][0];
    const x = (t) => W - ((t1 - t) / 8) * W;
    ctx.strokeStyle = "#ff7b63";
    ctx.lineWidth = 4;
    ctx.beginPath();
    tr.forEach((p, i) => {
      const v = thigh ? p[2] : p[1];
      return i ? ctx.lineTo(x(p[0]), y(v)) : ctx.moveTo(x(p[0]), y(v));
    });
    ctx.stroke();
    // finished reps as green marks
    ctx.fillStyle = "#34d399";
    for (const r of thigh ? st.thigh.reps : st.proc.reps) if (r.at > t1 - 8) ctx.fillRect(x(r.at) - 3, 6, 6, H - 12);
  }
  const on = st.device?.gatt?.connected;
  const lost = st.lost ? ` · 끊긴 데이터 ${st.lost}` : "";
  if (!on) $("live-line").textContent = thigh ? "센서를 연결하면 허벅지 각도가 그려져요" : "센서를 연결하면 실시간 속도가 그려져요";
  else if (thigh) {
    const t = st.thigh;
    $("live-line").textContent = t.ready ? `준비됨 ✓ · 허벅지 ${Math.round(t.angle)}°${lost}` : `기준 잡는 중 — 서서 자세를 잡아 주세요${lost}`;
  } else {
    const p = st.proc;
    $("live-line").textContent = `${p.ready ? "준비됨 ✓" : "자세 잡고 잠깐(2초쯤) 멈추면 준비돼요"} · 지금 속도 ${p.v.toFixed(2)} m/s · ${p.still ? "멈춤" : "움직이는 중"}${lost}`;
  }
}

// ---- save --------------------------------------------------------------------------
function saveSet() {
  if (st.mode === "thigh") return saveThighSet();
  const s = st.proc.summary();
  if (!s.reps) return toast("센 반복이 없어요");
  const kgText = $("kg").value.trim();
  const kg = kgText === "" ? null : Number(kgText);
  const data = loadLog();
  addCameraSet(data, {
    exId: st.exId,
    kg: Number.isFinite(kg) ? kg : null,
    reps: s.reps,
    startedAt: st.startedAt,
    cam: { meanVelocity: Math.round(s.meanVelocity * 100) / 100, velocityLoss: s.velocityLoss, reps: s.reps },
  });
  if (saveLog(data)) {
    toast(`운동 기록에 ${s.reps}회를 저장했어요`);
    newSet(false);
  } else toast("저장하지 못했어요 (저장 공간 확인)", 4000);
}

function saveThighSet() {
  st.thigh.finish(); // the last rep's standing-up time
  const s = st.thigh.summary();
  if (!s.reps) return toast("센 반복이 없어요");
  const kgText = $("kg").value.trim();
  const kg = kgText === "" ? null : Number(kgText);
  const data = loadLog();
  addCameraSet(data, {
    exId: st.exId,
    kg: Number.isFinite(kg) ? kg : null,
    reps: s.reps,
    startedAt: st.startedAt,
    cam: { reps: s.reps, velocityLoss: s.speedLoss },
  });
  if (saveLog(data)) {
    toast(`운동 기록에 ${s.reps}회를 저장했어요 (평균 깊이 ${Math.round(s.avgDepth)}°)`);
    newSet(false);
  } else toast("저장하지 못했어요 (저장 공간 확인)", 4000);
}

function downloadCsv() {
  if (!st.samples.length) return;
  const name = `센서-${st.mode === "thigh" ? "허벅지" : "손목"}-${st.exId}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`;
  const blob = new Blob([samplesCsv(st.samples)], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast("CSV를 다운로드 폴더에 저장했어요");
}

// ---- wire up ------------------------------------------------------------------------
$("no-bt").hidden = Boolean(navigator.bluetooth);
$("btn-connect").addEventListener("click", connect);
$("btn-disconnect").addEventListener("click", () => {
  st.wantDisconnect = true;
  st.device?.gatt?.disconnect();
});
$("btn-beep").addEventListener("click", () => sendCtrl("Z"));
$("btn-off").addEventListener("click", async () => {
  if (!confirm("센서 전원을 끌까요?")) return;
  st.wantDisconnect = true;
  await sendCtrl("O");
});
$("btn-reset").addEventListener("click", () => newSet(true));
$("btn-csv").addEventListener("click", downloadCsv);
$("btn-save").addEventListener("click", saveSet);
initExercise();
setMode(st.mode);
renderConn();
draw();
