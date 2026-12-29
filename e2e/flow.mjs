// Screenshots of every main screen (app look, 412×915, sample data) for the Gemini UI pack.
// node e2e/gemini-shots.mjs <outdir>   (Playwright from /opt/npm-tools)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const root = new URL("../web", import.meta.url).pathname;
const out = process.argv[2] || "/tmp/gshots"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create(n) { const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; } async useModel(n) { this.modelName = n; } detect() { return null; } }`;
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); } const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8791);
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
const c = await b.newContext({ viewport: { width: 412, height: 915 }, acceptDownloads: true });
await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
await c.addInitScript(() => localStorage.setItem("ai-pose-trainer.appWelcome", "1"));
const p = await c.newPage(); const errs = []; p.on("dialog", (d) => d.accept());
p.on("pageerror", (e) => errs.push("pageerror " + e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load/.test(m.text())) errs.push("console " + m.text()); });
const res = []; const ok = (name, cond, extra = "") => { res.push([cond ? "OK" : "XX", name, extra]); console.log(cond ? "OK " : "XX ", name, extra); };
const store = () => p.evaluate(() => JSON.parse(localStorage.getItem("workout-log-v1") || "{}"));
const step = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, e.message.split("\n")[0]); await p.screenshot({ path: `/tmp/flow_fail_${res.length}.png` }); } };
await p.goto("http://localhost:8791/index.html"); await p.waitForTimeout(900);
await step("자유운동 시작", async () => { await p.locator("button", { hasText: "자유운동" }).first().click({ timeout: 3000 }); await p.waitForTimeout(300); ok("자유운동: 종목 고르기 열림", await p.locator("[data-pick]").count() > 0); });
await step("종목 2개 고르기", async () => {
  await p.locator('[data-pick="bench"]').click(); await p.locator('[data-pick="squat"]').scrollIntoViewIfNeeded(); await p.locator('[data-pick="squat"]').click();
  await p.screenshot({ path: "/tmp/flow_pick.png" });
  const add = p.locator('[data-sheet="add-selected"]'); await add.click({ timeout: 3000 }); await p.waitForTimeout(400);
  const d = await store(); const cur = d.current || d.active; ok("운동 2개 담김", JSON.stringify(d).includes('"bench"') && JSON.stringify(d).includes('"squat"'));
});
await step("세트 입력·완료", async () => {
  await p.screenshot({ path: "/tmp/flow_work.png", fullPage: true });
  await p.locator('[data-action="begin"]').click(); await p.waitForTimeout(500); await p.screenshot({ path: "/tmp/flow_begin.png", fullPage: true });
  let m = 0, n = 0;
  for (let round = 0; round < 3; round++) {
    const kg = p.locator('input[data-field="kg"]:visible'); const reps = p.locator('input[data-field="reps"]:visible'); const k = await kg.count(); n += k;
    for (let i = 0; i < k; i++) { if (await kg.nth(i).inputValue()) continue; await kg.nth(i).fill(String(60 + i * 2.5)); await reps.nth(i).fill("8"); await reps.nth(i).blur(); }
    const cnt = await p.locator('[data-action="toggle-done"][aria-pressed="false"]:visible').count();
    for (let i = 0; i < cnt; i++) { await p.locator('[data-action="toggle-done"][aria-pressed="false"]:visible').first().click(); m++; await p.waitForTimeout(200); }
    const nx = p.locator('[data-action="next"]:visible').first(); if (await nx.count()) { await nx.click(); await p.waitForTimeout(400); } else break;
  }
  ok("세트 입력칸 있음", n > 0, "칸 " + n);
  await p.waitForTimeout(300); await p.screenshot({ path: "/tmp/flow_done.png", fullPage: true });
  const raw = JSON.stringify(await store()); ok("완료 세트 저장됨", (raw.match(/"done":true/g) || []).length >= m, `done ${(raw.match(/"done":true/g) || []).length}/${m}`);
});
await step("새로고침 후 유지", async () => { await p.reload(); await p.waitForTimeout(900); const raw = JSON.stringify(await store()); ok("새로고침 후 진행 중 운동 유지", /"done":true/.test(raw)); await p.screenshot({ path: "/tmp/flow_reload.png" }); });
await step("운동 완료", async () => {
  let fin = p.locator('[data-action="finish"]').first(); if (!(await fin.count())) { const cont = p.locator("button", { hasText: /이어|진행 중|계속/ }).first(); await cont.click({ timeout: 3000 }); await p.waitForTimeout(400); fin = p.locator('[data-action="finish"]').first(); }
  await fin.scrollIntoViewIfNeeded(); await fin.click(); await p.waitForTimeout(500);
  const conf = p.locator("dialog[open] button, .sheet button").filter({ hasText: /완료|끝내기|저장/ }).last(); if (await conf.count() && await conf.isVisible().catch(() => false)) { await conf.click(); await p.waitForTimeout(500); }
  await p.screenshot({ path: "/tmp/flow_result.png", fullPage: true });
  const d = await store(); ok("끝난 운동 1개 저장", (d.workouts || []).filter((w) => w.end).length === 1, JSON.stringify((d.workouts || []).map((w) => [!!w.end, w.exercises.length])));
  const txt = await p.evaluate(() => document.body.innerText); ok("결과 화면에 이상한 글자 없음", !/NaN|undefined|Infinity/.test(txt));
});
await step("홈·기록·통계·종목", async () => {
  const home = p.locator('[data-action="result-home"]'); if (await home.count()) await home.click(); await p.waitForTimeout(400);
  let txt = await p.evaluate(() => document.body.innerText); ok("홈: 이번 주 운동 1회", /이번 주 1회/.test(txt)); ok("홈: 몸 상태에 피로한 부위", /오늘 몸 상태\s*\S+[^\n]* \d+%/.test(txt), (txt.match(/근육 회복 리포트[\s\S]{0,80}/) || [""])[0].replace(/\n/g, " "));
  await p.click("[data-tab=history]"); await p.waitForTimeout(400); txt = await p.evaluate(() => document.body.innerText); ok("기록: 오늘 카드", /벤치프레스/.test(txt) && /스쿼트/.test(txt)); ok("기록: 달력 1회", /1회/.test(txt));
  // the 2D picture path (3D is checked by e2e/map3d.mjs)
  await p.click("#btn-settings"); await p.click("[data-sheet=set-me]"); await p.selectOption("#set-body", "photo"); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  await p.click("[data-tab=stats]"); await p.waitForTimeout(500); await p.locator('[data-muscle="chest"]').first().click({ force: true }); await p.waitForTimeout(200);
  txt = await p.locator("#fatigue-detail").innerText(); ok("통계: 가슴 상세", /가슴/.test(txt) && /벤치프레스 100%/.test(txt), txt.replace(/\n/g, " | "));
  await p.locator('[data-muscle="triceps"]').first().click({ force: true }); txt = await p.locator("#fatigue-detail").innerText(); ok("통계: 삼두 '가볍게 씀'", /가볍게 씀/.test(txt) || /뒤 회복/.test(txt), txt.replace(/\n/g, " | "));
  await p.click("[data-tab=exercise]"); await p.waitForTimeout(400); txt = await p.evaluate(() => document.body.innerText); ok("종목 탭 표시", !/NaN|undefined/.test(txt));
});
let backup;
await step("백업 저장", async () => {
  await p.click("[data-tab=workout]"); await p.click("#btn-settings"); await p.click("[data-sheet=set-data]"); await p.waitForTimeout(200);
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }), p.click("[data-sheet=export]")]); backup = await dl.path(); const j = JSON.parse(fs.readFileSync(backup, "utf8")); ok("백업 파일에 운동 1개", JSON.stringify(j).includes('"bench"'), dl.suggestedFilename());
});
await step("새 폰에서 복원", async () => {
  const c2 = await b.newContext({ viewport: { width: 412, height: 915 } }); await c2.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" })); await c2.addInitScript(() => localStorage.setItem("ai-pose-trainer.appWelcome", "1"));
  const q = await c2.newPage(); q.on("pageerror", (e) => errs.push("pageerror(복원) " + e.message)); await q.goto("http://localhost:8791/index.html"); await q.waitForTimeout(800);
  await q.click("#btn-settings"); await q.click("[data-sheet=set-data]"); await q.waitForTimeout(200);
  const [fc] = await Promise.all([q.waitForEvent("filechooser", { timeout: 5000 }), q.click("[data-sheet=import]")]); await fc.setFiles(backup); await q.waitForTimeout(800);
  const ch = q.locator("[data-choice]:visible"); const labels = await ch.allInnerTexts(); if (labels.length) { await ch.filter({ hasText: /합치기|교체|복원/ }).first().click(); await q.waitForTimeout(800); }
  const d = await q.evaluate(() => JSON.parse(localStorage.getItem("workout-log-v1") || "{}")); const sets = (d.workouts || []).flatMap((w) => w.exercises.flatMap((e) => e.sets));
  ok("복원 뒤 운동 1개·세트 6개", (d.workouts || []).length === 1 && sets.length === 6 && sets.every((x) => x.done && x.kg > 0 && x.reps === 8), `운동 ${(d.workouts || []).length}, 세트 ${sets.length}, 선택지 ${labels.join("/").replace(/\n/g, " ")}`);
  await c2.close();
});
await step("기록 삭제", async () => {
  await p.keyboard.press("Escape"); await p.waitForTimeout(200); await p.keyboard.press("Escape"); await p.waitForTimeout(200); await p.click("[data-tab=history]"); await p.waitForTimeout(300);
  await p.locator("[data-wmenu]").first().click(); await p.waitForTimeout(300); await p.screenshot({ path: "/tmp/flow_wmenu.png" });
  const del = p.locator("dialog[open] button, .sheet button").filter({ hasText: /삭제|지우기/ }).first(); await del.click(); await p.waitForTimeout(300);
  // the app's own yes/no dialog (ask.js) replaced confirm() on 12-20
  const yes = p.locator(".confirm-dialog .ask-ok"); ok("삭제 확인은 앱 창(지우기)", (await yes.count()) === 1 && /지우기/.test(await yes.innerText())); await yes.click(); await p.waitForTimeout(400);
  ok("삭제 뒤 0개", ((await store()).workouts || []).length === 0, "개수 " + ((await store()).workouts || []).length);
});
ok("JS 오류 없음", errs.length === 0, errs.slice(0, 3).join(" / "));
console.log(res.filter((r) => r[0] === "XX").length, "실패 /", res.length);
await b.close(); srv.close();
