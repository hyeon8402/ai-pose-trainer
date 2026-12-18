/**
 * "My body" registration: the user stands still in front of the camera (front 5 s, side
 * 5 s) and the usual length of each bone is learned. LandmarkFilter uses it in body-profile
 * mode to tell a joint hidden by a barbell from a real movement (see filter.js).
 *
 * Only numbers are stored (medians, spreads, sample counts) — no picture, no face.
 * The lengths are the pose model's 3D estimates ("world" metres), not real bone lengths.
 * (Added for the Korean fork: not part of the original project.)
 */
import { BONES } from "./filter.js";

export const PROFILE_KEY = "ai-pose-trainer.bodyProfile.v1";
export const PROFILE_VERSION = 1;
export const MIN_SAMPLES = 30; // per bone
export const MIN_VIS = 0.7; // both ends at least this well seen
export const STILL_M = 0.012; // typical joint change between frames above this (+ STILL_PER_S per second) = "moving" (3D metres)
export const STILL_PER_S = 0.15;
export const MAX_VARIATION = 0.12; // a bone whose lengths spread more than this (MAD / median) is not registered
export const VIEW_SECONDS = 5; // accepted (still, complete) seconds per view

export const JOINT_KO = {
  11: "왼쪽 어깨", 12: "오른쪽 어깨", 13: "왼쪽 팔꿈치", 14: "오른쪽 팔꿈치", 15: "왼쪽 손목", 16: "오른쪽 손목",
  23: "왼쪽 골반", 24: "오른쪽 골반", 25: "왼쪽 무릎", 26: "오른쪽 무릎", 27: "왼쪽 발목", 28: "오른쪽 발목",
};

/** Body parts shown to the user, and the bones each needs. */
export const PARTS = {
  어깨: ["11-12"],
  골반: ["23-24"],
  몸통: ["11-23", "12-24"],
  팔: ["11-13", "13-15", "12-14", "14-16"],
  다리: ["23-25", "25-27", "24-26", "26-28"],
};

/** Korean subject particle: 이 after a final consonant, else 가. */
const iga = (word) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return word + (c >= 0 && c < 11172 && c % 28 ? "이" : "가");
};

const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const CORE = [11, 12, 23, 24, 25, 26, 27, 28];
const has3d = (p) => p && p.length >= 6 && [p[3], p[4], p[5]].every(Number.isFinite);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Collects still frames from the camera and turns them into a profile. */
export class ProfileRecorder {
  constructor() {
    this.samples = {}; // "a-b" -> [3D lengths]
    this.samples2d = { front: {}, side: {} }; // view -> "a-b" -> [picture lengths]
    this.ear = []; // side view: (shoulder-hip angle) - (ear-hip angle), degrees
    this.time = { front: 0, side: 0 }; // accepted seconds per view
    this.prev = null;
    this.prevT = null;
  }

  /**
   * Offer one frame. view: "front" | "side". size: { width, height } of the picture.
   * Returns { ok, reason } — reason in Korean when the frame was not used.
   */
  collectFrame(lm, t, view, size = null) {
    if (!lm) return this._skip(t, "사람이 안 보여요");
    const dt = this.prevT === null ? 0 : Math.min(0.2, Math.max(0, t - this.prevT));
    // in the side view only the near side is needed; the far side may be hidden
    const near = view === "side" ? this._nearSide(lm) : null;
    // must be seen: shoulders, hips, knees, ankles (side view: only the near side).
    // Arms are optional: their bones are added when they are seen.
    const core = view === "side" ? CORE.filter((i) => i % 2 === near % 2) : CORE;
    for (const i of core) {
      const p = lm[i];
      if (size && p && (p[0] < 0 || p[1] < 0 || p[0] > size.width || p[1] > size.height)) return this._skip(t, `${iga(JOINT_KO[i])} 화면 밖에 있어요`);
      if (!p || p[2] < MIN_VIS) return this._skip(t, `${iga(JOINT_KO[i])} 잘 안 보여요`);
      if (!has3d(p)) return this._skip(t, "3D 좌표가 없어요 (다른 모델이 필요해요)");
    }
    const sideOk = (i) => view !== "side" || i % 2 === near % 2;
    const seen = (i) => sideOk(i) && lm[i]?.[2] >= MIN_VIS && has3d(lm[i]) && (!size || (lm[i][0] >= 0 && lm[i][1] >= 0 && lm[i][0] <= size.width && lm[i][1] <= size.height));
    const need = JOINTS.filter(seen);
    // still enough? the typical (median) change of the main joints, allowing a little per
    // second for the model's own jitter; a moving wrist alone does not stop the recording
    if (this.prev && dt > 0) {
      const ids = core.filter((i) => has3d(this.prev[i]) && this.prev[i][2] >= MIN_VIS);
      const changes = ids.map((i) => Math.hypot(lm[i][3] - this.prev[i][3], lm[i][4] - this.prev[i][4], lm[i][5] - this.prev[i][5]));
      if (ids.length < 3 || median(changes) > STILL_M + STILL_PER_S * dt) {
        this.prev = lm;
        this.prevT = t;
        return { ok: false, reason: "움직이고 있어요. 자세를 잠시 유지해 주세요" };
      }
    }
    this.prev = lm;
    this.prevT = t;
    for (const [a, b] of BONES) {
      if (!need.includes(a) || !need.includes(b)) continue;
      const key = `${a}-${b}`;
      const pa = lm[a];
      const pb = lm[b];
      (this.samples[key] ??= []).push(Math.hypot(pa[3] - pb[3], pa[4] - pb[4], pa[5] - pb[5]));
      (this.samples2d[view][key] ??= []).push(Math.hypot(pa[0] - pb[0], pa[1] - pb[1]));
    }
    if (view === "side") {
      const [ear, sh, hip] = near === 11 ? [7, 11, 23] : [8, 12, 24];
      if (lm[ear]?.[2] >= MIN_VIS) {
        const ang = (p, q) => (Math.atan2(p[0] - q[0], -(p[1] - q[1])) * 180) / Math.PI;
        this.ear.push(ang(lm[sh], lm[hip]) - ang(lm[ear], lm[hip]));
      }
    }
    this.time[view] += dt;
    return { ok: true, reason: null };
  }

  _skip(t, reason) {
    this.prevT = t;
    return { ok: false, reason };
  }

  /** The side facing the camera in a side view: the better-seen shoulder (11 or 12). */
  _nearSide(lm) {
    const score = (s) => [s, s + 12, s + 14, s + 16].reduce((x, i) => x + (lm[i]?.[2] ?? 0), 0);
    return score(11) >= score(12) ? 11 : 12;
  }

  done(view) {
    return this.time[view] >= VIEW_SECONDS;
  }

  /** Summary numbers to store, with a status per body part. */
  buildProfile(model = null) {
    const bones = {};
    for (const [key, xs] of Object.entries(this.samples)) {
      if (!xs.length) continue;
      const m = median(xs);
      const mad = median(xs.map((x) => Math.abs(x - m)));
      const variation = m > 0 ? mad / m : Infinity;
      bones[key] = { median: m, mad, n: xs.length, variation, ok: xs.length >= MIN_SAMPLES && Number.isFinite(m) && m > 0 && variation <= MAX_VARIATION };
    }
    const picture = {};
    for (const [view, map] of Object.entries(this.samples2d)) {
      picture[view] = {};
      for (const [key, xs] of Object.entries(map)) if (xs.length) picture[view][key] = { median: median(xs), n: xs.length };
    }
    const profile = {
      version: PROFILE_VERSION,
      created: Date.now(),
      model,
      bones: Object.fromEntries(Object.entries(bones).filter(([, b]) => b.ok)), // only what is reliable
      all: bones, // including the parts without enough data (for the status screen)
      picture, // pixel lengths per view (depend on the camera distance: not used for checks)
      earOffset: this.ear.length >= MIN_SAMPLES ? median(this.ear) : null,
      seconds: { ...this.time },
    };
    profile.parts = partStatus(profile);
    return profile;
  }
}

/** { 어깨: true/false, ... } — registered or not enough data. */
export function partStatus(profile) {
  const out = {};
  for (const [part, keys] of Object.entries(PARTS)) out[part] = keys.every((k) => profile?.bones?.[k]?.median > 0);
  return out;
}

/** A stored profile, or null (none, broken or an older format). Never throws. */
export function loadProfile(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || p.version !== PROFILE_VERSION || typeof p.bones !== "object" || p.bones === null) return null;
    for (const [key, b] of Object.entries(p.bones)) {
      if (!/^\d+-\d+$/.test(key) || !(b?.median > 0 && b.median < 3)) return null; // metres
    }
    return p;
  } catch (_error) {
    return null;
  }
}

/** Returns true when saved. */
export function saveProfile(profile, storage = globalThis.localStorage) {
  try {
    storage.setItem(PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch (_error) {
    return false;
  }
}

export function clearProfile(storage = globalThis.localStorage) {
  try {
    storage.removeItem(PROFILE_KEY);
  } catch (_error) {
    /* nothing to do */
  }
}
