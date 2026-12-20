// 3D 피로도 지도 점검 (GPT 10번 반영, 12-20 v11 마스크 뒤에도 공통 동작): node e2e/map3d.mjs [outDir]
// 색·탭 같은 ID, 부위 안쪽 탭, 멈춤·화면 밖 렌더 0, 로딩 중 시점, 모델 실패 시 2D, 두 번 탭 확대
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = new URL("../web", import.meta.url).pathname, out = process.argv[2] || "/tmp/map3d"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create() { return new PoseDetector(); } async useModel() {} detect() { return null; } }`;
let glbDelay = 0, glbFail = false;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e || (glbFail && f.endsWith(".glb"))) { r.writeHead(404); return r.end(); } const ext = path.extname(f); const send = () => { r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }; ext === ".glb" && glbDelay ? setTimeout(send, glbDelay) : send(); }); }).listen(8799);
const now = Date.now(), H = 3600e3;
const W = (hAgo, exs) => ({ id: "w" + hAgo, start: now - hAgo * H - H, end: now - hAgo * H, note: "", exercises: exs.map(([exId, n, kg]) => ({ exId, sets: Array.from({ length: n }, () => ({ kg, reps: 8, rir: 1, done: true, doneAt: now - hAgo * H })) })) });
const data = { workouts: [W(6, [["bench", 6, 70]]), W(30, [["squat", 4, 80]])], folders: [], settings: { restSeconds: 90 }, body: [] };
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const res = {}; const fails = [];
const ok = (name, cond, info = "") => { (cond ? console.log : (m) => { console.log(m); fails.push(name); })(`${cond ? "OK" : "XX"}  ${name} ${info}`); };
async function page(q = "") {
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await c.addInitScript((data) => {
    localStorage.setItem("workout-log-v1", JSON.stringify(data)); localStorage.setItem("ai-pose-trainer.appWelcome", "1");
    globalThis.__draws = 0;
    for (const C of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) if (C) for (const fn of ["drawElements", "drawArrays"]) { const o = C.prototype[fn]; C.prototype[fn] = function (...a) { globalThis.__draws++; return o.apply(this, a); }; }
  }, data);
  const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message)); 
  await p.goto(`http://localhost:8799/index.html?test3d${q}`); await p.waitForTimeout(700);
  return { c, p };
}
const ready = async (p) => { await p.click("[data-tab=stats]"); await p.waitForSelector("#map3d-host.ready", { timeout: 120000 }); await p.waitForTimeout(600); await p.locator("#map3d-host").scrollIntoViewIfNeeded(); };
const tap = async (p, pt) => { await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(450); return (await p.locator("#fatigue-detail").innerText()).split("\n")[0]; };
// 1) 2D 투영 방식(3D 마스크가 없을 때의 대체 경로): 색·탭 같은 ID, 앞·뒤 대표 부위
//    3D 정점 마스크 방식은 e2e/map3d-surface.mjs
{
  const { c, p } = await page("&map3d=projection"); await ready(p);
  ok("대체 경로는 2D 투영", (await p.evaluate(() => globalThis.__map3d.mode)) === "projection");
  await p.evaluate(() => globalThis.__map3d.setView(0)); await p.waitForTimeout(300);
  // 근육마다 그 영역 안쪽 한 점(가운데 줄의 가운데)을 골라 탭 → 같은 근육이 잡혀야 함
  const spots = await p.evaluate(async () => {
    const v = globalThis.__map3d; const { MUSCLES } = await import("/js/log/catalog.js");
    const ids = Object.keys(MUSCLES); const W = 897, H = 1000; const out = [];
    for (const view of ["front", "back"]) for (let k = 1; k <= ids.length; k++) {
      const pts = []; for (let y = 0; y < H; y++) for (let x = view === "front" ? 0 : 449; x < (view === "front" ? 224 : 672); x++) if (v.idMap[y * W + x] === k) pts.push([x, y]);
      if (pts.length < 150) continue;
      const ys = pts.map((q) => q[1]).sort((a, b) => a - b); const my = ys[ys.length >> 1];
      const row = pts.filter((q) => q[1] === my).map((q) => q[0]).sort((a, b) => a - b);
      out.push({ view, x: row[row.length >> 1] + 0.5, y: my + 0.5, want: MUSCLES[ids[k - 1]].name });
    }
    return out;
  });
  // 겹침: 전엔 가슴색인데 복근으로 잡히던 점
  const overlapWant = await p.evaluate(async () => { const { MUSCLES } = await import("/js/log/catalog.js"); const k = globalThis.__map3d.idMap[180 * 897 + 132]; return k ? MUSCLES[Object.keys(MUSCLES)[k - 1]].name : "없음"; });
  spots.unshift({ view: "front", x: 132, y: 180, want: overlapWant, label: "겹침" });

  let good = 0, tried = 0; const bad = [];
  for (const sp of spots) {
    await p.evaluate((a) => globalThis.__map3d.setView(a), sp.view === "front" ? 0 : Math.PI); await p.waitForTimeout(120);
    const pt = await p.evaluate(([v, x, y]) => globalThis.__map3d.screenOf(v, x, y), [sp.view, sp.x, sp.y]);
    if (!pt) continue; tried++;
    const got = await tap(p, pt);
    if (got === sp.want) good++; else bad.push(`${sp.view === "front" ? "앞" : "뒤"} ${sp.want}→${got}`);
    if (sp.label) ok(`탭 겹침 점: 전엔 가슴색·복근 탭 → 이제 색과 탭 모두 ${sp.want}`, got === sp.want, `→ ${got}`);
  }
  ok(`부위 안쪽 점 탭 = 그 부위 (${good}/${tried})`, good === tried, bad.join(", "));
  res.tapSpots = { good, tried, bad };
  await p.evaluate(() => globalThis.__map3d.setView(0)); await p.waitForTimeout(200);
  const chestPt = await p.evaluate(() => globalThis.__map3d.screenOf("front", 175, 230)); if (chestPt) await tap(p, chestPt);
  await p.screenshot({ path: `${out}/1_front_tap.png` });
  await p.evaluate(() => globalThis.__map3d.setView(Math.PI)); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/1_back.png` });
  await p.evaluate(() => globalThis.__map3d.setView(Math.PI / 2)); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/1_side.png` });
  ok("JS 오류 없음(1)", !p.errs.length, p.errs.join(" | "));
  await c.close();
}
// 2) 렌더 횟수
{
  const { c, p } = await page(); await ready(p);
  const box = await p.locator(".map3d-canvas").boundingBox();
  await p.mouse.move(box.x + 30, box.y + 30); await p.mouse.down(); await p.mouse.move(box.x + 60, box.y + 30); await p.mouse.up();
  await p.waitForTimeout(500);
  let s = await p.evaluate(() => globalThis.__draws); await p.waitForTimeout(3000); res.drawsIdle3s = (await p.evaluate(() => globalThis.__draws)) - s;
  ok("멈춘 뒤 3초 동안 다시 그리지 않음", res.drawsIdle3s === 0, `draw ${res.drawsIdle3s}`);
  await p.evaluate(() => scrollBy(0, 2500)); await p.waitForTimeout(300);
  // 화면 밖에서 자동 회전을 켜도 그리지 않아야 함
  await p.evaluate(() => { globalThis.__map3d.spin = true; globalThis.__map3d.request(); });
  s = await p.evaluate(() => globalThis.__draws); await p.waitForTimeout(3000); res.drawsOffscreen3s = (await p.evaluate(() => globalThis.__draws)) - s;
  ok("화면 밖 3초 동안 그리지 않음", res.drawsOffscreen3s === 0, `draw ${res.drawsOffscreen3s}`);
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(800);
  ok("돌아오면 다시 그림", (await p.evaluate(() => globalThis.__draws)) - s > 0);
  await c.close();
}
// 3) 로딩 중 슬라이더 → 첫 3D 색이 화면 시점과 같음 (가슴: 지금 높음, 3일 뒤 5% 미만)
{
  glbDelay = 3000;
  const { c, p } = await page();
  await p.click("[data-tab=stats]"); await p.waitForTimeout(500);
  await p.locator("#fatigue-time").fill("72"); await p.locator("#fatigue-time").dispatchEvent("input"); await p.waitForTimeout(200);
  await p.waitForSelector("#map3d-host.ready", { timeout: 120000 }); await p.waitForTimeout(800);
  const pal = await p.evaluate(() => { const v = globalThis.__map3d; return v.fatigue.chest?.percent ?? 0; });
  ok("로딩 뒤 3D 색 = 3일 뒤 기준 (지금은 52%)", pal < 30, `가슴 ${Math.round(pal)}%`);
  await p.locator("#map3d-host").scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/3_loading_slider.png` });
  glbDelay = 0; await c.close();
}
// 3b) 모델을 못 받으면 2D 그대로
{
  glbFail = true;
  const { c, p } = await page();
  await p.click("[data-tab=stats]"); await p.waitForTimeout(2500);
  const st = await p.evaluate(() => ({ svg: !!document.querySelector("#map3d-host svg"), loading: !!document.querySelector(".map3d-loading") }));
  ok("모델 실패 시 2D 그림 남고 로딩 문구 사라짐", st.svg && !st.loading, JSON.stringify(st));
  glbFail = false; await c.close();
}
// 4) 두 번 탭: 선택하지 않고 그 부위로 확대
{
  const { c, p } = await page(); await ready(p);
  await p.evaluate(() => globalThis.__map3d.setView(0)); await p.waitForTimeout(300);
  const before = await p.locator("#fatigue-detail").innerText();
  const pt = await p.evaluate(() => globalThis.__map3d.screenOf("front", 175, 620)); // 허벅지
  await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(80); await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(900);
  const after = await p.locator("#fatigue-detail").innerText(); const z = await p.evaluate(() => globalThis.__map3d.zoom);
  ok("두 번 탭은 선택 안 함", before === after); ok("두 번 탭 확대", z > 1.5, `zoom ${z.toFixed(2)}`);
  await p.screenshot({ path: `${out}/4_double_tap.png` });
  await c.close();
}
await b.close(); srv.close();
fs.writeFileSync(`${out}/result.json`, JSON.stringify({ res, fails }, null, 1));
console.log(fails.length ? `${fails.length} 실패` : "모두 통과"); process.exitCode = fails.length ? 1 : 0;
