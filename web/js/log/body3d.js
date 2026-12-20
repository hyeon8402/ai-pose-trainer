// The muscle fatigue map in 3D: the app's own body sculpture turned into a 3D model (Tripo AI,
// from the same front/back picture as img/body.webp), turned with a finger.
//
// The model is one piece with no muscles in it, so the muscles come from the 2D map: the regions
// drawn on body.webp (body-photo.js) become one ID map — every pixel holds the number of the
// muscle there (0 = none), later regions on top, exactly as the 2D map draws them. The shader
// projects each point of the body onto that map (front picture for surfaces facing forward, back
// picture otherwise) and colours it from a small palette indexed by that number; tapping reads the
// same map with the same rule, so what you see is what you tap. Moving the time slider changes
// only the palette. FIT is how the model was matched to the picture (same height, centred).
//
// Drawing happens only when something changes; the slow first spin stops at the first touch and
// never runs while the card is off screen or the app is hidden.

import * as T from "../../vendor/three-bundle.js?v=0.187.1";
import { PHOTO, regionPolygons, smoothPath } from "./body-photo.js";
import { MUSCLES } from "./catalog.js";
import { fatigueColor } from "./body.js";

const MODEL = "models/body.glb?v=1";
// model units → body.webp pixels: front view looks at +x (picture x = cx - z), back at -x
export const FIT = { y0: 0.4895, front: { cx: 224, top: 7, s: 983 / 0.979 }, back: { cx: 672, top: 6, s: 971 / 0.979 } };
/** Fixed muscle numbers: 0 = no muscle, 1… in catalog order. */
export const MUSCLE_IDS = Object.keys(MUSCLES);
// a surface this close to side-on may borrow the other picture's muscle when its own has none
export const SIDE = 0.35;
const PAL = 24; // palette slots (>= muscles + 1)

let viewer = null; // one viewer for the app; its canvas moves into each new map
let failed = false;
let can3d = null;

export function supported3d() {
  if (failed) return false;
  if (can3d === null) {
    try {
      can3d = Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch (_e) {
      can3d = false;
    }
  }
  return can3d;
}

/**
 * The ID map: Uint8Array(width × height), muscle number per pixel. Each region is filled on its
 * own and a pixel belongs to it when at least half covered, later regions winning — the same
 * stacking as the 2D picture, with no blended edges that could read as another muscle.
 */
export function buildIdMap(regions = regionPolygons(), w = PHOTO.width, h = PHOTO.height) {
  const map = new Uint8Array(w * h);
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  for (const r of regions) {
    const id = MUSCLE_IDS.indexOf(r.muscle) + 1;
    if (!id) continue;
    const pts = r.points.trim().split(" ").map((s) => s.split(",").map(Number));
    const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[0])) - 12));
    const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[1])) - 12));
    const x1 = Math.min(w, Math.ceil(Math.max(...pts.map((p) => p[0])) + 12));
    const y1 = Math.min(h, Math.ceil(Math.max(...pts.map((p) => p[1])) + 12));
    if (x1 <= x0 || y1 <= y0) continue;
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = "#fff";
    ctx.fill(new Path2D(smoothPath(r.points)));
    const a = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) if (a[((y - y0) * (x1 - x0) + (x - x0)) * 4 + 3] >= 128) map[y * w + x] = id;
    }
  }
  return map;
}

/**
 * Which muscle a body point shows, given its position and (interpolated) normal in model space.
 * The shader runs the same rule. Returns a muscle number (0 = none).
 */
export function idAtBody(map, p, nx, w = PHOTO.width, h = PHOTO.height) {
  const at = (view) => {
    const f = FIT[view];
    const x = Math.floor(view === "front" ? f.cx - p.z * f.s : f.cx + p.z * f.s);
    const y = Math.floor(f.top + (FIT.y0 - p.y) * f.s);
    return x < 0 || y < 0 || x >= w || y >= h ? 0 : map[y * w + x];
  };
  const own = at(nx >= 0 ? "front" : "back");
  if (own || Math.abs(nx) >= SIDE) return own;
  return at(nx >= 0 ? "back" : "front");
}

function makeViewer() {
  const ac = new AbortController();
  const on = (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal: ac.signal });
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.className = "map3d-canvas";
  canvas.setAttribute("aria-label", "근육 피로도 3D 지도 (손가락으로 돌리기, 부위를 누르면 자세히)");
  canvas.style.touchAction = "pan-y";

  // the canvas plus three view buttons, moved together into each map
  const wrap = document.createElement("div");
  wrap.className = "map3d-wrap";
  const bar = document.createElement("div");
  bar.className = "map3d-views";
  bar.innerHTML = `<button type="button" data-view="front">앞</button><button type="button" data-view="back">뒤</button><button type="button" data-view="reset">전체 보기</button>`;
  wrap.append(canvas, bar);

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

  const idMap = buildIdMap();
  const idTex = new T.DataTexture(idMap, PHOTO.width, PHOTO.height, T.RedFormat, T.UnsignedByteType);
  idTex.minFilter = idTex.magFilter = T.NearestFilter;
  idTex.generateMipmaps = false;
  idTex.flipY = false;
  idTex.unpackAlignment = 1;
  idTex.needsUpdate = true;
  const pal = Array.from({ length: PAL }, () => new T.Vector4(0, 0, 0, 0));
  const uniforms = {
    uIds: { value: idTex },
    uPal: { value: pal },
    uPicked: { value: 0 },
    uBodyInv: { value: new T.Matrix4() },
  };

  let body = null; // gltf.scene: its local space is the model's own space
  const meshes = [];
  const v = {
    wrap,
    canvas,
    angle: 0.35, // a little turned at first, so it reads as 3D
    tilt: 0,
    zoom: 1,
    focus: new T.Vector3(), // zoom centre, in model space
    spin: !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    picked: null,
    fatigue: {},
    host: null,
    onPick: () => {},
    renders: 0,
    idMap,
  };

  const f = FIT;
  const glsl = (x) => x.toFixed(4);
  const patch = (mat) => {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vW3;\nvarying vec3 vN3;")
        .replace("#include <fog_vertex>", "#include <fog_vertex>\nvW3 = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvN3 = normalize(mat3(modelMatrix) * objectNormal);");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform sampler2D uIds;
          uniform vec4 uPal[${PAL}];
          uniform int uPicked;
          uniform mat4 uBodyInv;
          varying vec3 vW3;
          varying vec3 vN3;
          int idAt(ivec2 q) {
            if (q.x < 0 || q.y < 0 || q.x >= ${PHOTO.width} || q.y >= ${PHOTO.height}) return 0;
            return int(texelFetch(uIds, q, 0).r * 255.0 + 0.5);
          }`,
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          {
            vec3 bp = (uBodyInv * vec4(vW3, 1.0)).xyz;
            vec3 bn = normalize(mat3(uBodyInv) * vN3);
            ivec2 qf = ivec2(floor(vec2(${glsl(f.front.cx)} - bp.z * ${glsl(f.front.s)}, ${glsl(f.front.top)} + (${f.y0} - bp.y) * ${glsl(f.front.s)})));
            ivec2 qb = ivec2(floor(vec2(${glsl(f.back.cx)} + bp.z * ${glsl(f.back.s)}, ${glsl(f.back.top)} + (${f.y0} - bp.y) * ${glsl(f.back.s)})));
            bool front = bn.x >= 0.0;
            ivec2 q = front ? qf : qb;
            int id = idAt(q);
            if (id == 0 && abs(bn.x) < ${SIDE.toFixed(2)}) { q = front ? qb : qf; id = idAt(q); }
            if (id > 0) {
              vec4 c = uPal[id];
              float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
              diffuseColor.rgb = mix(diffuseColor.rgb, c.rgb * (0.45 + lum * 1.1), c.a * 0.82);
              if (id == uPicked) {
                bool edge = idAt(q + ivec2(3, 0)) != id || idAt(q - ivec2(3, 0)) != id || idAt(q + ivec2(0, 3)) != id || idAt(q - ivec2(0, 3)) != id;
                diffuseColor.rgb = edge ? vec3(1.0) : diffuseColor.rgb * 1.15;
              }
            }
          }`,
        );
    };
    mat.needsUpdate = true;
  };

  v.ready = (async () => {
    const loader = new T.GLTFLoader();
    loader.setMeshoptDecoder(T.MeshoptDecoder);
    const gltf = await loader.loadAsync(MODEL);
    body = gltf.scene;
    body.rotation.y = -Math.PI / 2; // the model faces +x
    body.traverse((o) => {
      if (!o.isMesh) return;
      meshes.push(o);
      patch(o.material);
    });
    if (!meshes.length) throw new Error("no mesh in model");
    const box = new T.Box3().setFromObject(body);
    const k = 1 / box.getSize(new T.Vector3()).y;
    body.scale.setScalar(k);
    body.position.copy(box.getCenter(new T.Vector3()).multiplyScalar(-k));
    pivot.add(body);
    recolor();
    resize();
  })();

  function recolor() {
    for (let i = 0; i < PAL; i++) pal[i].set(0, 0, 0, 0);
    MUSCLE_IDS.forEach((m, i) => {
      const p = v.fatigue[m]?.percent ?? 0;
      if (p < 5) return;
      const c = new T.Color(fatigueColor(p)); // sRGB hex → linear, as the shader works in linear
      pal[i + 1].set(c.r, c.g, c.b, 1);
    });
    uniforms.uPicked.value = v.picked ? MUSCLE_IDS.indexOf(v.picked) + 1 : 0;
    request();
  }

  function resize() {
    if (!v.host) return;
    const w = v.host.clientWidth || 320;
    const h = Math.round(w * 1.45);
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    request();
  }

  function draw() {
    if (!body) return;
    pivot.rotation.set(v.tilt, v.angle, 0);
    scene.updateMatrixWorld(true);
    const target = v.zoom > 1.01 ? v.focus.clone().applyMatrix4(body.matrixWorld).multiplyScalar(Math.min(1, (v.zoom - 1) / 0.8)) : new T.Vector3();
    target.z = 0;
    camera.position.set(target.x, target.y + 0.02, 2.4 / v.zoom);
    camera.lookAt(target);
    uniforms.uBodyInv.value.copy(body.matrixWorld).invert();
    renderer.render(scene, camera);
    v.renders++;
  }

  // ---- drawing only when needed ----
  let raf = 0;
  let last = 0;
  let onScreen = true;
  let tween = null;
  const visible = () => canvas.isConnected && onScreen && document.visibilityState === "visible";
  function request() {
    if (!raf && body && visible()) raf = requestAnimationFrame(frame);
  }
  function frame(t) {
    raf = 0;
    if (!visible()) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    let more = false;
    if (v.spin) {
      v.angle += dt * 0.25;
      more = true;
    }
    if (tween) {
      const k = Math.min(1, (t - tween.t0) / 260);
      const e = k * (2 - k);
      v.angle = tween.a0 + (tween.a1 - tween.a0) * e;
      v.tilt = tween.t + (0 - tween.t) * e;
      v.zoom = tween.z0 + (tween.z1 - tween.z0) * e;
      if (k >= 1) tween = null;
      more = true;
    }
    draw();
    if (more) raf = requestAnimationFrame(frame);
    else last = 0;
  }
  const io = new IntersectionObserver((list) => {
    onScreen = list.some((e) => e.isIntersecting);
    if (onScreen) request();
  });
  io.observe(canvas);
  on(document, "visibilitychange", () => request());
  on(globalThis, "resize", () => resize());

  const turnTo = (angle, zoom = 1) => {
    v.spin = false;
    // the nearest way round
    const a1 = angle + Math.round((v.angle - angle) / (2 * Math.PI)) * 2 * Math.PI;
    tween = { t0: performance.now(), a0: v.angle, a1, t: v.tilt, z0: v.zoom, z1: zoom };
    if (zoom === 1) v.focus.set(0, 0, 0);
    request();
  };
  on(bar, "click", (e) => {
    const b = e.target.closest("[data-view]");
    if (!b) return;
    const view = b.dataset.view;
    turnTo(view === "back" ? Math.PI : view === "front" ? 0 : 0.35);
  });

  // ---- touch: horizontal drag turns, pinch zooms, tap picks, double tap zooms there ----
  const pointers = new Map();
  let start = null;
  let pinch = null;
  let tapTimer = 0;
  let lastTap = null;
  on(canvas, "pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    v.spin = false;
    tween = null;
    if (pointers.size === 1) start = { x: e.clientX, y: e.clientY, t: performance.now(), angle: v.angle, tilt: v.tilt, moved: false };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      pinch = d > 20 ? { d, zoom: v.zoom } : null;
      start = null;
    }
  });
  on(canvas, "pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      v.zoom = Math.min(2.6, Math.max(0.85, (pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d));
      request();
      return;
    }
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) start.moved = true;
    v.angle = start.angle + dx * 0.012;
    v.tilt = Math.max(-0.35, Math.min(0.35, start.tilt + dy * 0.004));
    request();
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const was = start;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) start = null;
    if (e.type !== "pointerup" || !was || was.moved || performance.now() - was.t > 400) return;
    // a tap: wait a moment in case a second tap makes it a double tap (zoom there)
    const now = performance.now();
    if (lastTap && now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      clearTimeout(tapTimer);
      lastTap = null;
      zoomAt(e.clientX, e.clientY);
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    const { clientX, clientY } = e;
    tapTimer = setTimeout(() => {
      lastTap = null;
      const m = muscleAt(clientX, clientY);
      if (m) v.onPick(m);
    }, 280);
  };
  on(canvas, "pointerup", end);
  on(canvas, "pointercancel", end);
  on(canvas, "lostpointercapture", end);

  const ray = new T.Raycaster();
  function hitAt(clientX, clientY) {
    if (!body) return null;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera);
    return ray.intersectObject(body, true)[0] ?? null;
  }
  /** The muscle under a screen point — the same map and rule as the colours. */
  function muscleAt(clientX, clientY) {
    const hit = hitAt(clientX, clientY);
    if (!hit) return null;
    const inv = uniforms.uBodyInv.value;
    const p = hit.point.clone().applyMatrix4(inv);
    const nObj = hit.normal ?? hit.face?.normal ?? new T.Vector3(1, 0, 0); // interpolated, like the shader
    const n = nObj.clone().transformDirection(hit.object.matrixWorld).transformDirection(inv);
    const id = idAtBody(idMap, p, n.x);
    return id ? MUSCLE_IDS[id - 1] : null;
  }
  function zoomAt(clientX, clientY) {
    const hit = hitAt(clientX, clientY);
    if (v.zoom > 1.2 || !hit) return turnTo(v.angle, 1);
    v.focus.copy(hit.point).applyMatrix4(uniforms.uBodyInv.value);
    v.spin = false;
    tween = { t0: performance.now(), a0: v.angle, a1: v.angle, t: v.tilt, z0: v.zoom, z1: 1.9 };
    request();
  }

  v.recolor = recolor;
  v.resize = resize;
  v.request = request;
  v.draw = draw;
  v.muscleAt = muscleAt;
  v.setView = (angle, tilt = 0, zoom = 1) => {
    v.spin = false;
    tween = null;
    Object.assign(v, { angle, tilt, zoom });
    request();
  };
  /** For tests: the screen point showing a picture pixel (front or back view), or null. */
  v.screenOf = (view, px, py) => {
    if (!body) return null;
    draw();
    const fv = FIT[view];
    const z = view === "front" ? (fv.cx - px) / fv.s : (px - fv.cx) / fv.s;
    const y = FIT.y0 - (py - fv.top) / fv.s;
    const from = new T.Vector3(view === "front" ? 2 : -2, y, z).applyMatrix4(body.matrixWorld);
    const dir = new T.Vector3(view === "front" ? -1 : 1, 0, 0).transformDirection(body.matrixWorld);
    const hit = new T.Raycaster(from, dir).intersectObject(body, true)[0];
    if (!hit) return null;
    const s = hit.point.clone().project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + ((s.x + 1) / 2) * r.width, y: r.top + ((1 - s.y) / 2) * r.height };
  };
  v.dispose = () => {
    ac.abort();
    io.disconnect();
    cancelAnimationFrame(raf);
    clearTimeout(tapTimer);
    body?.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const t of ["map", "normalMap", "roughnessMap", "metalnessMap"]) o.material[t]?.dispose();
      o.material.dispose();
    });
    idTex.dispose();
    renderer.dispose();
    wrap.remove();
  };
  on(canvas, "webglcontextlost", (e) => {
    e.preventDefault();
    failed = true;
    const host = v.host;
    v.dispose();
    viewer = null;
    host?.dispatchEvent(new CustomEvent("map3d-lost", { bubbles: true }));
  });
  return v;
}

/**
 * Put the 3D map into `host` (replacing what is there once the model has loaded), coloured by
 * `fatigue`. `onPick(muscle)` is called when a muscle is tapped. Resolves false if 3D can't run.
 */
export async function mount3d(host, fatigue, { picked = null, onPick = () => {} } = {}) {
  if (!supported3d()) return false;
  let v = viewer;
  try {
    if (!v) {
      v = makeViewer();
      viewer = v;
    }
    v.onPick = onPick;
    v.fatigue = fatigue;
    v.picked = picked;
    v.host = host;
    await v.ready;
    if (!host.isConnected || v.host !== host) return true; // a newer map took over
    host.replaceChildren(v.wrap);
    host.classList.add("ready");
    v.resize();
    v.recolor();
    if (globalThis.location?.search.includes("test3d")) globalThis.__map3d = v;
    return true;
  } catch (e) {
    console.warn("3D map failed", e);
    failed = true;
    v?.dispose?.();
    viewer = null;
    return false;
  }
}

/** New colours (time slider) or a new pick, without touching anything else. */
export function recolor3d(fatigue, picked) {
  if (!viewer) return;
  viewer.fatigue = fatigue;
  if (picked !== undefined) viewer.picked = picked;
  viewer.recolor();
}
