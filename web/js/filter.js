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
 * Landmarks are arrays [x, y, visibility] or [x, y, visibility, wx, wy, wz].
 * (Added for the Korean fork: not part of the original project.)
 */

export const BONES = [
  [11, 13], [13, 15], [12, 14], [14, 16], // arms
  [11, 23], [12, 24], [11, 12], [23, 24], // torso
  [23, 25], [25, 27], [24, 26], [26, 28], // legs
];

const VISIBLE = 0.4;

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
  constructor({ minCutoff = 1.5, beta = 0.01, dCutoff = 1.0 } = {}) {
    Object.assign(this, { minCutoff, beta, dCutoff });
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
  constructor({ tolerance = 1.6, warmup = 8, recover = 20, smooth = true } = {}) {
    Object.assign(this, { tolerance, warmup, recover, smooth });
    this.reset();
  }

  reset() {
    this.bones = new Map(); // "a-b" -> { length, seen, rejected }
    this.filters = new Map(); // landmark index -> OneEuro per coordinate
    this.last = new Map(); // landmark index -> last good filtered point
    this.rejectedFrames = 0;
  }

  _boneLength(a, b) {
    if (a.length >= 6 && b.length >= 6) return Math.hypot(a[3] - b[3], a[4] - b[4], a[5] - b[5]);
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  /** Indices whose position this frame is impossible. */
  _outliers(lm) {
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

  /** @returns cleaned landmarks (new arrays), or null when nobody is detected */
  apply(lm, t) {
    if (!lm) return null;
    const bad = this._outliers(lm);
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
        f = [
          new OneEuro({ beta: 0.01 }), // x, pixels
          new OneEuro({ beta: 0.01 }), // y, pixels
          new OneEuro({ beta: 10 }), // world x, metres
          new OneEuro({ beta: 10 }),
          new OneEuro({ beta: 10 }),
        ];
        this.filters.set(i, f);
      }
      const out = [f[0].filter(p[0], t), f[1].filter(p[1], t), p[2]];
      if (p.length >= 6) out.push(f[2].filter(p[3], t), f[3].filter(p[4], t), f[4].filter(p[5], t));
      this.last.set(i, out);
      return out;
    });
  }
}
