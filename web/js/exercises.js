/**
 * Exercise logic: joint angles, state machines for rep counting, rule-based feedback
 * and per-repetition statistics. A direct port of pose_trainer/core/exercises.py, so
 * the web app and the desktop app count the same way.
 *
 * Educational demo only: the feedback is simple geometry, not a medical assessment.
 *
 * Landmarks are arrays [x, y, visibility] in PIXEL coordinates (33 of them, MediaPipe
 * order). Indices: shoulder 11/12, elbow 13/14, wrist 15/16, hip 23/24, knee 25/26,
 * ankle 27/28 (left/right).
 */

export const MIN_VISIBILITY = 0.4; // lower so the far side of the body drops out less
export const SIDE_AGREEMENT = 35; // degrees: left and right closer than this are averaged

/**
 * Angle in degrees at point b, formed by points a-b-c.
 * Points are [x, y, visibility] or [x, y, visibility, wx, wy, wz]. When all three carry
 * 3D world coordinates the angle is measured in 3D, so it stays correct whether the
 * camera sees the body from the side, at 45 degrees or from the front.
 */
export function calculateAngle(a, b, c) {
  if (a.length >= 6 && b.length >= 6 && c.length >= 6) {
    const u = [a[3] - b[3], a[4] - b[4], a[5] - b[5]];
    const v = [c[3] - b[3], c[4] - b[4], c[5] - b[5]];
    const len = Math.hypot(...u) * Math.hypot(...v);
    if (len > 1e-9) {
      const cos = Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / len));
      return (Math.acos(cos) * 180) / Math.PI;
    }
  }
  const radians =
    Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(a[1] - b[1], a[0] - b[0]);
  const angle = Math.abs((radians * 180) / Math.PI);
  return angle > 180 ? 360 - angle : angle;
}

/**
 * Angle in degrees between the torso (hip -> shoulder) and "up".
 * `up` is the true up direction in camera coordinates (x right, y down, z away from the
 * camera), worked out from the phone's tilt sensor; without a sensor it is [0, -1, 0],
 * which assumes the phone stands upright. With 3D world coordinates this also measures
 * leaning toward or away from the camera (a front view); otherwise it uses the picture.
 */
export function torsoAngle(shoulder, hip, up = [0, -1, 0]) {
  let t;
  let u;
  if (shoulder.length >= 6 && hip.length >= 6) {
    t = [shoulder[3] - hip[3], shoulder[4] - hip[4], shoulder[5] - hip[5]];
    u = up;
  } else {
    t = [shoulder[0] - hip[0], shoulder[1] - hip[1], 0];
    u = [up[0], up[1], 0]; // the part of "up" that lies in the picture
  }
  const len = Math.hypot(...t) * Math.hypot(...u);
  if (len < 1e-9) return null;
  const cos = Math.max(-1, Math.min(1, (t[0] * u[0] + t[1] * u[1] + t[2] * u[2]) / len));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Height of point b relative to point a, as an angle in degrees: +90 straight above,
 * 0 level, negative below. Measured against true up (same `up` as torsoAngle), in 3D when
 * both points have world coordinates. Used for squat depth: knee -> hip is about +90
 * standing, 0 at parallel (hip level with the knee) and negative below parallel.
 */
export function elevation(a, b, up = [0, -1, 0]) {
  let v;
  let u;
  if (a.length >= 6 && b.length >= 6) {
    v = [b[3] - a[3], b[4] - a[4], b[5] - a[5]];
    u = up;
  } else {
    v = [b[0] - a[0], b[1] - a[1], 0];
    u = [up[0], up[1], 0];
  }
  const len = Math.hypot(...v) * Math.hypot(...u);
  if (len < 1e-9) return null;
  const s = Math.max(-1, Math.min(1, (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / len));
  return (Math.asin(s) * 180) / Math.PI;
}

/** Squat depth in words, from the knee -> hip elevation (degrees). */
export function depthLabel(deg) {
  if (deg === null || deg === undefined) return null;
  if (deg < -5) return "below parallel";
  if (deg <= 10) return "parallel";
  if (deg <= 35) return "half";
  return "quarter";
}

/** 1 at `full`, 0 at `zero`, straight line between (works in either direction). */
export function linScore(value, full, zero) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const t = (value - zero) / (full - zero);
  return Math.max(0, Math.min(1, t));
}
/** "good" (on target), "borderline" or "error" for a 0..1 part score. */
export const partStatus = (s) => (s === null ? null : s >= 0.8 ? "good" : s >= 0.5 ? "borderline" : "error");
const HIP_TOP_S = 0.25; // hips still this long at the top: the rep is finished (SquatCounter._hipBack)
export const SCORE_WEIGHTS = { depth: 40, form: 25, tempo: 20, balance: 15 };
const CUT_JUMP = 0.3; // metres the tracked point may not jump between two close frames (scene cut)
const TOP_WINDOW = 0.6; // seconds looked back for "still standing at the top"
const MAX_STUCK = 6; // seconds from the bottom back to the top; longer = stuck / failed (a 2-3 s pause squat still counts)
const TORSO_SHARE = 0.29;
const CALIB_FRAMES = 8;
const TORSO_VIS = 0.5; // a shoulder must be seen at least this well to measure the torso
const TORSO_HOLD = 0.2; // s the last torso lean stays on screen after the shoulders vanish // standing frames whose middle torso length sets the distance scale // shoulder-to-hip length is about 29 % of body height

const mean = (values) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

/** How much slower the last rep came up than the fastest of the first two, in % (fatigue). */
function velocityLoss(reps) {
  const v = reps.map((a) => a.meanVelocity).filter((x) => x > 0);
  if (v.length < 3) return null;
  const best = Math.max(v[0], v[1]);
  return Math.max(0, ((best - v[v.length - 1]) / best) * 100);
}

/** The parts that scored worst over the set (average under 0.8), worst first, at most 3. */
function fixes(reps) {
  const out = [];
  for (const key of Object.keys(SCORE_WEIGHTS)) {
    const parts = reps.map((a) => a.parts && a.parts[key]).filter((p) => p && p.score !== null);
    if (!parts.length) continue;
    const score = mean(parts.map((p) => p.score));
    if (score < 0.8) out.push({ key, score, value: mean(parts.map((p) => p.value)) });
  }
  return out.sort((a, b) => a.score - b.score).slice(0, 3);
}

/**
 * Shared rep-counting machinery.
 *
 * A full rep is counted when the main joint angle drops below DOWN_ANGLE and then rises
 * back above UP_ANGLE (hysteresis avoids double counts). A half rep is a clear attempt
 * (the angle dropped well below START_ANGLE) that returned to the top without reaching
 * DOWN_ANGLE; it is not counted and shows "Go lower". Tiny wobbles are ignored.
 *
 * All timestamps come from the `t` argument of update() (seconds), so the same code works
 * for the live camera and for recorded videos.
 */
export class Exercise {
  label = "Exercise";
  UP_ANGLE = 160;
  START_ANGLE = 150;
  DOWN_ANGLE = 100;
  HALF_REP_MARGIN = 15; // must go this far below START_ANGLE to count as a half rep
  // Personal lockout: people (and camera angles) differ in how straight the joint reads at
  // the top. The thresholds follow the angle actually reached at the top of the movement,
  // never above UP_ANGLE / START_ANGLE.
  TOP_MARGIN = 12; // a rep is finished this far below the person's lockout
  START_MARGIN = 20; // a rep starts this far below it
  SMOOTHING = 0.6; // 1.0 = no smoothing (the landmarks are already filtered)
  SIDES = []; // one array of landmark indices per body side
  VISIBLE = []; // positions inside those arrays that must be visible
  TORSO_REF = "vertical"; // how the torso angle is shown: from "vertical" or "horizontal"
  TORSO_SMOOTHING = 0.3;

  constructor() {
    this.count = 0;
    this.attempts = [];
    this._t = performance.now() / 1000;
    this.up = [0, -1, 0]; // true up in camera coordinates (see torsoAngle)
    this.torso = null; // live torso angle from vertical (smoothed), or null
    this._lockout = null; // learned top angle of this person (see thresholds)
    this.bodyHeight = 1.75; // metres, used to turn the picture into centimetres
    this._torsoLen = null; // shoulder-hip length in picture units (smoothed)
    this.restartMotion();
  }

  /** The user's height in centimetres (for distances and speeds). */
  setBodyHeight(cm) {
    if (cm > 100 && cm < 250) {
      this.bodyHeight = cm / 100;
      this._scale = null; // re-learn the scale with the new height
      this._calib = [];
    }
  }

  /** Set the true up direction from the phone's tilt sensor (null: assume upright). */
  setUp(up) {
    this.up = up || [0, -1, 0];
  }

  /** Torso angle as shown to the user: from vertical, or from horizontal (lying down). */
  displayTorso(fromVertical) {
    if (fromVertical === null || fromVertical === undefined) return null;
    return this.TORSO_REF === "horizontal" ? Math.abs(90 - fromVertical) : fromVertical;
  }

  get lastRep() {
    return this.attempts.length ? this.attempts[this.attempts.length - 1] : null;
  }

  /** Clear the repetition count, statistics and any movement in progress. */
  reset() {
    this.count = 0;
    this.attempts = [];
    this._lockout = null;
    this.restartMotion();
  }

  /** The angles that start and finish a rep, adapted to this person's lockout. */
  thresholds() {
    const top = this._lockout ?? this._peak;
    if (top === null || top === undefined) return { up: this.UP_ANGLE, start: this.START_ANGLE };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    return {
      up: clamp(top - this.TOP_MARGIN, this.DOWN_ANGLE + 30, this.UP_ANGLE),
      start: clamp(top - this.START_MARGIN, this.DOWN_ANGLE + 20, this.START_ANGLE),
    };
  }

  /** Forget the movement in progress but keep the count and statistics. */
  restartMotion() {
    this._stand = {}; this._shortStand = false;
    this._hipY = null; this._hipRef = []; this._repHipMax = null; this.lastDoneBy = null;
    this._hipTop = this._hipTopT = this._hipTopP = this._hipTopV = null;
    this.torso = this._torsoSeenT = this._torsoStates = null;
    // the distance scale is learned again (camera, zoom or person may have changed)
    this._scale = null;
    this._calib = [];
    this._topT = this._ecStart = this._bottomAngle = null;
    this._topRecent = []; // { t, angle } of the last moments at the top
    this.stage = "up";
    this._angle = null;
    this._angleT = null;
    this._descending = false;
    this._sticky = null; // { message, ok, expiresAt }
    this._repStart = null;
    this._minAngle = null;
    this._issue = false;
    this._peak = null; // highest joint angle at the top, before the rep starts
    this._repTop = null;
    this._torsoMin = null;
    this._torsoMax = null;
    this._torsoSum = 0;
    this._torsoN = 0;
    this._depthMin = null; // deepest knee -> hip elevation of this rep (squats)
    this.depth = null; // live value
    // movement of the tracked point (hips, shoulders or hands), in metres
    this._p = null;
    this._pt = null;
    this._speed = 0;
    this._bottomT = null;
    this._bottomP = null;
    this._liftT = this._liftP = null; // when and where the way up began
    this._peakV = 0;
    this._asymSum = 0;
    this._asymN = 0;
    this._formWorst = null;
    this._cut = false; // the picture jumped during this rep (edited video, person lost)
    this._away = 0; // frames seen from behind during this rep
    this._repFrames = 0; // frames of this rep (to know what share was seen from behind)
  }

  update(_landmarks, _t) {
    throw new Error("not implemented");
  }

  get halfReps() {
    return this.attempts.filter((a) => !a.full).length;
  }

  /** Call when a session ends: a clear movement still in progress becomes a half rep. */
  finish(t) {
    if (t !== undefined && t !== null) this._t = t;
    if (
      this._descending &&
      this._minAngle !== null &&
      this._minAngle < this.thresholds().start - this.HALF_REP_MARGIN
    ) {
      this._record(false);
    }
    this.restartMotion();
  }

  summary() {
    const full = this.attempts.filter((a) => a.full && !a.check);
    const times = full.map((a) => a.duration);
    const depths = full.map((a) => a.minAngle);
    return {
      exercise: this.label,
      reps: full.length,
      halfReps: this.attempts.filter((a) => !a.full).length,
      checkReps: this.attempts.filter((a) => a.check).length,
      backView: this.attempts.some((a) => a.backView),
      formIssueReps: full.filter((a) => a.formIssue).length,
      goodFormReps: full.filter((a) => !a.formIssue).length,
      avgRepTime: mean(times),
      fastestRep: times.length ? Math.min(...times) : null,
      slowestRep: times.length ? Math.max(...times) : null,
      avgDepth: mean(depths), // smaller angle = deeper
      bestDepth: depths.length ? Math.min(...depths) : null,
      avgRange: mean(full.map((a) => a.range).filter((v) => v !== null)),
      avgScore: mean(full.map((a) => a.score).filter((v) => v !== null && v !== undefined)),
      velocityLoss: velocityLoss(full),
      fixes: fixes(full),
      deepestSquat: full.some((a) => a.depth !== null && a.depth !== undefined)
        ? Math.min(...full.map((a) => a.depth ?? Infinity))
        : null,
      maxTorsoSway: full.some((a) => a.torsoSway !== null)
        ? Math.max(...full.map((a) => a.torsoSway ?? 0))
        : null,
      downAngle: this.DOWN_ANGLE,
      attempts: this.attempts.map((a) => ({ ...a })),
    };
  }

  // ---- helpers for subclasses ------------------------------------------------
  _beginFrame(t) {
    this._t = t === undefined || t === null ? performance.now() / 1000 : t;
  }

  /** Use the body side the camera sees best; null if neither is visible. */
  _pickSide(lm) {
    let best = null;
    let bestVis = 0;
    for (const idx of this.SIDES) {
      const vis = Math.min(...this.VISIBLE.map((i) => lm[idx[i]][2]));
      if (vis > bestVis) {
        best = idx;
        bestVis = vis;
      }
    }
    return bestVis >= MIN_VISIBILITY ? best : null;
  }

  /** Every body side that is visible enough, best first: [{ side, vis }]. */
  _visibleSides(lm) {
    return this.SIDES.map((side) => ({ side, vis: Math.min(...this.VISIBLE.map((i) => lm[side[i]][2])) }))
      .filter((s) => s.vis >= MIN_VISIBILITY)
      .sort((a, b) => b.vis - a.vis);
  }

  /**
   * A measurement taken on both sides of the body when both are visible: averaged
   * (weighted by visibility) when they agree, otherwise the better-seen side wins, since
   * a big disagreement usually means one arm or leg is hidden or misread.
   * `measure(points)` gets that side's landmarks in SIDES order.
   */
  _bothSides(lm, sides, measure) {
    const values = sides
      .map(({ side, vis }) => ({ value: measure(side.map((i) => lm[i])), vis }))
      .filter((v) => v.value !== null && Number.isFinite(v.value));
    if (!values.length) return null;
    if (values.length === 1 || Math.abs(values[0].value - values[1].value) > SIDE_AGREEMENT) {
      return values[0].value;
    }
    const weight = values[0].vis + values[1].vis;
    return (values[0].value * values[0].vis + values[1].value * values[1].vis) / weight;
  }

  /** Midpoint of one joint over the visible sides (e.g. between both shoulders). */
  _middle(lm, sides, position) {
    const points = sides.map(({ side }) => lm[side[position]]).filter((p) => p[2] >= MIN_VISIBILITY);
    if (points.length < 2) return lm[sides[0].side[position]];
    const [a, b] = points;
    const n = Math.min(a.length, b.length);
    return Array.from({ length: n }, (_, k) => (k === 2 ? Math.min(a[2], b[2]) : (a[k] + b[k]) / 2));
  }

  /**
   * Smooth the joint angle over TIME, not over frames: SMOOTHING is the weight of a new
   * frame at 30 fps, and at other frame rates it is converted so the same time constant
   * applies (a phone that only manages 15 fps used to smooth twice as long in seconds and
   * the tops of touch-and-go reps never crossed the finish line: GPT review 6, 42071 at
   * 15 Hz 3-4 reps instead of 7). At 30 fps this is exactly the old formula.
   */
  _smooth(raw) {
    const dt = this._angleT === null ? 1 / 30 : Math.max(0, Math.min(this._t - this._angleT, 0.1));
    this._angleT = this._t;
    const a = 1 - (1 - this.SMOOTHING) ** (30 * dt);
    this._angle = this._angle === null ? raw : a * raw + (1 - a) * this._angle;
    return this._angle;
  }

  _setSticky(message, ok, seconds = 1.5) {
    this._sticky = { message, ok, expiresAt: this._t + seconds };
  }

  _stickyFeedback() {
    return this._sticky && this._t < this._sticky.expiresAt ? this._sticky : null;
  }

  /** Measure the torso for this frame (smoothed) and remember its range during a rep. */
  _trackTorso(shoulder, hip) {
    const raw = torsoAngle(shoulder, hip, this.up);
    if (raw === null) return this.torso;
    this.torso =
      this.torso === null ? raw : this.TORSO_SMOOTHING * raw + (1 - this.TORSO_SMOOTHING) * this.torso;
    if (this._descending || this.stage === "down") {
      this._torsoMin = this._torsoMin === null ? this.torso : Math.min(this._torsoMin, this.torso);
      this._torsoMax = this._torsoMax === null ? this.torso : Math.max(this._torsoMax, this.torso);
      this._torsoSum += this.torso;
      this._torsoN += 1;
    }
    return this.torso;
  }

  /**
   * Shoulder and hip for the torso line, from sides whose shoulder AND hip are really seen:
   * both sides averaged, or one side alone (its own shoulder with its own hip). null when no
   * shoulder is seen.
   */
  _torsoPoints(lm) {
    const pairs = [[11, 23], [12, 24]].filter(([sh, hp]) => lm[sh]?.[2] >= TORSO_VIS && lm[hp]?.[2] >= MIN_VISIBILITY);
    if (!pairs.length) return null;
    const mid = (a, b) => Array.from({ length: Math.min(a.length, b.length) }, (_, k) => (k === 2 ? Math.min(a[2], b[2]) : (a[k] + b[k]) / 2));
    if (pairs.length === 2) return { shoulder: mid(lm[11], lm[12]), hip: mid(lm[23], lm[24]), sides: 2 };
    const [sh, hp] = pairs[0];
    return { shoulder: lm[sh], hip: lm[hp], sides: 1 };
  }

  /** No shoulder seen: show the last lean for a moment (never scored), then "not measured". */
  _holdTorso() {
    if (this._torsoSeenT == null || this._t - this._torsoSeenT > TORSO_HOLD) this.torso = null;
    return null;
  }

  /** Count per rep how the torso was seen: both / one side / held / missing. */
  _noteTorsoState(state) {
    if (state === "both" || state === "one") this._torsoSeenT = this._t;
    if (!(this._descending || this.stage === "down")) return;
    this._torsoStates = this._torsoStates ?? { both: 0, one: 0, held: 0, missing: 0 };
    this._torsoStates[state] += 1;
  }

  /**
   * Per-frame measurements for speed, balance and form. Call before _trackReps.
   *   point: the joint that moves the weight (hips, shoulders, hands)
   *   shoulder, hip: to calibrate picture units to metres from the body's proportions
   *   asym: left-right difference of the main joint angle (degrees), or null
   *   form: the exercise's form value this frame (worst one per rep is kept), or null
   */
  _observe({ point, shoulder, hip, asym = null, form = null }) {
    // Movement (distance, speed) uses the PICTURE coordinates. MediaPipe's 3D "world"
    // coordinates are centred on the hips, so the hips never move in them and the
    // speed read ~0 m/s. Joint angles still use 3D (calculateAngle).
    const coords = (q) => [q[0], q[1], 0];
    if (point) {
      const [a, b] = shoulder && hip ? [coords(shoulder), coords(hip)] : [[0, 0, 0], [0, 0, 0]];
      const len = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (len > 1e-6) this._torsoLen = this._torsoLen === null ? len : 0.9 * this._torsoLen + 0.1 * len;
      // Metres per picture unit, learned while standing at the top and then LOCKED for the
      // set. (Re-measuring it every frame made fixed hips "move": leaning forward makes the
      // shoulder-hip line look shorter, the scale grows and every point slides.)
      const atTop = this.stage === "up" && !this._descending;
      if (this._scale === null && atTop && len > 1e-6) {
        this._calib.push(len);
        if (this._calib.length >= CALIB_FRAMES) {
          const sorted = [...this._calib].sort((x, y) => x - y);
          this._scale = (TORSO_SHARE * this.bodyHeight) / sorted[Math.floor(sorted.length / 2)];
        }
      }
      if (this._scale !== null) {
        const scale = this._scale; // metres per unit
        const p = coords(point).map((v) => v * scale);
        if (this._p && this._pt !== null && this._t > this._pt) {
          const jump = Math.hypot(p[0] - this._p[0], p[1] - this._p[1], p[2] - this._p[2]);
          if (jump > CUT_JUMP && this._t - this._pt < 0.2 && (this._descending || this.stage === "down")) this._cut = true;
          const v = jump / (this._t - this._pt);
          this._speed = 0.5 * v + 0.5 * this._speed;
        }
        this._p = p;
        this._pt = this._t;
      }
    }
    const inRep = this._descending || this.stage === "down";
    if (inRep && asym !== null) {
      this._asymSum += asym;
      this._asymN += 1;
    }
    if (inRep && form !== null) {
      this._formWorst =
        this._formWorst === null ? form : this.FORM_WORST === "min" ? Math.min(this._formWorst, form) : Math.max(this._formWorst, form);
    }
  }

  /** Left-right difference of a measurement, when both sides are clearly visible. */
  _asymmetry(lm, sides, measure) {
    const inRep = this._descending || this.stage === "down";
    if (inRep) this._repFrames += 1;
    if (!this._isFrontal(lm)) {
      // One camera can only compare left and right from the front: from the side, at 45
      // degrees or from behind the near and far leg read 15-25 degrees apart even when
      // standing still. So it is only measured when the person faces the camera.
      if (inRep) this._away += 1;
      return null;
    }
    if (sides.length < 2 || sides[1].vis < 0.6) return null;
    const [a, b] = sides.map(({ side }) => measure(side.map((i) => lm[i])));
    if (a === null || b === null) return null;
    const d = Math.abs(a - b);
    return d > SIDE_AGREEMENT ? null : d; // a big gap means one side is misread, not uneven
  }

  /**
   * True when the person faces the camera (within about 35 degrees): the face is seen, the
   * left shoulder is on the right of the picture (mirror image) and both shoulders are far
   * apart compared with the torso length (from the side they overlap).
   */
  _isFrontal(lm) {
    const [ls, rs, lh, rh] = [lm[11], lm[12], lm[23], lm[24]];
    if (!ls || !rs || !lh || !rh) return false;
    const face = [0, 2, 5].map((i) => lm[i]?.[2] ?? 0).reduce((x, y) => x + y, 0) / 3;
    const torso = Math.hypot((ls[0] + rs[0] - lh[0] - rh[0]) / 2, (ls[1] + rs[1] - lh[1] - rh[1]) / 2);
    const width = ls[0] - rs[0]; // positive when facing the camera, negative from behind
    return face >= 0.6 && torso > 0 && width > 0.6 * torso;
  }

  // ---- scoring (0..100 per rep) ------------------------------------------------
  FORM_WORST = "max"; // whether a larger ("max") or smaller ("min") form value is worse

  /** How deep the rep went, 0..1 (override per exercise). */
  depthPart(a) {
    return { value: a.minAngle, score: linScore(a.minAngle, 90, 120) };
  }

  /** Posture during the rep, 0..1 (override per exercise). */
  formPart(a) {
    return { value: a.torsoSway, score: linScore(a.torsoSway, 5, 20) };
  }

  /** Score one finished rep: depth 40, form 25, tempo 20, balance 15 (missing parts are left out). */
  scoreRep(a) {
    const parts = {
      depth: this.depthPart(a),
      form: this.formPart(a),
      tempo: { value: a.eccentric, score: linScore(a.eccentric, 1.0, 0.3) }, // controlled lowering
      balance: { value: a.asym, score: linScore(a.asym, 5, 20) },
    };
    let sum = 0;
    let weight = 0;
    for (const [key, part] of Object.entries(parts)) {
      part.status = partStatus(part.score);
      if (part.score === null) continue;
      sum += SCORE_WEIGHTS[key] * part.score;
      weight += SCORE_WEIGHTS[key];
    }
    // measuredWeight: share of the 100 points that could be judged (e.g. a hack squat has no
    // torso part, a side view no left-right part): 100 then means "good on what was measured"
    return { score: weight ? Math.round((100 * sum) / weight) : null, parts, measuredWeight: Math.round(100 * weight) / 100 };
  }

  /** Squat depth for this frame (smoothed a little); remembers the deepest point of a rep. */
  _trackDepth(deg) {
    if (deg === null) return this.depth;
    this.depth = this.depth === null ? deg : 0.5 * deg + 0.5 * this.depth;
    if (this._descending || this.stage === "down") {
      this._depthMin = this._depthMin === null ? this.depth : Math.min(this._depthMin, this.depth);
    }
    return this.depth;
  }

  /** Remember that a form warning appeared during the current rep. */
  _flagIssue() {
    if (this._descending || this.stage === "down") this._issue = true;
  }

  _record(full) {
    const top = this._repTop;
    const torsoAvg = this._torsoN ? this._torsoSum / this._torsoN : null;
    const bottomT = this._bottomT;
    let eccentric = bottomT !== null && this._ecStart != null ? bottomT - this._ecStart : null;
    // under 0.1 s means the lowering was not seen (e.g. counting began mid-rep): not measured
    if (eccentric !== null && eccentric < 0.1) eccentric = null;
    const fromBottom = bottomT !== null ? this._t - bottomT : null; // a pause at the bottom included
    const concentric = this._liftT !== null ? this._t - this._liftT : null; // from when it really went up
    const travel = this._liftP && this._p ? Math.hypot(...this._p.map((v, i) => v - this._liftP[i])) : null;
    const motion = {
      eccentric, // seconds going down
      fromBottom,
      concentric, // seconds coming up
      travelCm: travel === null ? null : travel * 100,
      meanVelocity: travel !== null && concentric > 0 ? travel / concentric : null, // m/s
      peakVelocity: this._peakV || null,
      // left-right difference, degrees; dropped when the back was seen for a good part of the
      // rep (the "face" frames in between are guesses from behind and mix up the legs too)
      asym: this._asymN && this._away < 0.15 * this._repFrames ? this._asymSum / this._asymN : null, // front view only
      formValue: this._formWorst,
    };
    this.attempts.push({
      start: this._repStart,
      end: this._t,
      duration: this._t - this._repStart,
      minAngle: this._minAngle,
      topAngle: top,
      range: top !== null && this._minAngle !== null ? top - this._minAngle : null,
      torso: this.displayTorso(torsoAvg), // average during the rep, as displayed
      torsoSway: this._torsoN ? this._torsoMax - this._torsoMin : null, // how much it moved
      depth: this._depthMin, // squats: knee -> hip elevation at the bottom (negative = below parallel)
      ...motion,
      full,
      formIssue: this._issue,
      backView: this._away > 0,
      torsoSeen: this._torsoStates ? { ...this._torsoStates } : null, // frames: both / one side / held / missing
      // not trusted: the picture jumped (edited video) or the way up took too long (stuck, failed)
      check: !full ? null : this._cut ? "cut" : fromBottom !== null && fromBottom > MAX_STUCK ? "stuck" : this._shortStand ? "stand" : null,
    });
    const last = this.attempts[this.attempts.length - 1];
    if (full && !last.check) Object.assign(last, this.scoreRep(last));
    this._torsoMin = this._torsoMax = null;
    this._torsoSum = this._torsoN = 0;
    this._depthMin = null;
    this._bottomT = this._bottomP = this._bottomAngle = this._liftT = this._liftP = null;
    this._peakV = 0;
    this._asymSum = this._asymN = 0;
    this._formWorst = null;
    this._cut = false;
    this._away = 0;
    this._repFrames = 0;
  }

  /** Remember when and where the lowest point of the rep was reached. */
  _noteBottom(angle) {
    // a new low by more than a degree (smoothing keeps creeping down while someone pauses)
    // Compared with the angle where the bottom was last noted, not with the previous frame:
    // a slow descent (under 1 degree per frame) was never "a new low" and the bottom stayed
    // at the very start, which made the lowering time and the speed wrong.
    if (this._bottomAngle === null || angle < this._bottomAngle - 1 || this._bottomT === null) {
      this._bottomT = this._t;
      this._bottomAngle = angle;
      this._bottomP = this._p ? [...this._p] : null;
      this._peakV = 0;
    }
    // the last moment still at the bottom: coming up is timed from here, so a pause down there
    // is not a slow lift (as TOP_WINDOW does for the way down)
    if (angle <= this._bottomAngle + 3) {
      this._liftT = this._t;
      this._liftP = this._p ? [...this._p] : null;
    }
  }

  _trackReps(angle) {
    const { up: up0 } = this.thresholds();
    if (this.stage === "up" && !this._descending && angle >= up0 && this._hipY !== null) {
      // where the hips are while really standing (knees past the finish line): see _hipBack
      this._hipRef.push(this._hipY);
      if (this._hipRef.length > 30) this._hipRef.shift();
    }
    if ((this._descending || this.stage === "down") && this._hipY !== null)
      this._repHipMax = this._repHipMax === null ? this._hipY : Math.max(this._repHipMax, this._hipY);
    if (this.stage === "up" && !this._descending) {
      this._peak = this._peak === null ? angle : Math.max(this._peak, angle);
      // The last moment still at the top: the lowering is timed from here. Compared with the
      // last TOP_WINDOW seconds, not the highest angle since the last rep: knees that lock out
      // once and then rest a few degrees lower made the whole rest count as lowering.
      this._topRecent = this._topRecent.filter((r) => r.t <= this._t && this._t - r.t <= TOP_WINDOW);
      this._topRecent.push({ t: this._t, angle });
      if (angle >= Math.max(...this._topRecent.map((r) => r.angle)) - 3) this._topT = this._t;
    }
    const { up, start } = this.thresholds();
    if (this.stage === "up") {
      if (angle < start) {
        if (!this._descending) {
          // learn the lockout from the top just before each rep
          if (this._peak !== null) {
            this._lockout = this._lockout === null ? this._peak : 0.6 * this._lockout + 0.4 * this._peak;
          }
          this._descending = true;
          this._repHipMax = this._hipY;
          this._hipTop = this._hipTopT = this._hipTopP = this._hipTopV = null;
          this._repStart = this._t;
          this._ecStart = this._topT ?? this._t;
          this._topRecent = [];
          this._minAngle = angle;
          this._issue = false;
          this._repTop = this._peak;
          this._torsoMin = this._torsoMax = null;
          this._torsoSum = this._torsoN = 0;
          this._torsoStates = { both: 0, one: 0, held: 0, missing: 0 };
          this._depthMin = null;
          this._bottomT = this._bottomP = this._bottomAngle = this._liftT = this._liftP = null;
          this._peakV = 0;
          this._asymSum = this._asymN = 0;
          this._formWorst = null;
          this._cut = false;
          this._away = 0;
          this._repFrames = 0;
        }
        this._noteBottom(angle);
        this._minAngle = Math.min(this._minAngle, angle);
      }
      if (angle < this.DOWN_ANGLE) {
        this.stage = "down";
      } else if (this._descending && angle > up) {
        this._descending = false;
        if (this._minAngle < start - this.HALF_REP_MARGIN) {
          this._record(false);
          this._setSticky("Go lower", false);
        }
        this._peak = angle;
        this._topT = this._t; // the next lowering is timed from here, never from an older rep
      }
    } else {
      // stage === "down"
      this._noteBottom(angle);
      this._minAngle = Math.min(this._minAngle, angle);
      if (this._bottomT !== null && this._t > this._bottomT) this._peakV = Math.max(this._peakV, this._speed);
      const byHip = !(angle > up) && this._hipBack(angle);
      if (angle > up || byHip) {
        this.lastDoneBy = byHip ? "hip" : "knee";
        this.stage = "up";
        this._descending = false;
        if (byHip) {
          // the rep ended at the top the hips reached, a few frames ago: rising time,
          // distance and peak speed all from that moment (GPT review 6: the position used
          // to be the confirming frame's, already on the way down into the next rep)
          const [now, p, v] = [this._t, this._p, this._peakV];
          this._t = this._hipTopT;
          this._p = this._hipTopP ?? p;
          this._peakV = this._hipTopV ?? v;
          this._record(true);
          [this._t, this._p, this._peakV] = [now, p, v];
        } else this._record(true);
        this.lastRep.doneBy = this.lastDoneBy; // "knee" | "hip"
        this.lastRep.confirmedAt = this._t;
        this._topT = this._t; // the next lowering is timed from here, never from an older rep
        this._peak = angle;
        if (this.lastRep.check) {
          this._setSticky("Check this rep", false, 1.5);
        } else {
          this.count += 1;
          this._setSticky("Good rep!", true, 1.0);
        }
      }
    }
  }

  /** Optional second way to finish a rep (see SquatCounter._hipBack). */
  _hipBack() {
    return false;
  }

  _state(angle, feedback, feedbackOk) {
    return {
      count: this.count,
      stage: this.stage,
      angle,
      feedback,
      feedbackOk,
      halfReps: this.halfReps,
      torso: this.displayTorso(this.torso),
      depth: this.depth,
    };
  }
}

/** Counts squats from the knee angle (hip-knee-ankle), best seen from the side. */
export class SquatCounter extends Exercise {
  label = "Squat";
  UP_ANGLE = 155;
  START_ANGLE = 145;
  DOWN_ANGLE = 110;
  MAX_TORSO_LEAN = 70; // degrees from vertical
  TRACK_DEPTH = true; // hip below knee in the picture (a free squat)

  depthPart(a) {
    // hip height against the knee: 0 = parallel (full marks), 35 degrees above = none
    if (a.depth !== null && a.depth !== undefined) return { value: a.depth, score: linScore(a.depth, 0, 35) };
    return { value: a.minAngle, score: linScore(a.minAngle, 90, 115) };
  }

  formPart(a) {
    // most forward lean of the torso during the rep
    return { value: a.formValue, score: linScore(a.formValue, 45, 70) };
  }
  SIDES = [
    [11, 23, 25, 27], // left: shoulder, hip, knee, ankle
    [12, 24, 26, 28], // right
  ];
  VISIBLE = [1, 2, 3];

  HIP_RETURN = true; // also finish a rep when the hips are back up (touch-and-go, soft knees)

  /**
   * Touch-and-go reps: many lifters go straight into the next rep with the knees still a
   * little bent, and from the front or back the knee angle at those tops reads 120-140°,
   * under the finish line learned from the first lockout (user's own videos 2026-12-18:
   * 5 reps counted as 0, 3 reps merged into 1). The hips tell it plainly: they come back to
   * within a few centimetres of where they were while standing. So a rep is also finished
   * when, after a real descent (hips at least 25% of the standing hip-ankle span lower),
   * the hips are back within 15% of that descent from the standing height, the knee has
   * opened 40° from the bottom and is above DOWN_ANGLE. Needs at least 4 frames of really
   * standing first (otherwise only the knee angle counts, as before). Picture coordinates,
   * y grows downwards.
   */
  _hipBack(angle) {
    if (!this.HIP_RETURN || this._hipY === null || this._repHipMax === null || this._hipRef.length < 4) return false;
    const spans = Object.values(this._stand).filter((xs) => xs.length >= 4).map((xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1]);
    if (!spans.length) return false;
    const ref = [...this._hipRef].sort((a, b) => a - b)[this._hipRef.length >> 1];
    const travel = this._repHipMax - ref;
    if (!(travel >= 0.25 * Math.max(...spans))) return false;
    const near = this._hipY - ref <= 0.15 * travel && angle >= this._minAngle + 40 && angle > this.DOWN_ANGLE;
    if (!near && this._hipTop === null) return false;
    const reversed = this._hipTop !== null && this._hipY - this._hipTop > 0.03 * travel;
    if (!near && !reversed) {
      // left the top zone without a real turn (e.g. the knee angle collapsed): start over,
      // so time spent outside the zone never counts as "staying at the top" (GPT review 6)
      this._hipTop = this._hipTopT = this._hipTopP = this._hipTopV = null;
      return false;
    }
    if (reversed) return true;
    // the top is where the hips stop rising: wait until they start down again (3% of the
    // descent) or stay put for HIP_TOP_S. A video that ends while they are still rising
    // leaves the rep unfinished, as before.
    if (this._hipTop === null || this._hipY < this._hipTop) {
      this._hipTop = this._hipY;
      this._hipTopT = this._t;
      this._hipTopP = this._p ? [...this._p] : null;
      this._hipTopV = this._peakV;
      return false;
    }
    return this._t - this._hipTopT >= HIP_TOP_S;
  }

  _checkStand(lm, sides, angle) {
    const {up} = this.thresholds();
    const spans = sides.map(({side:[,h,,a]}) =>
      [h, Math.hypot(lm[h][0]-lm[a][0],lm[h][1]-lm[a][1])]);
    if (this.stage === "up" && !this._descending && angle >= up) {
      for (const [h,d] of spans) {
        const xs = this._stand[h] ??= [];
        xs.push(d);
        if (xs.length > 12) xs.shift();
      }
    }
    const ratios = [];
    for (const [h,d] of spans) {
      const xs = this._stand[h];
      if (xs?.length >= 4) {
        const ref = [...xs].sort((a,b)=>a-b)[xs.length>>1];
        if (ref > 0) ratios.push(d/ref);
      }
    }
    this._shortStand = this.stage === "down" && angle > up &&
      ratios.length === sides.length && Math.max(...ratios) < 0.8;
  }
  update(lm, t) {
    this._beginFrame(t);
    const sides = lm ? this._visibleSides(lm) : [];
    if (!sides.length) {
      // nobody / no legs: the held torso still expires and the gap is counted
      this._holdTorso();
      this._noteTorsoState(this.torso !== null ? "held" : "missing");
      return this._state(null, lm ? "Step back: show hips, knees and ankles" : "No person detected", false);
    }

    const hip = this._middle(lm, sides, 1); // the moving point (hips are what the legs track)
    this._hipY = hip ? hip[1] : null;
    // Torso: only from shoulders that are really seen (a barbell often hides them). A hidden
    // shoulder used to keep its last position and still be measured and scored.
    const tp = this._torsoPoints(lm);
    const torsoNow = tp ? this._trackTorso(tp.shoulder, tp.hip) : this._holdTorso();
    this._noteTorsoState(tp ? (tp.sides === 2 ? "both" : "one") : this.torso !== null ? "held" : "missing");
    const kneeAngle = ([, h, k, a]) => calculateAngle(h, k, a);
    this._observe({
      point: hip,
      shoulder: tp?.shoulder ?? null,
      hip: tp?.hip ?? null,
      asym: this._asymmetry(lm, sides, kneeAngle),
      form: tp ? torsoNow : null, // this frame's measured lean only (never a held or old value)
    });
    const angle = this._smooth(this._bothSides(lm, sides, kneeAngle));
    this._checkStand(lm, sides, angle);
    this._trackReps(angle);
    // How low the hips went: knee -> hip height angle (0 = parallel), both legs when visible
    if (this.TRACK_DEPTH) this._trackDepth(this._bothSides(lm, sides, ([, h, k]) => elevation(k, h, this.up)));

    // Torso lean from vertical (uses the phone's tilt sensor when there is one)
    const lean = tp ? torsoNow ?? 0 : 0;
    const leanBad = (this._descending || this.stage === "down") && lean > this.MAX_TORSO_LEAN;
    if (leanBad) this._flagIssue();

    const sticky = this._stickyFeedback();
    let message;
    let ok;
    if (sticky) {
      ({ message, ok } = sticky);
    } else if (leanBad) {
      [message, ok] = ["Keep your chest up", false];
    } else if (this.stage === "down") {
      [message, ok] = ["Good depth - now stand up", true];
    } else if (this._descending) {
      [message, ok] = ["Keep going down", true];
    } else {
      [message, ok] = ["Ready - start squatting", true];
    }
    return this._state(angle, message, ok);
  }
}

/**
 * Counts push-ups from the elbow angle (shoulder-elbow-wrist), side view. Only counts
 * while the body is roughly horizontal, so standing up or walking around never adds
 * reps. Body alignment is checked with the shoulder-hip-ankle (or knee) angle.
 */
export class PushUpCounter extends Exercise {
  label = "Push-up";
  TORSO_REF = "horizontal";
  UP_ANGLE = 150;
  START_ANGLE = 140;
  DOWN_ANGLE = 105;
  MAX_TILT = 40; // max degrees from horizontal (shoulder->hip line)
  MIN_BODY_ANGLE = 150; // below this the body is bent at the hips
  FORM_WORST = "min";

  formPart(a) {
    // straightest line shoulder-hip-ankle should stay near 180: 165+ full marks, 145 none
    return { value: a.formValue, score: linScore(a.formValue, 165, 145) };
  }
  SIDES = [
    [11, 13, 15, 23, 25, 27], // left: shoulder, elbow, wrist, hip, knee, ankle
    [12, 14, 16, 24, 26, 28], // right
  ];
  VISIBLE = [0, 1, 2, 3]; // shoulder, elbow, wrist, hip

  update(lm, t) {
    this._beginFrame(t);
    if (!lm) return this._state(null, "No person detected", false);
    const sides = this._visibleSides(lm);
    if (!sides.length) return this._state(null, "Show your full body from the side", false);

    // alignment uses the better-seen side; angles use both sides when possible
    const [sShoulder, , , sHip, knee, ankle] = sides[0].side.map((i) => lm[i]);
    const shoulder = this._middle(lm, sides, 0);
    const hip = this._middle(lm, sides, 3);

    // Must be in a push-up position (body roughly horizontal). "Horizontal" is judged against
    // true up from the phone's tilt sensor, so it still works with the phone on its side and
    // screen rotation locked (the picture then arrives turned by 90 degrees).
    const fromVertical = torsoAngle(shoulder, hip, this.up);
    const tilt = fromVertical === null ? 90 : Math.abs(90 - fromVertical);
    if (tilt > this.MAX_TILT) {
      this.restartMotion();
      return this._state(null, "Get into push-up position", false);
    }

    const elbowAngle = ([s, e, w]) => calculateAngle(s, e, w);
    const lowerPt = ankle[2] >= MIN_VISIBILITY ? ankle : knee[2] >= MIN_VISIBILITY ? knee : null;
    this._observe({
      point: shoulder,
      shoulder,
      hip,
      asym: this._asymmetry(lm, sides, elbowAngle),
      form: lowerPt ? calculateAngle(sShoulder, sHip, lowerPt) : null,
    });
    const angle = this._smooth(this._bothSides(lm, sides, elbowAngle));
    this._trackReps(angle);
    this._trackTorso(shoulder, hip);

    // Body alignment: shoulder-hip-ankle (fall back to knee)
    const lower =
      ankle[2] >= MIN_VISIBILITY ? ankle : knee[2] >= MIN_VISIBILITY ? knee : null;
    let aligned = true;
    if (lower) aligned = calculateAngle(sShoulder, sHip, lower) >= this.MIN_BODY_ANGLE;
    if (!aligned) this._flagIssue();

    const sticky = this._stickyFeedback();
    let message;
    let ok;
    if (sticky) {
      ({ message, ok } = sticky);
    } else if (!aligned) {
      [message, ok] = ["Keep your body aligned", false];
    } else if (this.stage === "down") {
      [message, ok] = ["Good depth - push up", true];
    } else if (this._descending) {
      [message, ok] = ["Keep going down", true];
    } else {
      [message, ok] = ["Good posture", true];
    }
    return this._state(angle, message, ok);
  }
}

/**
 * Pressing movements counted from the elbow angle (shoulder-elbow-wrist), seen from the side.
 *
 * Instead of requiring the body to lie flat, it checks the arms against the TORSO: a rep
 * only starts or finishes while the arms point away from the chest (wrist roughly
 * perpendicular to the shoulder->hip line). So the same counter works lying flat, on an
 * incline bench or sitting upright on a chest-press machine, while arms hanging by the
 * side (walking, curls) or pressing overhead never add reps.
 * (Added for the Korean fork: not part of the original project.)
 */
export class PressCounter extends Exercise {
  label = "Press";
  UP_ANGLE = 150; // arms (almost) locked out
  START_ANGLE = 140;
  DOWN_ANGLE = 100; // hands near the chest
  MIN_PRESS_ANGLE = 50; // hip-shoulder-wrist: below this the arms hang by the side
  MAX_PRESS_ANGLE = 150; // above this the arms point overhead
  SIDES = [
    [11, 13, 15, 23], // left: shoulder, elbow, wrist, hip
    [12, 14, 16, 24], // right
  ];
  VISIBLE = [0, 1, 2, 3];
  MESSAGES = {
    hidden: "Show your arm and hip from the side",
    position: "Hold your arms out in front of your chest",
    down: "Good depth - press",
    descending: "Lower to your chest",
    ready: "Ready - start pressing",
  };

  /** Angle between the torso and the arm, measured at the shoulder. */
  pressAngle(shoulder, wrist, hip) {
    return calculateAngle(hip, shoulder, wrist);
  }

  update(lm, t) {
    this._beginFrame(t);
    if (!lm) return this._state(null, "No person detected", false);
    const sides = this._visibleSides(lm);
    if (!sides.length) return this._state(null, this.MESSAGES.hidden, false);

    const shoulder = this._middle(lm, sides, 0);
    const hip = this._middle(lm, sides, 3);
    const raw = this._bothSides(lm, sides, ([s, e, w]) => calculateAngle(s, e, w));
    const press = this._bothSides(lm, sides, ([s, , w, h]) => this.pressAngle(s, w, h));
    const inPosition = press >= this.MIN_PRESS_ANGLE && press <= this.MAX_PRESS_ANGLE;

    // Straight arms that are not pointing away from the chest: not a press. Checking this
    // whenever the arms are straight means a rep can neither start nor finish there.
    if (!inPosition && raw >= this.thresholds().start) {
      this.restartMotion();
      return this._state(null, this.MESSAGES.position, false);
    }

    const wristMid = this._middle(lm, sides, 2);
    this._observe({
      point: wristMid,
      shoulder,
      hip,
      asym: this._asymmetry(lm, sides, ([s, e, w]) => calculateAngle(s, e, w)),
    });
    const angle = this._smooth(raw);
    this._trackReps(angle);
    this._trackTorso(shoulder, hip);

    const sticky = this._stickyFeedback();
    let message;
    let ok;
    if (sticky) {
      ({ message, ok } = sticky);
    } else if (this.stage === "down") {
      [message, ok] = [this.MESSAGES.down, true];
    } else if (this._descending) {
      [message, ok] = [this.MESSAGES.descending, true];
    } else {
      [message, ok] = [this.MESSAGES.ready, true];
    }
    return this._state(angle, message, ok);
  }
}

/** Bench press, flat or incline: lying on a bench, side view. */
export class BenchPressCounter extends PressCounter {
  label = "Bench press";
  TORSO_REF = "horizontal"; // shown as the bench angle: 0 = flat
  MESSAGES = {
    hidden: "Show your arm and hip from the side",
    position: "Hold the bar over your chest",
    down: "Good depth - press up",
    descending: "Lower the bar to your chest",
    ready: "Ready - lower the bar",
  };
}

/** Seated chest-press machine (or standing cable press), side view. */
export class ChestPressCounter extends PressCounter {
  label = "Chest press";

  depthPart(a) {
    return { value: a.minAngle, score: linScore(a.minAngle, 95, 120) };
  }
  UP_ANGLE = 145; // machines often stop just short of a full lockout
  START_ANGLE = 135;
  MESSAGES = {
    hidden: "Show your arm and hip from the side",
    position: "Hold the handles in front of your chest",
    down: "Good depth - push forward",
    descending: "Bring the handles to your chest",
    ready: "Ready - start pressing",
  };
}

/** Exercises available in the UI, in display order. */
/**
 * Hack squat (machine): seen from the side, the back rests on an inclined pad and the
 * knees usually stay a little bent at the top. Same counting as the squat with:
 * - lower knee angles: many people stop at 105-125° at the top (soft knees), and the
 *   bottom is around 60°; the top is learned from each person's own reps
 * - depth = how far the knees bend (the sled is tilted, so "hip below knee" means nothing)
 * - no torso score: the pad holds the back (its angle is the machine's, not a fault)
 * First version (2026-12-18), tuned on one side-view video (e2e/hack_heavy...).
 */
export class HackSquatCounter extends SquatCounter {
  label = "Hack squat";
  UP_ANGLE = 100; // finished: knees open past this
  START_ANGLE = 92; // a rep starts below this
  DOWN_ANGLE = 80; // deep enough: below this
  MAX_TORSO_LEAN = 999; // the pad sets the back angle
  TRACK_DEPTH = false;
  HIP_RETURN = false; // fixed lines checked on 3 videos; the hips travel along a slanted sled here

  /**
   * Fixed lines, not learned from the top like the squat: people stop at very different
   * tops on this machine (soft knees), and the knee angles differ a lot between pose
   * models on the same video (heavy: bottom ~58°, top ~112°; full: bottom ~72°, top
   * ~140°). A top learned while standing before the set (~130-150°) then blocked every
   * later rep. 100 / 92 / 80 count both models' reps on the test video.
   */
  thresholds() {
    return { up: this.UP_ANGLE, start: this.START_ANGLE };
  }

  depthPart(a) {
    // knee angle at the bottom: 75° or less = full marks, 100° = none (model-dependent: see thresholds)
    return { value: a.minAngle, score: linScore(a.minAngle, 75, 100) };
  }

  formPart() {
    return { value: null, score: null };
  }

  /**
   * Not measured on this machine: leaning back on the pad makes the torso look short, so a
   * front-diagonal view passes the "facing the camera" test and the near and far knee read
   * 19-30° apart on a symmetric lifter (video 42066, full model).
   */
  _asymmetry() {
    return null;
  }
}

export const EXERCISES = {
  Squat: SquatCounter,
  "Hack squat": HackSquatCounter,
  "Push-up": PushUpCounter,
  "Bench press": BenchPressCounter,
  "Chest press": ChestPressCounter,
};