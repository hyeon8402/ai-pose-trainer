// Sensor calibration for the AI PT sensor (M5StickC Plus2 / MPU6886-class IMU).
//
// Every chip reads a little off: the accelerometer by up to ~±0.06 g per axis and ±3 % in
// scale, the gyroscope by a few °/s. Simulations (web/tests/thigh.test.mjs) show what that
// costs: wrist speed −26..+8 % on a bad chip, thigh depth 3–6° off on a typical one.
//
//  1. Six-face calibration, once per sensor: lay it on a table on each of its 6 faces for
//     a moment. On face +x the x axis reads (1 g × scale + offset), on face −x
//     (−1 g × scale + offset), so offset = (plus + minus) / 2 and scale = (plus − minus) / 2.
//     Kept on the phone per sensor (localStorage), applied to every sample after that.
//  2. Gyro offset, automatic: whenever the sensor rests (gyro and accelerometer steady for
//     1 s) its gyro reading is the offset; it is learned slowly and taken away.
//  3. The start pose is the reference: each mode measures from the pose the set starts in
//     (thigh: standing = 0°; wrist: the rest before the first rep = speed 0, position 0).
//
// Pure functions and classes with no browser APIs except the load/save helpers.

const AXES = ["x", "y", "z"];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const norm = (a) => Math.hypot(a[0], a[1], a[2]);

export const FACES = [
  { key: "+z", label: "화면이 위로", axis: 2, sign: 1 },
  { key: "-z", label: "화면이 아래로", axis: 2, sign: -1 },
  { key: "+x", label: "긴 옆면 ①", axis: 0, sign: 1 },
  { key: "-x", label: "긴 옆면 ② (반대쪽)", axis: 0, sign: -1 },
  { key: "+y", label: "세워서 ①", axis: 1, sign: 1 },
  { key: "-y", label: "세워서 ② (거꾸로)", axis: 1, sign: -1 },
];

export const CAL_LIMITS = { offset: 0.2, scale: [0.9, 1.1], gyro: 20 };

/**
 * Collects the six faces. Feed samples { t, a [g], g [°/s] }; when the sensor has rested
 * HOLD_S on a face it has not had yet, that face is captured.
 * push() returns null, "holding" (resting, counting), "captured" or "same" (a face already done).
 */
export class FaceCalibrator {
  constructor({ holdS = 1.2, gyroSteady = 1.5, accSteady = 0.01 } = {}) {
    this.o = { holdS, gyroSteady, accSteady };
    this.faces = {}; // key -> { a: [3], g: [3], n }
    this.win = [];
    this.current = null; // the face the sensor lies on now (key) or null
    this.progress = 0; // 0..1 of the hold on the current face
  }

  get done() {
    return FACES.every((f) => this.faces[f.key]);
  }

  push(s) {
    const a = s.a;
    // which face: one axis carries most of gravity
    let axis = 0;
    for (let i = 1; i < 3; i++) if (Math.abs(a[i]) > Math.abs(a[axis])) axis = i;
    const n = norm(a);
    const onFace = Math.abs(a[axis]) > 0.85 * n && n > 0.8 && n < 1.2;
    const key = onFace ? `${a[axis] > 0 ? "+" : "-"}${AXES[axis]}` : null;
    if (key !== this.current) {
      this.current = key;
      this.win = [];
    }
    if (!key) return (this.progress = 0), null;
    this.win.push(s);
    // keep the last holdS seconds; steady = small spread of both sensors over the window
    while (this.win.length && this.win[0].t < s.t - this.o.holdS) this.win.shift();
    const span = this.win.length > 1 ? s.t - this.win[0].t : 0;
    const spread = (get, i) => {
      const xs = this.win.map((w) => get(w)[i]);
      return Math.max(...xs) - Math.min(...xs);
    };
    const steady = [0, 1, 2].every((i) => spread((w) => w.a, i) < this.o.accSteady * 4 && spread((w) => w.g, i) < this.o.gyroSteady * 4);
    if (!steady) {
      this.win = [s];
      this.progress = 0;
      return null;
    }
    this.progress = Math.min(1, span / (this.o.holdS * 0.95));
    if (span < this.o.holdS * 0.95) return "holding";
    if (this.faces[key]) return "same";
    this.faces[key] = {
      a: [0, 1, 2].map((i) => mean(this.win.map((w) => w.a[i]))),
      g: [0, 1, 2].map((i) => mean(this.win.map((w) => w.g[i]))),
      n: this.win.length,
    };
    return "captured";
  }

  /** { offset, scale, gyroBias } once all six faces are in, else null. Throws if implausible. */
  result() {
    return this.done ? solveCalibration(this.faces) : null;
  }
}

/** From the six faces' mean readings: per-axis accelerometer offset (g) and scale, gyro offset (°/s). */
export function solveCalibration(faces) {
  const offset = [];
  const scale = [];
  for (let i = 0; i < 3; i++) {
    const plus = faces[`+${AXES[i]}`].a[i];
    const minus = faces[`-${AXES[i]}`].a[i];
    offset.push((plus + minus) / 2);
    scale.push((plus - minus) / 2);
  }
  const gyroBias = [0, 1, 2].map((i) => mean(FACES.map((f) => faces[f.key].g[i])));
  const cal = { offset, scale, gyroBias, at: Date.now() };
  const bad = checkCalibration(cal);
  if (bad) throw new Error(bad);
  return cal;
}

/** A reason the calibration looks wrong (Korean), or null. */
export function checkCalibration(cal) {
  if (!cal || ![cal.offset, cal.scale, cal.gyroBias].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) return "캘리브레이션 값이 비었어요";
  if (cal.offset.some((x) => Math.abs(x) > CAL_LIMITS.offset)) return "가속도 오차가 너무 커요 (0.2g 넘음). 면을 제대로 눕혔는지 확인하고 다시 해 주세요";
  if (cal.scale.some((x) => x < CAL_LIMITS.scale[0] || x > CAL_LIMITS.scale[1])) return "가속도 배율이 이상해요 (±10% 넘음). 다시 해 주세요";
  if (cal.gyroBias.some((x) => Math.abs(x) > CAL_LIMITS.gyro)) return "자이로 오차가 너무 커요. 움직이지 않게 놓고 다시 해 주세요";
  return null;
}

/**
 * Applies the six-face calibration and learns the gyro offset by itself while resting.
 * apply(sample) → corrected { t, a, g }.
 */
export class Corrector {
  constructor(cal = null, { restS = 1, rate = 0.01 } = {}) {
    this.cal = cal;
    this.o = { restS, rate };
    this.gyroBias = cal ? [...cal.gyroBias] : [0, 0, 0];
    this.win = [];
    this.restFor = 0;
    this.t = null;
  }

  setCalibration(cal) {
    this.cal = cal;
    if (cal) this.gyroBias = [...cal.gyroBias];
  }

  apply(s) {
    const c = this.cal;
    const a = c ? s.a.map((x, i) => (x - c.offset[i]) / c.scale[i]) : [...s.a];
    // gyro offset: learn it while the sensor rests (steady readings, slow turning at most)
    const dt = this.t === null ? 0.01 : Math.min(0.1, Math.max(0.001, s.t - this.t));
    this.t = s.t;
    this.win.push(s);
    while (this.win.length && this.win[0].t < s.t - 0.5) this.win.shift();
    const spread = (get, i) => {
      const xs = this.win.map((w) => get(w)[i]);
      return Math.max(...xs) - Math.min(...xs);
    };
    // Resting = every reading steady for 0.5 s. That alone used to need the corrected gyro
    // under 8 °/s too, so an uncalibrated chip with a bigger offset (they can read tens of °/s
    // off) never looked like resting and never learned it: on a table it read "moving"
    // forever (2026-12-19). A body-worn sensor can't turn that fast that steadily with no
    // change in the accelerometer, so a steady rest that reads far off is the offset itself.
    const steady = this.win.length > 5 && [0, 1, 2].every((i) => spread((w) => w.g, i) < 3 && spread((w) => w.a, i) < 0.03);
    const off = norm(s.g.map((x, i) => x - this.gyroBias[i]));
    this.restFor = steady && off < 300 ? this.restFor + dt : 0;
    if (this.restFor >= this.o.restS) {
      if (off > 8) {
        // far off: take the 0.5 s average at once (slow learning would keep it "moving" for seconds)
        this.gyroBias = [0, 1, 2].map((i) => this.win.reduce((sum, w) => sum + w.g[i], 0) / this.win.length);
      } else this.gyroBias = this.gyroBias.map((b, i) => b + (s.g[i] - b) * this.o.rate);
    }
    return { t: s.t, a, g: s.g.map((x, i) => x - this.gyroBias[i]) };
  }
}

// ---- kept on the phone, per sensor ----------------------------------------------------
const KEY = "ai-pose-trainer.sensorCal.";
export function loadCal(id, storage = globalThis.localStorage) {
  try {
    const cal = JSON.parse(storage.getItem(KEY + id) || "null");
    return checkCalibration(cal) ? null : cal;
  } catch (_e) {
    return null;
  }
}
export function saveCal(id, cal, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY + id, JSON.stringify(cal));
    return true;
  } catch (_e) {
    return false;
  }
}
export function clearCal(id, storage = globalThis.localStorage) {
  try {
    storage.removeItem(KEY + id);
  } catch (_e) {}
}
