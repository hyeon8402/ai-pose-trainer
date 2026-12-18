// Why the sensor's Bluetooth dropped, and connecting back (web/js/sensor-link.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { SensorLink, classify, durationText, loadLog } from "../js/sensor-link.js";

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
};
const fakeDoc = () => {
  const fns = [];
  return { hidden: false, addEventListener: (_e, f) => fns.push(f), set(h) { this.hidden = h; fns.forEach((f) => f()); } };
};
const fakeDevice = () => ({ gatt: { connected: true } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const status = (uptime, resetReason = 1) => ({ battery: 80, charging: false, fw: 3, resetReason, uptime, drops: 0 });

test("classify: wanted, hidden, restart (uptime went back), lost link (uptime kept counting), old firmware", () => {
  assert.equal(classify({ wanted: true }).kind, "user");
  assert.equal(classify({ hidden: true }).kind, "hidden");
  const before = status(600), beforeAt = 1_000_000;
  // back 20 s later, the sensor says it has been on for 15 s: it restarted
  const r = classify({ before, beforeAt, after: status(15, 9), reconnectAt: beforeAt + 20000 });
  assert.equal(r.kind, "restart");
  assert.match(r.text, /배터리/);
  // back 20 s later and it has been on 620 s: same power-on, the link dropped
  assert.equal(classify({ before, beforeAt, after: status(620), reconnectAt: beforeAt + 20000 }).kind, "link");
  // firmware 2: no uptime
  assert.equal(classify({ before: { fw: 2, uptime: null }, beforeAt, after: { fw: 2, uptime: null }, reconnectAt: beforeAt + 1 }).kind, "unknown");
  assert.equal(durationText(192000), "3분 12초");
});

test("going home drops the link: logged as 'left the app', and it connects back when the page is shown again", async () => {
  const doc = fakeDoc(), storage = memory();
  let reconnects = 0;
  const dev = fakeDevice();
  const link = new SensorLink({ page: "설정", doc, storage, reconnect: async () => (reconnects++, (dev.gatt.connected = true)) });
  link.connected(dev, status(100));
  doc.set(true); // home button
  dev.gatt.connected = false;
  link.disconnected();
  assert.equal(loadLog(storage).at(-1).why, "hidden");
  assert.equal(reconnects, 0); // not while hidden
  doc.set(false); // back to the app
  await wait(500);
  assert.equal(reconnects, 1);
});

test("Chrome reports a drop only when the page comes back: still 'left the app'", () => {
  const doc = fakeDoc(), storage = memory();
  const dev = fakeDevice();
  const link = new SensorLink({ page: "측정", doc, storage, reconnect: async () => {} });
  link.connected(dev, status(100));
  doc.set(true);
  doc.set(false);
  dev.gatt.connected = false;
  link.disconnected(); // arrives right after coming back
  assert.equal(loadLog(storage).at(-1).why, "hidden");
});

test("a drop while the app is on screen is explained at the next connection (restart vs lost link)", async () => {
  const doc = fakeDoc(), storage = memory();
  const dev = fakeDevice();
  const link = new SensorLink({ page: "설정", doc, storage, reconnect: async () => {} });
  link.connected(dev, status(300));
  dev.gatt.connected = false;
  link.disconnected();
  assert.equal(loadLog(storage).at(-1).why, "pending");
  await wait(20);
  dev.gatt.connected = true;
  link.connected(dev, status(2, 9)); // it came back having been on for 2 s, low battery reset
  const log = loadLog(storage);
  assert.equal(log.length, 1); // the pending entry was replaced
  assert.equal(log[0].why, "restart");
  assert.match(log[0].text, /배터리/);
  assert.ok(log[0].lasted >= 0);
});

test("a user disconnect is not retried", async () => {
  const doc = fakeDoc(), storage = memory();
  let reconnects = 0;
  const dev = fakeDevice();
  const link = new SensorLink({ page: "설정", doc, storage, reconnect: async () => reconnects++ });
  link.connected(dev, status(10));
  link.want();
  dev.gatt.connected = false;
  link.disconnected();
  await wait(500);
  assert.equal(reconnects, 0);
  assert.equal(loadLog(storage).at(-1).why, "user");
});

test("a sensor that restarts soon after it was switched on is still seen as a restart (2 s slack)", () => {
  const r = classify({ before: status(3), beforeAt: 1000, after: status(0, 9), reconnectAt: 1400 });
  assert.equal(r.kind, "restart");
});

// ---- connecting by itself when a page opens
import { autoConnect, autoSupport, rememberDevice } from "../js/sensor-link.js";
const btWith = (devices) => ({ getDevices: async () => devices, requestDevice: async () => devices[0] });
const dev = ({ id = "x1", name = "AI PT Sensor", connects = true, needsAdvert = false } = {}) => {
  const d = {
    id, name, heard: false, listeners: {},
    addEventListener: (ev, f) => (d.listeners[ev] = f),
    watchAdvertisements: async () => setTimeout(() => ((d.heard = true), d.listeners.advertisementreceived?.()), 5),
    unwatchAdvertisements: () => {},
    gatt: { connected: false, connect: async () => { if (!connects || (needsAdvert && !d.heard)) throw new Error("not in range"); d.gatt.connected = true; return {}; } },
  };
  return d;
};

test("auto connect: support check, nothing allowed yet, the remembered sensor first, after hearing it advertise, away", async () => {
  assert.equal(autoSupport(undefined), "none");
  assert.equal(autoSupport({ requestDevice() {} }), "off");
  assert.equal((await autoConnect({ bt: { requestDevice() {} }, storage: memory() })).reason, "unsupported");
  assert.equal((await autoConnect({ bt: btWith([]), storage: memory() })).reason, "never");
  // two sensors allowed: the one this page used last wins
  const storage = memory();
  const a = dev({ id: "A" }), b = dev({ id: "B" });
  rememberDevice(b, storage);
  assert.equal((await autoConnect({ bt: btWith([a, b]), storage })).device.id, "B");
  // a Chrome that needs to hear it first
  const c = dev({ id: "C", needsAdvert: true });
  assert.equal((await autoConnect({ bt: btWith([c]), storage: memory(), timeoutMs: 200 })).device.id, "C");
  // switched off
  const off = dev({ id: "D", connects: false });
  off.watchAdvertisements = async () => {};
  const r = await autoConnect({ bt: btWith([off]), storage: memory(), timeoutMs: 50 });
  assert.equal(r.reason, "away");
  // something else allowed on this site but not ours
  assert.equal((await autoConnect({ bt: btWith([dev({ id: "E", name: "Heart band" })]), storage: memory() })).reason, "never");
});
