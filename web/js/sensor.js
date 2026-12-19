// AI PT 센서 page: connects to the M5StickC Plus2 over Web Bluetooth, counts reps and
// measures lifting speed (js/imu.js), and saves the set to the workout log.

import { CTRL_UUID, DATA_UUID, ImuProcessor, STATUS_UUID, SVC_UUID, parsePacket, parseStatus, samplesCsv } from "./imu.js?v=20261219z";
import { ThighProcessor, depthWord, THIGH_DEFAULTS } from "./thigh.js?v=20261219b";
import { Corrector, loadCal } from "./calib.js?v=20261219o";
import { SensorLink, autoConnect, autoSupport, rememberDevice } from "./sensor-link.js?v=20261219d";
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
  thigh: new ThighProcessor(),
  mode: (() => {
    try {
      return localStorage.getItem("ai-pose-trainer.sensorMode") === "thigh" ? "thigh" : "wrist";
    } catch (_e) {
      return "wrist";
    }
  })(),
  samples: [], // this set's raw samples
  diag: [], // every raw sample since connecting (last 10 min) — the CSV, so a set can be replayed
  setT: { start: null, end: null }, // the set's start/end on the sensor's clock (s)
  trace: [], // [t, v] for the graph
  startedAt: Date.now(),
  lastSeq: null,
  lost: 0,
  battery: null,
  rate: 0,
  rateCount: 0,
  rateT: performance.now(),
  exId: params.get("ex") || null,
  // the set is started by hand (2026-12-19: strapping on and gripping the bar counted 2):
  // idle → prep (countdown) → count → done. Reps only count in "count".
  phase: "idle",
  prepEnd: 0,
  frozen: null, // the finished set's reps and numbers, kept on screen until saved or a new set
};
const PREP_KEY = "ai-pose-trainer.sensorPrep";
const prepSeconds = () => {
  const v = Number(localStorage.getItem(PREP_KEY) ?? 5);
  return [0, 3, 5, 10].includes(v) ? v : 5;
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

/** "벤치프레스 · 손목(속도) · 위로 들기" — the setup in one line above the graph (tap to change). */
function renderSetupBar() {
  const sel = $("ex-select");
  const ex = sel?.selectedOptions?.[0]?.textContent || "";
  const parts = [ex, st.mode === "thigh" ? "허벅지(깊이)" : "손목(속도)"];
  if (st.mode !== "thigh") parts.push(st.proc.o.direction === -1 ? "아래로 당기기" : "위로 들기");
  $("setup-summary").textContent = parts.filter(Boolean).join(" · ");
}

function setDirection(d) {
  st.proc.o.direction = d;
  for (const b of $("dir-seg").children) b.classList.toggle("on", Number(b.dataset.dir) === d);
  renderSetupBar();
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
  renderSetupBar();
}
$("mode-seg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mode]");
  if (b) setMode(b.dataset.mode);
});

// ---- calibration: done on the sensor settings page (sensor-setup.html), used here ----------
const calId = () => st.device?.id || st.device?.name || "sensor";
function renderCal() {
  $("cal-hint").hidden = !(st.device?.gatt?.connected && !st.cal);
}

// ---- Bluetooth --------------------------------------------------------------------
async function connect() {
  if (!navigator.bluetooth) return toast("이 브라우저는 블루투스를 못 써요. 안드로이드 크롬에서 열어 주세요", 4000);
  try {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC_UUID] }], optionalServices: [SVC_UUID] });
    st.device = device;
    rememberDevice(device);
    device.addEventListener("gattserverdisconnected", onDisconnected);
    await openGatt();
  } catch (error) {
    if (error && error.name === "NotFoundError") return; // closed the chooser
    toast(`연결하지 못했어요: ${error.message || error}`, 4000);
    renderConn();
  }
}

const onStatusEvent = (e) => onStatus(e.target.value);
const onDataEvent = (e) => onData(e.target.value);
async function openGatt() {
  $("dev-line").innerHTML = `<b>${st.device.name || "AI PT Sensor"}</b> <span class="muted">연결 중...</span>`;
  const server = await st.device.gatt.connect();
  const svc = await server.getPrimaryService(SVC_UUID);
  const data = await svc.getCharacteristic(DATA_UUID);
  const status = await svc.getCharacteristic(STATUS_UUID);
  st.ctrl = await svc.getCharacteristic(CTRL_UUID);
  status.addEventListener("characteristicvaluechanged", onStatusEvent); // the same function every time: a reconnect must not add a second listener
  await status.startNotifications().catch(() => {});
  onStatus(await status.readValue().catch(() => null));
  data.addEventListener("characteristicvaluechanged", onDataEvent);
  await data.startNotifications();
  st.lastSeq = null;
  st.diag = [];
  st.cal = loadCal(calId());
  st.corr = new Corrector(st.cal);
  // (re)connected: a set that was being counted ends here (its numbers stay); a countdown stops
  if (st.phase === "count") {
    endSet();
    toast("연결이 다시 됐어요. 끊기기 전까지 센 걸로 세트를 끝냈어요", 4000);
  } else if (st.phase === "prep") cancelPrep();
  link.connected(st.device, st.battery);
  link.keepScreenOn(true); // while measuring, a hidden page would lose the sensor
  renderConn();
  renderCal();
  if (st.phase !== "done") toast("센서가 연결됐어요. 세트 시작을 누르면 준비 시간 뒤부터 세요");
}

// why it dropped + connect back when the page is shown again (web/js/sensor-link.js); the
// record is shown on the sensor settings page
const link = new SensorLink({ page: "측정", reconnect: () => openGatt() });

function onDisconnected() {
  renderConn();
  link.keepScreenOn(false);
  const why = link.disconnected();
  st.wantDisconnect = false;
  if (why.kind === "user") return;
  toast(why.kind === "hidden" ? "앱을 벗어나서 연결이 끊겼어요. 돌아오면 다시 연결해요" : "센서 연결이 끊겼어요. 다시 연결하는 중...", 3500);
}

function onStatus(view) {
  if (!view || view.byteLength < 1) return;
  const s = parseStatus(view);
  st.battery = s;
  link.status(s);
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
  renderCal();
  if ($("btn-set")) renderSet();
  $("conn-pill").textContent = on ? "연결됨" : "연결 안 됨";
  $("conn-pill").classList.toggle("on", on);
  $("btn-connect").hidden = on;
  $("dev-actions").hidden = !on;
  document.body.classList.toggle("connected", on);
  const b = st.battery;
  $("conn-batt").textContent = on && b ? `${b.battery}%${b.charging ? "⚡" : ""}` : "";
  $("dev-line").innerHTML = on
    ? `<b>${st.device.name || "AI PT Sensor"}</b> <span class="muted">· 배터리 ${b ? b.battery + "%" + (b.charging ? " (충전 중)" : "") : "-"} · ${st.rate ? st.rate + "Hz" : "받는 중"}</span>`
    : `<b>AI PT Sensor</b> <span class="muted">연결 안 됨</span>`;
}

// ---- data → reps ------------------------------------------------------------------
function onData(view) {
  const p = parsePacket(view);
  if (!p) return;
  if (p.seq === st.lastSeq) return; // the same packet twice (a doubled listener): never count it twice
  if (st.lastSeq !== null) {
    const gap = (p.seq - st.lastSeq - 1 + 65536) % 65536;
    if (gap && gap < 1000) st.lost += gap;
  }
  st.lastSeq = p.seq;
  let changed = false;
  for (const raw of p.samples) {
    st.samples.push(raw);
    st.diag.push(raw); // the CSV keeps what the sensor sent
    if (st.diag.length > 60000) st.diag.splice(0, 6000);
    const s = st.corr.apply(raw);
    // both run all the time, so switching the mode mid-set loses nothing
    const ev = st.proc.push(s);
    const evT = st.thigh.push(s);
    const e = st.mode === "thigh" ? evT : ev;
    if (ev || evT) changed = true;
    if (e === "rep" && st.phase === "count") navigator.vibrate?.(30);
    st.trace.push([s.t, st.proc.vShown, st.thigh.angle]);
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

/** What the numbers show: the set being counted, the finished one, or nothing yet. */
function view() {
  if (st.phase === "count") return { proc: st.proc, thigh: st.thigh };
  if (st.frozen) return st.frozen;
  const none = { reps: [], attempts: [], summary: () => ({ reps: 0, halfReps: 0 }) };
  return { proc: none, thigh: none };
}

function freeze() {
  st.proc.finish();
  st.thigh.finish();
  const p = { reps: st.proc.reps, s: st.proc.summary() };
  const t = { reps: [...st.thigh.reps], attempts: [...st.thigh.attempts], s: st.thigh.summary() }; // copies: the processors keep running
  st.frozen = {
    proc: { reps: p.reps, summary: () => summarize(st.frozen.proc.reps, p.s) },
    thigh: { reps: t.reps, attempts: t.attempts, summary: () => summarizeThigh(st.frozen.thigh, t.s) },
    removed: [], // reps taken off the end ("마지막 반복 빼기"), newest last, for 되돌리기
  };
}

// numbers again after reps were taken off the end (same formulas as ImuProcessor / ThighProcessor)
function summarize(reps, base) {
  if (!reps.length) return { reps: 0 };
  if (reps.length === base.reps) return base;
  const v = reps.map((x) => x.meanVelocity);
  const best = Math.max(...v);
  return {
    reps: reps.length,
    meanVelocity: v.reduce((a, b) => a + b, 0) / v.length,
    bestVelocity: best,
    lastVelocity: v[v.length - 1],
    velocityLoss: best > 0 ? Math.round(((best - v[v.length - 1]) / best) * 100) : 0,
    avgTravelCm: reps.reduce((a, x) => a + x.travelCm, 0) / reps.length,
  };
}
function summarizeThigh(th, base) {
  if (th.reps.length === base.reps) return base;
  const reps = th.reps;
  if (!reps.length) return { reps: 0, halfReps: base.halfReps };
  const up = reps.map((r) => r.upSpeed).filter(Number.isFinite);
  const best = up.length ? Math.max(...up) : 0;
  const depths = reps.map((r) => r.depth);
  return { ...base, reps: reps.length, avgDepth: depths.reduce((a, b) => a + b, 0) / depths.length, minDepth: Math.min(...depths), lastUpSpeed: up.at(-1), bestUpSpeed: best, speedLoss: best > 0 ? Math.round(((best - up[up.length - 1]) / best) * 100) : 0 };
}

/** The rack, a re-grip…: take the last rep off the finished set (and put it back). */
function dropLast(undo = false) {
  const f = st.frozen;
  if (!f) return;
  const key = st.mode === "thigh" ? "thigh" : "proc";
  if (undo) {
    const r = f.removed.pop();
    if (r) {
      f[key].reps = [...f[key].reps, r];
      if (key === "thigh") f.thigh.attempts = [...f.thigh.attempts, r];
    }
  } else if (f[key].reps.length) {
    f.removed.push(f[key].reps.at(-1));
    f[key].reps = f[key].reps.slice(0, -1);
    if (key === "thigh") f.thigh.attempts = f.thigh.attempts.filter((a) => a.at !== f.removed.at(-1).at);
  }
  renderReps();
}

function renderReps() {
  const f = (x, d = 2) => (x == null || !Number.isFinite(x) ? "-" : x.toFixed(d));
  const { proc, thigh } = view();
  $("btn-csv").disabled = !st.diag.length;
  const fz = st.phase === "done" && st.frozen;
  $("btn-drop").hidden = !fz || !(st.mode === "thigh" ? st.frozen.thigh.reps.length : st.frozen.proc.reps.length);
  $("btn-undrop").hidden = !fz || !st.frozen.removed.length;
  if (st.phase === "prep") return; // the count spot shows the countdown
  if (st.mode === "thigh") {
    const reps = thigh.reps;
    const s = thigh.summary();
    $("v-reps").textContent = reps.length;
    $("v-last-label").textContent = "마지막 깊이";
    $("v-loss-label").textContent = "일어서기 속도 저하";
    $("v-last").innerHTML = s.reps ? `${Math.round(reps[reps.length - 1].depth)}<small>°</small>` : "-<small>°</small>";
    $("v-loss").innerHTML = s.reps > 1 ? `${s.speedLoss}<small>%</small>` : "-<small>%</small>";
    $("result").hidden = !reps.length && !s.halfReps;
    $("rep-head").innerHTML = "<th>#</th><th>깊이°</th><th>판정</th><th>내림 s</th><th>바닥 s</th><th>올림 s</th><th>올림 °/s</th>";
    $("rep-rows").innerHTML = thigh.attempts
      .map((r) => `<tr${r.full ? "" : ' class="muted"'}><td>${r.full ? r.n : "-"}</td><td><b>${Math.round(r.depth)}</b></td><td>${r.full ? depthWord(r.depth) : "얕음 (안 셈)"}</td><td>${f(r.eccentric, 1)}</td><td>${f(r.pause, 1)}</td><td>${f(r.concentric, 1)}</td><td>${f(r.upSpeed, 0)}</td></tr>`)
      .join("");
    $("result-note").textContent = `깊이는 서 있을 때 대비 허벅지가 돌아간 각도예요 (약 ${THIGH_DEFAULTS.parallel}° = 평행). 서 있을 때 허벅지가 살짝 기운 만큼 ±5° 정도 오차가 있어요. 올림 °/s가 세트 끝으로 갈수록 떨어지면 지친 거예요.`;
    return;
  }
  const reps = proc.reps;
  const s = proc.summary();
  // shallow = kept by the end-of-movement correction as a short lift, or clearly shorter than the set's usual travel
  const travels = reps.filter((r) => !r.shallow).map((r) => r.travelCm).sort((a, b) => a - b);
  const median = travels.length ? travels[Math.floor(travels.length / 2)] : 0;
  const isShallow = (r) => r.shallow || (st.phase === "done" && travels.length >= 4 && r.travelCm < median * 0.6);
  $("v-reps").textContent = reps.length;
  $("v-last-label").textContent = "마지막 속도";
  $("v-loss-label").textContent = "속도 저하";
  $("v-last").innerHTML = s.reps ? `${s.lastVelocity.toFixed(2)}<small>m/s</small>` : "-<small>m/s</small>";
  $("v-loss").innerHTML = s.reps > 1 ? `${s.velocityLoss}<small>%</small>` : "-<small>%</small>";
  $("result").hidden = !reps.length;
  $("rep-head").innerHTML = "<th>#</th><th>평균 m/s</th><th>최고 m/s</th><th>이동 cm</th><th>올림 s</th><th>내림 s</th>";
  $("rep-rows").innerHTML = reps
    .map((r) => `<tr${isShallow(r) ? ' class="shallow"' : ""}><td>${r.n}</td><td><b>${f(r.meanVelocity)}</b></td><td>${f(r.peakVelocity)}</td><td>${f(r.travelCm, 0)}${isShallow(r) ? ' <span class="tag-shallow">얕음</span>' : ""}</td><td>${f(r.concentric, 1)}</td><td>${f(r.eccentric, 1)}</td></tr>`)
    .join("");
  const nShallow = reps.filter(isShallow).length;
  $("shallow-note").hidden = !nShallow;
  $("shallow-note").textContent = nShallow ? `얕게 올린 반복 ${nShallow}개도 횟수에 들어 있어요 (표에 '얕음'). 다른 반복보다 이동 거리가 많이 짧은 거예요.` : "";
  $("result-note").textContent = "속도는 센서 값을 적분해서 구한 추정치예요. 잠깐이라도 멈춘 순간(맨 위, 세트 끝)에 숫자가 바로잡혀요. 시작 전에 '준비됨'이 안 떴다면 처음 몇 회 속도가 낮게 나올 수 있어요.";
}

function unsaved() {
  return st.frozen && (st.mode === "thigh" ? st.frozen.thigh.reps.length : st.frozen.proc.reps.length);
}

/** 세트 시작 → 준비 시간 → 세기 → 세트 끝. */
function onSetButton() {
  if (st.phase === "count") return endSet();
  if (st.phase === "prep") return cancelPrep();
  if (unsaved() && !confirm("지난 세트를 저장하지 않았어요. 지우고 새 세트를 시작할까요?")) return;
  st.frozen = null;
  const n = prepSeconds();
  st.phase = "prep";
  st.prepEnd = performance.now() + n * 1000;
  st.lastBeep = null;
  renderSet();
  tickPrep();
}

function tickPrep() {
  if (st.phase !== "prep") return;
  const left = Math.ceil((st.prepEnd - performance.now()) / 1000);
  if (left <= 0) return beginCounting();
  if (left !== st.lastBeep) {
    st.lastBeep = left;
    tone(660, 0.08);
    navigator.vibrate?.(40);
  }
  $("v-reps").textContent = left;
  $("btn-set").textContent = `취소 (${left})`;
  setTimeout(tickPrep, 100);
}

function beginCounting() {
  st.proc.startSet();
  st.thigh.startSet();
  st.samples = [];
  st.trace = [];
  st.startedAt = Date.now();
  st.setT = { start: st.diag.at(-1)?.t ?? null, end: null };
  st.phase = "count";
  tone(990, 0.25);
  navigator.vibrate?.([80, 60, 80]);
  sendCtrl("Z"); // the sensor beeps too: you may not be looking at the phone
  renderSet();
  renderReps();
  scheduleDraw();
}

function cancelPrep() {
  st.phase = "idle";
  renderSet();
}

function endSet() {
  st.setT.end = st.diag.at(-1)?.t ?? null;
  freeze();
  st.phase = "done";
  tone(520, 0.15);
  renderSet();
  renderReps();
  scheduleDraw();
}

function renderSet() {
  const b = $("btn-set");
  b.disabled = !st.device?.gatt?.connected && st.phase !== "count";
  b.classList.toggle("stop", st.phase === "count");
  b.textContent = { idle: "세트 시작", done: "새 세트 시작", count: "세트 끝", prep: b.textContent }[st.phase];
  $("v-reps-label").textContent = st.phase === "prep" ? "준비" : "반복";
  $("v-reps").parentElement.classList.toggle("prep-now", st.phase === "prep");
  $("btn-set").parentElement.classList.toggle("counting", st.phase === "count");
  $("btn-set").parentElement.classList.toggle("prepping", st.phase === "prep");
  $("prep-select").disabled = st.phase === "prep" || st.phase === "count";
  $("set-note").textContent = {
    idle: "세트 시작을 누르고 준비 시간이 끝나면(삐 소리) 그때부터 세요. 센서를 차고 바를 잡는 동안은 세지 않아요.",
    prep: "자리 잡는 중 — 바를 잡고 자세를 잡아요. 끝나면 삐 소리와 함께 세기 시작해요.",
    count: "세는 중 — 세트가 끝나면 세트 끝을 눌러 주세요. 마지막 횟수를 확인해 주세요.",
    done: "세트가 끝났어요. 횟수를 확인하고(마지막에 랙 동작이 세졌으면 빼기) 무게를 넣어 저장해요.",
  }[st.phase];
}

let audio = null;
function tone(freq, dur) {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.25, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + dur);
  } catch (_e) {}
}

function newSet() {
  // after saving: back to waiting for 세트 시작
  st.frozen = null;
  st.phase = "idle";
  renderSet();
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
    ctx.strokeStyle = thigh && v === THIGH_DEFAULTS.parallel ? "rgba(16,185,129,.4)" : v === 0 && !thigh ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.04)";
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
    // soft area under the curve (to the 0 line / to the top for the thigh angle), then the line
    const base = thigh ? y(0) : y(0);
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "rgba(255,90,54,.28)");
    grad.addColorStop(0.5, "rgba(255,90,54,.08)");
    grad.addColorStop(1, "rgba(255,90,54,.28)");
    ctx.beginPath();
    tr.forEach((p, i) => {
      const v = thigh ? p[2] : p[1];
      return i ? ctx.lineTo(x(p[0]), y(v)) : ctx.moveTo(x(p[0]), y(v));
    });
    ctx.lineTo(x(tr[tr.length - 1][0]), base);
    ctx.lineTo(x(tr[0][0]), base);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "#ff5a36";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    tr.forEach((p, i) => {
      const v = thigh ? p[2] : p[1];
      return i ? ctx.lineTo(x(p[0]), y(v)) : ctx.moveTo(x(p[0]), y(v));
    });
    ctx.stroke();
    // finished reps as green marks
    ctx.fillStyle = "rgba(16,185,129,.85)";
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
    const head = st.phase === "count" ? "세는 중" : st.phase === "done" ? "세트 끝" : p.ready ? "준비됨 ✓" : "잠깐(2초쯤) 가만히 두면 준비돼요";
    // a long set's raw speed drifts (the count uses a corrected one): don't show a wrong number
    const speed = !p.still && Math.abs(p.vShown) > 1.2 ? "속도 보정 중" : `지금 속도 ${p.vShown.toFixed(2)} m/s`;
    $("live-line").textContent = `${head} · ${speed} · ${p.still ? "멈춤" : "움직이는 중"}${lost}`;
  }
}

// ---- save --------------------------------------------------------------------------
function saveSet() {
  if (st.mode === "thigh") return saveThighSet();
  if (st.phase === "count") endSet();
  const s = view().proc.summary();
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
  if (st.phase === "count") endSet();
  const s = view().thigh.summary();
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
  if (!st.diag.length) return;
  const name = `센서-${st.mode === "thigh" ? "허벅지" : "손목"}-${st.exId}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`;
  const meta = {
    format: "ai-pt-sensor-csv 2",
    saved: new Date().toISOString(),
    firmware: st.battery?.fw ?? "",
    mode: st.mode,
    direction: st.proc.o.direction,
    exercise: st.exId,
    prep_s: prepSeconds(),
    phase: st.phase,
    set_start_t: st.setT.start ?? "",
    set_end_t: st.setT.end ?? "",
    reps_shown: st.frozen ? (st.mode === "thigh" ? st.frozen.thigh.reps.length : st.frozen.proc.reps.length) : st.phase === "count" ? (st.mode === "thigh" ? st.thigh.reps.length : st.proc.reps.length) : "",
    removed_last: st.frozen?.removed.length ?? 0,
    calibration: st.cal ?? "none",
    gyro_bias_now: st.corr.gyroBias.map((x) => Math.round(x * 100) / 100),
    lost_packets: st.lost,
  };
  const blob = new Blob([samplesCsv(st.diag, meta)], { type: "text/csv" });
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
  link.want();
  st.device?.gatt?.disconnect();
});
$("btn-beep").addEventListener("click", () => sendCtrl("Z"));
$("btn-off").addEventListener("click", async () => {
  if (!confirm("센서 전원을 끌까요?")) return;
  st.wantDisconnect = true;
  link.want();
  await sendCtrl("O");
});
$("btn-set").addEventListener("click", onSetButton);
// sheets: the sensor menu (status chip) and the setup (one-line bar)
$("conn-chip").addEventListener("click", () => $("dev-menu").showModal());
$("dev-close").addEventListener("click", () => $("dev-menu").close());
$("setup-bar").addEventListener("click", () => {
  if (st.phase === "count" || st.phase === "prep") return toast("세트 중에는 바꿀 수 없어요");
  $("setup-sheet").showModal();
});
for (const id of ["setup-close", "setup-done"]) $(id).addEventListener("click", () => $("setup-sheet").close());
for (const d of [$("dev-menu"), $("setup-sheet")]) d.addEventListener("click", (e) => e.target === d && d.close());
for (const id of ["btn-disconnect", "btn-off"]) $(id).addEventListener("click", () => $("dev-menu").close());
$("btn-drop").addEventListener("click", () => dropLast(false));
$("btn-undrop").addEventListener("click", () => dropLast(true));
$("prep-select").value = String(prepSeconds());
$("prep-select").addEventListener("change", () => localStorage.setItem(PREP_KEY, $("prep-select").value));
$("btn-csv").addEventListener("click", downloadCsv);
$("btn-save").addEventListener("click", saveSet);
initExercise();
setMode(st.mode);
renderSetupBar();
renderConn();
renderSet();
// on opening the page: connect to the sensor allowed before, no chooser (sensor-link.js)
(async () => {
  if (autoSupport() !== "on") return;
  const r = await autoConnect();
  if (!r.device || st.device?.gatt?.connected) return;
  st.device = r.device;
  st.device.addEventListener("gattserverdisconnected", onDisconnected);
  try {
    await openGatt();
  } catch (_e) {
    renderConn();
  }
})();
draw();
