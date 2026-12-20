// GPT 10번 검토 재현: node repro.mjs <webRoot> <outDir>
// 1) 색 영역과 탭 영역 불일치 (코드와 같은 그리기 규칙으로 계산)
// 2) 화면 밖·정지 상태 렌더 횟수 (WebGL draw 호출 수)
// 3) 로딩 중 슬라이더를 옮겼을 때 첫 3D 색
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = process.argv[2], out = process.argv[3]; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create() { return new PoseDetector(); } async useModel() {} detect() { return null; } }`;
let glbDelay = 0;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); const send = () => { r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }; ext === ".glb" && glbDelay ? setTimeout(send, glbDelay) : send(); }); }).listen(8798);
const now = Date.now(), H = 3600e3;
const W = (hAgo, exs) => ({ id: "w" + hAgo, start: now - hAgo * H - H, end: now - hAgo * H, note: "", exercises: exs.map(([exId, n, kg]) => ({ exId, sets: Array.from({ length: n }, () => ({ kg, reps: 8, rir: 1, done: true, doneAt: now - hAgo * H })) })) });
// 가슴만 높고 복근·옆구리는 0
const data = { workouts: [W(6, [["bench", 6, 70]]), W(30, [["squat", 4, 80]])], folders: [], settings: { restSeconds: 90 }, body: [] };
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const res = {};
async function page() {
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await c.addInitScript((data) => {
    localStorage.setItem("workout-log-v1", JSON.stringify(data)); localStorage.setItem("ai-pose-trainer.appWelcome", "1");
    globalThis.__draws = 0;
    for (const C of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) if (C) for (const fn of ["drawElements", "drawArrays"]) { const o = C.prototype[fn]; C.prototype[fn] = function (...a) { globalThis.__draws++; return o.apply(this, a); }; }
  }, data);
  const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto("http://localhost:8798/index.html"); await p.waitForTimeout(700);
  return { c, p };
}
// ---- 1) 색·탭 불일치: 앱과 같은 규칙(색은 5% 미만 건너뜀, 번호는 전부, 나중 영역이 위)으로
{
  const { c, p } = await page();
  res.mismatch = await p.evaluate(async () => {
    const { PHOTO, regionPolygons, smoothPath } = await import("/js/log/body-photo.js");
    const fat = { chest: 52 }; // 나머지는 0
    const mk = () => { const cv = document.createElement("canvas"); cv.width = PHOTO.width; cv.height = PHOTO.height; return cv.getContext("2d", { willReadFrequently: true }); };
    const names = [...new Set(regionPolygons().map((r) => r.muscle))];
    const col = mk(), ids = mk();
    for (const r of regionPolygons()) { const path = new Path2D(smoothPath(r.points)); const k = names.indexOf(r.muscle) + 1;
      ids.fillStyle = `rgb(${k * 10},0,0)`; ids.fill(path);
      if ((fat[r.muscle] ?? 0) >= 5) { col.fillStyle = `rgb(${k * 10},0,0)`; col.fill(path); } }
    const a = col.getImageData(0, 0, PHOTO.width, PHOTO.height).data, d = ids.getImageData(0, 0, PHOTO.width, PHOTO.height).data;
    let n = 0, sample = null; const pairs = {};
    for (let i = 0; i < a.length; i += 4) { if (a[i + 3] < 250 || d[i + 3] < 250) continue; if (a[i] % 10 || d[i] % 10) continue;
      if (a[i] !== d[i]) { n++; const key = names[a[i] / 10 - 1] + "색→탭 " + names[d[i] / 10 - 1]; pairs[key] = (pairs[key] || 0) + 1; sample ??= [(i / 4) % PHOTO.width, Math.floor(i / 4 / PHOTO.width)]; } }
    return { pixels: n, pairs, sample };
  });
  await c.close();
}
// ---- 2) 렌더 횟수: 손을 댄 뒤 정지 상태 3초, 카드를 화면 밖으로 스크롤한 뒤 3초
{
  const { c, p } = await page();
  await p.click("[data-tab=stats]"); await p.waitForSelector("#map3d-host.ready", { timeout: 120000 }); await p.waitForTimeout(800);
  const box = await p.locator(".map3d-canvas").boundingBox();
  await p.mouse.move(box.x + 30, box.y + 30); await p.mouse.down(); await p.mouse.move(box.x + 60, box.y + 30); await p.mouse.up(); // 손대기 → 자동 회전 멈춤
  await p.waitForTimeout(300);
  let s = await p.evaluate(() => globalThis.__draws); await p.waitForTimeout(3000); res.drawsIdle3s = (await p.evaluate(() => globalThis.__draws)) - s;
  await p.evaluate(() => { document.querySelector("#fatigue-detail")?.scrollIntoView(); scrollBy(0, 2000); });
  await p.waitForTimeout(300);
  res.canvasVisible = await p.evaluate(() => { const r = document.querySelector(".map3d-canvas").getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  s = await p.evaluate(() => globalThis.__draws); await p.waitForTimeout(3000); res.drawsOffscreen3s = (await p.evaluate(() => globalThis.__draws)) - s;
  await c.close();
}
// ---- 3) 로딩 중 슬라이더: GLB 3초 지연, 로딩 중 '3일 뒤'로 → 첫 3D 색
{
  glbDelay = 3000;
  const { c, p } = await page();
  await p.click("[data-tab=stats]"); await p.waitForTimeout(500);
  await p.locator("#fatigue-time").fill("72"); await p.locator("#fatigue-time").dispatchEvent("input"); await p.waitForTimeout(200);
  res.labelWhileLoading = await p.locator("#fatigue-rel").innerText();
  await p.waitForSelector("#map3d-host.ready", { timeout: 120000 }); await p.waitForTimeout(1500);
  await p.locator("#map3d-host").scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${out}/3_loading_slider.png` });
  res.labelAfter = await p.locator("#fatigue-rel").innerText();
  res.errs = p.errs; glbDelay = 0;
  await c.close();
}
await b.close(); srv.close();
console.log(JSON.stringify(res, null, 1));
fs.writeFileSync(`${out}/result.json`, JSON.stringify(res, null, 1));
