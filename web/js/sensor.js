// AI PT 센서 page: connects to the M5StickC Plus2 over Web Bluetooth, counts reps and
// measures lifting speed (js/imu.js), and saves the set to the workout log.

import { CTRL_UUID, DATA_UUID, ImuProcessor, STATUS_UUID, SVC_UUID, parsePacket, parseStatus, samplesCsv } from "./imu.js?v=20261218b";
import { exerciseList, findExercise } from "./log/catalog.js";
import { addCameraSet, load as loadLog, save as saveLog } from "./log/store.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const PULL = /pulldown|pushdown|pull-down|push-down|풀다운|푸시다운/i;

const st = {
  device: null,
  ctrl: null,
  proc: new ImuProcessor(),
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
  newSet(false);
  renderConn();
  toast("센서가 연결됐어요. 1초 가만히 있으면 준비 끝");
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
  for (const s of p.samples) {
    st.samples.push(s);
    const ev = st.proc.push(s);
    if (ev) changed = true;
    if (ev === "rep") navigator.vibrate?.(30);
    st.trace.push([s.t, st.proc.v]);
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
  const reps = st.proc.reps;
  const s = st.proc.summary();
  $("v-reps").textContent = reps.length;
  $("v-last").innerHTML = s.reps ? `${s.lastVelocity.toFixed(2)}<small>m/s</small>` : "-<small>m/s</small>";
  $("v-loss").innerHTML = s.reps > 1 ? `${s.velocityLoss}<small>%</small>` : "-<small>%</small>";
  $("result").hidden = !reps.length;
  $("btn-csv").disabled = !st.samples.length;
  const f = (x, d = 2) => (x == null ? "-" : x.toFixed(d));
  $("rep-rows").innerHTML = reps
    .map((r) => `<tr><td>${r.n}</td><td><b>${f(r.meanVelocity)}</b></td><td>${f(r.peakVelocity)}</td><td>${f(r.travelCm, 0)}</td><td>${f(r.concentric, 1)}</td><td>${f(r.eccentric, 1)}</td></tr>`)
    .join("");
}

function newSet(ask = true) {
  if (ask && st.proc.reps.length && !confirm("지금 세트 기록을 지우고 새로 시작할까요? (저장 안 한 반복은 사라져요)")) return;
  st.proc.startSet();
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
  const maxV = 1.2;
  const y = (v) => H / 2 - (v / maxV) * (H / 2 - 12);
  ctx.strokeStyle = "rgba(255,255,255,.08)";
  ctx.lineWidth = 2;
  for (const v of [-1, -0.5, 0, 0.5, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, y(v));
    ctx.lineTo(W, y(v));
    ctx.stroke();
  }
  ctx.fillStyle = "#8b95a5";
  ctx.font = "22px system-ui";
  ctx.fillText("+1 m/s", 8, y(1) - 6);
  ctx.fillText("0", 8, y(0) - 6);
  const tr = st.trace;
  if (tr.length > 1) {
    const t1 = tr[tr.length - 1][0];
    const x = (t) => W - ((t1 - t) / 8) * W;
    ctx.strokeStyle = "#ff7b63";
    ctx.lineWidth = 4;
    ctx.beginPath();
    tr.forEach(([t, v], i) => (i ? ctx.lineTo(x(t), y(v)) : ctx.moveTo(x(t), y(v))));
    ctx.stroke();
    // finished reps as green marks
    ctx.fillStyle = "#34d399";
    for (const r of st.proc.reps) if (r.at > t1 - 8) ctx.fillRect(x(r.at) - 3, 6, 6, H - 12);
  }
  const p = st.proc;
  $("live-line").textContent = st.device?.gatt?.connected
    ? `지금 속도 ${p.v.toFixed(2)} m/s · 기울기 ${Math.round(p.tilt)}° · ${p.still ? "멈춤" : "움직이는 중"}${st.lost ? ` · 끊긴 데이터 ${st.lost}` : ""}`
    : "센서를 연결하면 실시간 속도가 그려져요";
}

// ---- save --------------------------------------------------------------------------
function saveSet() {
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

function downloadCsv() {
  if (!st.samples.length) return;
  const name = `센서-${st.exId}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`;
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
renderConn();
draw();
