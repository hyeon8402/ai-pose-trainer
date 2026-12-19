// Screenshots of every main screen (app look, 412×915, sample data) for the Gemini UI pack.
// node e2e/gemini-shots.mjs <outdir>   (Playwright from /opt/npm-tools)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const root = new URL("../web", import.meta.url).pathname;
const out = process.argv[2] || "/tmp/gshots"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create(n) { const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; } async useModel(n) { this.modelName = n; } detect() { return null; } }`;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8780);
const rows = zlib.gunzipSync(fs.readFileSync(new URL("../web/tests/data/sensor_bench_touchgo.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
await ctx.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
const day = 864e5, now = Date.now();
const W = (dAgo, exs) => ({ id: "w" + dAgo, start: now - dAgo * day - 3600e3, end: now - dAgo * day, note: "", exercises: exs.map(([exId, sets]) => ({ exId, sets: sets.map(([kg, reps]) => ({ kg, reps, done: true, doneAt: now - dAgo * day })) })) });
const data = { workouts: [
  W(1, [["bench", [[60, 10], [60, 10], [65, 8]]], ["squat", [[80, 8], [80, 8], [85, 6]]]]),
  W(3, [["deadlift", [[100, 5], [100, 5], [110, 3]]], ["pullup", [[0, 10], [0, 9]]]]),
  W(5, [["bench", [[57.5, 10], [60, 9]]], ["ohp", [[35, 10], [35, 8]]]]),
  W(8, [["squat", [[75, 10], [80, 8]]]]),
], settings: { restSeconds: 90, heightCm: 175, sound: true, alarmVolume: "high", bodyStyle: "photo" }, body: [{ date: new Date(now - 2 * day).toISOString().slice(0, 10), weight: 74.2, muscle: 33.1 }] };
await ctx.addInitScript(({ data }) => {
  if (!localStorage.getItem("workout-log-v1")) localStorage.setItem("workout-log-v1", JSON.stringify(data));
  localStorage.setItem("ai-pose-trainer.appWelcome", "1");
  localStorage.setItem("ai-pose-trainer.sensorDevice", JSON.stringify({ id: "AA", name: "AI PT Sensor" }));
  document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "html.in-app body{padding-top:32px!important} html.in-app body::before{height:32px!important}"; document.head.append(s); });
}, { data });
const p = await ctx.newPage();
let n = 0; const shot = async (name, full = false) => { await p.waitForTimeout(350); await p.screenshot({ path: `${out}/${String(++n).padStart(2, "0")}_${name}.png`, fullPage: full }); };
// --- 운동 기록 (index)
await p.goto("http://localhost:8780/index.html"); await p.waitForTimeout(1200);
await shot("홈");
for (const [tab, name] of [["history", "기록_달력"], ["stats", "통계"], ["exercise", "종목"]]) { await p.click(`[data-tab=${tab}]`); await shot(name, true); }
await p.click("[data-tab=workout]");
await p.click("#btn-settings"); await shot("설정_목록");
for (const [k, name] of [["set-rest", "설정_휴식과알림"], ["set-me", "설정_내정보"], ["set-data", "설정_백업과복원"], ["set-app", "설정_앱정보"]]) { await p.click(`[data-sheet=${k}]`); await shot(name); await p.click("[data-sheet=settings]"); }
await p.keyboard.press("Escape");
// a workout in progress
const free = p.locator("button", { hasText: "자유운동" }).first(); if (await free.count()) { await free.click(); await shot("운동중_자유운동", true); }
// --- 카메라
await p.goto("http://localhost:8780/camera.html"); await p.waitForTimeout(800); await shot("카메라_켜기전");
await p.click("#btn-camera"); await p.waitForSelector("body.cam-live"); await shot("카메라_준비");
await p.click("#btn-cam-settings"); await shot("카메라_설정"); await p.click("#cam-settings-close");
// --- 센서 측정 (가짜 블루투스: 실제 벤치 기록 재생)
await p.addInitScript(({ rows }) => {
  const L = {}; const chr = (u) => ({ addEventListener: (e, f) => (L[u] = f), startNotifications: async () => { if (u.startsWith("6e5a1001")) go(); }, readValue: async () => new DataView(new Uint8Array([88, 0, 4]).buffer), writeValue: async () => {}, writeValueWithoutResponse: async () => {} });
  function go() { let i = 0, seq = 0; const t0 = performance.now(), d0 = rows[0][0]; const tm = setInterval(() => { const due = d0 + ((performance.now() - t0) / 1000) * 4; while (i < rows.length && rows[i][0] <= due) { const n = Math.min(6, rows.length - i), v = new DataView(new ArrayBuffer(8 + n * 12)); v.setUint8(0, 1); v.setUint8(1, n); v.setUint16(2, seq++ & 65535, true); v.setUint32(4, Math.round(rows[i][0] * 1000), true); for (let k = 0; k < n; k++) { const r = rows[i + k]; [r[1] * 1e3, r[2] * 1e3, r[3] * 1e3, r[4] * 10 - 1063, r[5] * 10 - 501, r[6] * 10 + 285].forEach((x, j) => v.setInt16(8 + k * 12 + j * 2, Math.round(x), true)); } i += n; L["6e5a1001-3c2b-4c7a-9f1e-a1b2c3d4e5f6"]?.({ target: { value: v } }); } window.__t = rows[Math.min(i, rows.length - 1)][0] - d0; if (i >= rows.length) clearInterval(tm); }, 20); }
  const dev = { id: "AA", name: "AI PT Sensor", addEventListener() {}, gatt: { connected: false, async connect() { this.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async (u) => chr(u) }) }; }, disconnect() {} } };
  Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => dev, getDevices: async () => [] }, configurable: true });
  localStorage.setItem("ai-pose-trainer.sensorPrep", "3");
}, { rows });
await p.goto("http://localhost:8780/sensor.html"); await p.waitForTimeout(600); await shot("센서_연결전", true);
await p.click("#btn-connect"); const at = async (s) => { while ((await p.evaluate(() => window.__t ?? 0)) < s) await p.waitForTimeout(50); };
await at(6); await p.click("#btn-set"); await p.waitForTimeout(300); await shot("센서_준비카운트다운", true);
await at(36); await shot("센서_세는중", true);
await at(40.3); await p.click("#btn-set"); await shot("센서_세트끝_결과", true);
await p.goto("http://localhost:8780/sensor-setup.html"); await p.waitForTimeout(600); await p.click("#btn-connect").catch(() => {}); await p.waitForTimeout(1500); await shot("센서설정", true);
await b.close(); srv.close();
console.log("shots:", n);
