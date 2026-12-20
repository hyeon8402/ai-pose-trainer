// The muscle fatigue map in 3D: the app's own body sculpture turned into a 3D model (Tripo AI,
// from the same front/back picture as img/body.webp), turned with a finger.
//
// The model is one piece with no muscles in it, so the colours come from the 2D map: the muscle
// regions drawn on body.webp (body-photo.js) are painted into a canvas, and the shader projects
// every point of the body onto that picture, from the front for surfaces facing forward and from
// the back for the rest. The 3D model was fitted to the picture (same height, centred), see FIT.
// Tapping reads the muscle under the finger from a second canvas with one colour per muscle.

import * as T from "../../vendor/three-bundle.js?v=0.187.0";
import { PHOTO, regionPolygons, smoothPath } from "./body-photo.js";
import { MUSCLES } from "./catalog.js";
import { fatigueColor } from "./body.js";

const MODEL = "models/body.glb?v=1";
// model units → body.webp pixels: front view looks at +x (picture x = cx - z), back at -x
const FIT = { y0: 0.4895, front: { cx: 224, top: 7, s: 983 / 0.979 }, back: { cx: 672, top: 6, s: 971 / 0.979 } };
const MUSCLE_IDS = Object.keys(MUSCLES);

let viewer = null; // one viewer for the app; its canvas moves into each new map
let failed = false;

export const supported3d = () => {
  if (failed) return false;
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (_e) {
    return false;
  }
};

/** Paint the muscle regions: fill(muscle) → colour or null; stroke for the picked one. */
function paint(ctx, fill, picked) {
  ctx.clearRect(0, 0, PHOTO.width, PHOTO.height);
  for (const r of regionPolygons()) {
    const color = fill(r.muscle);
    const isPicked = picked && r.muscle === picked;
    if (!color && !isPicked) continue;
    const path = new Path2D(smoothPath(r.points));
    if (color) {
      ctx.fillStyle = color;
      ctx.fill(path);
    }
    if (isPicked && r.muscle === picked) {
      ctx.lineWidth = 5;
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.stroke(path);
    }
  }
}

function makeViewer(onPick) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.className = "map3d-canvas";
  canvas.setAttribute("aria-label", "근육 피로도 3D 지도 (손가락으로 돌리기, 부위를 누르면 자세히)");

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(26, 1, 0.05, 20);
  scene.add(new T.HemisphereLight(0xfff4e8, 0x1a1c24, 1.1));
  const key = new T.DirectionalLight(0xffffff, 2.4);
  key.position.set(1.2, 2.2, 2.4);
  scene.add(key);
  const rim = new T.DirectionalLight(0x9fb4ff, 1.1);
  rim.position.set(-2, 1.5, -2);
  scene.add(rim);

  const pivot = new T.Group(); // turned by the finger
  scene.add(pivot);

  // colour overlay and tap lookup, both in body.webp's pixel space
  const over = document.createElement("canvas");
  over.width = PHOTO.width;
  over.height = PHOTO.height;
  const overCtx = over.getContext("2d");
  const tex = new T.CanvasTexture(over);
  tex.flipY = false;
  tex.colorSpace = T.SRGBColorSpace;
  const ids = document.createElement("canvas");
  ids.width = PHOTO.width;
  ids.height = PHOTO.height;
  const idsCtx = ids.getContext("2d", { willReadFrequently: true });
  paint(idsCtx, (m) => `rgb(${(MUSCLE_IDS.indexOf(m) + 1) * 10},0,0)`);

  const uBodyInv = { value: new T.Matrix4() };
  let body = null; // gltf.scene: its local space is the model's own space
  let mesh = null;
  const v = {
    canvas,
    ready: null,
    angle: 0.35, // a little turned at first, so it reads as 3D
    tilt: 0,
    zoom: 1,
    spin: true,
    picked: null,
    fatigue: {},
    host: null,
  };

  v.ready = (async () => {
    const loader = new T.GLTFLoader();
    loader.setMeshoptDecoder(T.MeshoptDecoder);
    const gltf = await loader.loadAsync(MODEL);
    body = gltf.scene;
    body.rotation.y = -Math.PI / 2; // the model faces +x
    body.traverse((o) => {
      if (!o.isMesh) return;
      mesh = o;
      const mat = o.material;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uFat = { value: tex };
        shader.uniforms.uBodyInv = uBodyInv;
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vW3;\nvarying vec3 vN3;")
          .replace("#include <fog_vertex>", "#include <fog_vertex>\nvW3 = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvN3 = normalize(mat3(modelMatrix) * objectNormal);");
        const f = FIT;
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform sampler2D uFat;\nuniform mat4 uBodyInv;\nvarying vec3 vW3;\nvarying vec3 vN3;")
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            {
              vec3 bp = (uBodyInv * vec4(vW3, 1.0)).xyz;
              vec3 bn = normalize(mat3(uBodyInv) * vN3);
              vec2 fu = vec2((${f.front.cx.toFixed(1)} - bp.z * ${f.front.s.toFixed(3)}) / ${PHOTO.width.toFixed(1)}, (${f.front.top.toFixed(1)} + (${f.y0} - bp.y) * ${f.front.s.toFixed(3)}) / ${PHOTO.height.toFixed(1)});
              vec2 bu = vec2((${f.back.cx.toFixed(1)} + bp.z * ${f.back.s.toFixed(3)}) / ${PHOTO.width.toFixed(1)}, (${f.back.top.toFixed(1)} + (${f.y0} - bp.y) * ${f.back.s.toFixed(3)}) / ${PHOTO.height.toFixed(1)});
              vec4 cf = texture2D(uFat, fu);
              vec4 cb = texture2D(uFat, bu);
              vec4 c = mix(cb, cf, smoothstep(-0.18, 0.18, bn.x));
              float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
              diffuseColor.rgb = mix(diffuseColor.rgb, c.rgb * (0.45 + lum * 1.1), c.a * 0.82);
            }`,
          );
      };
      mat.needsUpdate = true;
    });
    // centre and size: 1 unit tall
    const box = new T.Box3().setFromObject(body);
    const size = box.getSize(new T.Vector3());
    const k = 1 / size.y;
    body.scale.setScalar(k);
    body.position.copy(box.getCenter(new T.Vector3()).multiplyScalar(-k));
    pivot.add(body);
    recolor();
    resize();
    loop();
  })();

  function recolor() {
    paint(overCtx, (m) => {
      const p = v.fatigue[m]?.percent ?? 0;
      return p < 5 ? null : fatigueColor(p);
    }, v.picked);
    tex.needsUpdate = true;
    draw();
  }

  function resize() {
    const host = v.host;
    if (!host) return;
    const w = host.clientWidth || 320;
    const h = Math.round(w * 1.45);
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  }

  function draw() {
    if (!body) return;
    pivot.rotation.set(v.tilt, v.angle, 0);
    const dist = 2.4 / v.zoom;
    camera.position.set(0, 0.02, dist);
    camera.lookAt(0, v.zoom > 1.01 ? 0.05 : 0, 0);
    scene.updateMatrixWorld(true);
    uBodyInv.value.copy(body.matrixWorld).invert();
    renderer.render(scene, camera);
  }

  // ---- turning: slow spin until touched; horizontal drag turns, pinch zooms, tap picks ----
  let raf = 0;
  let last = 0;
  let idleSince = 0;
  function loop(t = 0) {
    raf = 0;
    if (!canvas.isConnected || document.visibilityState !== "visible") return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    if (v.spin) v.angle += dt * 0.35;
    else if (performance.now() - idleSince > 6000 && !pointers.size) v.spin = true;
    draw();
    raf = requestAnimationFrame(loop);
  }
  v.wake = () => {
    if (!raf && body) {
      last = 0;
      raf = requestAnimationFrame(loop);
    }
  };
  document.addEventListener("visibilitychange", () => v.wake());

  const pointers = new Map();
  let start = null;
  let pinch = null;
  canvas.style.touchAction = "pan-y";
  canvas.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    v.spin = false;
    idleSince = performance.now();
    if (pointers.size === 1) start = { x: e.clientX, y: e.clientY, t: performance.now(), angle: v.angle, tilt: v.tilt, moved: false };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: v.zoom };
      start = null;
    }
    v.wake();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    idleSince = performance.now();
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      v.zoom = Math.min(2.6, Math.max(0.85, (pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d));
      return;
    }
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) start.moved = true;
    v.angle = start.angle + dx * 0.012;
    v.tilt = Math.max(-0.35, Math.min(0.35, start.tilt + dy * 0.004));
  });
  const end = (e) => {
    const was = start;
    pointers.delete(e.pointerId);
    idleSince = performance.now();
    if (pointers.size < 2) pinch = null;
    if (e.type === "pointerup" && was && !was.moved && performance.now() - was.t < 400) pick(e);
    if (!pointers.size) start = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("dblclick", () => {
    v.zoom = v.zoom > 1.2 ? 1 : 1.8;
    v.tilt = 0;
    draw();
  });

  const ray = new T.Raycaster();
  function pick(e) {
    if (!mesh) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(mesh, false)[0];
    if (!hit) return;
    const p = hit.point.clone().applyMatrix4(uBodyInv.value);
    const n = hit.face ? hit.face.normal.clone().transformDirection(mesh.matrixWorld).transformDirection(uBodyInv.value) : new T.Vector3(1, 0, 0);
    const f = n.x >= 0 ? FIT.front : FIT.back;
    const x = n.x >= 0 ? f.cx - p.z * f.s : f.cx + p.z * f.s;
    const y = f.top + (FIT.y0 - p.y) * f.s;
    const px = idsCtx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    const muscle = px[3] > 200 && px[0] % 10 === 0 ? MUSCLE_IDS[px[0] / 10 - 1] : null;
    if (muscle) onPick(muscle);
  }

  v.recolor = recolor;
  v.resize = resize;
  v.draw = draw;
  globalThis.addEventListener("resize", () => resize());
  return v;
}

/**
 * Put the 3D map into `host` (replacing what is there once the model has loaded), coloured by
 * `fatigue`. `onPick(muscle)` is called when a muscle is tapped. Resolves false if 3D can't run.
 */
export async function mount3d(host, fatigue, { picked = null, onPick = () => {} } = {}) {
  if (!supported3d()) return false;
  try {
    viewer = viewer || makeViewer((m) => viewer.onPick?.(m));
    viewer.onPick = onPick;
    viewer.fatigue = fatigue;
    viewer.picked = picked;
    viewer.host = host;
    await viewer.ready;
    if (!host.isConnected) return true;
    host.replaceChildren(viewer.canvas);
    host.classList.add("ready");
    viewer.resize();
    viewer.recolor();
    viewer.wake();
    return true;
  } catch (e) {
    console.warn("3D map failed", e);
    failed = true;
    viewer = null;
    return false;
  }
}

/** New colours (time slider) without touching anything else. */
export function recolor3d(fatigue, picked) {
  if (!viewer) return;
  viewer.fatigue = fatigue;
  if (picked !== undefined) viewer.picked = picked;
  viewer.recolor();
}
