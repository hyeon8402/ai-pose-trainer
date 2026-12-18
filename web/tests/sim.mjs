// Simulated IMU for tests: a sensor following a rotation R(t) and a path p(t), with noise and
// offsets, sampled at 100 Hz like the AI PT sensor. Used by thigh.test.mjs and calib.test.mjs.

export const D2R = Math.PI / 180;
export const mul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
export const T = (A) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[j][i]));
export const mv = (A, v) => A.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
export const rotX = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
export function rotAxis([x, y, z], a) {
  const n = Math.hypot(x, y, z);
  [x, y, z] = [x / n, y / n, z / n];
  const c = Math.cos(a), s = Math.sin(a), C = 1 - c;
  return [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]];
}
export function rng(seed) {
  let r = seed;
  return () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
}

/** R(t): world-from-sensor rotation, p(t): sensor position (m). World z = up. */
export function simulate(R, p, dur, { seed = 1, noise = 0.01, gyroNoise = 0.8, gyroBias = [1.5, -1, 0.7] } = {}) {
  const rand = rng(seed);
  const h = 0.01;
  const out = [];
  for (let k = 0; k * h <= dur; k++) {
    const t = k * h;
    const acc = [0, 1, 2].map((i) => (p(t + h)[i] - 2 * p(t)[i] + p(t - h)[i]) / (h * h));
    const f = [acc[0] / 9.80665, acc[1] / 9.80665, 1 + acc[2] / 9.80665]; // what an accelerometer feels, g
    const Rt = R(t);
    const a = mv(T(Rt), f).map((x) => x + rand() * noise);
    // gyro: the small rotation from t to t+h, in sensor coordinates
    const dR = mul(T(Rt), R(t + h));
    const w = [(dR[2][1] - dR[1][2]) / 2 / h, (dR[0][2] - dR[2][0]) / 2 / h, (dR[1][0] - dR[0][1]) / 2 / h];
    const g = w.map((x, i) => x / D2R + gyroBias[i] + rand() * gyroNoise);
    out.push({ t, a, g });
  }
  return out;
}

