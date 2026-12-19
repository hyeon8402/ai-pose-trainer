// Screenshots of every main screen (app look, 412×915, sample data) for the Gemini UI pack.
// node e2e/gemini-shots.mjs <outdir>   (Playwright from /opt/npm-tools)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const root = new URL("../web", import.meta.url).pathname;
const out = process.argv[2] || "/tmp/gshots"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create(n) { const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; } async useModel(n) { this.modelName = n; } detect() { return null; } }`;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8790);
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
// Bug hunt: random taps on every page, watching for JS errors and broken text (NaN/undefined/…).
const seed0 = Number(process.argv[3] || 1); const STEPS = Number(process.argv[4] || 350);
const problems = [];
async function monkey(name, url, { empty = false, seed = seed0, w = 412 } = {}) {
  const c = empty ? await b.newContext({ viewport: { width: w, height: 915 } }) : ctx;
  if (empty) { await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" })); await c.addInitScript(() => localStorage.setItem("ai-pose-trainer.appWelcome", "1")); }
  const p = await c.newPage(); const trail = []; trail.slice = (a) => Array.prototype.slice.call(trail, a);
  const note = (kind, msg) => { problems.push({ name, kind, msg: String(msg).slice(0, 300), trail: trail.slice(-6) }); };
  p.on("pageerror", (e) => note("pageerror", e.message + " @ " + (e.stack || "").split("\n")[1]));
  p.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load resource|net::ERR/.test(m.text())) note("console", m.text()); });
  p.on("dialog", (d) => d.accept("7").catch(() => {}));
  p.on("filechooser", () => {});
  await p.goto(url); await p.waitForTimeout(900);
  let s = seed; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < STEPS; i++) {
    if (!p.url().startsWith("http://localhost:8790")) { await p.goto(url); await p.waitForTimeout(500); }
    const r = await p.evaluate(([a, b2, c2]) => {
      const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return false; const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false; const t = document.elementFromPoint(x, y); return t && (e.contains(t) || t.contains(e)); };
      const els = [...document.querySelectorAll("button, a[href], input, select, summary, [data-muscle], [role=button], label")].filter((e) => !e.disabled && vis(e));
      if (!els.length || a < 0.06) { window.scrollTo(0, b2 * document.documentElement.scrollHeight); const d = document.querySelector("dialog[open] .sheet-body, .sheet-body"); if (d) d.scrollTop = b2 * d.scrollHeight; return { act: "scroll" }; }
      const e = els[Math.floor(b2 * els.length)]; const r = e.getBoundingClientRect();
      const d = { tag: e.tagName, id: e.id, cls: String(e.className).slice(0, 30), txt: (e.textContent || "").trim().slice(0, 16), type: e.type, x: r.left + r.width / 2, y: r.top + r.height / 2, href: e.getAttribute("href") };
      if (e.tagName === "SELECT") { e.selectedIndex = Math.floor(c2 * e.options.length); e.dispatchEvent(new Event("change", { bubbles: true })); d.act = "select"; }
      else if (e.tagName === "INPUT" && e.type === "range") { e.value = String(Number(e.min) + c2 * (Number(e.max) - Number(e.min))); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); d.act = "range"; }
      else if (e.tagName === "INPUT" && ["number", "text", "search", ""].includes(e.type)) { const vals = ["", "0", "5", "62.5", "999", "-3", "abc", "1e9", "0.0001"]; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(e, vals[Math.floor(c2 * vals.length)]); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); e.blur(); d.act = "type"; }
      else d.act = "click";
      return d;
    }, [rnd(), rnd(), rnd()]).catch((e) => ({ act: "evalfail", txt: e.message.slice(0, 60) }));
    trail.push(`${r.act}:${r.tag || ""}#${r.id || ""}.${r.cls || ""}"${r.txt || ""}"`);
    if (r.act === "click") { if (r.href && /^https?:|^mailto:|^intent:/.test(r.href)) continue; await p.mouse.click(r.x, r.y).catch(() => {}); }
    await p.waitForTimeout(45);
    if (i % 6 === 0) {
      const bad = await p.evaluate(() => { const t = document.body.innerText; const m = t.match(/.{0,25}(NaN|undefined|\[object Object\]|Infinity|null(?![a-z])).{0,25}/); const sw = document.documentElement.scrollWidth; return { m: m && m[0].replace(/\n/g, " "), over: sw > innerWidth + 2 ? sw : 0 }; }).catch(() => ({}));
      if (bad.m) note("badtext", bad.m);
      if (bad.over) note("overflow", "scrollWidth " + bad.over);
    }
    if (rnd() < 0.03) await p.keyboard.press("Escape");
    if (rnd() < 0.015) { await p.reload(); await p.waitForTimeout(500); trail.push("reload"); }
  }
  // stored data must still be valid JSON with finite numbers
  const data = await p.evaluate(() => { try { const d = JSON.parse(localStorage.getItem("workout-log-v1") || "{}"); let bad = 0; JSON.stringify(d, (k, v) => { if (typeof v === "number" && !Number.isFinite(v)) bad++; return v; }); const raw = localStorage.getItem("workout-log-v1") || ""; return { ok: true, bad, nulls: (raw.match(/"(kg|reps|start|end|doneAt)":null/g) || []).length, workouts: (d.workouts || []).length }; } catch (e) { return { ok: false, e: e.message }; } });
  if (!data.ok) note("storage", data.e);
  const kinds = new Set(trail.map((t) => t.replace(/\d+/g, "N"))); const acts = {}; for (const t of trail) acts[t.split(":")[0]] = (acts[t.split(":")[0]] || 0) + 1;
  console.log(name, "done", JSON.stringify(data), "서로 다른 대상", kinds.size, JSON.stringify(acts));
  await p.close(); if (empty) await c.close();
}
const pages = [["기록앱", "index.html"], ["카메라", "camera.html"], ["센서", "sensor.html"], ["센서설정", "sensor-setup.html"]];
const only = process.argv[5]; for (const [nm, u] of pages.filter((x) => !only || x[0] === only)) { await monkey(nm, "http://localhost:8790/" + u); await monkey(nm + "(빈 데이터)", "http://localhost:8790/" + u, { empty: true, seed: seed0 + 7 }); }
if (!only) await monkey("기록앱 360", "http://localhost:8790/index.html", { empty: true, seed: seed0 + 99, w: 360 });
// summarise
const seen = new Map(); for (const x of problems) { const k = x.name.replace(/\(.*/, "") + "|" + x.kind + "|" + x.msg.replace(/\d+/g, "N").slice(0, 90); if (!seen.has(k)) seen.set(k, { ...x, n: 0 }); seen.get(k).n++; }
console.log("\n=== 문제 종류", seen.size); for (const v of seen.values()) console.log(`[${v.name}] ${v.kind} ×${v.n}: ${v.msg}\n   직전: ${v.trail.join(" → ")}`);
await b.close(); srv.close();
