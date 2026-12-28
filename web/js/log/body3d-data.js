/**
 * What the 3D body is drawn from: the muscle mask, its patch, and which muscle is at a point.
 */
import { PHOTO, regionPolygons, smoothPath } from "./body-photo.js";
import { MUSCLES } from "./catalog.js";

const MASK = "models/muscles.u8";
const MASK_META = "models/muscles.json";
const PATCH = "models/muscle-patch.png";
export const PATCH_SIZE = 4096;
const KEEP = 255;
// model units → body.webp pixels: front view looks at +x (picture x = cx - z), back at -x
export const FIT = { y0: 0.4895, front: { cx: 224, top: 7, s: 983 / 0.979 }, back: { cx: 672, top: 6, s: 971 / 0.979 } };
/** Fixed muscle numbers: 0 = no muscle, 1… in catalog order. */
export const MUSCLE_IDS = Object.keys(MUSCLES);
// a surface this close to side-on may borrow the other picture's muscle when its own has none
export const SIDE = 0.35;
export const PAL = 24; // palette slots (>= muscles + 1)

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
export async function loadPatch(meta) {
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
export async function loadMask(modelBuf) {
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
