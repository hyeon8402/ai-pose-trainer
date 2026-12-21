// How much does the phone's height and tilt change the squat numbers? (2026-12-21)
// Real squats (MediaPipe heavy, 3D world landmarks) are put upright on a floor and filmed
// again by a virtual phone from the side at different heights, distances and tilts. Each
// virtual video goes through the app's own filter + SquatCounter, once as a gallery video
// (no tilt known: "up" = the picture's up) and once as the live camera (tilt sensor gives
// true up). Only geometry is simulated: how MediaPipe itself does from a high or low angle
// is NOT (that needs real footage).
//   node e2e/camera-sim.mjs [out.json]
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../web/js/filter.js";
import { SquatCounter } from "../web/js/exercises.js";

const VIDEOS = ["41946", "41949", "41951", "my27159", "my42071", "my29689"];
const W = 1080; // portrait phone video
const H = 1920;
const F = H / 2 / Math.tan(((69.4 / 2) * Math.PI) / 180); // main camera, ~26 mm equivalent
const AIM = 0.85; // where people point the phone: about the hips of a standing person (m)

const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => {
    const l = Math.hypot(...a);
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};
const mid = (a, b) => v3.mul(v3.add(a, b), 0.5);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

function load(name) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./${name}_heavy_landmarks.json.gz`, import.meta.url))).toString());
}

/**
 * The real squat as a scene: up = +Y, feet on the floor, standing still in place.
 * MediaPipe's world points are centred on the hips and turned with the original camera, so
 * "up" is the body's own axis (ankles -> shoulders) in the frames where the knees are
 * straightest (standing at the top). (The floor plane through heels and toes was tried
 * first: in front views it came out 70° off, the feet being too foreshortened.)
 */
function toScene(frames) {
  const ws = frames.filter((f) => f.w);
  const knee = (w) => {
    const a = v3.norm(v3.sub(w[23], w[25]));
    const b = v3.norm(v3.sub(w[27], w[25]));
    return (Math.acos(Math.max(-1, Math.min(1, v3.dot(a, b)))) * 180) / Math.PI;
  };
  const ks = ws.map((f) => knee(f.w)).sort((a, b) => b - a);
  const thr = ks[Math.floor(ks.length * 0.1)];
  let sum = [0, 0, 0];
  for (const f of ws) if (knee(f.w) >= thr) sum = v3.add(sum, v3.norm(v3.sub(mid(f.w[11], f.w[12]), mid(f.w[27], f.w[28]))));
  const up = v3.norm(sum);
  // facing: left hip -> right hip, flattened onto the floor
  const lat = v3.norm(
    [0, 1, 2].map((k) => median(frames.filter((f) => f.w).map((f) => {
      const d = v3.sub(f.w[24], f.w[23]);
      return d[k] - v3.dot(d, up) * up[k];
    }))),
  );
  const fwd = v3.norm(v3.cross(up, lat));
  const toS = (p) => [v3.dot(p, lat), v3.dot(p, up), v3.dot(p, fwd)]; // X = body's right, Y = up, Z = body's front
  const tiltOfOriginal = (Math.acos(Math.max(-1, Math.min(1, -up[1]))) * 180) / Math.PI;
  const scene = frames.map((fr) => {
    if (!fr.w) return { t: fr.t, P: null };
    const P = fr.w.map(toS);
    const ank = mid(P[27], P[28]);
    const floor = Math.min(...[29, 30, 31, 32].map((i) => P[i][1]));
    const shift = [-ank[0], -floor, -ank[2]]; // feet stay put on the floor
    return { t: fr.t, P: P.map((q) => v3.add(q, shift)), v: fr.l.map((q) => q[3]) };
  });
  return { scene, tiltOfOriginal };
}

/** A phone at height h (m), d m to the body's left side, aimed at AIM (or upright), rolled r°. */
function camera({ h, d, aim = true, pitch = null, roll = 0 }) {
  const U = [0, 1, 0];
  const f = [1, 0, 0]; // looks along +X: sees the body's left side
  const p = pitch ?? (aim ? Math.atan2(h - AIM, d) : 0); // + = looking down
  let z = v3.norm(v3.add(v3.mul(f, Math.cos(p)), v3.mul(U, -Math.sin(p))));
  let x = v3.norm(v3.cross(U, z));
  let y = v3.cross(z, x);
  if (v3.dot(y, U) > 0) {
    x = v3.mul(x, -1);
    y = v3.cross(z, x);
  }
  if (roll) {
    const r = (roll * Math.PI) / 180;
    [x, y] = [v3.add(v3.mul(x, Math.cos(r)), v3.mul(y, Math.sin(r))), v3.add(v3.mul(y, Math.cos(r)), v3.mul(x, -Math.sin(r)))];
  }
  const C = [-d, h, 0];
  return { x, y, z, C, pitch: (p * 180) / Math.PI, up: [v3.dot(U, x), v3.dot(U, y), v3.dot(U, z)] };
}

/** One virtual video through the app. sensor: give the counter true up (live camera). */
function run(scene, cam, sensor) {
  const f = new LandmarkFilter({ pick: false, estimate: false });
  const c = new SquatCounter();
  c.setUp(sensor ? cam.up : null);
  const dur = scene.at(-1).t;
  let j = 0;
  let inFrame = 0;
  let n = 0;
  for (let i = 0; i <= Math.floor(dur * 30); i++) {
    const t = i / 30;
    while (j + 1 < scene.length && Math.abs(scene[j + 1].t - t) <= Math.abs(scene[j].t - t)) j++;
    const fr = scene[j];
    let raw = null;
    if (fr.P) {
      const hip = mid(fr.P[23], fr.P[24]);
      let all = true;
      raw = fr.P.map((q, k) => {
        const r = v3.sub(q, cam.C);
        const X = v3.dot(r, cam.x);
        const Y = v3.dot(r, cam.y);
        const Z = v3.dot(r, cam.z);
        const u = (F * X) / Z + W / 2;
        const v = (F * Y) / Z + H / 2;
        if (k >= 11 && (u < 0 || u > W || v < 0 || v > H || Z <= 0)) all = false;
        const w = v3.sub(q, hip);
        return [u, v, fr.v[k], v3.dot(w, cam.x), v3.dot(w, cam.y), v3.dot(w, cam.z)];
      });
      n++;
      if (all) inFrame++;
    }
    c.update(f.apply(raw, 100 + t), 100 + t);
  }
  c.finish(100 + dur);
  const full = c.attempts.filter((a) => a.full && !a.check);
  const mean = (k) => {
    const xs = full.map((a) => a[k]).filter((x) => x != null && Number.isFinite(x));
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
  };
  return {
    reps: full.length,
    half: c.attempts.filter((a) => !a.full).length,
    check: c.attempts.filter((a) => a.check).length,
    depth: mean("depth"),
    knee: mean("minAngle"),
    torso: mean("torso"),
    speed: mean("meanVelocity"),
    travel: mean("travelCm"),
    score: mean("score"),
    inFrame: n ? inFrame / n : 0,
  };
}

const SETUPS = [
  { name: "기준: 엉덩이 높이 0.85m·2m·수평", h: 0.85, d: 2 },
  { name: "바닥 0.2m·올려다봄", h: 0.2, d: 2 },
  { name: "무릎 0.5m·올려다봄", h: 0.5, d: 2 },
  { name: "가슴 1.2m·내려다봄", h: 1.2, d: 2 },
  { name: "눈 1.5m·내려다봄", h: 1.5, d: 2 },
  { name: "선반 1.8m·내려다봄", h: 1.8, d: 2 },
  { name: "눈 1.5m·가까이 1.2m", h: 1.5, d: 1.2 },
  { name: "무릎 0.5m·가까이 1.2m", h: 0.5, d: 1.2 },
  { name: "눈 1.5m·멀리 3.5m", h: 1.5, d: 3.5 },
  { name: "높이만 다름: 0.4m 똑바로", h: 0.4, d: 2.5, aim: false },
  { name: "높이만 다름: 1.3m 똑바로", h: 1.3, d: 2.5, aim: false },
  { name: "옆으로 5° 기울어짐", h: 0.85, d: 2, roll: 5 },
  { name: "옆으로 10° 기울어짐", h: 0.85, d: 2, roll: 10 },
];

const out = { videos: {}, setups: SETUPS.map((s) => s.name) };
for (const name of VIDEOS) {
  const { scene, tiltOfOriginal } = toScene(load(name));
  const rows = SETUPS.map((s) => {
    const cam = camera(s);
    return { setup: s.name, pitch: cam.pitch, gallery: run(scene, cam, false), live: run(scene, cam, true) };
  });
  out.videos[name] = { tiltOfOriginal, rows };
  console.log(`\n== ${name} (원본 카메라 기울기 추정 ${tiltOfOriginal.toFixed(0)}°)`);
  const r1 = (x, d = 0) => (x == null ? "-" : x.toFixed(d));
  for (const r of rows) {
    const g = r.gallery;
    const l = r.live;
    console.log(
      `${r.setup.padEnd(22)} 기울기 ${r1(r.pitch).padStart(3)}° | 갤러리: ${g.reps}회 깊이 ${r1(g.depth).padStart(4)}° 무릎 ${r1(g.knee).padStart(3)}° 몸통 ${r1(g.torso).padStart(3)}° 속도 ${r1(g.speed, 2)} 점수 ${r1(g.score)} | 실시간: ${l.reps}회 깊이 ${r1(l.depth).padStart(4)}° 몸통 ${r1(l.torso).padStart(3)}° 점수 ${r1(l.score)} | 화면안 ${Math.round(100 * g.inFrame)}%`,
    );
  }
}
fs.writeFileSync(process.argv[2] ?? "/tmp/camera-sim.json", JSON.stringify(out, null, 1));
