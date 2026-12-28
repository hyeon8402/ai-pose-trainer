// Bluetooth update of the AI PT sensor (M5StickC Plus2), app side.
// Protocol: see the comment at the top of firmware/m5stick-imu/src/main.cpp.
//   'S' size crc32 → 0x01 maxChunk;  'D' offset bytes… (4 KB windows) → 0x02 written;
//   0xE2 expected = resend from there;  'Q' = where are you? (→ 0xE2, when a window's last
//   chunk was lost and the sensor is still waiting);  'E' → 0x03, the sensor restarts;  'A' = abort.
// Pure logic: the Bluetooth parts come in as two functions, so tests can use a fake sensor.

export const OTA_UUID = "6e5a1004-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
export const OTA_WINDOW = 4096;

let CRC_TABLE = null;
/** Standard CRC-32 (zlib / ESP32 ROM crc32_le). Pass the previous result to continue. */
export function crc32(bytes, crc = 0) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const get32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

const ERRORS = {
  0xe1: "센서가 업데이트를 시작하지 못했어요",
  0xe3: "받은 프로그램 검사에 실패했어요 (예전 프로그램 그대로예요)",
  0xe4: "센서에 쓰지 못했어요 (예전 프로그램 그대로예요)",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends `firmware` (Uint8Array) to the sensor.
 *   write(Uint8Array) → Promise   writes one value to the update characteristic
 *   subscribe(fn) → unsubscribe   fn(Uint8Array) on every notification from it
 *   onProgress(sentBytes, total)  optional
 * Resolves when the sensor says it switched to the new program (it then restarts),
 * rejects with a Korean message otherwise. Aborts the sensor's update on failure.
 */
export async function sendFirmware(firmware, { write, subscribe, onProgress = () => {}, timeoutMs = 8000, askMs = 1000, quietMs = 200 } = {}) {
  const size = firmware.length;
  const waiters = [];
  const unsubscribe = subscribe((v) => {
    const b = v instanceof Uint8Array ? v : new Uint8Array(v.buffer ?? v);
    for (const w of [...waiters]) w(b);
  });
  // wait for a notification that `pick` accepts (returns a value), or a sensor error
  const next = (pick, what, ms = timeoutMs) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(on), 1);
        reject(Object.assign(new Error(`센서가 답하지 않아요 (${what})`), { timeout: true }));
      }, ms);
      function on(b) {
        if (ERRORS[b[0]]) {
          clearTimeout(timer);
          waiters.splice(waiters.indexOf(on), 1);
          return reject(new Error(ERRORS[b[0]]));
        }
        const r = pick(b);
        if (r === undefined) return;
        clearTimeout(timer);
        waiters.splice(waiters.indexOf(on), 1);
        resolve(r);
      }
      waiters.push(on);
    });
  try {
    const started = next((b) => (b[0] === 0x01 ? b[1] | (b[2] << 8) : undefined), "시작");
    await write(new Uint8Array([0x53, ...u32(size), ...u32(crc32(firmware))]));
    const maxChunk = Math.max(16, await started);
    let offset = 0;
    let resends = 0;
    while (offset < size) {
      const windowEnd = Math.min(size, (Math.floor(offset / OTA_WINDOW) + 1) * OTA_WINDOW);
      // the sensor answers 0x02 once this window is in flash, or 0xE2 to resend from somewhere
      const pick = (b) => (b[0] === 0x02 ? { written: get32(b, 1) } : b[0] === 0xe2 ? { resend: get32(b, 1) } : undefined);
      let r = null; // the sensor's answer; it may come while still sending
      let failed = null;
      let heardAt = 0;
      const listen = (b) => {
        if (ERRORS[b[0]]) failed = ERRORS[b[0]];
        const v = pick(b);
        if (!v) return;
        heardAt = performance.now();
        if (r?.written === undefined) r = v;
      };
      waiters.push(listen);
      try {
        for (let o = offset; o < windowEnd && !r && !failed; o += maxChunk) {
          const chunk = firmware.subarray(o, Math.min(windowEnd, o + maxChunk));
          const msg = new Uint8Array(5 + chunk.length);
          msg[0] = 0x44;
          msg.set(u32(o), 1);
          msg.set(chunk, 5);
          await write(msg);
        }
        // a chunk was lost: every one already on its way gets its own "resend". Let them all
        // arrive, or they would be taken for the answer to the next window.
        while (r?.resend !== undefined && !failed && performance.now() - heardAt < quietMs) await sleep(quietMs / 4);
      } finally {
        waiters.splice(waiters.indexOf(listen), 1);
      }
      if (failed) throw new Error(failed);
      // then ask once where the sensor is. Also when no answer comes at all: the window's last
      // chunk may be lost
      const lost = r?.resend !== undefined;
      if (lost) r = null;
      for (let waited = 0; r === null; waited += askMs) {
        const answer = next(pick, "쓰기", askMs);
        if (lost || waited > 0) await write(new Uint8Array([0x51]));
        try {
          r = await answer;
        } catch (error) {
          if (!error.timeout || waited + askMs >= timeoutMs) throw error;
        }
      }
      if (r.resend !== undefined) {
        if (++resends > 20) throw new Error("연결이 불안정해서 업데이트를 멈췄어요 (예전 프로그램 그대로예요)");
        offset = r.resend;
        continue;
      }
      offset = r.written;
      onProgress(offset, size);
    }
    const done = next((b) => (b[0] === 0x03 ? true : undefined), "마무리");
    await write(new Uint8Array([0x45]));
    await done;
    return { size, resends };
  } catch (error) {
    try {
      await write(new Uint8Array([0x41]));
    } catch (_e) {}
    throw error;
  } finally {
    unsubscribe();
  }
}
