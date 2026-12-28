// Motion-sensor math for the AI PT sensor (M5StickC Plus2 on the wrist or the bar).
//
// The sensor sends raw accelerometer (g) and gyroscope (°/s) samples at 100 Hz.
// From those we work out:
//   - which way is up, whatever way the sensor is strapped on (gravity estimate:
//     gyro-propagated, pulled gently towards the accelerometer when the sensor is calm)
//   - vertical acceleration → vertical speed (integrated, reset to 0 whenever the
//     sensor is still, which removes drift — "zero-velocity update")
//   - reps: an eccentric (moving the other way) followed by a concentric (the lifting
//     direction) that travels far enough; for each rep its mean/peak lifting speed,
//     range of motion and timing, like a bar-speed (VBT) tracker
//
// Pure functions and a class with no browser APIs, so node --test can check it.

export const SVC_UUID = "6e5a1000-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
export const DATA_UUID = "6e5a1001-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
export const STATUS_UUID = "6e5a1002-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
export const CTRL_UUID = "6e5a1003-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
export const SAMPLE_MS = 10;
const G = 9.80665;

/**
 * One BLE notification → samples. DataView over:
 * u8 version, u8 n, u16 seq, u32 t0 ms, then n × 6 × i16 (ax ay az mg, gx gy gz 0.1°/s).
 */
export function parsePacket(view) {
  if (view.byteLength < 8 || view.getUint8(0) !== 1) return null;
  const n = view.getUint8(1);
  if (view.byteLength < 8 + n * 12) return null;
  const seq = view.getUint16(2, true);
  const t0 = view.getUint32(4, true);
  const samples = [];
  for (let i = 0; i < n; i++) {
    const o = 8 + i * 12;
    const r = (k) => view.getInt16(o + k * 2, true);
    samples.push({
      t: (t0 + i * SAMPLE_MS) / 1000,
      a: [r(0) / 1000, r(1) / 1000, r(2) / 1000],
      g: [r(3) / 10, r(4) / 10, r(5) / 10],
    });
  }
  return { seq, samples };
}

/** [battery %, charging, firmware version] */
/** Status from the sensor. From firmware 3 on also why it last started, uptime and drops. */
export function parseStatus(view) {
  const n = view.byteLength;
  return {
    battery: view.getUint8(0),
    charging: n > 1 && view.getUint8(1) === 1,
    fw: n > 2 ? view.getUint8(2) : 0,
    resetReason: n >= 10 ? view.getUint8(3) : null, // esp_reset_reason()
    uptime: n >= 10 ? view.getUint32(4, true) : null, // s since the sensor was switched on
    drops: n >= 10 ? view.getUint16(8, true) : null, // Bluetooth disconnects since then
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const n = norm(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export const DEFAULTS = {
  direction: 1, // +1: the lift is upward (press, squat, curl); -1: downward (pulldown, pushdown)
  moveSpeed: 0.08, // m/s — faster than this counts as moving
  minTravel: 0.08, // m — a concentric shorter than this is not a rep
  minConcentric: 0.2, // s
  stillGyro: 12, // °/s — calmer than this (and…)
  stillAcc: 0.03, // g — …accelerating less than this, for…)
  stillTime: 0.3, // s — …this long counts as still: speed is 0 there
  lowerStart: 0.006, // g — smoothed push the other way that marks the start of a lowering
  maxLower: 8, // s — a lowering longer than this is not timed
  // EXPERIMENTAL, off by default: sensor on a weight stack. A steady 3 s negative moves at
  // ~0.14 m/s with no acceleration, which reads as "still" (speed < 0.15) and loses the
  // lowering. With this on, "still" waits while the speed we have is still going down.
  // Only checked on simulated data (web/tests/recognition.test.mjs), not on a real stack.
  stackMode: false,
};

/**
 * Finds reps in a stream of (time, speed) — speed already signed so + is the lifting
 * direction. An eccentric (−) then a concentric (+) that travels far enough = one rep.
 */
export class RepDetector {
  constructor(o) {
    this.o = o;
    this.phase = "idle";
    this.ecc = null;
    this.con = null;
    this.z = 0;
    this.t = null;
    this.reps = [];
  }

  push(t, v) {
    const o = this.o;
    const dt = this.t === null ? 0 : t - this.t;
    this.t = t;
    this.z += v * dt;
    let done = null;
    if (this.phase !== "con" && v < -o.moveSpeed) {
      if (this.phase !== "ecc") this.ecc = { start: t };
      this.phase = "ecc";
    }
    if (v > o.moveSpeed && this.phase !== "con") {
      this.con = { start: t, sum: 0, n: 0, peak: 0, z0: this.z, eccTime: this.ecc ? t - this.ecc.start : null };
      this.phase = "con";
    }
    if (this.phase === "con") {
      this.con.sum += Math.max(0, v);
      this.con.n += 1;
      this.con.peak = Math.max(this.con.peak, v);
      if (v < o.moveSpeed * 0.4) {
        const time = t - this.con.start;
        const travel = this.z - this.con.z0;
        if (time >= o.minConcentric && travel >= o.minTravel) {
          done = {
            meanVelocity: this.con.sum / this.con.n,
            peakVelocity: this.con.peak,
            travelCm: travel * 100,
            concentric: time,
            eccentric: this.con.eccTime,
            at: t,
          };
          this.reps.push(done);
        }
        this.phase = "idle";
        this.ecc = this.con = null;
      }
    }
    return done;
  }
}

/**
 * Turns raw samples into vertical speed and reps.
 *
 * Accelerometer bias and small orientation errors make integrated speed drift. Two
 * fixes: speed is 0 whenever the sensor is still, and once a movement ends (still
 * again) its speed is re-worked with the drift spread evenly over it (it must end at 0),
 * and that movement's reps are counted again from the corrected speed. Reps show up
 * live as they happen and get their final numbers when the sensor rests (e.g. at the
 * top between reps, or at the end of the set).
 */
const MAX_SPEED = 4; // m/s: faster than any lift (jumps and snatches peak near 2.5–3)

export class ImuProcessor {
  constructor(options = {}) {
    this.o = { ...DEFAULTS, ...options };
    this.up = null;
    this.bias = 0; // accelerometer offset along "up", g
    this.rawAvg = null; // "up" reading averaged over ~0.3 s (calm = it stays put)
    this.reset();
  }

  reset() {
    // a new set must not inherit "the last set ended in a lift" (it would hide the first lowering)
    this.lifting = false;
    this.liftEnd = null;
    this.t = null;
    this.v = 0; // live vertical speed, m/s (+ = the lifting direction)
    this.vBase = 0; // its slow average during a movement (see push: long movements)
    this.vShown = 0; // v with that creep taken out
    this.calmFor = 0;
    this.still = true;
    this.ready = false; // has rested long enough since the last long movement (see push)
    this.movingFor = 0;
    this.seg = null; // samples of the movement going on: { t: [], a: [] }
    this.live = new RepDetector(this.o);
    this.final = []; // reps whose movement has ended (corrected numbers)
    this.pendingEcc = null; // a lowering that ended in a pause, waiting for its lift
    this.ref = null; // the pose of the first rest of the set: the start pose (see push)
    this.tilt = 0;
    this.accV = 0;
    this.aSm = 0; // smoothed acceleration along the lift, m/s²
    this.lowerAt = null; // when the latest lowering began (see push)
    this.lifts = []; // [{ at, lowerAt }] each lift's start and the lowering before it
  }

  /** Start counting a new set (keeps the orientation estimate). */
  startSet() {
    this.reset();
  }

  /** The set was ended by hand: close the movement going on as if it stopped here. */
  finish() {
    if (this.seg) this.settle();
    this.seg = null;
    this.v = 0;
    this.vBase = 0;
    this.vShown = 0;
    this.live = new RepDetector(this.o);
  }

  /** Reps so far: corrected ones, then the live ones of the movement still going on. */
  get reps() {
    return [...this.final, ...this.live.reps].map((r, i) => ({ ...r, n: i + 1 }));
  }

  /** Feed one sample { t (s), a [g], g [°/s] }. Returns "rep" when a live rep appears, "settled" when numbers were corrected. */
  push(s) {
    const o = this.o;
    const dt = this.t === null ? SAMPLE_MS / 1000 : Math.min(0.1, Math.max(0.001, s.t - this.t));
    this.t = s.t;
    const aN = norm(s.a);
    const gyroMag = norm(s.g);

    // 1. which way is up
    if (!this.up) this.up = unit(s.a);
    else {
      const w = s.g.map((x) => ((x * Math.PI) / 180) * dt);
      const c = cross(w, this.up);
      this.up = unit(this.up.map((x, i) => x - c[i]));
      const calm = Math.abs(aN - 1) < 0.05 && gyroMag < 30;
      const ua = unit(s.a);
      this.aFast ??= [...s.a];
      this.aSlow ??= [...s.a];
      // Resting (no turning, steady reading) but "up" is more than 5° off what the
      // accelerometer says: the turn was missed (Bluetooth lost the packets while the
      // sensor was being turned over, e.g. after calibration) — catch up in ~0.1 s
      // instead of drifting for seconds. Steady = the reading barely changes (any offset).
      // steady: a 0.05 s average of the reading sits on its 0.3 s average (noise averaged out)
      const steadyA = Math.hypot(...this.aFast.map((x, i) => x - this.aSlow[i])) < 0.02;
      const off = Math.acos(Math.max(-1, Math.min(1, dot(this.up, ua))));
      const k = gyroMag < 8 && steadyA && off > (5 * Math.PI) / 180 ? 0.1 : calm ? 0.02 : 0.002;
      this.up = unit(this.up.map((x, i) => x * (1 - k) + ua[i] * k));
    }
    this.aFast = this.aFast ? this.aFast.map((x, i) => x + (s.a[i] - x) * Math.min(1, dt / 0.05)) : [...s.a];
    this.aSlow = this.aSlow ? this.aSlow.map((x, i) => x + (s.a[i] - x) * Math.min(1, dt / 0.3)) : [...s.a];
    this.tilt = this.ref ? (Math.acos(Math.max(-1, Math.min(1, dot(this.up, this.ref)))) * 180) / Math.PI : 0;

    // 2. vertical acceleration (m/s², + = lifting direction) and stillness
    // the accelerometer reads a little off (offset of a few hundredths of a g): learn
    // that offset whenever the sensor rests, and take it away.
    const raw = dot(s.a, this.up) - 1;
    // The offset is learned while still, and "still" needs the reading near 0 after the
    // offset — so a chip whose offset is over stillAcc (0.03 g; they read up to ±0.06 g off,
    // and the part along "up" changes when the sensor turns) was never still, never learned
    // it and counted nothing (or flickered in and out when the offset sat near 0.03 g). So
    // also: a reading that holds steady with no rotation for stillTime × 3 (0.9 s) is a
    // rest, whatever it reads — learn the offset right there. (0.9 s of calm was already
    // always a rest; this only stops the offset from hiding it.)
    // (compared on a 0.05 s average so sensor noise alone doesn't break "steady")
    this.rawAvg = this.rawAvg === null ? raw : this.rawAvg + (raw - this.rawAvg) * Math.min(1, dt / 0.3);
    this.rawFast = this.rawFast == null ? raw : this.rawFast + (raw - this.rawFast) * Math.min(1, dt / 0.05);
    const steady = gyroMag < o.stillGyro && Math.abs(this.rawFast - this.rawAvg) < o.stillAcc / 2;
    this.steadyFor = steady ? (this.steadyFor ?? 0) + dt : 0;
    if (this.steadyFor >= o.stillTime * 3 && this.calmFor < o.stillTime * 3) {
      this.bias = this.rawAvg;
      this.calmFor = Math.max(this.calmFor, o.stillTime * 3); // it has been resting all along
    }
    const aUp = (raw - this.bias) * G * o.direction;
    this.accV = aUp / G;
    // A slow, steady lowering (a 3 s negative on a weight stack, with no rotation at all)
    // has almost no acceleration in the middle, so it reads like standing still and its
    // speed is reset to 0 there: the rep is still counted from the lift, but its
    // lowering time would be lost. So remember when the lowering began — the small
    // push the other way at its start — and time the negative from there to the lift.
    this.aSm += (aUp - this.aSm) * Math.min(1, dt / 0.1);
    // (not the slowing-down at the end of a lift, which pushes the same way: wait a moment after it)
    if (this.aSm < -o.lowerStart * G && this.lowerAt === null && !this.lifting && s.t - (this.liftEnd ?? -1e9) > 0.6) this.lowerAt = s.t;
    if (this.lowerAt !== null && s.t - this.lowerAt > o.maxLower) this.lowerAt = null;
    const calmNow = gyroMag < o.stillGyro && Math.abs(aUp) < o.stillAcc * G;
    this.calmFor = calmNow ? this.calmFor + dt : 0;
    const wasStill = this.still;
    // calm accelerometer alone can't tell "still" from "moving at a steady speed", so a
    // short calm only counts when the speed we have is small; a long calm always counts
    this.still = this.calmFor >= o.stillTime * 3 || (this.calmFor >= o.stillTime && Math.abs(this.v) < 0.15);
    if (o.stackMode && this.still && this.v < -0.05 && this.seg && s.t - this.seg.t[0] < o.maxLower) {
      this.still = false; // experimental (see DEFAULTS.stackMode): still lowering, not resting
    }

    // ready: the speed starts from a real rest. Strapping the sensor on, walking or swinging
    // the arm drifts the speed estimate, and only a rest of about 1 s (stillTime × 3, or
    // 0.3 s while the speed is already near 0) resets it — the brace before the first rep
    // usually is that rest. Without it the first reps read up to ~25 % slow (counts are fine).
    this.movingFor = this.still ? 0 : this.movingFor + dt;
    if (this.still) this.ready = true;
    // before the first rep 2 s of moving (strapping on, walking to the bar) drifts it; during
    // a set only a long movement does (a touch-and-go set has no rest at all)
    else if (this.movingFor > (this.final.length || this.live.reps.length ? 6 : 2)) this.ready = false;

    // the start pose: where the sensor rests before the set's first rep; tilt = how far it
    // has turned from there (speed itself always runs along gravity, the true up)
    if (this.still && !this.ref && !this.final.length && !this.live.reps.length) this.ref = [...this.up];

    let event = null;
    if (this.still) {
      this.bias += (raw - this.bias) * 0.05;
      if (!wasStill && this.seg) event = this.settle();
      this.v = 0;
      this.vBase = 0;
      this.vShown = 0;
      this.seg = null;
      this.live = new RepDetector(o);
    } else {
      if (!this.seg) this.seg = { t: [], a: [] };
      this.seg.t.push(s.t);
      this.seg.a.push(aUp);
      this.v += aUp * dt;
      // A long movement with no rest (touch-and-go) drifts: its speed creeps away from 0
      // and the live count stops (the lift never reads as a lift). From 2 s into a
      // movement, count on the speed minus its slow average (~1.5 s), which takes the
      // creep out; the numbers are redone properly when the movement ends (settle).
      const moveDur = s.t - this.seg.t[0];
      this.vBase += (this.v - this.vBase) * Math.min(1, dt / 1.5);
      const w = Math.max(0, Math.min(1, (moveDur - 2) / 2));
      this.vShown = this.v - w * this.vBase; // what the live count sees: also what the graph and the live number show
      if (Math.abs(this.vShown) > MAX_SPEED) {
        // no lift goes this fast: the estimate has run away (the sensor was turned over or
        // shaken, e.g. during calibration). Drop this movement instead of carrying a huge
        // speed into the set — it would take seconds of rest to come back from.
        // (Judged on the speed with the creep taken out: the raw one passes 4 m/s by itself
        // late in a long set, and that used to throw away every rep counted so far —
        // 2026-12-19 08:42, 16 bench reps shown as 4.)
        this.v = 0;
        this.vBase = 0;
        this.vShown = 0;
        this.seg = null;
        this.live = new RepDetector(o);
        this.calmFor = 0;
        this.lost = (this.lost ?? 0) + 1;
      } else if (this.live.push(s.t, this.vShown)) event = "rep";
    }
    // lifting now: the next push the other way starts the next lowering
    const wasLifting = this.lifting;
    this.lifting = !this.still && this.v > o.moveSpeed;
    if (wasLifting && !this.lifting) {
      this.lowerAt = null;
      this.liftEnd = s.t;
    }
    if (this.lifting && !wasLifting) this.lifts.push({ at: s.t, lowerAt: this.lowerAt });
    for (const r of this.final) this.fillLower(r);
    for (const r of this.live.reps) this.fillLower(r);
    return event;
  }

  /** A rep whose lowering was not seen in its speed gets it from when the lowering began. */
  fillLower(r) {
    if (r.lowerFilled) return;
    const start = r.at - r.concentric;
    // the lift this rep belongs to: the one that began closest to the rep's start
    let lift = null;
    for (const l of this.lifts) if (!lift || Math.abs(l.at - start) < Math.abs(lift.at - start)) lift = l;
    if (!lift || Math.abs(lift.at - start) > 0.6) return;
    r.lowerFilled = true;
    const from = lift.lowerAt;
    if (from == null || start <= from || start - from > this.o.maxLower) return;
    // the speed only saw part of a slow lowering (or none of it): use when it began
    if (r.eccentric == null || start - from > r.eccentric) r.eccentric = start - from;
  }

  /** A movement just ended: redo its speed without drift and recount its reps. */
  settle() {
    const { t, a } = this.seg;
    const n = t.length;
    if (n < 5) return null;
    const v = new Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      acc += a[i] * (i ? t[i] - t[i - 1] : SAMPLE_MS / 1000);
      v[i] = acc;
    }
    const span = t[n - 1] - t[0] || 1;
    const drift = v[n - 1] / span; // it ended still, so the true speed there is 0
    const det = new RepDetector(this.o);
    let vv = v.map((x, i) => x - drift * (t[i] - t[0]));
    // A long movement with no rest (touch-and-go, 20 s+): one straight drift line over all of
    // it is not enough — the drift bends, and a set ended by hand mid-movement (finish) or a
    // rack at the end tilts the whole line: real 10-rep bench went 10 → 7 at the end
    // (GPT review 10 §13). If the movement repeats, take out its average over one rep cycle
    // (a full rep goes down and comes back up, so its true average speed is about 0).
    if (span > LONG_MOVE) vv = removeCycleMean(t, vv);
    for (let i = 0; i < n; i++) det.push(t[i], vv[i]);
    det.push(t[n - 1] + 0.01, 0); // close a concentric that ran into the stop
    // a pause at the bottom splits the lowering and the lifting into two movements:
    // give the lifting rep the lowering time that came just before it
    for (const r of det.reps) {
      const start = r.at - r.concentric;
      if (r.eccentric == null && this.pendingEcc && start - this.pendingEcc.end < 1.5) r.eccentric = this.pendingEcc.dur;
    }
    this.pendingEcc = det.phase === "ecc" && det.ecc ? { dur: t[n - 1] - det.ecc.start, end: t[n - 1] } : null;
    // A rep counted live but too short for the corrected numbers (a deliberately low press:
    // under minTravel) used to vanish here, so 16 pressed showed 16 and then 15. Keep it, marked
    // shallow, when the corrected speed does show a small lift at that moment (2026-12-19).
    const kept = [...det.reps];
    // only inside a real run of reps (a long movement with full reps around it): a lone wobble
    // that the correction removes should stay removed
    if (span > LONG_MOVE && det.reps.length >= 3) {
      // where to look: only where the live count had a rep. (Also filling holes in the rhythm was
      // tried: it brought back a rack movement in the 04:30 ten-rep recording, so not done.)
      const spots = this.live.reps.filter((l) => !det.reps.some((r) => Math.abs(r.at - l.at) < 0.9)).map((l) => l.at);
      if (spots.length) {
        const soft = new RepDetector({ ...this.o, minTravel: SHALLOW_MIN, moveSpeed: this.o.moveSpeed / 2 });
        for (let i = 0; i < n; i++) soft.push(t[i], vv[i]);
        soft.push(t[n - 1] + 0.01, 0);
        const free = soft.reps.filter((r) => !det.reps.some((d) => r.at > d.at - d.concentric - 0.2 && r.at - r.concentric < d.at + 0.2));
        for (const at of spots) {
          const near = free.filter((r) => !r.used && Math.abs(r.at - at) < 1.2).sort((x, y) => y.travelCm - x.travelCm)[0];
          if (!near) continue;
          near.used = true;
          const { used, ...rep } = near;
          kept.push({ ...rep, shallow: true });
        }
        kept.sort((x, y) => x.at - y.at);
      }
    }
    this.final.push(...kept);
    return "settled";
  }

  /** Numbers for the set so far. */
  summary() {
    return summarizeReps(this.reps);
  }
}

/** A set in numbers. */
export function summarizeReps(r) {
  if (!r.length) return { reps: 0 };
  // speed numbers come from the full reps (a shallow one is slow by design, not by fatigue)
  const full = r.filter((x) => !x.shallow);
  const v = (full.length ? full : r).map((x) => x.meanVelocity);
  const best = Math.max(...v);
  return {
    reps: r.length,
    shallow: r.length - full.length,
    meanVelocity: v.reduce((a, b) => a + b, 0) / v.length,
    bestVelocity: best,
    lastVelocity: v[v.length - 1],
    velocityLoss: best > 0 ? Math.round(((best - v[v.length - 1]) / best) * 100) : 0,
    avgTravelCm: r.reduce((a, x) => a + x.travelCm, 0) / r.length,
  };
}

const SHALLOW_MIN = 0.03; // m — a live-counted rep that settles shorter than minTravel but longer than this stays, marked shallow
const LONG_MOVE = 4; // s — a movement longer than this gets the per-cycle correction in settle

/**
 * The rep cycle of a repeating movement, from the speed's autocorrelation (first clear peak
 * between 1.2 and 6 s); null when it does not repeat clearly.
 */
export function cyclePeriod(t, v) {
  const n = v.length;
  if (n < 50) return null;
  const dt = (t[n - 1] - t[0]) / (n - 1);
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const x = v.map((y) => y - mean);
  const ac = (lag) => {
    let s = 0, a = 0, b = 0;
    for (let i = 0; i + lag < n; i++) {
      s += x[i] * x[i + lag];
      a += x[i] * x[i];
      b += x[i + lag] * x[i + lag];
    }
    return s / Math.sqrt(a * b || 1);
  };
  const lo = Math.round(1.2 / dt), hi = Math.min(Math.round(6 / dt), Math.floor(n / 2));
  let best = null;
  let prev = ac(lo - 1), cur = ac(lo);
  for (let lag = lo; lag < hi; lag++) {
    const next = ac(lag + 1);
    if (cur > prev && cur >= next && cur > 0.3 && (!best || cur > best.r + 0.1)) {
      best = { lag, r: cur };
      break; // the first clear peak is one cycle (later ones are its multiples)
    }
    prev = cur;
    cur = next;
  }
  return best ? best.lag * dt : null;
}

/** Speed minus its centred average over one rep cycle (tapered to nothing at both ends). */
export function removeCycleMean(t, v) {
  const W = cyclePeriod(t, v);
  if (!W) return v;
  const n = v.length;
  const out = new Array(n);
  let lo = 0, hi = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    while (hi < n && t[hi] <= t[i] + W / 2) sum += v[hi++];
    while (t[lo] < t[i] - W / 2) sum -= v[lo++];
    const base = sum / (hi - lo);
    // near the ends the window is cut short (and the speed there is known: ~0 at the rest)
    const k = Math.min(1, (t[i] - t[0]) / (W / 2), (t[n - 1] - t[i]) / (W / 2));
    out[i] = v[i] - base * k;
  }
  return out;
}

/** Raw samples → CSV text (for sending a recorded set to be looked at). */
export function samplesCsv(samples, meta = null) {
  // meta (GPT review 10 §15): "# key=value" lines first, so a set can be replayed exactly as
  // the app counted it — the samples from before the set too, the set's start/end on the
  // sensor's clock, the calibration and settings. Readers skip lines starting with "#".
  const lines = meta ? Object.entries(meta).map(([k, v]) => `# ${k}=${typeof v === "object" ? JSON.stringify(v) : v}`) : [];
  lines.push("t_s,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps");
  for (const s of samples) lines.push([s.t.toFixed(3), ...s.a.map((x) => x.toFixed(3)), ...s.g.map((x) => x.toFixed(1))].join(","));
  return lines.join("\n");
}

/**
 * Which reps of a set to mark "얕음" (shallow): the ones the correction kept as short lifts, and —
 * once the set is over (`done`) — the ones that travelled much less than the set's full reps.
 * "Full" is the upper quarter of the travels, not the middle: when the last third of a set is
 * done short on purpose, the middle rep is already one of the short ones.
 */
export function shallowTest(reps, done = true) {
  const travels = reps.filter((r) => !r.shallow).map((r) => r.travelCm).sort((a, b) => a - b);
  const full = travels.length ? travels[Math.floor((travels.length - 1) * 0.75)] : 0;
  return (r) => Boolean(r.shallow || (done && travels.length >= 4 && r.travelCm < full * 0.65));
}
