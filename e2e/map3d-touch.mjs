// 3D 터치 점검 (GPT 11번): node e2e/map3d-touch.mjs [outDir]
// A) 무색(패치 0) 점 탭: 근육 선택 뒤 실제 터치 → 선택·상세 해제돼야 함 (허벅지 띠·삼두 홈·무릎 옆)
// B) 두 번 탭 간격 270/290/320ms (가짜 시계로 정확히): 270·290 = 확대 1회·선택 0회, 320 = 확대 0회
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = new URL("../web", import.meta.url).pathname, out = process.argv[2] || "/tmp/map3d-touch"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create() { return new PoseDetector(); } async useModel() {} detect() { return null; } }`;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8805);
const now = Date.now(), H = 3600e3;
const W = (hAgo, exs) => ({ id: "w" + hAgo, start: now - hAgo * H - H, end: now - hAgo * H, note: "", exercises: exs.map(([exId, n, kg]) => ({ exId, sets: Array.from({ length: n }, () => ({ kg, reps: 8, rir: 1, done: true, doneAt: now - hAgo * H })) })) });
const data = { workouts: [W(6, [["bench", 6, 70], ["leg-press", 5, 150]]), W(30, [["squat", 4, 80], ["triceps-pushdown", 4, 20]])], folders: [], settings: { restSeconds: 90 }, body: [] };
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const fails = []; const ok = (n, c, i = "") => { console.log(`${c ? "OK" : "XX"}  ${n} ${i}`); if (!c) fails.push(n); };
async function page(clock = false) {
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await c.addInitScript((data) => { localStorage.setItem("workout-log-v1", JSON.stringify(data)); localStorage.setItem("ai-pose-trainer.appWelcome", "1"); }, data);
  const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  if (clock) await p.clock.install();
  await p.goto("http://localhost:8805/index.html?test3d"); await p.waitForTimeout(600);
  await p.locator("[data-tab=stats]").tap(); await p.waitForSelector("#map3d-host.ready", { timeout: 180000 }); await p.waitForTimeout(500);
  await p.locator("#map3d-host").scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
  return { c, p };
}
const detail = (p) => p.locator("#fatigue-detail").innerText();
// ---- A
{
  const { c, p } = await page();
  const box = await p.locator(".map3d-canvas").boundingBox();
  // 화면 격자에서 첫 교차점 패치가 0인 점을 찾아 부위별로 분류
  const groups = { "허벅지 띠": null, "삼두 홈": null, "무릎 옆": null };
  for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI, 0, Math.PI * 0.75, -Math.PI * 0.75]) {
    await p.evaluate((a) => { globalThis.__map3d.setView(a); globalThis.__map3d.draw(); }, a);
    const found = await p.evaluate(([bx, by, bw, bh]) => {
      const v = globalThis.__map3d; const res = {};
      for (let y = Math.round(by + 8); y < by + bh - 8; y += 4) for (let x = Math.round(bx + 8); x < bx + bw - 8; x += 4) {
        const h = v.hitInfo(x, y); if (!h || h.patch !== 0) continue;
        // 주변 ±4px도 패치 0이어야(가장자리 아님)
        if ([[4, 0], [-4, 0], [0, 4], [0, -4]].some(([dx, dy]) => v.hitInfo(x + dx, y + dy)?.patch !== 0)) continue;
        const k = h.base === 6 ? "삼두 홈" : h.y < -0.17 && h.y > -0.26 ? "무릎 옆" : h.y < -0.02 && h.y > -0.17 && [15, 16, 17, 18].includes(h.base) ? "허벅지 띠" : null;
        if (k && !res[k]) res[k] = { x, y, base: h.base, py: +h.y.toFixed(3) };
      }
      return res;
    }, [box.x, box.y, box.width, box.height]);
    for (const k of Object.keys(groups)) if (!groups[k] && found[k]) groups[k] = { ...found[k], angle: a };
  }
  for (const [k, g] of Object.entries(groups)) {
    ok(`무색점 후보 있음: ${k}`, Boolean(g), g ? JSON.stringify(g) : "");
    if (!g) continue;
    // 먼저 가슴 선택(앞에서 가슴 한가운데 정점 근처)
    await p.evaluate(() => { globalThis.__map3d.setView(0); globalThis.__map3d.draw(); });
    const chest = await p.evaluate(([bx, by, bw, bh]) => { const v = globalThis.__map3d; const near = (x, y, m) => [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dy]) => v.muscleAt(x + dx, y + dy) === m); for (let y = Math.round(by + bh * 0.2); y < by + bh * 0.4; y += 3) for (let x = Math.round(bx + bw * 0.3); x < bx + bw * 0.7; x += 3) if (near(x, y, "chest")) return { x, y }; return null; }, [box.x, box.y, box.width, box.height]);
    await p.touchscreen.tap(chest.x, chest.y); await p.waitForTimeout(500);
    const d1 = (await detail(p)).split("\n")[0];
    await p.evaluate((a) => { globalThis.__map3d.setView(a); globalThis.__map3d.draw(); }, g.angle); await p.waitForTimeout(150);
    await p.touchscreen.tap(g.x, g.y); await p.waitForTimeout(500);
    const d2 = (await detail(p)).split("\n")[0]; const picked = await p.evaluate(() => globalThis.__map3d.picked);
    ok(`${k}: 가슴 선택 후 무색점 탭 → 선택 해제`, d1 === "가슴" && picked === null && !/가슴/.test(d2), `전 '${d1}' → 후 '${d2}', picked=${picked}`);
    if (k === "허벅지 띠") await p.screenshot({ path: `${out}/A_thigh_band.png` });
  }
  // 배경 탭은 선택 유지
  await p.evaluate(() => { globalThis.__map3d.setView(0); globalThis.__map3d.draw(); });
  const chest = await p.evaluate(([bx, by, bw, bh]) => { const v = globalThis.__map3d; const near = (x, y, m) => [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dy]) => v.muscleAt(x + dx, y + dy) === m); for (let y = Math.round(by + bh * 0.2); y < by + bh * 0.4; y += 3) for (let x = Math.round(bx + bw * 0.3); x < bx + bw * 0.7; x += 3) if (near(x, y, "chest")) return { x, y }; return null; }, [box.x, box.y, box.width, box.height]);
  await p.touchscreen.tap(chest.x, chest.y); await p.waitForTimeout(500);
  await p.touchscreen.tap(box.x + 6, box.y + box.height - 10); await p.waitForTimeout(500);
  ok("배경 탭은 선택 유지", (await p.evaluate(() => globalThis.__map3d.picked)) === "chest");
  ok("JS 오류 없음(A)", !p.errs.length, p.errs.join("|"));
  await c.close();
}
// ---- B: 가짜 시계
for (const gap of [270, 290, 320]) {
  const { c, p } = await page(true);
  await p.evaluate(() => { globalThis.__map3d.setView(0); globalThis.__map3d.draw(); });
  const box = await p.locator(".map3d-canvas").boundingBox();
  const pt = await p.evaluate(([bx, by, bw, bh]) => { const v = globalThis.__map3d; const near = (x, y, m) => [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dy]) => v.muscleAt(x + dx, y + dy) === m); for (let y = Math.round(by + bh * 0.55); y < by + bh * 0.7; y += 3) for (let x = Math.round(bx + bw * 0.3); x < bx + bw * 0.5; x += 3) if (near(x, y, "quads")) return { x, y }; return null; }, [box.x, box.y, box.width, box.height]);
  await p.clock.pauseAt(Date.now() + 2000);
  let picks = 0; await p.exposeFunction("__pickSeen", () => { picks++; }).catch(() => {});
  await p.evaluate(() => { const v = globalThis.__map3d; const o = v.onPick; v.onPick = (m) => { globalThis.__pickSeen(); o(m); }; });
  const z0 = await p.evaluate(() => globalThis.__map3d.zoom);
  await p.touchscreen.tap(pt.x, pt.y);
  await p.clock.runFor(gap);
  await p.touchscreen.tap(pt.x, pt.y);
  await p.clock.runFor(1000);
  await p.clock.resume(); await p.waitForTimeout(400);
  const zoomed = (await p.evaluate(() => globalThis.__map3d.zoom)) > z0 + 0.3;
  if (gap < 300) ok(`두 번 탭 ${gap}ms → 확대 1회, 선택 0회`, zoomed && picks === 0, `확대=${zoomed} 선택=${picks}`);
  else ok(`두 번 탭 ${gap}ms → 두 번의 한 번 탭(확대 없음)`, !zoomed && picks === 2, `확대=${zoomed} 선택=${picks}`);
  await c.close();
}
await b.close(); srv.close();
console.log(fails.length ? `${fails.length} 실패` : "모두 통과"); process.exitCode = fails.length ? 1 : 0;
fs.writeFileSync(`${out}/result.json`, JSON.stringify(fails));
