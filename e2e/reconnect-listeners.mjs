// Screenshots of every main screen (app look, 412×915, sample data) for the Gemini UI pack.
// node e2e/gemini-shots.mjs <outdir>   (Playwright from /opt/npm-tools)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const root = new URL("../web", import.meta.url).pathname;
const out = process.argv[2] || "/tmp/gshots"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create(n) { const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; } async useModel(n) { this.modelName = n; } detect() { return null; } }`;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8796);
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
const p = await ctx.newPage(); p.on("pageerror", (e) => console.log("ERR", e.message));
await p.addInitScript(() => {
  window.__ls = {}; const chars = {};
  const chr = (u) => (chars[u] ??= { uuid: u, addEventListener(t, fn) { const a = (window.__ls[u] ??= []); if (!a.includes(fn)) a.push(fn); }, removeEventListener() {}, async startNotifications() { return this; }, async readValue() { return new DataView(new Uint8Array([88, 0, 4]).buffer); }, async writeValue() {}, async writeValueWithoutResponse() {} });
  const device = { id: "fake", name: "AI PT Sensor", addEventListener() {}, gatt: { connected: false, async connect() { this.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async (u) => chr(u) }) }; }, disconnect() { this.connected = false; } } };
  Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => device, getDevices: async () => [] }, configurable: true });
});
for (const page of ["sensor.html", "sensor-setup.html"]) {
  await p.goto("http://localhost:8796/" + page); await p.waitForTimeout(600);
  for (let i = 0; i < 3; i++) { await p.evaluate(() => document.querySelector("#btn-connect")?.click()); await p.waitForTimeout(400); }
  const r = await p.evaluate(() => Object.fromEntries(Object.entries(window.__ls).map(([k, v]) => [k.slice(4, 8), v.length])));
  console.log(Object.values(r).every((x) => x === 1) ? "OK " : "XX ", page, "3번 연결 뒤 리스너 수", JSON.stringify(r));
}
await b.close(); srv.close();
