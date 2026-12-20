// Sensor settings page (sensor-setup.html): connect, six-face calibration one face at a
// time, the usual place the sensor is worn, and the Bluetooth firmware update.
import { askConfirm } from "./ask.js?v=20261220a";
import { CTRL_UUID, DATA_UUID, STATUS_UUID, SVC_UUID, parsePacket, parseStatus } from "./imu.js?v=20261220a";
import { FaceCalibrator, clearCal, loadCal, saveCal } from "./calib.js?v=20261219o";
import { OTA_UUID, sendFirmware } from "./ota.js?v=20261219b";
import { RESET_REASON, SensorLink, autoConnect, autoSupport, durationText, loadLog, rememberDevice } from "./sensor-link.js?v=20261219d";

const $ = (id) => document.getElementById(id);
const MODE_KEY = "ai-pose-trainer.sensorMode";
const st = { device: null, ctrl: null, ota: null, status: null, cal: null, calib: null, step: 0, latest: null, updating: false, wantDisconnect: false };

function toast(msg, ms = 2600) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), ms);
}

// ---- pictures of the six ways to lay the sensor down -------------------------------------
// The six steps are physical poses; whichever new face the sensor reports while a step is
// shown completes that step, so the axes of the chip do not need to be known here.
const BODY = "#ff7b63", SCREEN = "#151a24", EDGE = "#ffb3a6";
const table = '<line x1="10" y1="106" x2="200" y2="106" stroke="#4b5363" stroke-width="3" stroke-linecap="round"/>';
const STEPS = [
  { say: "화면이 <b>위</b>로 오게 눕혀요", svg: `<rect x="45" y="86" width="120" height="20" rx="5" fill="${BODY}"/><rect x="58" y="84" width="72" height="5" rx="2" fill="${SCREEN}"/><path d="M105 70v-22m-8 8 8-8 8 8" stroke="#8b95a5" stroke-width="3" fill="none"/><text x="120" y="56" fill="#8b95a5" font-size="13">화면</text>` },
  { say: "뒤집어서 화면이 <b>아래</b>로 가게 눕혀요", svg: `<rect x="45" y="86" width="120" height="20" rx="5" fill="${BODY}"/><rect x="58" y="103" width="72" height="5" rx="2" fill="${SCREEN}"/><path d="M105 52v22m-8-8 8 8 8-8" stroke="#8b95a5" stroke-width="3" fill="none"/><text x="120" y="64" fill="#8b95a5" font-size="13">화면</text>` },
  { say: "<b>긴 옆면</b>으로 세워요 (화면이 나를 보게)", svg: `<rect x="45" y="58" width="120" height="48" rx="7" fill="${BODY}"/><rect x="58" y="66" width="70" height="32" rx="3" fill="${SCREEN}"/><rect x="140" y="74" width="12" height="16" rx="3" fill="${EDGE}"/>` },
  { say: "반대쪽 <b>긴 옆면</b>으로 세워요 (위아래 바꾸기)", svg: `<rect x="45" y="58" width="120" height="48" rx="7" fill="${BODY}"/><rect x="82" y="66" width="70" height="32" rx="3" fill="${SCREEN}"/><rect x="58" y="74" width="12" height="16" rx="3" fill="${EDGE}"/>` },
  { say: "<b>똑바로</b> 세워요 (USB 구멍이 아래)", svg: `<rect x="81" y="6" width="48" height="100" rx="7" fill="${BODY}"/><rect x="89" y="16" width="32" height="56" rx="3" fill="${SCREEN}"/><rect x="97" y="99" width="16" height="5" rx="2" fill="${SCREEN}"/>` },
  { say: "<b>거꾸로</b> 세워요 (USB 구멍이 위)", svg: `<rect x="81" y="6" width="48" height="100" rx="7" fill="${BODY}"/><rect x="89" y="40" width="32" height="56" rx="3" fill="${SCREEN}"/><rect x="97" y="8" width="16" height="5" rx="2" fill="${SCREEN}"/>` },
];
const pic = (i) => `<svg viewBox="0 0 210 120" aria-hidden="true">${table}${STEPS[i].svg}</svg>`;

// ---- Bluetooth -----------------------------------------------------------------------------
// why it dropped + connect back when the page is shown again (web/js/sensor-link.js)
st.link = new SensorLink({ page: "설정", reconnect: () => openGatt(), onChange: renderLog });
const connected = () => Boolean(st.device?.gatt?.connected);
const calId = () => st.device?.id || st.device?.name || "sensor";

async function connect() {
  if (!navigator.bluetooth) return toast("이 브라우저는 블루투스를 못 써요. 안드로이드 크롬에서 열어 주세요", 4000);
  try {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC_UUID] }], optionalServices: [SVC_UUID] });
    st.device = device;
    rememberDevice(device);
    device.addEventListener("gattserverdisconnected", onDisconnected);
    await openGatt();
  } catch (error) {
    if (error?.name === "NotFoundError") return;
    toast(`연결하지 못했어요: ${error.message || error}`, 4000);
    render();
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
  st.ota = await svc.getCharacteristic(OTA_UUID).catch(() => null); // version 1 has none
  status.addEventListener("characteristicvaluechanged", onStatusEvent); // the same function every time: a reconnect must not add a second listener
  await status.startNotifications().catch(() => {});
  onStatus(await status.readValue().catch(() => null));
  data.addEventListener("characteristicvaluechanged", onDataEvent);
  await data.startNotifications();
  st.cal = loadCal(calId());
  st.link.connected(st.device, st.status);
  render();
}

function onDisconnected() {
  st.calib = null;
  st.link.keepScreenOn(false);
  if (st.updating === "done") {
    // the sensor restarts into the new program: connect again by itself
    toast("센서가 새 프로그램으로 다시 켜지는 중... 잠시 후 다시 연결해요", 4000);
    let tries = 0;
    const again = async () => {
      if (connected() || tries++ > 8) return render();
      try {
        await openGatt();
        st.updating = false;
        toast(`업데이트 완료! 센서 프로그램 버전 ${st.status?.fw ?? "?"}`, 4000);
        render();
      } catch (_e) {
        setTimeout(again, 1500);
      }
    };
    setTimeout(again, 3000);
  } else {
    const why = st.link.disconnected();
    if (why.kind === "hidden") toast("앱을 벗어나서 연결이 끊겼어요. 돌아오면 다시 연결해요", 3500);
    else if (why.kind !== "user") toast("센서 연결이 끊겼어요. 다시 연결하는 중...", 3000);
    if (st.updating === true) {
      st.updating = false;
      toast("업데이트 중에 연결이 끊겼어요. 예전 프로그램 그대로예요. 화면을 켠 채로 다시 해 주세요", 6000);
    }
  }
  st.wantDisconnect = false;
  render();
}

function onStatus(view) {
  if (!view || view.byteLength < 1) return;
  st.status = parseStatus(view);
  st.link.status(st.status);
  render();
}

function onData(view) {
  if (!st.calib) return;
  const p = parsePacket(view);
  if (!p) return;
  for (const s of p.samples) {
    const e = st.calib.push(s);
    if (e === "captured") {
      navigator.vibrate?.(40);
      st.step = Math.min(5, Object.keys(st.calib.faces).length);
      if (st.calib.done) return finishCal();
      drawCalRun(); // next picture right away
    }
  }
  renderCalRun();
}

// ---- calibration ---------------------------------------------------------------------------
const fmtCal = (c) => `가속도 오차 ${c.offset.map((x) => Math.round(x * 1000)).join(" / ")} mg · 배율 ${c.scale.map((x) => (x * 100).toFixed(1)).join(" / ")}% · 자이로 ${c.gyroBias.map((x) => x.toFixed(1)).join(" / ")} °/s`;

function startCal() {
  if (st.calib) {
    st.calib = null;
    st.link.keepScreenOn(false);
    return render();
  }
  st.calib = new FaceCalibrator();
  st.step = 0;
  st.link.keepScreenOn(true); // a hidden page loses the sensor
  render();
}

function finishCal() {
  st.link.keepScreenOn(false);
  try {
    const cal = st.calib.result();
    st.calib = null;
    st.cal = cal;
    saveCal(calId(), cal);
    toast("캘리브레이션을 저장했어요. 이 센서는 이제 이 값으로 재요", 3500);
  } catch (error) {
    st.calib = null;
    toast(error.message, 5000);
  }
  render();
}

// redraw at most every 100 ms, but always once more after the last sample (a throttle
// that skips would leave the screen behind, e.g. still showing 1/6 after the first face)
let calTimer = null;
function renderCalRun() {
  if (calTimer || !st.calib) return;
  calTimer = setTimeout(() => {
    calTimer = null;
    drawCalRun();
  }, 100);
}
function drawCalRun() {
  const c = st.calib;
  if (!c) return;
  const done = Object.keys(c.faces).length;
  $("cal-state").textContent = `${done}/6`;
  $("cal-step").textContent = `${done + 1 > 6 ? 6 : done + 1}/6`;
  $("cal-pic").innerHTML = pic(st.step);
  $("cal-say").innerHTML = `${STEPS[st.step].say}, 손을 떼고 1초 기다려요`;
  const already = c.current && c.faces[c.current];
  $("cal-hold").style.width = already ? "0%" : `${Math.round(c.progress * 100)}%`;
  $("cal-warn").textContent = already ? "이 방향은 이미 했어요. 그림처럼 바꿔 주세요" : c.current ? "" : "평평한 곳에 그림처럼 놓아 주세요";
  $("cal-list").innerHTML = STEPS.map((_, i) => `<span class="${i < done ? "ok" : i === st.step ? "now" : ""}">${i < done ? "✓" : i + 1}</span>`).join("");
}

// ---- firmware update -----------------------------------------------------------------------
// The sensor program lives on GitHub Pages only (the Android app's own copy of the screens
// leaves it out), so the app asks the site for it, not its local files. (2026-12-19: in the
// app the local fetch failed and "no answer" read as "latest" — no update button.)
const FW_BASE = globalThis.Capacitor?.isNativePlatform?.() ? "https://hyeon8402.github.io/ai-pose-trainer/sensor/fw/" : "sensor/fw/";
async function loadLatest() {
  try {
    st.latest = await fetch(`${FW_BASE}version.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
  } catch (_e) {
    st.latest = null;
  }
  st.latestChecked = true;
  render();
}

async function update() {
  if (!st.ota || st.updating) return;
  if (!(await askConfirm("센서 프로그램을 무선으로 업데이트할까요? 1분쯤 걸려요. 도중에 끊겨도 예전 프로그램은 그대로 남아요."))) return;
  st.updating = true;
  st.calib = null;
  st.link.keepScreenOn(true); // leaving the app would drop the link mid-update
  render();
  const say = (t) => ($("ota-say").textContent = t);
  try {
    say("새 프로그램을 받는 중...");
    const fw = new Uint8Array(await fetch(`${FW_BASE}firmware.bin?t=${Date.now()}`, { cache: "no-store" }).then((r) => {
      if (!r.ok) throw new Error("새 프로그램 파일을 받지 못했어요");
      return r.arrayBuffer();
    }));
    const t0 = performance.now();
    const ch = st.ota;
    const handlers = new Set();
    const onNote = (e) => handlers.forEach((f) => f(new Uint8Array(e.target.value.buffer)));
    ch.addEventListener("characteristicvaluechanged", onNote);
    await ch.startNotifications();
    await sendFirmware(fw, {
      write: (b) => ch.writeValueWithoutResponse(b).catch(() => ch.writeValue(b)),
      subscribe: (f) => (handlers.add(f), () => handlers.delete(f)),
      onProgress: (n, total) => {
        $("ota-fill").style.width = `${Math.round((n / total) * 100)}%`;
        const s = (performance.now() - t0) / 1000;
        say(`보내는 중 ${Math.round((n / total) * 100)}% · ${Math.round(n / 1024)} / ${Math.round(total / 1024)} KB · ${Math.max(0, Math.round((s / n) * (total - n)))}초 남음`);
      },
    });
    ch.removeEventListener("characteristicvaluechanged", onNote);
    st.updating = "done";
    say("다 보냈어요. 센서가 다시 켜지는 중...");
  } catch (error) {
    st.updating = false;
    toast(error.message || String(error), 6000);
    say(error.message || String(error));
  }
  st.link.keepScreenOn(false);
  render();
}

// ---- screen --------------------------------------------------------------------------------
function render() {
  const on = connected();
  $("conn-pill").textContent = on ? "연결됨" : "연결 안 됨";
  $("conn-pill").classList.toggle("on", on);
  $("btn-connect").textContent = on ? "연결 끊기" : "연결";
  $("btn-connect").className = on ? "btn grow" : "btn primary grow";
  $("btn-beep").hidden = !on;
  $("dev-info").hidden = !on;
  if (on) {
    $("dev-line").innerHTML = `<b>${st.device.name || "AI PT Sensor"}</b>`;
    $("i-batt").textContent = st.status ? `${st.status.battery}%${st.status.charging ? " (충전 중)" : ""}` : "-";
    $("i-fw").textContent = st.status ? `버전 ${st.status.fw}` : "-";
    const s = st.status;
    $("i-up").textContent = s?.uptime != null ? `켜진 지 ${durationText(s.uptime * 1000)} (${RESET_REASON[s.resetReason] ?? `코드 ${s.resetReason}`}) · 그동안 끊김 ${s.drops}번` : "센서 프로그램 3부터 보여요";
  } else if (!st.device) $("dev-line").textContent = "센서를 켜고(옆 전원 버튼) 연결을 눌러 주세요.";
  else $("dev-line").innerHTML = `<b>${st.device.name || "AI PT Sensor"}</b> <span class="muted">연결 안 됨</span>`;

  // calibration
  const running = Boolean(st.calib);
  $("btn-cal").disabled = !on || Boolean(st.updating);
  $("btn-cal").textContent = running ? "그만하기" : st.cal ? "다시 하기" : "캘리브레이션 시작";
  $("btn-cal-clear").hidden = running || !st.cal;
  $("cal-run").hidden = !running;
  $("cal-state").textContent = running ? `${Object.keys(st.calib.faces).length}/6` : st.cal ? "완료" : on ? "안 함" : "-";
  $("cal-state").classList.toggle("on", Boolean(st.cal) && !running);
  $("cal-note").innerHTML = !on
    ? "센서를 연결하면 할 수 있어요. 센서마다 처음 한 번만 하면 되고, 30초쯤 걸려요."
    : st.cal && !running
      ? `${new Date(st.cal.at).toLocaleDateString("ko-KR")}에 한 값을 쓰고 있어요.<br><span class="muted">${fmtCal(st.cal)}</span>`
      : "센서마다 조금씩 다른 오차를 한 번 재서 이 폰에 저장해요. <b>센서마다 처음 한 번만</b> 하면 되고, 30초쯤 걸려요. 책상처럼 평평한 곳에서 그림대로 6번 놓으면 돼요.";
  if (running) drawCalRun();

  // usual place
  let mode = "wrist";
  try {
    mode = localStorage.getItem(MODE_KEY) === "thigh" ? "thigh" : "wrist";
  } catch (_e) {}
  for (const b of $("mode-seg").children) b.classList.toggle("on", b.dataset.mode === mode);

  // firmware
  const have = st.status?.fw;
  const latest = st.latest?.version;
  $("ota-run").hidden = !st.updating;
  if (!on || have == null) {
    $("fw-pill").textContent = latest ? `최신 ${latest}` : "-";
    $("fw-pill").classList.remove("on");
    $("fw-note").textContent = st.updating === "done" ? "센서가 다시 켜지는 중..." : "연결하면 센서의 프로그램 버전을 확인해요.";
    $("btn-ota").hidden = true;
    return;
  }
  const newer = latest && have < latest;
  $("fw-pill").textContent = newer ? "업데이트 있음" : latest ? "최신" : `버전 ${have}`;
  $("fw-pill").classList.toggle("on", !newer && Boolean(latest));
  if (!st.ota) {
    $("fw-note").innerHTML = `이 센서 프로그램(버전 ${have})은 무선 업데이트가 안 돼요. <b>PC에서 한 번만</b> USB로 설치하면 그다음부터는 여기서 무선으로 업데이트돼요.`;
    $("btn-ota").hidden = true;
  } else {
    $("fw-note").textContent = newer
      ? `새 버전 ${latest}이 있어요 (지금 ${have}). 1분쯤 걸리고, 도중에 끊겨도 예전 프로그램은 그대로 남아요.`
      : latest ? `최신 버전이에요 (버전 ${have}).`
      : st.latestChecked ? `최신 버전을 확인하지 못했어요 (인터넷 연결 확인). 지금 버전 ${have}.` : `최신 버전 확인 중... (지금 ${have})`;
    $("btn-ota").hidden = !newer || Boolean(st.updating);
  }
}

$("btn-connect").addEventListener("click", () => {
  if (connected()) {
    st.wantDisconnect = true;
    st.link.want();
    st.device.gatt.disconnect();
  } else connect();
});
$("btn-beep").addEventListener("click", () => st.ctrl?.writeValue(new TextEncoder().encode("Z")).catch(() => {}));
$("btn-cal").addEventListener("click", startCal);
$("btn-cal-clear").addEventListener("click", async () => {
  if (!(await askConfirm("저장된 캘리브레이션 값을 지울까요?"))) return;
  clearCal(calId());
  st.cal = null;
  render();
  toast("캘리브레이션을 지웠어요");
});
$("mode-seg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mode]");
  if (!b) return;
  try {
    localStorage.setItem(MODE_KEY, b.dataset.mode);
  } catch (_e) {}
  render();
});
$("btn-ota").addEventListener("click", update);

// ---- connection record ---------------------------------------------------------------------
const WHY_ICON = { user: "⏏", hidden: "📱", restart: "🔋", link: "📶", unknown: "?", pending: "…" };
function renderLog() {
  const log = loadLog().slice(-8).reverse();
  $("log-card").hidden = !log.length;
  $("log-list").innerHTML = log
    .map((e) => {
      const t = new Date(e.at);
      const hh = `${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
      return `<li><b>${WHY_ICON[e.why] ?? "?"} ${e.text}</b><span>${hh} · ${e.page} 화면 · ${e.lasted != null ? `${durationText(e.lasted)} 연결돼 있었음` : ""}${e.battery != null ? ` · 배터리 ${e.battery}%` : ""}</span></li>`;
    })
    .join("");
}

// ---- on opening the page: connect to the sensor allowed before, no chooser -----------------
const AUTO_TEXT = {
  on: navigator.bluetooth?.native ? "앱에서는 화면을 옮기거나 화면이 꺼져도 <b>연결이 그대로</b> 유지돼요." : "다른 화면으로 가도 이 센서에 <b>저절로 다시 연결</b>돼요.",
  off: "이 크롬은 화면을 옮기면 <b>연결을 다시 눌러야</b> 해요. 켜는 법: 주소창에 <b>chrome://flags</b> → 검색에 <b>Web Bluetooth</b> → \"new permissions backend\"를 <b>Enabled</b> → 크롬 다시 시작",
  none: "",
};
async function tryAuto() {
  const support = autoSupport();
  $("auto-note").innerHTML = AUTO_TEXT[support];
  $("auto-note").hidden = support === "none";
  if (support !== "on" || connected()) return;
  $("dev-line").innerHTML = '<span class="muted">예전에 연결한 센서를 찾는 중...</span>';
  const r = await autoConnect();
  if (r.device && !connected()) {
    st.device = r.device;
    st.device.addEventListener("gattserverdisconnected", onDisconnected);
    try {
      await openGatt();
      toast("센서에 저절로 연결했어요");
    } catch (_e) {
      render();
    }
    return;
  }
  if (r.reason === "away") $("dev-line").innerHTML = '<span class="muted">예전 센서가 꺼져 있거나 멀리 있어요. 켜고 연결을 눌러 주세요.</span>';
  else render();
}

render();
renderLog();
loadLatest();
tryAuto();
