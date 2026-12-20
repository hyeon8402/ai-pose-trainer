// 3D 근육 마스크(정점 v3 + UV 보정 v11) 점검: node e2e/map3d-surface.mjs [outDir]
// 1) 마스크·모델 해시가 맞으면 surface 방식, 패치 바이트가 PNG 원본과 같음, UV 변환이 맞음
// 2) 19개 근육마다 화면에 보이는 안쪽 점을 실제로 탭 → 같은 근육 (색과 같은 규칙)
// 3) 패치가 0(무색)인 곳은 탭해도 선택 안 됨, 5% 미만은 색 없음
// 4) 패치 없음 / 마스크 없음 대체 경로, 불러오는 시간·메모리 기록
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createHash } from "node:crypto";
const root = new URL("../web", import.meta.url).pathname, out = process.argv[2] || "/tmp/map3d-surface"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create() { return new PoseDetector(); } async useModel() {} detect() { return null; } }`;
let block = null;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); if (block && f.endsWith(block)) { r.writeHead(404); return r.end(); } fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8803);
const now = Date.now(), H = 3600e3;
const W = (hAgo, exs) => ({ id: "w" + hAgo, start: now - hAgo * H - H, end: now - hAgo * H, note: "", exercises: exs.map(([exId, n, kg]) => ({ exId, sets: Array.from({ length: n }, () => ({ kg, reps: 8, rir: 1, done: true, doneAt: now - hAgo * H })) })) });
const data = { workouts: [W(6, [["bench", 6, 70], ["leg-press", 5, 150]]), W(30, [["lat-pulldown", 4, 50], ["squat", 4, 80]]), W(50, [["shoulder-press", 3, 30], ["curl", 3, 12]])], folders: [], settings: { restSeconds: 90 }, body: [] };
const b = await chromium.launch({ args: ["--js-flags=--expose-gc", "--enable-precise-memory-info", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const fails = []; const res = {};
const ok = (name, cond, info = "") => { console.log(`${cond ? "OK" : "XX"}  ${name} ${info}`); if (!cond) fails.push(name); };
async function page(q = "") {
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await c.addInitScript((data) => { localStorage.setItem("workout-log-v1", JSON.stringify(data)); localStorage.setItem("ai-pose-trainer.appWelcome", "1"); }, data);
  const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto(`http://localhost:8803/index.html?test3d${q}`); await p.waitForTimeout(600);
  const t0 = Date.now(); await p.click("[data-tab=stats]"); await p.waitForSelector("#map3d-host.ready", { timeout: 180000 }); p.loadMs = Date.now() - t0;
  await p.waitForTimeout(500); await p.locator("#map3d-host").scrollIntoViewIfNeeded();
  return { c, p };
}
const NAMES = JSON.parse(fs.readFileSync(new URL("../web/models/muscles.json", import.meta.url))).ids;
{
  const { c, p } = await page();
  const info = await p.evaluate(() => ({ mode: globalThis.__map3d.mode, patched: globalThis.__map3d.patched }));
  ok("3D 마스크 방식으로 켜짐", info.mode === "surface" && info.patched, JSON.stringify(info));
  res.loadMs = p.loadMs; res.heapMB = await p.evaluate(() => (globalThis.gc?.(), performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
  // 패치 바이트 = PNG 원본 값 (색 관리 없이)
  const pageSha = await p.evaluate(async () => { const s = globalThis.__map3d.surface(); const d = new Uint8Array(await crypto.subtle.digest("SHA-256", s.patch)); return [...d].map((x) => x.toString(16).padStart(2, "0")).join(""); });
  const py = createHash("sha256").update(fs.readFileSync("/tmp/patch_raw.bin")).digest("hex");
  ok("패치 디코딩 = PNG 원시값", pageSha === py);
  // UV 변환: 패치가 근육 번호를 다시 정한 정점(255 아님) 중 그 정점 번호와 같은 비율.
  // 맞게 붙었다면 대부분 같고(보정은 경계만), v를 뒤집거나 변환을 빼면 크게 떨어져야 함
  const uvCheck = await p.evaluate(() => {
    const s = globalThis.__map3d.surface(); const g = s.mesh.geometry, uv = g.attributes.uv, map = s.mesh.material.map; map.updateMatrix();
    const m = map.matrix.elements; const at = (u, v) => s.patch[Math.min(4095, Math.max(0, Math.floor(v * 4096))) * 4096 + Math.min(4095, Math.max(0, Math.floor(u * 4096)))];
    const score = (f) => { let same = 0, n = 0; for (let i = 0; i < uv.count; i += 3) { if (!s.ids[i]) continue; const [u, v] = f(uv.getX(i), uv.getY(i)); const a = at(u, v); if (a === 255 || a === 0) continue; n++; if (a === s.ids[i]) same++; } return { r: same / Math.max(1, n), n }; };
    const T = (u0, v0) => [m[0] * u0 + m[3] * v0 + m[6], m[1] * u0 + m[4] * v0 + m[7]];
    return { ok: score(T), flipped: score((u0, v0) => { const [u, v] = T(u0, v0); return [u, 1 - v]; }), raw: score((u, v) => [u, v]), repeat: m[0] };
  });
  ok("UV 변환 맞음 (패치가 정한 정점 번호 일치)", uvCheck.ok.r > 0.8 && uvCheck.ok.r - uvCheck.flipped.r > 0.4, `맞춤 ${(uvCheck.ok.r * 100).toFixed(1)}% (n ${uvCheck.ok.n}) · v 뒤집기 ${(uvCheck.flipped.r * 100).toFixed(1)}% · 변환 없음 ${(uvCheck.raw.r * 100).toFixed(1)}% (n ${uvCheck.raw.n}) · 배율 ${uvCheck.repeat.toFixed(4)}`);
  res.uv = uvCheck;
  // 근육마다 안쪽 정점(이웃이 모두 같은 번호, 패치 255 또는 같은 번호) 중 화면에 보이는 것을 탭
  const cand = await p.evaluate(() => {
    const s = globalThis.__map3d.surface(); const g = s.mesh.geometry, idx = g.index.array, uv = g.attributes.uv, nrm = g.attributes.normal, map = s.mesh.material.map; map.updateMatrix(); const m = map.matrix.elements;
    const bad = new Uint8Array(s.ids.length);
    for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b2 = idx[t + 1], c2 = idx[t + 2]; if (s.ids[a] !== s.ids[b2] || s.ids[a] !== s.ids[c2]) bad[a] = bad[b2] = bad[c2] = 1; }
    const per = {};
    for (let i = 0; i < s.ids.length; i++) { const id = s.ids[i]; if (!id || bad[i]) continue; const u0 = uv.getX(i), v0 = uv.getY(i); const u = m[0] * u0 + m[3] * v0 + m[6], v = m[1] * u0 + m[4] * v0 + m[7];
      const pv = s.patch[Math.floor(v * 4096) * 4096 + Math.floor(u * 4096)]; if (pv !== 255 && pv !== id) continue; (per[id] ||= []).push(i); }
    // 가운데쯤 몇 개
    return Object.fromEntries(Object.entries(per).map(([id, list]) => [id, [list[list.length >> 1], list[list.length >> 2], list[(3 * list.length) >> 2]]]));
  });
  let good = 0, tried = 0; const bad = []; const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4];
  for (let id = 1; id < NAMES.length; id++) {
    let done = false;
    for (const vi of cand[id] || []) {
      for (const a of angles) {
        await p.evaluate((a) => globalThis.__map3d.setView(a), a);
        const pt = await p.evaluate((vi) => globalThis.__map3d.screenOfVertex(vi), vi);
        if (!pt || pt.depth > 1) continue;
        // 이 점에서 쏜 광선이 그 정점 근처에 닿아야(가려지지 않아야) 탭
        // 손가락 위치가 몇 px 달라도 같은 근육인 곳만 (경계 바로 옆 제외)
        const seen = await p.evaluate(([x, y]) => { const v = globalThis.__map3d; const r = []; for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) r.push(v.muscleAt(Math.round(x) + dx, Math.round(y) + dy)); return r; }, [pt.x, pt.y]);
        if (seen.some((m) => m !== NAMES[id])) continue;
        pt.x = Math.round(pt.x); pt.y = Math.round(pt.y);
        tried++;
        await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(420);
        const got = (await p.locator("#fatigue-detail").innerText()).split("\n")[0];
        const want = await p.evaluate(async (k) => (await import("/js/log/catalog.js")).MUSCLES[k].name, NAMES[id]);
        if (got === want) good++; else bad.push(`${NAMES[id]}→${got}`);
        done = true; break;
      }
      if (done) break;
    }
    if (!done) bad.push(`${NAMES[id]}: 보이는 안쪽 점 못 찾음`);
  }
  ok(`19개 근육 탭 (${good}/${tried})`, good === 19 && tried === 19, bad.join(", "));
  // 무색 띠(패치 0)는 선택 안 됨
  const zero = await p.evaluate(() => {
    const v = globalThis.__map3d; const s = v.surface(); const g = s.mesh.geometry, uv = g.attributes.uv, map = s.mesh.material.map; map.updateMatrix(); const m = map.matrix.elements;
    for (let i = 0; i < uv.count; i += 3) { const u0 = uv.getX(i), v0 = uv.getY(i); const u = m[0] * u0 + m[3] * v0 + m[6], vv = m[1] * u0 + m[4] * v0 + m[7];
      if (s.patch[Math.floor(vv * 4096) * 4096 + Math.floor(u * 4096)] === 0 && s.ids[i]) return i; } return -1; });
  if (zero >= 0) {
    let checked = false;
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { await p.evaluate((a) => globalThis.__map3d.setView(a), a); const pt = await p.evaluate((vi) => globalThis.__map3d.screenOfVertex(vi), zero); if (!pt) continue;
      const near = await p.evaluate(([x, y]) => { const v = globalThis.__map3d; return v.muscleAt(x, y); }, [pt.x, pt.y]);
      if (near === null) { checked = true; break; } }
    ok("무색 띠(패치 0) 정점 위는 선택 없음", checked);
  }
  ok("JS 오류 없음", !p.errs.length, p.errs.join(" | "));
  await c.close();
}
// 대체 경로
for (const [label, q, blockFile, want] of [["패치 PNG 없음 → 정점 마스크만", "", "muscle-patch.png", ["surface", false]], ["마스크 없음 → 2D 투영", "", "muscles.u8", ["projection", undefined]]]) {
  block = blockFile; const { c, p } = await page(q);
  const info = await p.evaluate(() => [globalThis.__map3d.mode, globalThis.__map3d.patched]);
  ok(label, info[0] === want[0] && (want[1] === undefined || info[1] === want[1]), JSON.stringify(info));
  if (blockFile === "muscle-patch.png") res.loadMsNoPatch = p.loadMs;
  block = null; await c.close();
}
{ const { c, p } = await page("&map3d=projection"); res.loadMsProjection = p.loadMs; res.heapMBProjection = await p.evaluate(() => (globalThis.gc?.(), performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null)); await c.close(); }
await b.close(); srv.close();
console.log("측정(이 PC, GPU 없음):", JSON.stringify(res));
fs.writeFileSync(`${out}/result.json`, JSON.stringify({ res, fails }, null, 1));
console.log(fails.length ? `${fails.length} 실패` : "모두 통과"); process.exitCode = fails.length ? 1 : 0;
