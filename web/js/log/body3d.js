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
// Since 12-20 (GPT 3D review, v11) the muscles come from a mask made on the 3D model itself when
// it is there: one muscle number per vertex (models/muscles.u8, made for this exact body.glb —
// checked by SHA-256) plus a 4096² UV patch that redraws the borders (models/muscle-patch.png:
// 0 = no muscle, 1–19 = muscle, 255 = keep the vertex number). Colours and taps both read it. The
// 2D projection above stays as the fallback when the mask, the model or WebGL features don't fit.
//
// Drawing happens only when something changes; the slow first spin stops at the first touch and
// never runs while the card is off screen or the app is hidden.

import * as T from "../../vendor/three-bundle.js?v=0.187.2";
import { PHOTO, regionPolygons, smoothPath } from "./body-photo.js";
import { MUSCLES } from "./catalog.js";
import { fatigueColor } from "./body.js";

const MODEL = "models/body.glb?v=1";
const MASK = "models/muscles.u8?v=3";
const MASK_META = "models/muscles.json?v=15";
const PATCH = "models/muscle-patch.png?v=15";
const PATCH_SIZE = 4096;
const KEEP = 255;
// model units → body.webp pixels: front view looks at +x (picture x = cx - z), back at -x
export const FIT = { y0: 0.4895, front: { cx: 224, top: 7, s: 983 / 0.979 }, back: { cx: 672, top: 6, s: 971 / 0.979 } };
/** Fixed muscle numbers: 0 = no muscle, 1… in catalog order. */
export const MUSCLE_IDS = Object.keys(MUSCLES);
// a surface this close to side-on may borrow the other picture's muscle when its own has none
export const SIDE = 0.35;
const PAL = 24; // palette slots (>= muscles + 1)
// a second tap within this time (and 30 px) is a double tap: zoom there, no pick. The single tap
// waits exactly as long, so the two can never disagree (12-20 GPT 11번: 280 vs 300 left a gap).
export const DOUBLE_TAP_MS = 300;
// "구분 색": every muscle its own colour instead of fatigue, to see where one muscle ends and the
// next begins (for checking the mask on the phone). Neighbours get far-apart hues.
export const DISTINCT = {
  chest: "#22c55e", frontDelt: "#ef4444", sideDelt: "#f472b6", rearDelt: "#a855f7",
  biceps: "#facc15", triceps: "#14b8a6", forearms: "#fb923c",
  abs: "#8b5cf6", obliques: "#f59e0b",
  traps: "#06b6d4", upperBack: "#84cc16", lats: "#3b82f6", lowerBack: "#e879f9",
  glutes: "#f43f5e", quads: "#0ea5e9", hamstrings: "#eab308", adductors: "#a3e635", abductors: "#c084fc", calves: "#10b981",
};
const DISTINCT_KEY = "ai-pose-trainer.map3dDistinct";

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

async function sha256(buf) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * An 8-bit greyscale PNG (no interlace) → raw bytes, decoded here: the browser's image path would
 * need a 64 MB RGBA canvas for 4096² and may apply colour management. Null for any other PNG.
 */
export async function decodeGrayPng(buf) {
  const d = new DataView(buf);
  const u8 = new Uint8Array(buf);
  if (d.getUint32(0) !== 0x89504e47 || typeof DecompressionStream === "undefined") return null;
  let w = 0;
  let h = 0;
  const parts = [];
  for (let i = 8; i + 8 <= u8.length; ) {
    const len = d.getUint32(i);
    const type = String.fromCharCode(...u8.subarray(i + 4, i + 8));
    if (type === "IHDR") {
      w = d.getUint32(i + 8);
      h = d.getUint32(i + 12);
      const [depth, color, , , interlace] = u8.subarray(i + 16, i + 21);
      if (depth !== 8 || color !== 0 || interlace !== 0) return null;
    } else if (type === "IDAT") parts.push(u8.subarray(i + 8, i + 8 + len));
    else if (type === "IEND") break;
    i += 12 + len;
  }
  if (!w || !h || !parts.length) return null;
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  if (raw.length !== (w + 1) * h) return null;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w + 1)];
    const src = y * (w + 1) + 1;
    const o = y * w;
    if (f === 0) {
      out.set(raw.subarray(src, src + w), o);
      continue;
    }
    for (let x = 0; x < w; x++) {
      const a = x ? out[o + x - 1] : 0; // left
      const b = y ? out[o - w + x] : 0; // up
      const c = x && y ? out[o - w + x - 1] : 0; // up-left
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (f !== 0) return null;
      out[o + x] = (raw[src + x] + pred) & 255;
    }
  }
  return { w, h, data: out };
}

/** The UV patch as raw bytes (one per texel, row 0 = v 0), or null. */
async function loadPatch(meta) {
  try {
    const res = await fetch(PATCH);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (meta.patch?.sha256 && (await sha256(buf)) !== meta.patch.sha256) return null;
    const img = await decodeGrayPng(buf);
    return img && img.w === PATCH_SIZE && img.h === PATCH_SIZE ? img.data : null;
  } catch (_e) {
    return null;
  }
}

/** The surface mask (vertex numbers + names), checked against the model bytes, or null. */
async function loadMask(modelBuf) {
  try {
    const [mres, jres] = await Promise.all([fetch(MASK), fetch(MASK_META)]);
    if (!mres.ok || !jres.ok) return null;
    const meta = await jres.json();
    const ids = new Uint8Array(await mres.arrayBuffer());
    if (meta.ids?.[0] !== "none" || meta.ids.length > PAL) return null;
    const [ms, gs] = await Promise.all([sha256(ids), sha256(modelBuf)]);
    if (ms !== meta.maskSha256 || gs !== meta.modelSha256) return null;
    return { ids, meta };
  } catch (_e) {
    return null;
  }
}

/**
 * Which muscle number a surface point shows: the patch texel at its (texture-transformed) UV when
 * that holds a muscle or "none", else the vertex numbers weighed by the barycentric position —
 * a number needs more than half the weight, so a tap right on a blended border picks nothing.
 */
export function surfaceIdAt(ids, patch, face, bary, uv) {
  if (patch && uv) {
    const x = Math.min(PATCH_SIZE - 1, Math.max(0, Math.floor(uv.x * PATCH_SIZE)));
    const y = Math.min(PATCH_SIZE - 1, Math.max(0, Math.floor(uv.y * PATCH_SIZE)));
    const p = patch[y * PATCH_SIZE + x];
    if (p !== KEEP) return p;
  }
  const votes = new Map();
  for (const [vi, w] of [[face.a, bary.x], [face.b, bary.y], [face.c, bary.z]]) votes.set(ids[vi], (votes.get(ids[vi]) || 0) + w);
  let best = 0;
  let bw = 0;
  for (const [id, w] of votes) if (w > bw) [best, bw] = [id, w];
  return bw > 0.5 ? best : 0;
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
  bar.innerHTML = `<button type="button" data-view="front">앞</button><button type="button" data-view="back">뒤</button><button type="button" data-view="reset">전체 보기</button><button type="button" data-view="distinct" class="distinct-btn" aria-pressed="false">구분 색</button>`;
  const legend = document.createElement("div");
  legend.className = "map3d-legend";
  legend.hidden = true;
  legend.innerHTML = Object.entries(DISTINCT)
    .map(([m, c]) => `<span><i style="background:${c}"></i>${MUSCLES[m]?.name ?? m}</span>`)
    .join("");
  wrap.append(canvas, bar, legend);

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
    uPatch: { value: null },
    uHasPatch: { value: false },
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
    onClear: () => {}, // a tap on an uncoloured band of the 3D mask (patch 0)
    renders: 0,
    idMap,
    mode: "projection", // or "surface" once the 3D mask is in
    order: ["none", ...MUSCLE_IDS], // palette slot → muscle name
    debug: null, // tests: { muscle: "#hex" } instead of fatigue colours
    distinct: false, // "구분 색" switch
  };
  try {
    v.distinct = localStorage.getItem(DISTINCT_KEY) === "1";
  } catch (_e) {}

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

  // the 3D mask: palette by vertex number (interpolated across a triangle), the UV patch on top
  const patchSurface = (mat) => {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\nattribute float muscleId;\nuniform vec4 uPal[${PAL}];\nvarying vec4 vTint;`)
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n{ vec4 c = uPal[int(muscleId + 0.5)]; vTint = vec4(c.rgb * c.a, c.a); }");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform vec4 uPal[${PAL}];\nuniform sampler2D uPatch;\nuniform bool uHasPatch;\nvarying vec4 vTint;`)
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          {
            vec4 t = vTint;
            #ifdef USE_MAP
            if (uHasPatch) {
              ivec2 q = clamp(ivec2(floor(vMapUv * ${PATCH_SIZE}.0)), ivec2(0), ivec2(${PATCH_SIZE - 1}));
              int pid = int(texelFetch(uPatch, q, 0).r * 255.0 + 0.5);
              if (pid < ${PAL}) { vec4 c = uPal[pid]; t = vec4(c.rgb * c.a, c.a); }
            }
            #endif
            float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            diffuseColor.rgb = diffuseColor.rgb * (1.0 - t.a) + t.rgb * (0.45 + lum * 1.1);
          }`,
        );
    };
    mat.customProgramCacheKey = () => "ai-pt-surface-v11";
    mat.needsUpdate = true;
  };
  let surf = null; // { ids, patch, meta }

  v.ready = (async () => {
    const loader = new T.GLTFLoader();
    loader.setMeshoptDecoder(T.MeshoptDecoder);
    const res = await fetch(MODEL);
    if (!res.ok) throw new Error(`model ${res.status}`);
    const modelBuf = await res.arrayBuffer();
    const forced = globalThis.location?.search.match(/map3d=(projection|surface|nopatch)/)?.[1];
    const [gltf, mask] = await Promise.all([loader.parseAsync(modelBuf.slice(0), ""), forced === "projection" ? null : loadMask(modelBuf)]);
    body = gltf.scene;
    body.rotation.y = -Math.PI / 2; // the model faces +x
    body.traverse((o) => {
      if (!o.isMesh) return;
      meshes.push(o);
    });
    if (!meshes.length) throw new Error("no mesh in model");
    const one = meshes.length === 1 ? meshes[0] : null;
    if (mask && one && one.geometry.attributes.position.count === mask.ids.length && mask.meta.vertexCount === mask.ids.length) {
      const patchBytes = forced === "nopatch" || !one.material.map ? null : await loadPatch(mask.meta);
      one.geometry.setAttribute("muscleId", new T.BufferAttribute(mask.ids, 1));
      if (patchBytes) {
        const tex = new T.DataTexture(patchBytes, PATCH_SIZE, PATCH_SIZE, T.RedFormat, T.UnsignedByteType);
        tex.minFilter = tex.magFilter = T.NearestFilter;
        tex.generateMipmaps = false;
        tex.flipY = false;
        tex.unpackAlignment = 1;
        tex.needsUpdate = true;
        uniforms.uPatch.value = tex;
        uniforms.uHasPatch.value = true;
      } else {
        uniforms.uPatch.value = idTex; // any texture; not read
      }
      surf = { ids: mask.ids, patch: patchBytes, meta: mask.meta, mesh: one };
      v.mode = "surface";
      v.order = mask.meta.ids;
      v.patched = Boolean(patchBytes);
      patchSurface(one.material);
    } else {
      for (const o of meshes) patch(o.material);
    }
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
    const surface = v.mode === "surface";
    v.order.forEach((m, i) => {
      if (!i) return;
      const colors = v.debug || (v.distinct ? DISTINCT : null);
      const hex = colors ? colors[m] : (v.fatigue[m]?.percent ?? 0) >= 5 ? fatigueColor(v.fatigue[m].percent) : null;
      const picked = surface && m === v.picked;
      if (!hex && !picked) return;
      const c = new T.Color(hex || "#ffffff"); // sRGB hex → linear, as the shader works in linear
      if (picked) c.lerp(new T.Color(1, 1, 1), hex ? 0.45 : 1); // the 3D mask has no outline: lighten instead
      // the projection shader applies 0.82 itself; the surface shader takes the strength from here
      pal[i].set(c.r, c.g, c.b, surface ? (picked && !hex ? 0.55 : 0.82) : 1);
    });
    uniforms.uPicked.value = !surface && v.picked ? MUSCLE_IDS.indexOf(v.picked) + 1 : 0;
    const btn = bar.querySelector(".distinct-btn");
    btn.classList.toggle("on", v.distinct);
    btn.setAttribute("aria-pressed", String(v.distinct));
    legend.hidden = !v.distinct;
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
    if (view === "distinct") {
      v.distinct = !v.distinct;
      try {
        localStorage.setItem(DISTINCT_KEY, v.distinct ? "1" : "0");
      } catch (_e) {}
      return recolor();
    }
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
    if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      clearTimeout(tapTimer);
      lastTap = null;
      zoomAt(e.clientX, e.clientY);
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    const { clientX, clientY } = e;
    tapTimer = setTimeout(() => {
      lastTap = null;
      const t = tapAt(clientX, clientY);
      if (t.muscle) v.onPick(t.muscle);
      else if (t.clear) v.onClear(); // only a deliberate "no muscle" band clears; background and blended borders do nothing
    }, DOUBLE_TAP_MS);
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
  /**
   * What a tap at a screen point means: { muscle } for a muscle, { clear: true } on a band the 3D
   * mask marks as no muscle (patch 0), or {} for background or a border too blended to call.
   */
  function tapAt(clientX, clientY) {
    const hit = hitAt(clientX, clientY);
    if (!hit) return {};
    if (v.mode === "surface") {
      const map = surf.mesh.material.map;
      let uv = null;
      if (surf.patch && hit.uv && map) {
        map.updateMatrix();
        uv = hit.uv.clone().applyMatrix3(map.matrix); // the same transform as vMapUv
        const x = Math.min(PATCH_SIZE - 1, Math.max(0, Math.floor(uv.x * PATCH_SIZE)));
        const y = Math.min(PATCH_SIZE - 1, Math.max(0, Math.floor(uv.y * PATCH_SIZE)));
        if (surf.patch[y * PATCH_SIZE + x] === 0) return { clear: true };
      }
      const id = surfaceIdAt(surf.ids, surf.patch, hit.face, hit.barycoord, uv);
      return id ? { muscle: v.order[id] ?? null } : {};
    }
    return { muscle: projectionMuscle(hit) };
  }
  /** The muscle under a screen point — the same map and rule as the colours. */
  function muscleAt(clientX, clientY) {
    return tapAt(clientX, clientY).muscle ?? null;
  }
  function projectionMuscle(hit) {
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
  /** For tests: the screen point of mesh vertex i (null if behind), and the surface data. */
  v.screenOfVertex = (i) => {
    if (!surf) return null;
    draw();
    const pos = surf.mesh.geometry.attributes.position;
    const p = new T.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(surf.mesh.matrixWorld);
    const s = p.clone().project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + ((s.x + 1) / 2) * r.width, y: r.top + ((1 - s.y) / 2) * r.height, depth: s.z };
  };
  v.surface = () => surf;
  /** For tests: what the first surface under a screen point holds (patch texel, vertex number). */
  v.hitInfo = (x, y) => {
    const hit = hitAt(x, y);
    if (!hit || !surf) return null;
    const map = surf.mesh.material.map;
    map.updateMatrix();
    const uv = hit.uv.clone().applyMatrix3(map.matrix);
    const px = Math.min(PATCH_SIZE - 1, Math.max(0, Math.floor(uv.x * PATCH_SIZE)));
    const py = Math.min(PATCH_SIZE - 1, Math.max(0, Math.floor(uv.y * PATCH_SIZE)));
    const local = hit.point.clone().applyMatrix4(uniforms.uBodyInv.value);
    const w = [hit.barycoord.x, hit.barycoord.y, hit.barycoord.z];
    const base = surf.ids[[hit.face.a, hit.face.b, hit.face.c][w.indexOf(Math.max(...w))]];
    return { patch: surf.patch ? surf.patch[py * PATCH_SIZE + px] : null, base, y: local.y, z: local.z, x: local.x };
  };
  v.setDebug = (colors) => {
    v.debug = colors;
    recolor();
  };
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
    if (uniforms.uPatch.value && uniforms.uPatch.value !== idTex) uniforms.uPatch.value.dispose();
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
 * `fatigue`. `onPick(muscle)` is called when a muscle is tapped, `onClear()` when an uncoloured band
 * (no muscle) is. Resolves false if 3D can't run.
 */
export async function mount3d(host, fatigue, { picked = null, onPick = () => {}, onClear = () => {} } = {}) {
  if (!supported3d()) return false;
  let v = viewer;
  try {
    if (!v) {
      v = makeViewer();
      viewer = v;
    }
    v.onPick = onPick;
    v.onClear = onClear;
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
