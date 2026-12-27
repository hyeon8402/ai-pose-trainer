/**
 * Clean up pose landmarks before counting: drop impossible frames, then smooth.
 *
 * 1. Outlier check: a bone (upper arm, forearm, torso, thigh, shin...) cannot suddenly
 *    change length. Each bone's usual length is remembered (in 3D metres when available,
 *    so walking closer to the camera does not matter). When a frame's bone is far off, its
 *    two joints are marked invisible for that frame and keep their last good position.
 * 2. One Euro filter (Casiez et al., 2012): strong smoothing while a joint is still,
 *    little smoothing while it moves fast, so numbers stop jittering without lagging.
 *
 * 3. (optional, not used by the app since 2026-12-28, kept for the recorded comparisons) — see `pick`, `profile`, `estimate`:
 *    - pick: when one bone looks wrong, decide WHICH end is wrong (the end whose other bones
 *      disagree too, or that jumped) instead of always dropping both. A barbell hiding a
 *      shoulder used to drop the hip at the other end of the torso and stop the squat count.
 *    - profile: the user's registered bone lengths are known from the
 *      first frame (no warm-up while a bar already hides the shoulders) and a wrong length
 *      can't become "normal" after a long occlusion.
 *    - estimate: a virtual skeleton for display only. A dropped joint is drawn where it was
 *      last seen relative to a neighbour that is still seen (rigid bone), for at most
 *      EST_MAX seconds. Estimates are never returned as visible, so nothing scores them.
 *
 * Landmarks are arrays [x, y, visibility] or [x, y, visibility, wx, wy, wz].
 * (Added for the Korean fork: not part of the original project.)
 */

/**
 * The One Euro filter's numbers (nothing else sets them; `smooth: false` turns it off).
 *   minCutoff  Hz: lower = steadier while still, but later
 *   beta       higher = less delay while moving fast. It works on speed, so it depends on the
 *              unit: pixels per second in the picture, metres per second in 3D
 *   dCutoff    Hz: smoothing of the speed itself
 * After this the counters smooth the joint angle once more (SMOOTHING in exercises.js).
 * Changing any of them changes the counting: run the recorded sets again (e2e/replay-all.mjs).
 */
export const ONE_EURO = {
  picture: { minCutoff: 1.5, beta: 0.01, dCutoff: 1.0 }, // x, y
  world: { minCutoff: 1.5, beta: 10, dCutoff: 1.0 }, // wx, wy, wz
};

export const BONES = [
  [11, 13], [13, 15], [12, 14], [14, 16], // arms
  [11, 23], [12, 24], [11, 12], [23, 24], // torso
  [23, 25], [25, 27], [24, 26], [26, 28], // legs
];

const VISIBLE = 0.4;
const EST_MAX = 0.5; // s a virtual joint may follow its neighbour after it was last seen
const RECOVER_S = 0.7; // pick: a bone off for this long (in time, not frames) may learn the new length
const BLAME_KEEP = 0.5; // s a joint found wrong stays the prime suspect…
const BLAME_MAX = 3; // …for at most this long in a row (then a new length may be learned)

class LowPass {
  constructor() {
    this.value = null;
  }
  apply(x, alpha) {
    this.value = this.value === null ? x : alpha * x + (1 - alpha) * this.value;
    return this.value;
  }
}

const alphaFor = (cutoff, dt) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  constructor(numbers = {}) {
    Object.assign(this, ONE_EURO.picture, numbers);
    this.x = new LowPass();
    this.dx = new LowPass();
    this.t = null;
  }
  filter(value, t) {
    if (this.t === null || t <= this.t) {
      this.t = t;
      this.dx.value = 0;
      return this.x.apply(value, 1);
    }
    const dt = t - this.t;
    this.t = t;
    const speed = (value - this.x.value) / dt;
    const smoothSpeed = this.dx.apply(speed, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(smoothSpeed);
    return this.x.apply(value, alphaFor(cutoff, dt));
  }
}

export class LandmarkFilter {
  /**
   * @param {object} options
   *   tolerance: a bone may be this many times shorter/longer than usual (default 1.6)
   *   warmup: good frames needed before a bone is checked
   *   recover: after this many rejected frames in a row, accept the new length
   */
  constructor({ tolerance = 1.6, warmup = 8, recover = 20, smooth = true, pick = false, profile = null, estimate = false } = {}) {
    Object.assign(this, { tolerance, warmup, recover, smooth, pick, profile, estimate });
    this.reset();
  }

  reset() {
    this.bones = new Map(); // "a-b" -> { length, seen, rejected }
    this.filters = new Map(); // landmark index -> OneEuro per coordinate
    this.last = new Map(); // landmark index -> last good filtered point
    this.rejectedFrames = 0;
    this.raw = new Map(); // pick: landmark index -> { p, t } last accepted raw point
    this.offsets = new Map(); // estimate: "from>to" -> { d: [dx, dy], t } from the last frame both were good
    this.estimates = new Map(); // estimate: index -> { x, y, from, age } this frame (display only)
    this.reasons = new Map(); // index -> why it was dropped this frame (debug display)
    this.blame = new Map(); // pick: index -> { since, last } times it was found to be the wrong end
    // the registered lengths are known before the first frame
    if (this.profile?.bones) {
      for (const [a, b] of BONES) {
        const ref = this.profile.bones[`${a}-${b}`];
        if (ref?.median > 0) this.bones.set(`${a}-${b}`, { length: ref.median, seen: this.warmup, rejected: 0, ref: ref.median, unit: "3d" });
      }
    }
  }

  _boneLength(a, b) {
    if (a.length >= 6 && b.length >= 6) return Math.hypot(a[3] - b[3], a[4] - b[4], a[5] - b[5]);
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  /** Indices whose position this frame is impossible. */
  _outliers(lm, t) {
    if (this.pick || this.profile) return this._outliersPick(lm, t);
    const bad = new Set();
    for (const [a, b] of BONES) {
      const pa = lm[a];
      const pb = lm[b];
      if (!pa || !pb || pa[2] < VISIBLE || pb[2] < VISIBLE) continue;
      const length = this._boneLength(pa, pb);
      if (!(length > 0)) continue;
      const key = `${a}-${b}`;
      const bone = this.bones.get(key);
      if (!bone) {
        this.bones.set(key, { length, seen: 1, rejected: 0 });
        continue;
      }
      const ratio = length / bone.length;
      const odd = ratio > this.tolerance || ratio < 1 / this.tolerance;
      if (odd && bone.seen >= this.warmup && bone.rejected < this.recover) {
        bone.rejected += 1;
        bad.add(a);
        bad.add(b);
        continue;
      }
      // accept: follow slowly (fast while warming up, or after recovering)
      const rate = bone.seen < this.warmup || bone.rejected >= this.recover ? 0.5 : 0.1;
      bone.length += rate * (length - bone.length);
      bone.seen += 1;
      bone.rejected = 0;
    }
    return bad;
  }

  /**
   * Body-profile mode: like _outliers, but when a bone is off, only the end that is really
   * wrong is dropped. Evidence per joint: its other bones (agree or not) and how far it
   * jumped since it was last accepted. When it stays unclear, both ends go (as before).
   */
  _outliersPick(lm, t) {
    const bad = new Set();
    this.reasons.clear();
    const odd = []; // bones that are off this frame
    const okN = new Map(); // joint -> bones that agree
    const oddN = new Map(); // joint -> bones that are off
    const add = (m, i) => m.set(i, (m.get(i) ?? 0) + 1);
    const has3d = (p) => p.length >= 6 && [p[3], p[4], p[5]].every(Number.isFinite);
    // judged on the state BEFORE this frame, so the order of the bones does not matter
    const previousBlame = new Map(this.blame);
    // refBad: the bone disagrees with the REGISTERED length; then the suspect stays the
    // suspect past BLAME_MAX (otherwise the blame would flip onto the good end)
    const blamed = (i, refBad = false) => {
      const b = previousBlame.get(i);
      return !!b && t >= b.last && t - b.last <= BLAME_KEEP && (refBad || t - b.since <= BLAME_MAX);
    };
    for (const [a, b] of BONES) {
      const pa = lm[a];
      const pb = lm[b];
      if (!pa || !pb || pa[2] < VISIBLE || pb[2] < VISIBLE) continue;
      const unit = has3d(pa) && has3d(pb) ? "3d" : "2d";
      const length = this._boneLength(pa, pb);
      if (!(length > 0)) continue;
      const key = `${a}-${b}`;
      let bone = this.bones.get(key);
      if (bone && bone.unit && bone.unit !== unit) {
        // picture units can't be compared with 3D. A registered/3D length is kept through a
        // short loss of 3D; a length first learned in 2D is relearned once 3D appears.
        if (bone.unit === "2d" && unit === "3d" && Number.isFinite(length) && length > 0) this.bones.set(key, { length, seen: 1, rejected: 0, unit });
        continue;
      }
      if (!Number.isFinite(length)) continue;
      if (!bone) {
        this.bones.set(key, { length, seen: 1, rejected: 0, unit });
        continue;
      }
      const ratio = length / bone.length;
      const off = ratio > this.tolerance || ratio < 1 / this.tolerance;
      // how long it has been off, in seconds (frame counts mean different times at 15 and 60 fps);
      // a gap or time going backwards starts over
      if (bone.lastT == null || t == null || t < bone.lastT || t - bone.lastT > 0.3) bone.offSince = null;
      bone.lastT = t;
      if (off) bone.offSince ??= t;
      else bone.offSince = null;
      const recovering = off && t != null && t - bone.offSince < RECOVER_S;
      // with a registered length, a long occlusion can't make a wrong length "normal"
      const refOk = !bone.ref || (length / bone.ref <= this.tolerance && length / bone.ref >= 1 / this.tolerance);
      // a bone whose end is the known suspect does not "get used to" the wrong length
      if (off && bone.seen >= this.warmup && (recovering || !refOk || blamed(a) || blamed(b))) {
        bone.rejected += 1;
        odd.push([a, b, !refOk]);
        add(oddN, a);
        add(oddN, b);
        continue;
      }
      const rate = bone.seen < this.warmup || off ? 0.5 : 0.1; // off here = recovered after RECOVER_S
      bone.length += rate * (length - bone.length);
      bone.seen += 1;
      bone.rejected = 0;
      bone.offSince = null;
      add(okN, a);
      add(okN, b);
    }
    // how far a joint moved since it was last accepted, in units of a typical bone (2D)
    const jump = (i) => {
      const r = this.raw.get(i);
      if (!r || t == null || t - r.t > 0.3) return null;
      return Math.hypot(lm[i][0] - r.p[0], lm[i][1] - r.p[1]);
    };
    for (const [a, b, refBad] of odd) {
      const score = (i) => (oddN.get(i) ?? 0) - (okN.get(i) ?? 0); // higher = more suspicious
      const [sa, sb] = [score(a), score(b)];
      let culprit = null;
      // 1. strong movement evidence: one end jumped, the other did not, both last seen
      //    at about the same moment. A joint with few neighbours has little evidence of
      //    being right (e.g. a shoulder whose arm is not seen), so a jump may overrule a
      //    one-point score difference. (Outside review 2026-12-18: the wrong shoulder
      //    was kept and the good hip dropped.)
      const [ja, jb] = [jump(a), jump(b)];
      if (ja !== null && jb !== null && Math.abs(this.raw.get(a).t - this.raw.get(b).t) < 0.05) {
        const span = Math.hypot(lm[a][0] - lm[b][0], lm[a][1] - lm[b][1]);
        const minJump = Math.max(4, span * 0.15);
        if (ja > minJump && ja > 3 * Math.max(jb, 1) && sb - sa <= 1) culprit = a;
        else if (jb > minJump && jb > 3 * Math.max(ja, 1) && sa - sb <= 1) culprit = b;
      }
      // 2. the end found wrong a moment ago stays the suspect unless clearly outvoted
      if (culprit === null && blamed(a, refBad) !== blamed(b, refBad) && (refBad || Math.abs(sa - sb) <= 1)) culprit = blamed(a, refBad) ? a : b;
      // 3. the end whose other bones disagree more
      if (culprit === null && sa !== sb) culprit = sa > sb ? a : b;
      if (culprit !== null) {
        const b0 = this.blame.get(culprit);
        this.blame.set(culprit, { since: b0 && t - b0.last <= BLAME_KEEP ? b0.since : t, last: t });
      }
      if (culprit !== null) {
        bad.add(culprit);
        this.reasons.set(culprit, `${a}-${b} 길이 이상`);
      } else {
        bad.add(a);
        bad.add(b);
        this.reasons.set(a, `${a}-${b} 길이 이상(어느 쪽인지 불명확)`);
        this.reasons.set(b, `${a}-${b} 길이 이상(어느 쪽인지 불명확)`);
      }
    }
    for (let i = 0; i < lm.length; i++) if (!bad.has(i) && lm[i]?.[2] >= VISIBLE) this.raw.set(i, { p: [lm[i][0], lm[i][1]], t });
    return bad;
  }

  /** Virtual skeleton (display only): dropped joints follow a neighbour that is still seen. */
  _estimate(out, t) {
    this.estimates.clear();
    if (!this.estimate) return;
    const good = (i) => out[i] && out[i][2] >= VISIBLE;
    for (const [a, b] of BONES) {
      if (good(a) && good(b)) {
        this.offsets.set(`${a}>${b}`, { d: [out[b][0] - out[a][0], out[b][1] - out[a][1]], t });
        this.offsets.set(`${b}>${a}`, { d: [out[a][0] - out[b][0], out[a][1] - out[b][1]], t });
      }
    }
    for (let i = 0; i < out.length; i++) {
      if (good(i) || !this.last.has(i)) continue;
      let best = null;
      for (const [a, b] of BONES) {
        const from = a === i ? b : b === i ? a : null;
        if (from === null || !good(from)) continue;
        const o = this.offsets.get(`${from}>${i}`);
        if (!o || t - o.t > EST_MAX) continue;
        // prefer the body (hips, legs, other shoulder) over arms, then the newest offset
        const rank = from === 13 || from === 14 || from === 15 || from === 16 ? 1 : 0;
        if (!best || rank < best.rank || (rank === best.rank && o.t > best.o.t)) best = { from, o, rank };
      }
      if (best) {
        this.estimates.set(i, { x: out[best.from][0] + best.o.d[0], y: out[best.from][1] + best.o.d[1], from: best.from, age: t - best.o.t });
      }
    }
  }

  /** @returns cleaned landmarks (new arrays), or null when nobody is detected */
  apply(lm, t) {
    if (!lm) {
      this.estimates.clear();
      return null;
    }
    const out = this._apply(lm, t);
    this._estimate(out, t);
    return out;
  }

  _apply(lm, t) {
    const bad = this._outliers(lm, t);
    if (bad.size) this.rejectedFrames += 1;
    return lm.map((p, i) => {
      if (bad.has(i)) {
        const last = this.last.get(i);
        const kept = last ? [...last] : [...p];
        kept[2] = 0; // not trustworthy this frame
        return kept;
      }
      if (!this.smooth || p[2] < VISIBLE) {
        if (p[2] >= VISIBLE) this.last.set(i, [...p]);
        return [...p];
      }
      let f = this.filters.get(i);
      if (!f) {
        const { picture, world } = ONE_EURO;
        f = [new OneEuro(picture), new OneEuro(picture), new OneEuro(world), new OneEuro(world), new OneEuro(world)];
        this.filters.set(i, f);
      }
      const out = [f[0].filter(p[0], t), f[1].filter(p[1], t), p[2]];
      if (p.length >= 6) out.push(f[2].filter(p[3], t), f[3].filter(p[4], t), f[4].filter(p[5], t));
      this.last.set(i, out);
      return out;
    });
  }
}
