// Thigh mode for the AI PT sensor: the M5StickC Plus2 strapped on the thigh, above the knee.
//
// The thigh barely moves up and down there (the hips drop, the knee stays), so the wrist
// mode's vertical speed does not work. What the thigh does is ROTATE: from about vertical
// when standing to horizontal at parallel. So this measures the thigh's angle from where it
// was while standing, from gravity (accelerometer) and rotation (gyroscope):
//   0° = standing, about 90° = thigh parallel to the floor, more = deeper.
// Per rep: depth (deepest angle), lowering time, pause at the bottom, standing-up time and
// standing-up speed (°/s, its drop over the set = fatigue, like bar speed loss).
//
// No "hold still for a second" step: the standing reference is learned by itself
//   - the first moment the sensor is fairly calm (0.2 s) — e.g. bracing under the bar,
//   - refined at every top (calm and near the reference),
//   - and moved after a long calm somewhere else (REREF_S: sat down on a bench, then stood
//     up again for the next set — the first calm stance after that becomes the reference).
// The sensor may be strapped on in any orientation.
//
// Pure functions and classes with no browser APIs, so node --test can check them.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const n = norm(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angleDeg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI;

export const THIGH_DEFAULTS = {
  topZone: 15, // ° from the standing reference: closer than this is "at the top"
  downAt: 45, // ° a rep must reach to count
  halfAt: 30, // ° deeper than this but not downAt: a shallow attempt (shown, not counted)
  minRepS: 0.6, // s, top → top
  calmGyro: 25, // °/s
  calmAcc: 0.08, // g off 1 g
  readyS: 0.2, // s of calm before the first reference is taken
  refineS: 0.3, // s of calm at the top before the reference is refined
  rerefS: 4, // s of calm away from the top: that is the new standing reference
  parallel: 85, // ° from standing: "parallel" (the standing thigh leans a little)
};

/** Words for a depth angle (thigh rotation from standing). */
export function depthWord(deg, o = THIGH_DEFAULTS) {
  if (deg == null) return "-";
  if (deg >= o.parallel) return "평행 이상";
  if (deg >= o.parallel - 15) return "조금 얕음";
  return "얕음";
}

export class ThighProcessor {
  constructor(options = {}) {
    this.o = { ...THIGH_DEFAULTS, ...options };
    this.up = null; // gravity "up" in sensor coordinates
    this.reset();
  }

  /** New set: forget reps and the reference (it is learned again at the next calm stance). */
  reset() {
    this.t = null;
    this.ref = null;
    this.angle = 0; // thigh rotation from standing, °
    this.rate = 0; // °/s, + = going down
    this.calmFor = 0;
    this.state = "top";
    this.cur = null;
    this.top = null; // while at the top: { min, firstNear, lastNear, since, rep }
    this.reps = []; // counted
    this.attempts = []; // every excursion: { full, depth, ... }
    this.rerefs = 0;
  }

  startSet() {
    this.reset();
  }

  /** End of the set: settle the last rep's numbers. */
  finish() {
    if (this.top?.rep) this._settle(this.top);
  }

  get ready() {
    return this.ref !== null;
  }

  /** Feed one sample { t (s), a [g], g [°/s] }. Returns "ready", "rep", "half", "reref" or null. */
  push(s) {
    const o = this.o;
    const dt = this.t === null ? 0.01 : Math.min(0.1, Math.max(0.001, s.t - this.t));
    this.t = s.t;
    const aN = norm(s.a);
    const off = Math.abs(aN - 1);
    const gyroMag = norm(s.g);

    // 1. which way is up in sensor coordinates: follow the rotation, pull towards the
    //    accelerometer (more when it reads about 1 g: then it is mostly gravity)
    if (!this.up) this.up = unit(s.a);
    else {
      const w = s.g.map((x) => ((x * Math.PI) / 180) * dt);
      const c = cross(w, this.up);
      this.up = unit(this.up.map((x, i) => x - c[i]));
      const k = off < 0.05 ? 0.05 : off < 0.15 ? 0.01 : 0;
      const ua = unit(s.a);
      this.up = unit(this.up.map((x, i) => x * (1 - k) + ua[i] * k));
    }
    const calm = gyroMag < o.calmGyro && off < o.calmAcc;
    this.calmFor = calm ? this.calmFor + dt : 0;

    // 2. the standing reference
    let event = null;
    if (!this.ref) {
      if (this.calmFor >= o.readyS) {
        this.ref = [...this.up];
        event = "ready";
      } else return null;
    }
    const prev = this.angle;
    this.angle = angleDeg(this.up, this.ref);
    this.rate = (this.angle - prev) / dt;
    if (calm && this.angle < o.topZone && this.calmFor >= o.refineS) {
      this.ref = unit(this.ref.map((x, i) => x * 0.98 + this.up[i] * 0.02));
    } else if (this.calmFor >= o.rerefS && this.angle >= o.topZone) {
      // calm for long away from the top: sat down / stood differently — start over from here
      this.ref = [...this.up];
      this.angle = 0;
      this.state = "top";
      this.cur = null;
      this.rerefs += 1;
      this.calmFor = 0;
      return "reref";
    }

    // 3. reps: leave the top → deepest point (and how long it stayed there) → back at the top.
    // Tempo runs from 3° off the top (its lowest angle) to 3° off the bottom and back, so
    // the slow start and finish of each move are included; the rep appears live when the
    // thigh comes back past topZone and its standing-up time is settled at the top.
    const a = this.angle;
    if (this.state === "top") {
      const tp = (this.top ??= { min: a, trace: [], lastNear: s.t, since: s.t, rep: null });
      if (tp.rep) tp.trace.push([s.t, a]);
      if (a < tp.min) tp.min = a;
      if (a <= tp.min + 3) tp.lastNear = s.t;
      if (tp.rep && (a > o.topZone || s.t - tp.since > 1.5)) {
        this._settle(tp);
        if (!event) event = "settled";
      }
      if (a > o.topZone) {
        this.state = "moving";
        this.cur = { leaveT: tp.lastNear, trace: [[s.t, a]] };
        this.top = null;
      }
      return event;
    }
    const c = this.cur;
    c.trace.push([s.t, a]);
    if (a >= o.topZone) return event;
    this.state = "top";
    this.cur = null;
    const tr = c.trace;
    const depth = Math.max(...tr.map((x) => x[1]));
    // "at the bottom" = within 3° of the deepest point
    const deep = tr.filter((x) => x[1] >= depth - 3);
    const bottomStart = deep[0][0];
    const bottomEnd = deep[deep.length - 1][0];
    // fastest standing-up speed over 0.1 s windows
    let peakUp = 0;
    for (let i = 0, j = 0; i < tr.length; i++) {
      if (tr[i][0] <= bottomEnd) continue;
      while (tr[j][0] < tr[i][0] - 0.1) j++;
      if (tr[i][0] - tr[j][0] >= 0.05) peakUp = Math.max(peakUp, (tr[j][1] - tr[i][1]) / (tr[i][0] - tr[j][0]));
    }
    const concentric = s.t - bottomEnd;
    const rep = {
      depth,
      eccentric: bottomStart - c.leaveT,
      pause: bottomEnd - bottomStart,
      concentric, // settled at the top (see _settle)
      upSpeed: (depth - o.topZone) / Math.max(0.05, concentric), // °/s, mean while standing up
      peakUpSpeed: peakUp,
      bottomEnd,
      at: s.t,
      full: depth >= o.downAt && s.t - c.leaveT >= o.minRepS,
    };
    if (!rep.full && !(depth >= o.halfAt && s.t - c.leaveT >= o.minRepS)) return event;
    this.attempts.push(rep);
    this.top = { min: a, trace: [[s.t, a]], lastNear: s.t, since: s.t, rep };
    if (rep.full) {
      this.reps.push(rep);
      rep.n = this.reps.length;
      return "rep";
    }
    return "half";
  }

  /** The thigh is back at the top: the standing-up time runs to where it got (3° off its lowest). */
  _settle(tp) {
    const r = tp.rep;
    tp.rep = null;
    // first moment within 3° of the lowest angle reached at this top
    const near = tp.trace.find(([, x]) => x <= tp.min + 3);
    const end = near ? near[0] : r.at;
    r.concentric = end - r.bottomEnd;
    r.upSpeed = (r.depth - tp.min) / Math.max(0.05, r.concentric);
  }

  summary() {
    return summarizeThigh(this.reps, this.attempts);
  }
}

/** A set in numbers: `r` the counted reps, `attempts` also the shallow ones. */
export function summarizeThigh(r, attempts) {
  if (!r.length) return { reps: 0, halfReps: attempts.filter((a) => !a.full).length };
  const v = r.map((x) => x.upSpeed);
  const best = Math.max(...v);
  const depths = r.map((x) => x.depth);
  return {
    reps: r.length,
    halfReps: attempts.filter((a) => !a.full).length,
    avgDepth: depths.reduce((a, b) => a + b, 0) / depths.length,
    minDepth: Math.min(...depths),
    lastUpSpeed: v[v.length - 1],
    bestUpSpeed: best,
    speedLoss: best > 0 ? Math.round(((best - v[v.length - 1]) / best) * 100) : 0,
  };
}
