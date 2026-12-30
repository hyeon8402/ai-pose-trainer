// The Android app (android-app/, Capacitor) runs these same web screens. This file makes the
// few browser things that work differently inside an app go through the app instead — and
// does nothing at all in Chrome. Load it as the first module script of every page.
//
//   Bluetooth   navigator.bluetooth → the app's native Bluetooth (the Web Bluetooth calls the
//               sensor pages already use: requestDevice, getDevices, gatt, notifications).
//               The connection belongs to the app, not the page: it stays when you move
//               between screens, and a notification keeps it going with the screen off.
//   vibrate     → the app's vibration (WebView ignores navigator.vibrate)
//   downloads   <a download> with a blob: → saved and handed to the share sheet
//   videos      saveVideo(): recordings go straight into the gallery, album "AI PT"
//               (MediaSaverPlugin, app-7 and later; older apps: the share sheet)
//   pictures, PDFs  saveFile(): a picture into the gallery (album "AI PT"), a PDF into the
//               Download folder (apps built since 2026-12-28; older ones: the share sheet)
//   rest alarm  restAlarm: the end of a rest is rung by Android, also when the app sleeps in
//               the background (RestAlarmPlugin, apps built since 2026-12-31)
//   share       navigator.share → the app's share sheet
//   window.open another site → opened by Android (browser, or the ChatGPT / Gemini app)

const Cap = globalThis.Capacitor;
export const isApp = Boolean(Cap?.isNativePlatform?.());
const P = Cap?.Plugins ?? {};

// ---- small helpers -------------------------------------------------------------------------
export function bytesToBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const toHex = (buf) => {
  const b = buf instanceof Uint8Array ? buf : ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};
export const hexToDataView = (hex = "") => {
  const clean = hex.replace(/[^0-9a-f]/gi, "");
  const out = new Uint8Array(clean.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return new DataView(out.buffer);
};

// ---- native Bluetooth, shaped like Web Bluetooth -------------------------------------------
const KNOWN = "ai-pose-trainer.sensorDevice"; // same key as sensor-link.js rememberDevice
const keepAlive = {
  // a notification while any sensor is connected keeps the app running with the screen off
  count: 0,
  async start() {
    if (this.count++ > 0 || !P.ForegroundService) return;
    try {
      await P.ForegroundService.requestPermissions?.().catch(() => {});
      await P.ForegroundService.startForegroundService({
        id: 1801,
        title: "AI PT 센서 연결 중",
        body: "화면이 꺼져도 횟수를 계속 세요",
        smallIcon: "ic_stat_sensor",
        serviceType: 16, // FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
        silent: true,
      });
    } catch (_e) {}
  },
  async stop() {
    this.count = Math.max(0, this.count - 1);
    if (this.count || !P.ForegroundService) return;
    try {
      await P.ForegroundService.stopForegroundService();
    } catch (_e) {}
  },
};

/** Builds the navigator.bluetooth replacement on a BluetoothLe plugin (exported for tests). */
export function nativeBluetooth(BLE, { storage = globalThis.localStorage, alive = keepAlive } = {}) {
  let inited = null;
  const init = () => (inited ??= BLE.initialize({ androidNeverForLocation: true }).catch((e) => {
    inited = null;
    throw e;
  }));
  const devices = new Map();

  class Characteristic {
    constructor(dev, service, uuid) {
      Object.assign(this, { dev, service, uuid, listeners: new Set(), handle: null });
    }
    addEventListener(type, fn) {
      if (type === "characteristicvaluechanged") this.listeners.add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.delete(fn);
    }
    async startNotifications() {
      const key = `notification|${this.dev.id}|${this.service}|${this.uuid}`;
      await this.handle?.remove?.();
      this.handle = await BLE.addListener(key, (e) => {
        const value = hexToDataView(e?.value);
        for (const fn of this.listeners) fn({ target: { value } });
      });
      await BLE.startNotifications({ deviceId: this.dev.id, service: this.service, characteristic: this.uuid });
      return this;
    }
    async readValue() {
      const r = await BLE.read({ deviceId: this.dev.id, service: this.service, characteristic: this.uuid });
      return hexToDataView(r?.value);
    }
    writeValue(buf) {
      return BLE.write({ deviceId: this.dev.id, service: this.service, characteristic: this.uuid, value: toHex(buf) });
    }
    writeValueWithoutResponse(buf) {
      return BLE.writeWithoutResponse({ deviceId: this.dev.id, service: this.service, characteristic: this.uuid, value: toHex(buf) });
    }
    writeValueWithResponse(buf) {
      return this.writeValue(buf);
    }
  }

  class Device {
    constructor(id, name) {
      this.id = id;
      this.name = name;
      this.listeners = new Set();
      this.services = null; // what the sensor offers, read once per connection
      this.chars = new Map();
      const dev = this;
      this.gatt = {
        connected: false,
        device: dev,
        async connect() {
          await init();
          // still connected from the previous screen? then nothing to do
          const now = await BLE.getConnectedDevices({ services: [] }).catch(() => ({ devices: [] }));
          const already = (now?.devices ?? []).some((d) => d.deviceId === dev.id);
          await dev.watchDisconnect();
          if (!already) await BLE.connect({ deviceId: dev.id, timeout: 10000 });
          if (!this.connected) alive.start();
          this.connected = true;
          dev.services = null;
          return this;
        },
        disconnect() {
          BLE.disconnect({ deviceId: dev.id }).catch(() => {});
        },
        async getPrimaryService(uuid) {
          if (!dev.services) {
            const r = await BLE.getServices({ deviceId: dev.id }).catch(() => null);
            dev.services = r?.services ?? null;
          }
          const svc = dev.services?.find((s) => s.uuid.toLowerCase() === uuid.toLowerCase());
          if (dev.services && !svc) throw Object.assign(new Error("이 센서에 없는 서비스예요"), { name: "NotFoundError" });
          return {
            uuid,
            getCharacteristic: async (cu) => {
              if (svc && !svc.characteristics.some((c) => c.uuid.toLowerCase() === cu.toLowerCase()))
                throw Object.assign(new Error("이 센서 프로그램에 없는 기능이에요"), { name: "NotFoundError" });
              const key = `${uuid}|${cu}`;
              if (!dev.chars.has(key)) dev.chars.set(key, new Characteristic(dev, uuid, cu));
              return dev.chars.get(key);
            },
          };
        },
      };
    }
    addEventListener(type, fn) {
      if (type === "gattserverdisconnected") this.listeners.add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.delete(fn);
    }
    async watchDisconnect() {
      if (this.dcHandle) return;
      this.dcHandle = await BLE.addListener(`disconnected|${this.id}`, () => {
        if (this.gatt.connected) alive.stop();
        this.gatt.connected = false;
        for (const fn of this.listeners) fn({ target: this });
      });
    }
  }

  const deviceFor = (id, name) => {
    if (!devices.has(id)) devices.set(id, new Device(id, name));
    const d = devices.get(id);
    if (name) d.name = name;
    return d;
  };

  return {
    native: true,
    async requestDevice(opts = {}) {
      await init();
      const services = (opts.filters ?? []).flatMap((f) => f.services ?? []);
      const r = await BLE.requestDevice({ services, optionalServices: opts.optionalServices ?? [] }).catch((e) => {
        // cancelled in the app's own chooser: same as Chrome's
        throw /cancel|no device/i.test(String(e?.message)) ? Object.assign(new Error("cancelled"), { name: "NotFoundError" }) : e;
      });
      return deviceFor(r.deviceId, r.name);
    },
    /** Ids of the sensors connected right now (the home screen's status; opens nothing). */
    async connectedIds() {
      await init().catch(() => {});
      const now = await BLE.getConnectedDevices({ services: [] }).catch(() => ({ devices: [] }));
      return (now?.devices ?? []).map((d) => d.deviceId);
    },
    /** Sensors this app connected to before (and any connected now): no chooser needed. */
    async getDevices() {
      await init().catch(() => {});
      const out = [];
      const now = await BLE.getConnectedDevices({ services: [] }).catch(() => ({ devices: [] }));
      for (const d of now?.devices ?? []) out.push(deviceFor(d.deviceId, d.name));
      try {
        const saved = JSON.parse(storage.getItem(KNOWN) || "null");
        if (saved?.id && !out.some((d) => d.id === saved.id)) out.push(deviceFor(saved.id, saved.name));
      } catch (_e) {}
      return out;
    },
  };
}

// ---- the rest: vibration, downloads, share, outside links ----------------------------------
const CHUNK = 3 * 1024 * 1024; // a multiple of 3: each piece is whole base64

/**
 * Writes a blob into the app's cache in pieces (a 60 MB video as one base64 string would be
 * 80 MB more in memory at once) and returns its file:// uri.
 */
export async function writeCache(blob, name, { FS = P.Filesystem } = {}) {
  let uri = null;
  for (let at = 0; at < blob.size || at === 0; at += CHUNK) {
    const data = bytesToBase64(new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer()));
    if (at === 0) uri = (await FS.writeFile({ path: name, data, directory: "CACHE" })).uri;
    else await FS.appendFile({ path: name, data, directory: "CACHE" });
    if (!blob.size) break;
  }
  return uri;
}

async function saveAndShare(href, name) {
  const blob = await fetch(href).then((r) => r.blob());
  await shareUri(await writeCache(blob, name), name);
}

/**
 * The rest alarm of the app; null in Chrome and in apps built before it.
 * `ask`: may it show notifications? Asked once, at the first rest (it also rings without).
 */
const ASKED = "ai-pose-trainer.restAsked";
export const restAlarm = isApp && P.RestAlarm ? {
  set: (alarm) => P.RestAlarm.schedule(alarm),
  cancel: () => P.RestAlarm.cancel().catch(() => {}),
  test: (alarm) => P.RestAlarm.test(alarm),
  async ask() {
    try {
      if (localStorage.getItem(ASKED)) return;
      localStorage.setItem(ASKED, "1");
      await P.RestAlarm.requestPermissions({ permissions: ["notifications"] });
    } catch (_e) {
      /* no notification, only the sound */
    }
  },
} : null;

/** Closing the share sheet is not an error. */
async function shareUri(uri, name) {
  try {
    await P.Share.share({ title: name, files: [uri], dialogTitle: "저장하거나 보낼 곳을 골라요" });
    return true;
  } catch (e) {
    if (!/cancel/i.test(e?.message || "")) throw e;
    return false;
  }
}

/** Any file → the share sheet: true when a place was chosen, false when it was closed, null outside the app. */
export const sendFile = async (blob, name) => (isApp ? shareUri(await writeCache(blob, name), name) : null);

/**
 * A picture → the gallery (album "AI PT"), a PDF → the Download folder, with a "보내기" button.
 * Resolves to "saved", "shared" (an app or Android too old for it), or null outside the app
 * (the caller downloads it).
 */
export async function saveFile(blob, name) {
  if (!isApp) return null;
  const uri = await writeCache(blob, name);
  try {
    await P.MediaSaver.saveFile({ path: uri, name, mime: blob.type });
  } catch (_e) {
    await shareUri(uri, name);
    return "shared";
  }
  savedToast(blob.type === "application/pdf" ? "다운로드 폴더에 저장했어요" : "갤러리 'AI PT' 앨범에 저장했어요", () => shareUri(uri, name));
  return "saved";
}

let lastVideo = null; // the cache copy of the last saved video, kept for "보내기"

/**
 * A video the app made → the gallery (album "AI PT"), with a "보내기" button to send it on.
 * Resolves to "gallery", or "shared" when it went to the share sheet instead (an app from
 * before app-7, or Android 8-9), or null outside the app (the caller downloads it).
 */
export async function saveVideo(blob, name) {
  if (!isApp) return null;
  if (lastVideo) P.Filesystem.deleteFile({ path: lastVideo, directory: "CACHE" }).catch(() => {});
  lastVideo = name;
  const uri = await writeCache(blob, name);
  if (P.MediaSaver) {
    try {
      await P.MediaSaver.saveVideo({ path: uri, name, mime: blob.type || "video/mp4" });
      savedToast(`갤러리 'AI PT' 앨범에 저장했어요`, () => P.Share.share({ title: name, files: [uri], dialogTitle: "보낼 곳을 골라요" }));
      return "gallery";
    } catch (_e) {
      /* below: the share sheet still lets it be saved */
    }
  }
  await shareUri(uri, name);
  return "shared";
}

/** A message at the top (the buttons are at the bottom) for a few seconds, with one button. */
function savedToast(text, onSend) {
  document.getElementById("saved-toast")?.remove();
  const box = document.createElement("div");
  box.id = "saved-toast";
  box.setAttribute("role", "status");
  box.style.cssText =
    "position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:2147483000;display:flex;align-items:center;gap:10px;" +
    "padding:12px 12px 12px 16px;border-radius:16px;background:rgba(24,28,38,.96);border:1px solid rgba(255,255,255,.12);color:#f3f5f9;" +
    "font:600 15px/1.35 system-ui,'Noto Sans KR',sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.4)";
  const label = document.createElement("span");
  label.style.flex = "1";
  label.textContent = `✓ ${text}`;
  const send = document.createElement("button");
  send.type = "button";
  send.textContent = "보내기";
  send.style.cssText = "flex:none;min-height:40px;padding:0 16px;border-radius:12px;border:0;background:#ff6a3d;color:#fff;font:700 15px system-ui,'Noto Sans KR',sans-serif";
  send.addEventListener("click", () => {
    box.remove();
    Promise.resolve(onSend()).catch(() => {});
  });
  box.append(label, send);
  // an open sheet covers everything outside it
  const sheet = [...(document.querySelectorAll?.("dialog[open]") ?? [])].at(-1);
  (sheet ?? document.body).append(box);
  sheet?.addEventListener("close", () => box.remove(), { once: true });
  setTimeout(() => box.remove(), 8000);
}

if (isApp) {
  if (P.BluetoothLe) {
    try {
      Object.defineProperty(navigator, "bluetooth", { value: nativeBluetooth(P.BluetoothLe), configurable: true });
    } catch (_e) {}
  }
  navigator.vibrate = (p) => {
    const ms = Array.isArray(p) ? p.reduce((a, b, i) => (i % 2 ? a : a + b), 0) : Number(p) || 0;
    if (ms > 0) P.Haptics?.vibrate({ duration: Math.min(ms, 3000) }).catch?.(() => {});
    return true;
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && /^(blob|data):/.test(this.href)) {
      saveAndShare(this.href, this.download).catch((e) => alert(`저장하지 못했어요: ${e.message || e}`));
      return;
    }
    return click.call(this);
  };
  navigator.share = (d = {}) => P.Share.share({ title: d.title, text: d.text, url: d.url });
  navigator.canShare = () => true;
  const open = window.open;
  window.open = (url, ...rest) => {
    try {
      const u = new URL(url, location.href);
      if (/^https?:$/.test(u.protocol) && u.host !== location.host) {
        P.AppLauncher?.openUrl({ url: u.href }).catch(() => open.call(window, url, ...rest));
        return null;
      }
    } catch (_e) {}
    return open.call(window, url, ...rest);
  };
  document.documentElement.classList.add("in-app");
  // The app draws under the phone's status bar (clock, battery). Keep the page below it,
  // and cover the strip with the page colour so scrolled content doesn't show behind the icons.
  // env(safe-area-inset-top) is 0 in Chrome and on old WebViews (there Android pads the view itself).
  const st = document.createElement("style");
  st.textContent = `
    html.in-app body { padding-top: env(safe-area-inset-top, 0px); }
    html.in-app body::before { content: ""; position: fixed; top: 0; left: 0; right: 0; height: env(safe-area-inset-top, 0px); background: #0b0d12; z-index: 2147483000; pointer-events: none; }
    html.in-app .app-header, html.in-app .focus-top { top: env(safe-area-inset-top, 0px); }`;
  document.head.append(st);
}
