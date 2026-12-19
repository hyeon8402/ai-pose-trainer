// 헬스장 기능 시안 캡처: node e2e/gym-shots.mjs <outdir> <photo>
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = new URL("../web", import.meta.url).pathname;
const out = process.argv[2] || "/tmp/gym"; const photo = process.argv[3]; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create(n) { const d = new PoseDetector(); return d; } async useModel(n) {} detect() { return null; } }`;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8793);
const day = 864e5, now = Date.now();
const W = (dAgo, gymId, exs) => ({ id: "w" + dAgo, start: now - dAgo * day - 3600e3, end: now - dAgo * day, note: "", ...(gymId ? { gymId } : {}), exercises: exs.map(([exId, sets]) => ({ exId, sets: sets.map(([kg, reps]) => ({ kg, reps, done: true, doneAt: now - dAgo * day })) })) });
const data = { workouts: [
  W(2, "gA", [["leg-press", [[160, 10], [160, 10], [170, 8]]], ["bench", [[60, 10], [62.5, 8]]]]),
  W(4, "gB", [["leg-press", [[110, 10], [120, 8]]]]),
  W(7, "gA", [["leg-press", [[150, 10], [160, 8]]]]),
  W(10, "gB", [["leg-press", [[100, 10], [110, 10]]]]),
], folders: [
  { id: "gA", name: "회사 헬스장", color: "#3b82f6", gear: ["body", "dumbbell", "bench", "m-legpress", "m-lat", "cable"], exIds: ["leg-press", "bench", "lat-pulldown"] },
  { id: "gB", name: "동네 헬스장", color: "#22c55e", gear: ["body", "barbell", "m-legpress"], exIds: ["leg-press", "squat"] },
], settings: { restSeconds: 90, heightCm: 175, lastGym: "gA" }, body: [] };
const b = await chromium.launch();
const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
await c.addInitScript(({ data }) => { if (!localStorage.getItem("workout-log-v1")) localStorage.setItem("workout-log-v1", JSON.stringify(data)); localStorage.setItem("ai-pose-trainer.appWelcome", "1"); }, { data });
const p = await c.newPage(); const errs = []; p.on("dialog", (d) => d.accept());
p.on("pageerror", (e) => errs.push("pageerror " + e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load/.test(m.text())) errs.push("console " + m.text()); });
const shot = (n) => p.screenshot({ path: `${out}/${n}.png` });
const store = () => p.evaluate(() => JSON.parse(localStorage.getItem("workout-log-v1")));
const log = (...a) => console.log(...a);
await p.goto("http://localhost:8793/index.html"); await p.waitForTimeout(900);
// 1) 기구 고르기 + 기계 사진·이름
await shot("0_home"); console.log(errs); await p.locator("button", { hasText: "자유운동" }).first().click({timeout:4000}); await p.waitForTimeout(300);
log("new workout gym:", (await store()).workouts.find((w) => !w.end)?.gymId);
await p.click('[data-sheet="manage"]'); await p.waitForTimeout(300);
await p.click('[data-part="f:gA"]').catch(() => p.locator("#manage-row1 button, .chips button", { hasText: "회사 헬스장" }).first().click()); await p.waitForTimeout(300);
await p.click('[data-sheet="folder-gear"]'); await p.waitForTimeout(300);
await p.locator(".machine-notes").scrollIntoViewIfNeeded();
const fc = p.waitForEvent("filechooser"); await p.locator('.mn-row[data-g="m-legpress"] .mn-photo').click(); await (await fc).setFiles(photo); await p.waitForTimeout(500);
await p.locator('.mn-row[data-g="m-legpress"] input').fill("해머스트렝스 45도");
await p.locator('.mn-row[data-g="cable"] input').fill("듀얼 케이블 (왼쪽)");
await p.locator(".machine-notes").scrollIntoViewIfNeeded(); await shot("1_기구_기계등록");
await p.click(".ask-ok"); await p.waitForTimeout(600);
log("machines:", JSON.stringify((await store()).folders[0].machines));
await p.click('[data-sheet="manage-back"]'); await p.waitForTimeout(400);
// picker: tap the other gym's folder chip → today's gym switches
await p.locator('[data-part="f:gB"]').first().click(); await p.waitForTimeout(400);
log("after tap gB:", (await store()).workouts.find((w) => !w.end)?.gymId);
await p.locator('[data-part="f:gA"]').first().click(); await p.waitForTimeout(500);
await shot("2_종목고르기_회사헬스장");
await p.locator('[data-pick="leg-press"]').click(); await p.locator('[data-sheet="add-selected"]').click(); await p.waitForTimeout(500);
await p.evaluate(() => scrollTo(0, 0)); await p.locator(".gym-chip").scrollIntoViewIfNeeded(); await shot("3_운동목록_헬스장칩");
log("prefill kg:", JSON.stringify((await store()).workouts.find((w) => !w.end).exercises[0].sets.map((s) => s.kg)));
await p.click('[data-action="gym"]'); await p.waitForTimeout(300); await shot("4_헬스장고르기");
await p.locator(".ask-opt", { hasText: "동네 헬스장" }).click(); await p.waitForTimeout(400);
await p.click('[data-action="gym"]'); await p.waitForTimeout(300); await p.locator(".ask-opt", { hasText: "회사 헬스장" }).click(); await p.waitForTimeout(400);
await p.click('[data-action="begin"]'); await p.waitForTimeout(600); await shot("5_운동중_기계표시");
await p.screenshot({ path: `${out}/5b_full.png`, fullPage: true });
// stats
await p.click('[data-action="overview"]').catch(() => {}); await p.waitForTimeout(200);
await p.click("[data-tab=exercise]"); await p.waitForTimeout(500);
if (await p.locator("#stats-ex").count()) { await p.selectOption("#stats-ex", "leg-press"); await p.waitForTimeout(400); }
await p.locator(".gym-filter").scrollIntoViewIfNeeded().catch(() => log("no gym-filter"));
await shot("6_통계_전체");
await p.locator('[data-sgym="gA"]').click().catch(() => {}); await p.waitForTimeout(400); await p.locator(".gym-filter").scrollIntoViewIfNeeded().catch(() => {});
await shot("7_통계_회사헬스장");
await b.close(); srv.close(); console.log("errors:", errs);
