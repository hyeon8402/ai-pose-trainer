// Bluetooth update (web/js/ota.js) against a fake sensor that follows the firmware's
// protocol step by step (firmware/m5stick-imu/src/main.cpp, OtaCallbacks + otaLoop).
import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, sendFirmware, OTA_WINDOW } from "../js/ota.js";

test("crc32 is the standard one (zlib / ESP32 ROM), and continues across pieces", () => {
  const b = new TextEncoder().encode("123456789");
  assert.equal(crc32(b), 0xcbf43926);
  assert.equal(crc32(b.subarray(4), crc32(b.subarray(0, 4))), 0xcbf43926);
});

/**
 * The firmware's update logic in JS. `drop(i)` loses the i-th data write (a write without
 * response that never arrived); `failFlash` makes the flash write fail; `badCrc` corrupts.
 */
function fakeSensor({ mtu = 185, drop = () => false, failFlash = false, flipByte = -1 } = {}) {
  const s = { active: false, len: 0, recv: 0, written: 0, size: 0, crcWant: 0, crc: 0, flash: null, switched: false, aborted: 0, listeners: [], writes: 0 };
  const notify = (bytes) => queueMicrotask(() => s.listeners.forEach((f) => f(new Uint8Array(bytes))));
  const n32 = (code, v) => notify([code, v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
  let win = new Uint8Array(OTA_WINDOW);
  const loop = () => {
    // otaLoop: write the window to flash, then ack
    if (failFlash) return notify([0xe4, 9]);
    s.flash.set(win.subarray(0, s.len), s.written);
    s.written += s.len;
    s.len = 0;
    n32(0x02, s.written);
  };
  const g32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  const write = async (b) => {
    s.writes++;
    if (b[0] === 0x53) {
      s.size = g32(b, 1);
      s.crcWant = g32(b, 5);
      Object.assign(s, { active: true, len: 0, recv: 0, written: 0, crc: 0, flash: new Uint8Array(s.size) });
      const max = Math.min(240, mtu - 8);
      notify([0x01, max & 0xff, max >> 8]);
    } else if (b[0] === 0x44) {
      if (drop(s.writes)) return;
      const off = g32(b, 1);
      let data = b.subarray(5);
      if (off !== s.recv || s.len + data.length > OTA_WINDOW || s.recv + data.length > s.size) return n32(0xe2, s.recv);
      if (flipByte >= s.recv && flipByte < s.recv + data.length) (data = Uint8Array.from(data)), (data[flipByte - s.recv] ^= 0xff);
      win.set(data, s.len);
      s.crc = crc32(data, s.crc);
      s.len += data.length;
      s.recv += data.length;
      if (s.len === OTA_WINDOW || s.recv === s.size) setTimeout(loop, 1); // flash write in loop()
    } else if (b[0] === 0x51) {
      if (s.active && s.len !== OTA_WINDOW && !(s.recv === s.size && s.len)) n32(0xe2, s.recv);
    } else if (b[0] === 0x45) {
      const ok = s.written === s.size && s.crc === s.crcWant;
      if (!ok) return notify([0xe3, s.crc === s.crcWant ? 2 : 1]);
      s.switched = true;
      notify([0x03]);
    } else if (b[0] === 0x41) {
      s.aborted++;
      s.active = false;
    }
  };
  return { s, write, subscribe: (f) => (s.listeners.push(f), () => (s.listeners = s.listeners.filter((x) => x !== f))) };
}

const firmware = (n, seed = 7) => {
  const b = new Uint8Array(n);
  let r = seed;
  for (let i = 0; i < n; i++) b[i] = (r = (r * 1103515245 + 12345) & 0x7fffffff) >> 16;
  return b;
};

test("a 820 KB firmware arrives intact, in 4 KB windows, with progress", async () => {
  const fw = firmware(820880);
  const dev = fakeSensor();
  const progress = [];
  const r = await sendFirmware(fw, { write: dev.write, subscribe: dev.subscribe, onProgress: (n) => progress.push(n) });
  assert.ok(dev.s.switched);
  assert.deepEqual(dev.s.flash, fw);
  assert.equal(progress.at(-1), fw.length);
  assert.equal(progress.length, Math.ceil(fw.length / OTA_WINDOW));
  assert.equal(r.resends, 0);
});

test("lost Bluetooth writes are resent from where the sensor says, and the result is still exact", async () => {
  const fw = firmware(100000, 3);
  const dev = fakeSensor({ drop: (i) => i % 97 === 0 });
  const r = await sendFirmware(fw, { write: dev.write, subscribe: dev.subscribe, askMs: 30 });
  assert.ok(dev.s.switched);
  assert.deepEqual(dev.s.flash, fw);
  assert.ok(r.resends > 0);
});

test("a small MTU (23) still works with tiny chunks", async () => {
  const fw = firmware(9000, 4);
  const dev = fakeSensor({ mtu: 23 });
  await sendFirmware(fw, { write: dev.write, subscribe: dev.subscribe });
  assert.deepEqual(dev.s.flash, fw);
});

test("a corrupted byte fails the check: the sensor keeps its old program, the app says so", async () => {
  const fw = firmware(20000, 5);
  const dev = fakeSensor({ flipByte: 12345 });
  await assert.rejects(sendFirmware(fw, { write: dev.write, subscribe: dev.subscribe }), /검사에 실패/);
  assert.equal(dev.s.switched, false);
  assert.equal(dev.s.aborted, 1);
});

test("a flash write failure and a silent sensor both stop cleanly with a message", async () => {
  const dev = fakeSensor({ failFlash: true });
  await assert.rejects(sendFirmware(firmware(9000), { write: dev.write, subscribe: dev.subscribe }), /쓰지 못했어요/);
  const silent = { write: async () => {}, subscribe: () => () => {} };
  await assert.rejects(sendFirmware(firmware(100), { ...silent, timeoutMs: 50 }), /답하지 않아요/);
});

test("the last chunk of a window lost: the app asks where the sensor is and carries on", async () => {
  const fw = firmware(3 * 4096 + 100, 6);
  // the 4096-byte window ends at chunk 23 with 177-byte chunks (4096 / 177 → 24 writes incl. 'S')
  const dev = fakeSensor({ drop: (i) => i === 25 });
  const r = await sendFirmware(fw, { write: dev.write, subscribe: dev.subscribe, askMs: 30 });
  assert.deepEqual(dev.s.flash, fw);
  assert.ok(r.resends >= 1);
});

/** The same sensor over a slow link: each write takes `write` ms, answers arrive `reply` ms later. */
function slowLink(dev, { write = 4, reply = 40 } = {}) {
  let line = Promise.resolve();
  return {
    write: (b) => (line = line.then(() => new Promise((r) => setTimeout(() => r(dev.write(b)), write)))),
    subscribe: (f) => dev.subscribe((v) => setTimeout(() => f(v), reply)),
  };
}

for (const reply of [10, 40, 90]) test(`one lost chunk on a slow link (${reply} ms) costs one resend, not the update`, async () => {
  const fw = firmware(40000);
  const dev = fakeSensor({ drop: (i) => i === 30 }); // in the middle of a window: many chunks follow it
  const r = await sendFirmware(fw, { ...slowLink(dev, { reply }) });
  assert.deepEqual(dev.s.flash, fw);
  assert.equal(dev.s.switched, true);
  assert.ok(r.resends <= 2, `${r.resends} resends`);
});

test("a window that takes longer to send than the answer timer is no failure", async () => {
  const fw = firmware(9000);
  const dev = fakeSensor();
  const r = await sendFirmware(fw, { ...slowLink(dev, { write: 12 }), askMs: 150 });
  assert.deepEqual(dev.s.flash, fw);
  assert.equal(r.resends, 0);
});
