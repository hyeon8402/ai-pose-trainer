// Body-profile mode (body-profile.js + LandmarkFilter pick/profile/estimate).
// All data here is synthetic: a side-view squatter drawn from joint angles, with faults
// injected on purpose (a shoulder that jumps like when a barbell hides it, etc.).
import test from "node:test";
import assert from "node:assert/strict";
import { LandmarkFilter } from "../js/filter.js";
import { SquatCounter } from "../js/exercises.js";
import { ProfileRecorder, loadProfile, saveProfile, clearProfile, PROFILE_KEY, partStatus } from "../js/body-profile.js";

const FPS = 30;
const M = 1 / 500; // "world" metres per pixel for the synthetic 3D

/** A person seen from the side (left side near). knee: knee angle; lean: torso from vertical. */
function person({ knee = 178, lean = 10, world = false, arms = true } = {}) {
  const phi = ((180 - knee) / 2) * (Math.PI / 180);
  const ankle = [400, 900];
  const kneeP = [ankle[0] + Math.sin(phi) * 200, ankle[1] - Math.cos(phi) * 200];
  const hip = [kneeP[0] - Math.sin(phi) * 200, kneeP[1] - Math.cos(phi) * 200];
  const l = (lean * Math.PI) / 180;
  const shoulder = [hip[0] + Math.sin(l) * 250, hip[1] - Math.cos(l) * 250];
  const elbow = [shoulder[0] + 20, shoulder[1] + 130];
  const wrist = [elbow[0] + 60, elbow[1] + 100];
  const lm = Array.from({ length: 33 }, () => [0, 0, 0]);
  const put = (i, p, vis = 0.95) => (lm[i] = world ? [p[0], p[1], vis, p[0] * M, p[1] * M, 0] : [p[0], p[1], vis]);
  put(11, shoulder);
  put(23, hip);
  put(25, kneeP);
  put(27, ankle);
  put(7, [shoulder[0] + 10, shoulder[1] - 90]); // ear
  if (arms) {
    put(13, elbow);
    put(15, wrist);
  }
  // the far (right) side: same place, a little behind, also seen in 3D (for front views)
  const far = (i, j) => put(j, [lm[i][0] - 5, lm[i][1]], world ? 0.95 : 0.1);
  for (const [i, j] of [[11, 12], [23, 24], [25, 26], [27, 28], [13, 14], [15, 16]]) if (lm[i][2]) far(i, j);
  return lm;
}

const ramp = (from, to, step) => {
  const out = [];
  const dir = Math.sign(to - from);
  for (let k = from; dir * (to - k) > 0; k += dir * step) out.push(k);
  out.push(to);
  return out;
};

/** Run a squat set through a filter + counter. fault(frame, i, lm) may change landmarks. */
function runSet(filter, { reps = 3, fault = null, lean = (knee) => 10 + (178 - knee) * 0.3 } = {}) {
  const c = new SquatCounter();
  let i = 0;
  const kneesPlan = [];
  for (let k = 0; k < 20; k++) kneesPlan.push(178);
  for (let r = 0; r < reps; r++) {
    kneesPlan.push(...ramp(178, 70, 2)); // slow-ish descent
    for (let k = 0; k < 9; k++) kneesPlan.push(70); // 0.3 s at the bottom
    kneesPlan.push(...ramp(70, 178, 4));
    for (let k = 0; k < 15; k++) kneesPlan.push(178);
  }
  let hipLost = 0;
  let hipSeenRaw = 0;
  for (const knee of kneesPlan) {
    let lm = person({ knee, lean: lean(knee) });
    if (fault) lm = fault(lm, i, knee) ?? lm;
    const t = i / FPS;
    const out = filter.apply(lm, t);
    if (lm[23][2] >= 0.4) {
      hipSeenRaw += 1;
      if (out[23][2] < 0.4) hipLost += 1;
    }
    c.update(out, t);
    i += 1;
  }
  c.finish?.(i / FPS);
  return { c, hipLostShare: hipLost / Math.max(1, hipSeenRaw) };
}

// a barbell "pulls" the shoulder point away for 12 frames around every bottom
const shoulderJump = (lm, i, knee) => {
  if (knee < 100) {
    lm[11] = [lm[23][0] + 30, lm[23][1] - 60, 0.9]; // the shoulder point slides down onto the hip
  }
  return lm;
};

test("profile mode off: the filter behaves exactly as before", () => {
  const a = new LandmarkFilter();
  const b = new LandmarkFilter({ pick: false, profile: null, estimate: false });
  for (let i = 0; i < 60; i++) {
    const lm = shoulderJump(person({ knee: 178 - i }), i, 178 - i);
    assert.deepEqual(a.apply(lm, i / FPS), b.apply(lm, i / FPS));
  }
});

test("a jumping shoulder: the old way drops the good hip too, the new way keeps it", () => {
  const old = runSet(new LandmarkFilter(), { fault: shoulderJump });
  const pick = runSet(new LandmarkFilter({ pick: true }), { fault: shoulderJump });
  assert.ok(old.hipLostShare > 0.1, `old way lost the hip in ${(old.hipLostShare * 100).toFixed(0)}% of frames`);
  assert.equal(pick.hipLostShare, 0, "new way never drops the good hip");
  assert.equal(pick.c.count, 3);
});

test("with no fault, the new way counts and times exactly like the old way", () => {
  const old = runSet(new LandmarkFilter());
  const pick = runSet(new LandmarkFilter({ pick: true }));
  assert.equal(old.c.count, 3);
  assert.equal(pick.c.count, 3);
  old.c.attempts.forEach((a, k) => {
    const b = pick.c.attempts[k];
    assert.equal(a.minAngle, b.minAngle);
    assert.equal(a.eccentric, b.eccentric);
  });
});

test("a jumping hip is not trusted (its other bones disagree too)", () => {
  const f = new LandmarkFilter({ pick: true });
  for (let i = 0; i < 20; i++) f.apply(person(), i / FPS);
  const lm = person();
  lm[23] = [lm[23][0] + 200, lm[23][1] - 150, 0.9];
  const out = f.apply(lm, 20 / FPS);
  assert.ok(out[23][2] < 0.4, "the hip is dropped");
  assert.ok(out[25][2] >= 0.4, "the knee stays");
  assert.ok(out[11][2] >= 0.4, "the shoulder stays");
});

test("unclear which end is wrong: both ends are dropped, as before", () => {
  const f = new LandmarkFilter({ pick: true, smooth: false });
  const bare = () => {
    const lm = person({ arms: false });
    for (const i of [7, 12, 24, 26, 28, 25, 27]) lm[i] = [0, 0, 0]; // only shoulder-hip left
    return lm;
  };
  for (let i = 0; i < 20; i++) f.apply(bare(), i / FPS);
  const lm = bare();
  lm[11] = [lm[11][0] + 100, lm[11][1] - 200, 0.9]; // longer torso, both ends jump a bit
  lm[23] = [lm[23][0] - 80, lm[23][1] + 120, 0.9];
  const out = f.apply(lm, 20 / FPS);
  assert.ok(out[11][2] < 0.4 && out[23][2] < 0.4);
});

test("hidden shoulders: torso held 0.2 s on screen, never scored, then 'not measured'", () => {
  const c = new SquatCounter();
  let t = 0;
  const step = (lm) => c.update(lm, (t += 1 / FPS));
  for (let k = 0; k < 20; k++) step(person());
  for (const knee of ramp(178, 120, 2)) step(person({ knee, lean: 20 }));
  const hide = (lm) => {
    lm[11][2] = 0;
    lm[12][2] = 0;
    return lm;
  };
  step(hide(person({ knee: 118, lean: 20 }))); // 0.03 s hidden
  assert.notEqual(c.torso, null, "short gap: the last lean stays on screen");
  for (let k = 0; k < 9; k++) step(hide(person({ knee: 116 - k * 2, lean: 60 }))); // 0.33 s hidden
  assert.equal(c.torso, null, "long gap: not measured");
  for (const knee of ramp(98, 70, 2)) step(hide(person({ knee, lean: 60 })));
  for (const knee of ramp(70, 178, 4)) step(person({ knee, lean: 15 }));
  for (let k = 0; k < 15; k++) step(person());
  const rep = c.attempts.at(-1);
  assert.ok(rep.full);
  assert.ok(rep.torsoSeen.held >= 1 && rep.torsoSeen.missing >= 5, JSON.stringify(rep.torsoSeen));
  // the hidden 60° lean was never measured, so it can't be the worst lean of the rep
  assert.ok(rep.formValue < 40, `worst lean ${rep.formValue}`);
});

test("a real lean is kept: correction does not erase posture changes", () => {
  const lean = (knee) => 10 + (178 - knee) * 0.4; // up to ~53° at the bottom
  const old = runSet(new LandmarkFilter(), { reps: 1, lean });
  const pick = runSet(new LandmarkFilter({ pick: true, estimate: true }), { reps: 1, lean });
  const [a, b] = [old.c.attempts[0], pick.c.attempts[0]];
  assert.ok(b.formValue > 45, `worst lean ${b.formValue}`);
  assert.ok(Math.abs(a.formValue - b.formValue) < 1);
});

test("virtual skeleton: a dropped shoulder follows the hip for 0.5 s, display only", () => {
  const f = new LandmarkFilter({ pick: true, estimate: true });
  for (let i = 0; i < 20; i++) f.apply(person(), i / FPS);
  let i = 20;
  let out = null;
  for (; i < 26; i++) {
    const lm = person({ knee: 150 });
    lm[11] = [lm[23][0] + 30, lm[23][1] - 60, 0.9]; // the shoulder point slides down onto the hip
    out = f.apply(lm, i / FPS);
  }
  assert.ok(out[11][2] < 0.4, "the estimate is not returned as visible");
  const e = f.estimates.get(11);
  assert.ok(e, "an estimate is shown");
  assert.equal(e.from, 23);
  assert.ok(e.age <= 0.5);
  for (; i < 45; i++) {
    const lm = person({ knee: 150 });
    lm[11] = [lm[23][0] + 30, lm[23][1] - 60, 0.9]; // the shoulder point slides down onto the hip
    f.apply(lm, i / FPS);
  }
  assert.equal(f.estimates.has(11), false, "after 0.5 s it is hidden, not guessed");
});

test("registration: still frames make a profile; moving or cut-off frames say why", () => {
  const r = new ProfileRecorder();
  const size = { width: 1080, height: 1920 };
  let t = 0;
  const front = () => {
    const lm = person({ world: true });
    for (const [i, j] of [[11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28]]) lm[j] = [lm[i][0] - 80, lm[i][1], 0.95, (lm[i][0] - 80) * M, lm[i][1] * M, 0];
    return lm;
  };
  const moving = front();
  r.collectFrame(front(), (t += 1 / FPS), "front", size);
  // the whole body sways (the median joint moves 6 cm in one frame)
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) moving[i] = [moving[i][0] + 30, moving[i][1], 0.95, (moving[i][0] + 30) * M, moving[i][1] * M, 0];
  assert.match(r.collectFrame(moving, (t += 1 / FPS), "front", size).reason, /움직/);
  // a waving wrist alone does not stop the recording
  const wave = front();
  wave[15] = [wave[15][0] + 80, wave[15][1], 0.95, (wave[15][0] + 80) * M, wave[15][1] * M, 0];
  r.collectFrame(front(), (t += 1 / FPS), "front", size);
  assert.equal(r.collectFrame(wave, (t += 1 / FPS), "front", size).ok, true);
  const cut = front();
  cut[28] = [cut[28][0], 2000, 0.95, cut[28][0] * M, 4, 0];
  assert.equal(r.collectFrame(cut, (t += 1 / FPS), "front", size).reason, "오른쪽 발목이 화면 밖에 있어요");
  const hidden = front();
  hidden[12][2] = 0.3;
  assert.equal(r.collectFrame(hidden, (t += 1 / FPS), "front", size).reason, "오른쪽 어깨가 잘 안 보여요");
  let frames = 0;
  while (!r.done("front") && frames++ < 400) r.collectFrame(front(), (t += 1 / FPS), "front", size);
  assert.ok(r.done("front"));
  while (!r.done("side")) r.collectFrame(person({ world: true }), (t += 1 / FPS), "side", size);
  const p = r.buildProfile("full");
  assert.deepEqual(p.parts, { 어깨: true, 골반: true, 몸통: true, 팔: true, 다리: true });
  assert.ok(Math.abs(p.bones["23-25"].median - 200 * M) < 1e-6);
  assert.ok(p.earOffset !== null);
});

test("registration: a bone whose length keeps jumping around is not registered", () => {
  const r = new ProfileRecorder();
  let t = 0;
  let k = 0;
  while (!r.done("side")) {
    const lm = person({ world: true });
    const s = 1 + (k++ % 2 ? 0.3 : -0.3); // the shin reads 30% longer or shorter every other frame
    lm[27] = [lm[25][0], lm[25][1] + 200 * s, 0.95, lm[25][0] * M, (lm[25][1] + 200 * s) * M, 0];
    r.collectFrame(lm, (t += 1 / FPS), "side");
    r.prev = null; // judge the length spread only, not the movement
  }
  const p = r.buildProfile();
  assert.equal(p.bones["25-27"], undefined);
  assert.ok(p.all["25-27"].variation > 0.12);
  assert.ok(p.bones["23-25"]);
});

test("registration with a hidden arm: the rest is still usable", () => {
  const r = new ProfileRecorder();
  let t = 0;
  while (!r.done("side")) r.collectFrame(person({ world: true, arms: false }), (t += 1 / FPS), "side");
  const p = r.buildProfile();
  assert.equal(p.parts.팔, false);
  assert.equal(p.parts.다리 || p.parts.몸통, false, "side view alone has no far side");
  assert.ok(p.bones["23-25"], "near thigh registered");
});

test("profile storage: round trip, and broken data never breaks the app", () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  assert.equal(loadProfile(storage), null);
  const p = { version: 1, bones: { "23-25": { median: 0.42, mad: 0.01, n: 40 } } };
  assert.ok(saveProfile(p, storage));
  assert.deepEqual(loadProfile(storage), p);
  mem.set(PROFILE_KEY, "{not json");
  assert.equal(loadProfile(storage), null);
  mem.set(PROFILE_KEY, JSON.stringify({ version: 99, bones: {} }));
  assert.equal(loadProfile(storage), null);
  mem.set(PROFILE_KEY, JSON.stringify({ version: 1, bones: { "23-25": { median: -1 } } }));
  assert.equal(loadProfile(storage), null);
  clearProfile(storage);
  assert.equal(mem.has(PROFILE_KEY), false);
  assert.deepEqual(partStatus(null), { 어깨: false, 골반: false, 몸통: false, 팔: false, 다리: false });
  const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
  assert.equal(loadProfile(throwing), null);
  assert.equal(saveProfile(p, throwing), false);
});

test("a registered profile catches a wrong shoulder from the very first frame", () => {
  // the bar is on from the start: without a profile the filter learns the wrong length
  const profile = { version: 1, bones: { "11-23": { median: 250 * M }, "23-25": { median: 200 * M }, "25-27": { median: 200 * M } } };
  const wrong = () => {
    const lm = person({ world: true, arms: false });
    lm[11] = [lm[11][0] + 150, lm[11][1] - 200, 0.9, (lm[11][0] + 150) * M, (lm[11][1] - 200) * M, 0];
    return lm;
  };
  const plain = new LandmarkFilter({ pick: true });
  const withProfile = new LandmarkFilter({ pick: true, profile });
  let a;
  let b;
  for (let i = 0; i < 10; i++) {
    a = plain.apply(wrong(), i / FPS);
    b = withProfile.apply(wrong(), i / FPS);
  }
  assert.ok(a[11][2] >= 0.4, "without a profile the wrong shoulder looks normal");
  assert.ok(b[11][2] < 0.4, "with a profile it is caught");
  assert.ok(b[23][2] >= 0.4, "and the hip is kept");
});

test("outside review counterexample: a shoulder with few neighbours that jumps is the wrong one", () => {
  // shoulder 11 jumps (0,0) -> (200,0); 12 and 23 stay. The shoulder width still looks fine,
  // so by bone votes alone the hip looked guilty. The jump decides.
  const frame = (x) => {
    const lm = Array.from({ length: 33 }, () => [0, 0, 0]);
    lm[11] = [x, 0, 1];
    lm[12] = [100, 0, 1];
    lm[23] = [0, 100, 1];
    return lm;
  };
  for (const profile of [null, { bones: { "11-23": { median: 1 } } }]) {
    const f = new LandmarkFilter({ pick: true, smooth: false, profile });
    for (let i = 0; i < 160; i++) {
      let lm = frame(i < 10 ? 0 : 200);
      if (profile) lm = lm.map(([x, y, v]) => [x, y, v, x / 100, y / 100, 0]);
      const out = f.apply(lm, i / FPS);
      if (i === 10 || i === 40) {
        assert.ok(out[11][2] < 0.4, `${profile ? "profile" : "no profile"} frame ${i}: wrong shoulder dropped`);
        assert.equal(out[23][2], 1, `${profile ? "profile" : "no profile"} frame ${i}: hip kept`);
      }
      // with a registered length the good hip is never blamed later on either
      if (profile && i === 159) assert.equal(out[23][2], 1);
    }
  }
});
