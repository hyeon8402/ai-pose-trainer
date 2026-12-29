// 세트 결과 화면: recorded landmarks of a real 8-rep set replace the pose model; checks the
// comparison, bars, saving, the stats chart and the coach text, and takes screenshots.
//   node e2e/result-screen.mjs [web folder] [out folder] [clip]     (Playwright from /opt/npm-tools, ffmpeg)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
const [root = new URL("../web", import.meta.url).pathname, out = "/tmp/result-screen", clip = "my28993"] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const frames = zlib.gunzipSync(fs.readFileSync(new URL(`./${clip}_heavy_landmarks.json.gz`, import.meta.url))).toString();
const dur = JSON.parse(frames).at(-1).t;
const video = `${out}/blank.webm`;
if (!fs.existsSync(video)) execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=0x202530:s=270x480:r=30:d=${dur}`, "-c:v", "libvpx", "-g", "30", "-y", video]);
const STUB = `const F = ${frames}; export const MODELS = {}; export class PoseDetector { static async create(n) { const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; } async useModel(n) { this.modelName = n; }
 detect(v) { const t = v.currentTime; let j = 0; while (j + 1 < F.length && Math.abs(F[j + 1].t - t) <= Math.abs(F[j].t - t)) j++; const f = F[j], W = v.videoWidth, H = v.videoHeight; return f.l ? f.l.map(([x, y, z, s], k) => [x * W, y * H, s, ...f.w[k]]) : null; } }`;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json" };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(e ? "" : d); }); }).listen(8798);
let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log(c ? "OK" : "XX", n, x); };
const day = 864e5, now = Date.now(), T = (d) => now - d * day;
const W = (d, kg, cam) => ({ id: `w${d}`, start: T(d) - 36e5, end: T(d), note: "", exercises: [{ exId: "squat", sets: [{ kg, reps: 8, done: true, doneAt: T(d) - 6e5, cam }] }] });
const data = { workouts: [W(12, 70, { velocityLoss: 31, depth: 24, bend: 98, lower: 0.7, fix: "depth", via: "file-heavy" }), W(8, 75, { velocityLoss: 26, depth: 17, bend: 92, lower: 0.8, fix: "depth", via: "file-heavy" }), W(4, 80, { velocityLoss: 24, depth: 11, bend: 86, lower: 0.8, fix: "tempo", via: "file-heavy" })], settings: { heightCm: 175 } };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
await ctx.route("https://**", (r) => r.fulfill({ status: 404, body: "" }));
await ctx.addInitScript((d) => { localStorage.setItem("ai-pose-trainer.appWelcome", "1"); if (!localStorage.getItem("workout-log-v1")) localStorage.setItem("workout-log-v1", JSON.stringify(d)); }, data);
const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));  p.on("console", (m) => { if (m.text().startsWith("넘침")) console.log(m.text()); });
await p.goto("http://localhost:8798/camera.html"); await p.waitForTimeout(600);
await p.click("#btn-cam-settings"); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/0_settings.png` }); await p.click("#cam-settings-close");
await p.setInputFiles("#file-input", video);
await p.waitForSelector("body.cam-review", { timeout: 240_000 });
if (!(await p.evaluate(() => document.querySelector("#result").open))) await p.click("#btn-start");
await p.waitForTimeout(400);
await p.screenshot({ path: `${out}/1_top.png` });
await p.evaluate(() => { const d = document.querySelector("#result"); d.style.maxHeight = "none"; d.style.position = "absolute"; });
await p.setViewportSize({ width: 412, height: 2600 }); await p.waitForTimeout(200);
await p.locator("#result-body").screenshot({ path: `${out}/2_full.png` });
console.log((await p.locator("#result-body").innerText()).slice(0, 900));
await p.setViewportSize({ width: 412, height: 915 });
if (await p.locator(".res-main").count()) {
  ok("점수·자세 평가 없음", !/점수|자세|몸통|좌우|체형/.test(await p.locator("#result-body").innerText()));
  ok("지난번과 비교", (await p.locator(".vs tbody tr").count()) === 2, await p.locator(".vs small").innerText());
  ok("막대 2줄", (await p.locator("svg.bars").count()) === 2);
  for (const size of [412, 320]) { await p.setViewportSize({ width: size, height: 915 }); ok(`가로 넘침 없음 ${size}`, await p.evaluate(() => { const r = document.querySelector("#result"); if (r.scrollWidth > r.clientWidth + 1) console.log("넘침", [...r.querySelectorAll("*")].filter((x) => x.getBoundingClientRect().right > r.getBoundingClientRect().right + 1).slice(0, 4).map((x) => `${x.tagName}.${x.className}`).join()); return r.scrollWidth <= r.clientWidth + 1; })); }
  await p.setViewportSize({ width: 412, height: 915 });
  await p.evaluate(() => document.querySelector("#result").removeAttribute("style"));
  await p.fill("#save-kg", "82.5"); await p.click("#save-log");
  const cam = await p.evaluate(() => JSON.parse(localStorage.getItem("workout-log-v1")).workouts.at(-1).exercises[0].sets.at(-1).cam);
  ok("저장: 속도 저하·시간·재는 방식", cam.velocityLoss != null && cam.lower != null && cam.via === "file-heavy", JSON.stringify(cam));
  await p.click("#close-result"); await p.click("#btn-start");
  ok("다시 열어도 자기 자신과 비교 안 함", (await p.locator(".vs small").innerText()).includes("80kg"));
  await p.locator("svg.bars [data-rep='2']").first().click();
  await p.waitForTimeout(200);
  ok("막대 누르면 그 장면으로", !(await p.evaluate(() => document.querySelector("#result").open)));
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem("workout-log-v1")); for (const w of d.workouts) w.end ??= Date.now(); localStorage.setItem("workout-log-v1", JSON.stringify(d)); });
  await p.goto("http://localhost:8798/index.html"); await p.waitForTimeout(700);
  await p.click('[data-tab="exercise"]'); await p.click("[data-exstat]"); await p.waitForTimeout(400);
  const chip = p.locator('[data-metric="loss"]');
  ok("종목별 기록에 속도 저하", (await chip.count()) === 1);
  if (await chip.count()) { await chip.click(); await p.waitForTimeout(300); await p.locator(".ex-stat-card").screenshot({ path: `${out}/3_stats.png` }); }
}
ok("화면 오류 없음", !errs.length, errs.join(" | "));
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
