// The Android app's Bluetooth, shaped like Web Bluetooth (web/js/native.js nativeBluetooth),
// against a fake BluetoothLe plugin that behaves like @capacitor-community/bluetooth-le.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hexToDataView, nativeBluetooth, toHex } from "../js/native.js";

const SVC = "6e5a1000-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
const DATA = "6e5a1001-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
const STATUS = "6e5a1002-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
const CTRL = "6e5a1003-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
const OTA = "6e5a1004-3c2b-4c7a-9f1e-a1b2c3d4e5f6";

/** The plugin lives in the app: it survives moving between screens (new nativeBluetooth). */
function fakePlugin({ fw = 3 } = {}) {
  const P = { connected: new Set(), listeners: new Map(), calls: [], writes: [] };
  const on = (key, fn) => {
    if (!P.listeners.has(key)) P.listeners.set(key, new Set());
    P.listeners.get(key).add(fn);
    return { remove: async () => P.listeners.get(key).delete(fn) };
  };
  P.emit = (key, v) => P.listeners.get(key)?.forEach((f) => f(v));
  const chars = [DATA, STATUS, CTRL, ...(fw >= 2 ? [OTA] : [])];
  Object.assign(P, {
    initialize: async () => P.calls.push("init"),
    requestDevice: async ({ services }) => (assert.deepEqual(services, [SVC]), { deviceId: "AA:BB", name: "AI PT Sensor" }),
    connect: async ({ deviceId }) => (P.calls.push(`connect ${deviceId}`), P.connected.add(deviceId)),
    disconnect: async ({ deviceId }) => (P.connected.delete(deviceId), P.emit(`disconnected|${deviceId}`, {})),
    getConnectedDevices: async () => ({ devices: [...P.connected].map((id) => ({ deviceId: id, name: "AI PT Sensor" })) }),
    getServices: async () => ({ services: [{ uuid: SVC, characteristics: chars.map((uuid) => ({ uuid })) }] }),
    addListener: async (key, fn) => on(key, fn),
    startNotifications: async ({ characteristic }) => P.calls.push(`notify ${characteristic.slice(4, 8)}`),
    read: async ({ characteristic }) => ({ value: characteristic === STATUS ? "4d0103010a00000002 00" : "" }),
    write: async (o) => P.writes.push(["w", o.characteristic, o.value]),
    writeWithoutResponse: async (o) => P.writes.push(["n", o.characteristic, o.value]),
  });
  return P;
}
const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};
const alive = () => ({ n: 0, start() { this.n++; }, stop() { this.n--; } });

test("hex ↔ bytes", () => {
  assert.equal(toHex(new Uint8Array([0, 15, 255])), "000fff");
  assert.deepEqual([...new Uint8Array(hexToDataView("00 0f FF").buffer)], [0, 15, 255]);
});

test("the sensor pages' Web Bluetooth calls work on the app's Bluetooth: chooser, notifications, read, write", async () => {
  const P = fakePlugin();
  const ka = alive();
  const bt = nativeBluetooth(P, { storage: mem(), alive: ka });
  const dev = await bt.requestDevice({ filters: [{ services: [SVC] }], optionalServices: [SVC] });
  assert.equal(dev.name, "AI PT Sensor");
  const server = await dev.gatt.connect();
  assert.ok(dev.gatt.connected);
  assert.equal(ka.n, 1); // keep-alive notification on
  const svc = await server.getPrimaryService(SVC);
  const data = await svc.getCharacteristic(DATA);
  const got = [];
  data.addEventListener("characteristicvaluechanged", (e) => got.push([...new Uint8Array(e.target.value.buffer)]));
  await data.startNotifications();
  P.emit(`notification|AA:BB|${SVC}|${DATA}`, { value: "01020304" });
  assert.deepEqual(got, [[1, 2, 3, 4]]);
  const status = await (await svc.getCharacteristic(STATUS)).readValue();
  assert.equal(status.getUint8(0), 0x4d);
  assert.equal(status.getUint8(2), 3);
  const ctrl = await svc.getCharacteristic(CTRL);
  await ctrl.writeValueWithoutResponse(new TextEncoder().encode("Z"));
  await ctrl.writeValue(new Uint8Array([0x53, 1, 2]));
  assert.deepEqual(P.writes, [["n", CTRL, "5a"], ["w", CTRL, "530102"]]);
});

test("moving to another screen: the connection is still there, no new chooser, no reconnect; drops are reported", async () => {
  const P = fakePlugin();
  const storage = mem();
  const ka = alive();
  const first = nativeBluetooth(P, { storage, alive: ka });
  const dev = await first.requestDevice({ filters: [{ services: [SVC] }] });
  await dev.gatt.connect();
  storage.setItem("ai-pose-trainer.sensorDevice", JSON.stringify({ id: dev.id, name: dev.name }));
  // the next page: a fresh navigator.bluetooth on the same plugin
  const next = nativeBluetooth(P, { storage, alive: ka });
  const [again] = await next.getDevices();
  assert.equal(again.id, "AA:BB");
  await again.gatt.connect();
  assert.equal(P.calls.filter((c) => c.startsWith("connect")).length, 1); // not connected twice
  let dropped = 0;
  again.addEventListener("gattserverdisconnected", () => dropped++);
  await P.disconnect({ deviceId: "AA:BB" }); // sensor switched off
  assert.equal(dropped, 1);
  assert.equal(again.gatt.connected, false);
  // a remembered sensor that is not connected still comes back from getDevices (connect by address)
  const later = nativeBluetooth(P, { storage, alive: ka });
  const list = await later.getDevices();
  assert.equal(list.length, 1);
  await list[0].gatt.connect();
  assert.equal(P.calls.filter((c) => c.startsWith("connect")).length, 2);
});

test("a sensor program without the update feature (version 1): getCharacteristic says not found, like Chrome", async () => {
  const P = fakePlugin({ fw: 1 });
  const bt = nativeBluetooth(P, { storage: mem(), alive: alive() });
  const dev = await bt.requestDevice({ filters: [{ services: [SVC] }] });
  const svc = await (await dev.gatt.connect()).getPrimaryService(SVC);
  await assert.rejects(svc.getCharacteristic(OTA), { name: "NotFoundError" });
  assert.ok(await svc.getCharacteristic(DATA));
});

// ---- app screen updates (web/js/app-screens.js)
import { plan } from "../js/app-screens.js";
test("screen update plan: nothing when the same, only changed files fetched from the site", () => {
  const local = { version: "a1", files: { "index.html": "x", "js/a.js": "y", "img/1.png": "z" } };
  assert.equal(plan(local, { version: "a1", files: local.files }), null);
  assert.equal(plan(local, null), null);
  const p = plan(local, { version: "b2", files: { "index.html": "x2", "js/a.js": "y", "img/1.png": "z", "js/new.js": "n" } });
  assert.equal(p.version, "b2");
  assert.equal(p.changed, 2);
  assert.deepEqual(p.files.filter((f) => !f.same).map((f) => f.path).sort(), ["index.html", "js/new.js"]);
  // first run with no local list: everything comes from the site
  assert.equal(plan(null, { version: "c", files: { a: "1" } }).changed, 1);
});

