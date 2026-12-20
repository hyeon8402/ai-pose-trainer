// 부위만 떼어 4방향 렌더: node part.mjs <arm|leg> [patch.png]
// 같은 설정으로 다시 열어 화면 점 → 모델 좌표(레이캐스트)로 옮길 수 있게 뷰 값을 views.json에 남김
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = "/home/claude/ai-pose-trainer/web", part = process.argv[2] || "arm", patchFile = process.argv[3], out = "/tmp/part";
export const PARTS = { arm: { focus: [0.0, 0.155, 0.15], zoom: { front: 2.7, outer: 2.2, back: 2.7, inner: 3.4 }, keep: "z > 0 && ((id >= 2 && id <= 7) || (id === 0 && z > 0.11 && y < 0.2 && y > -0.02) || (y > 0.05 && y < 0.25 && z > 0.097 && Math.hypot(x - (-1.3375*y*y + 0.04326*y + 0.02719), z - (-0.9071*y*y + 0.10534*y + 0.16358)) < 0.058))" }, leg: { focus: [-0.01, -0.22, 0.08], zoom: { front: 1.75, outer: 1.6, back: 1.75, inner: 1.95 }, keep: "z > 0.0 && y < 0.03 && !(id >= 2 && id <= 7) && !(id === 0 && z > 0.11 && y > -0.02)" } };
const P = PARTS[part];
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end("export const MODELS={};export class PoseDetector{static async create(){return new PoseDetector()}async useModel(){}detect(){return null}}"); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8811);
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const c = await b.newContext({ viewport: { width: 600, height: 1000 }, deviceScaleFactor: 2 });
if (patchFile) { await c.route("**/models/muscle-patch.png*", (rt) => rt.fulfill({ body: fs.readFileSync(patchFile), contentType: "image/png" })); await c.route("**/models/muscles.json*", (rt) => { const m = JSON.parse(fs.readFileSync(root + "/models/muscles.json")); delete m.patch.sha256; rt.fulfill({ body: JSON.stringify(m), contentType: "application/json" }); }); }
await c.addInitScript(() => { localStorage.setItem("workout-log-v1", JSON.stringify({ workouts: [], folders: [], settings: {}, body: [] })); localStorage.setItem("ai-pose-trainer.appWelcome", "1"); localStorage.setItem("ai-pose-trainer.map3dDistinct", "1"); });
const p = await c.newPage();
await p.goto("http://localhost:8811/index.html?test3d"); await p.waitForTimeout(600);
await p.click("[data-tab=stats]"); await p.waitForSelector("#map3d-host.ready", { timeout: 180000 }); await p.waitForTimeout(500);
await p.addStyleTag({ content: ".map3d-views{display:none!important}" });
await p.locator("#map3d-host").scrollIntoViewIfNeeded();
// 이 부위 삼각형만 남김 (몸 좌표 기준)
await p.evaluate((keep) => { const s = globalThis.__map3d.surface(); const m = s.mesh, g = m.geometry, pos = g.attributes.position, idx = g.index.array;
  const A = m.parent.matrix.clone().multiply(m.matrix).elements; const ok = new Uint8Array(pos.count); const f = new Function("x", "y", "z", "id", "return " + keep);
  for (let i = 0; i < pos.count; i++) { const X = pos.getX(i), Y = pos.getY(i), Z = pos.getZ(i); ok[i] = f(A[0] * X + A[4] * Y + A[8] * Z + A[12], A[1] * X + A[5] * Y + A[9] * Z + A[13], A[2] * X + A[6] * Y + A[10] * Z + A[14], s.ids[i]) ? 1 : 0; }
  const out = []; for (let t = 0; t < idx.length; t += 3) if (ok[idx[t]] && ok[idx[t + 1]] && ok[idx[t + 2]]) out.push(idx[t], idx[t + 1], idx[t + 2]);
  g.setIndex(out); g.boundsTree = null; g.computeBoundingSphere(); g.computeBoundingBox(); }, P.keep);
const box = await p.locator(".map3d-canvas").boundingBox();
const views = { front: 0, outer: Math.PI / 2, back: Math.PI, inner: -Math.PI / 2 };
fs.writeFileSync(`${out}/${part}_views.json`, JSON.stringify({ part, P, views, box, viewport: [600, 1000] }));
if (process.argv[4]) { // 화면 점 → 모델 좌표: {view: [[x,y]...]} (캔버스 기준 CSS px)
  const Q = JSON.parse(fs.readFileSync(process.argv[4])); const res = {};
  for (const [name, pts] of Object.entries(Q)) { await p.evaluate(([a, F, z]) => { const v = globalThis.__map3d; v.focus.set(...F); v.setView(a, 0, z); v.draw(); }, [views[name.split("#")[0]], P.focus, P.zoom[name.split("#")[0]]]);
    res[name] = await p.evaluate(([pts, bx, by]) => pts.map(([x, y]) => { const h = globalThis.__map3d.hitInfo(bx + x, by + y); return h ? [h.x, h.y, h.z, h.patch, h.base] : null; }), [pts, box.x, box.y]); }
  fs.writeFileSync(`${out}/${part}_hits.json`, JSON.stringify(res));
} else for (const [name, a] of Object.entries(views)) {
  await p.evaluate(([a, F, z]) => { const v = globalThis.__map3d; v.focus.set(...F); v.setView(a, 0, z); }, [a, P.focus, P.zoom[name]]); await p.waitForTimeout(450);
  await p.screenshot({ path: `${out}/${part}_${name}.png`, clip: box });
}
await b.close(); srv.close();
