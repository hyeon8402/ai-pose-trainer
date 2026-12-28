// Keeping the AI PT sensor connected, and a record of why it was not.
//
// Chrome on Android often drops a page's Bluetooth connection when the page is hidden (home
// button, another app, screen off). So: every disconnect is written down with what the page
// was doing at the time, and when the page is shown again it connects back by itself (same
// device object, no chooser). The sensor (firmware 3+) reports how long it has been on and
// why it last started, so a restart (battery, crash) can be told apart from a lost link.
//
// Pure helpers (classify, describe) are tested in web/tests/sensor-link.test.mjs.

export const LOG_KEY = "ai-pose-trainer.sensorLog";
const KEEP = 30;

export const RESET_REASON = {
  1: "전원을 켬",
  3: "프로그램이 다시 시작함 (업데이트 등)",
  4: "오류로 다시 시작함",
  5: "멈춰서 다시 시작함",
  6: "멈춰서 다시 시작함",
  7: "멈춰서 다시 시작함",
  8: "절전에서 깨어남",
  9: "배터리 전압이 떨어져 꺼졌다 켜짐",
};

/**
 * Why did the link drop?
 *   e: { wanted, hidden (the page was hidden when it dropped — or Chrome told us only as the
 *        page came back), before / beforeAt (last status and when), after / reconnectAt (the
 *        status at the next connection and when, or none yet) }
 * Returns { kind, text } — kind: "user" | "hidden" | "restart" | "link" | "unknown".
 */
export function classify(e) {
  if (e.wanted) return { kind: "user", text: "직접 끊음" };
  if (e.hidden) return { kind: "hidden", text: "앱을 벗어나서 (홈·다른 앱·화면 꺼짐 → 크롬이 끊음)" };
  const b = e.before, a = e.after;
  if (a && b && a.uptime != null && b.uptime != null) {
    // the sensor counts seconds since it was switched on: if it is less than before plus the
    // time that passed, it was off in between
    const passed = Math.max(0, (e.reconnectAt - e.beforeAt) / 1000);
    if (a.uptime < b.uptime + passed - 2) return { kind: "restart", text: `센서가 꺼졌다 켜짐 — ${RESET_REASON[a.resetReason] ?? `이유 코드 ${a.resetReason}`}` };
    return { kind: "link", text: "블루투스 신호가 끊김 (거리·몸에 가려짐·방해)" };
  }
  return { kind: "unknown", text: "센서 쪽 이유는 모름 (센서 프로그램 3부터 알 수 있어요)" };
}

export function loadLog(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage.getItem(LOG_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch (_e) {
    return [];
  }
}
function saveLog(log, storage = globalThis.localStorage) {
  try {
    storage.setItem(LOG_KEY, JSON.stringify(log.slice(-KEEP)));
  } catch (_e) {}
}

/** "3분 12초" */
export function durationText(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}분 ${s % 60}초` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

/**
 * Watches one page's connection.
 *   page: "설정" | "측정"; reconnect(): opens GATT again (the page's own openGatt)
 * Call connected(status) after each connection, status(s) on every status update,
 * disconnected() from gattserverdisconnected, want() just before a user disconnect.
 */
export class SensorLink {
  constructor({ page, reconnect, onChange = () => {}, storage = globalThis.localStorage, doc = globalThis.document }) {
    Object.assign(this, { page, reconnect, onChange, storage });
    this.since = null; // ms when this connection started
    this.last = null; // last status seen
    this.lastAt = null;
    this.doc = doc;
    this.hiddenAt = doc?.hidden ? Date.now() : null; // last time the page was hidden
    this.shownAt = null; // last time it was shown again
    this.wanted = false;
    this.stayOff = false; // the user pressed 연결 끊기: no coming back by itself
    this.pending = null; // a drop waiting for the next connection's status to be explained
    this.wake = null;
    this.keepAwake = false;
    doc?.addEventListener?.("visibilitychange", () => {
      if (doc.hidden) this.hiddenAt = Date.now();
      else {
        this.shownAt = Date.now();
        if (this.keepAwake) this._lock();
        // came back: connect again by itself if the link dropped meanwhile
        if (this.device && !this.device.gatt?.connected && !this.wanted && !this.stayOff) this._retry(0);
      }
    });
  }

  want() {
    this.wanted = this.stayOff = true;
  }

  connected(device, status) {
    this.device = device;
    this.since = Date.now();
    this.wanted = this.stayOff = false;
    if (this.pending) {
      // now that the sensor's uptime is known, explain the previous drop
      const p = this.pending;
      this.pending = null;
      const r = classify({ ...p, after: status, reconnectAt: Date.now() });
      this._log({ ...p.entry, why: r.kind, text: r.text, back: Date.now() });
    }
    this.status(status);
  }

  status(s) {
    if (!s) return;
    this.last = s;
    this.lastAt = Date.now();
  }

  disconnected() {
    const at = Date.now();
    const entry = { page: this.page, at, lasted: this.since ? at - this.since : null, fw: this.last?.fw ?? null, battery: this.last?.battery ?? null };
    this.since = null;
    // hidden now, or hidden during this connection and back less than 3 s ago (Chrome tells
    // the page about a drop that happened while it was hidden only when it is shown again)
    const hidden = Boolean(this.doc?.hidden) || (this.hiddenAt != null && this.hiddenAt >= (entry.at - (entry.lasted ?? 0)) && this.shownAt != null && at - this.shownAt < 3000);
    const quick = classify({ wanted: this.wanted, hidden });
    if (quick.kind === "user" || quick.kind === "hidden") {
      this._log({ ...entry, why: quick.kind, text: quick.text });
    } else {
      // restart or lost link: decided when the sensor answers again
      this.pending = { entry, at, before: this.last, beforeAt: this.lastAt };
      this._log({ ...entry, why: "pending", text: "끊김 — 다시 연결되면 이유를 알 수 있어요" });
    }
    if (!this.wanted && !this.doc?.hidden) this._retry(0);
    this.wanted = false;
    return quick;
  }

  _log(e) {
    const log = loadLog(this.storage);
    // replace the "pending" entry of the same drop
    const i = log.findIndex((x) => x.at === e.at && x.why === "pending");
    if (i >= 0) log[i] = e;
    else log.push(e);
    saveLog(log, this.storage);
    this.onChange(log);
  }

  _retry(n) {
    // a retry after a failure goes on even if the radio is connected: finding what the sensor
    // offers can fail after that, and the page would show "연결됨" with no data
    if (n > 6 || !this.device || (n === 0 && this.device.gatt?.connected) || this.retrying || this.stayOff) return;
    this.retrying = true;
    setTimeout(async () => {
      try {
        await this.reconnect();
        this.retrying = false;
      } catch (_e) {
        this.retrying = false;
        this._retry(n + 1);
      }
    }, n ? 1500 : 400);
  }

  /** Keep the phone screen on (calibration, update): a hidden page loses the sensor. */
  async keepScreenOn(on) {
    this.keepAwake = on;
    if (on) await this._lock();
    else {
      await this.wake?.release?.().catch?.(() => {});
      this.wake = null;
    }
  }
  async _lock() {
    try {
      if ("wakeLock" in navigator && !this.wake) {
        this.wake = await navigator.wakeLock.request("screen");
        this.wake.addEventListener?.("release", () => (this.wake = null));
      }
    } catch (_e) {}
  }
}

// ---- connecting by itself when a page opens ------------------------------------------------
// A Web Bluetooth connection belongs to the page: going from one screen to another drops it.
// Chrome can remember sensors the person already allowed (navigator.bluetooth.getDevices);
// then a page can connect to it without the chooser. Not every Chrome has it on yet.
export const DEVICE_KEY = "ai-pose-trainer.sensorDevice";

export function rememberDevice(device, storage = globalThis.localStorage) {
  try {
    storage.setItem(DEVICE_KEY, JSON.stringify({ id: device.id ?? null, name: device.name ?? null, at: Date.now() }));
  } catch (_e) {}
}

/** "on" (can connect by itself), "off" (this Chrome cannot), "none" (no Bluetooth at all). */
export function autoSupport(bt = globalThis.navigator?.bluetooth) {
  if (!bt) return "none";
  return typeof bt.getDevices === "function" ? "on" : "off";
}

const withTimeout = (p, ms, what) =>
  Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} 시간 초과`)), ms))]);

/**
 * (The app's own Bluetooth gives up after 10 s; waiting less would leave it connected unseen.)
 * Finds the sensor this phone allowed before and connects to it, no chooser.
 * Returns { device } (GATT connected), or { reason } — "unsupported" | "never" (nothing
 * remembered/allowed) | "away" (allowed, but not answering: off or out of reach).
 */
export async function autoConnect({ bt = globalThis.navigator?.bluetooth, storage = globalThis.localStorage, timeoutMs = bt?.native ? 11000 : 7000 } = {}) {
  if (autoSupport(bt) !== "on") return { reason: "unsupported" };
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(DEVICE_KEY) || "null");
  } catch (_e) {}
  let devices = [];
  try {
    devices = await bt.getDevices();
  } catch (_e) {
    return { reason: "unsupported" };
  }
  const ours = devices.filter((d) => (saved?.id && d.id === saved.id) || /AI PT/i.test(d.name || ""));
  ours.sort((a, b) => (b.id === saved?.id) - (a.id === saved?.id));
  const device = ours[0];
  if (!device) return { reason: "never" };
  try {
    await withTimeout(device.gatt.connect(), timeoutMs, "연결");
    return { device };
  } catch (_e) {
    // some Chromes only connect to a remembered device after hearing it advertise
    if (typeof device.watchAdvertisements !== "function") return { reason: "away", device };
    try {
      const heard = new Promise((resolve) => device.addEventListener("advertisementreceived", resolve, { once: true }));
      await device.watchAdvertisements();
      await withTimeout(heard, timeoutMs, "센서 찾기");
      await withTimeout(device.gatt.connect(), timeoutMs, "연결");
      return { device };
    } catch (_e2) {
      return { reason: "away", device };
    } finally {
      device.unwatchAdvertisements?.();
    }
  }
}
