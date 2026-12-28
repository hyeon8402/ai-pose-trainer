// The workout log must not lose or change records: another page saving, storage full, leaving 기록
// 수정 by a tab, an old record edited, midnight.   node e2e/log-safety.mjs [web folder]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = process.argv[2] ?? new URL("../web", import.meta.url).pathname;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split("?")[0])); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(8796);
const b = await chromium.launch(); let bad = 0; const URL_ = "http://localhost:8796/index.html"; const DAY = 864e5, NOW = Date.now(); const KEY = "workout-log-v1";
const old = (sets = [[100, 5], [100, 5]]) => ({ id: "old", start: NOW - 30 * DAY, end: NOW - 30 * DAY + 36e5, note: "", exercises: [{ exId: "bench", sets: sets.map(([kg, reps]) => ({ kg, reps, done: true, doneAt: NOW - 30 * DAY + 1000 })) }] });
const run = async (name, data, fn) => {
  const c = await b.newContext({ viewport: { width: 412, height: 915 } }); await c.route("https://**", (r) => r.abort());
  await c.addInitScript(([k, d]) => { localStorage.setItem("ai-pose-trainer.appWelcome", "1"); if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(d)); }, [KEY, data]);
  const p = await c.newPage(); p.setDefaultTimeout(6000); const errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.goto(URL_); await p.waitForTimeout(400);
  const store = (q = p) => q.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  const visible = (v, q = p) => q.evaluate((s) => { Object.defineProperty(document, "visibilityState", { value: s, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, v);
  let out; try { out = await fn({ p, c, store, visible }); } catch (e) { out = e.message.split("\n")[0]; } if (errs.length) out = errs.join(" | ");
  if (out !== true) bad++; console.log(out === true ? "OK" : "XX", name, out === true ? "" : JSON.stringify(out)); await c.close();
};
const openEdit = async (p) => { await p.click('[data-tab="history"]'); await p.locator("[data-wmenu]").first().click(); await p.click('[data-sheet="w-edit"]'); await p.waitForTimeout(150); };
const untick = async (p, n) => { for (let i = 0; i < n; i++) await p.locator('[data-action="toggle-done"][aria-pressed="true"]').first().click(); };

await run("다른 화면(카메라)이 저장한 세트가 안 지워짐", { workouts: [] }, async ({ p, c, store, visible }) => { const q = await c.newPage(); await q.goto("http://localhost:8796/camera.html"); await q.evaluate(async () => { const s = await import("/js/log/store.js"); const d = s.load(); s.addCameraSet(d, { exId: "squat", kg: 80, reps: 5 }); s.save(d); }); await p.waitForTimeout(300); await visible("hidden"); const n = (await store()).workouts.length; await visible("visible"); return n === 1 && (await p.locator("#view").innerText()).includes("스쿼트") ? true : n; });
await run("그 저장을 못 들었어도(뒤로 가기) 숨길 때 덮어쓰지 않음", { workouts: [] }, async ({ p, store, visible }) => { await p.evaluate(async () => { const s = await import("/js/log/store.js"); const d = s.load(); s.addCameraSet(d, { exId: "squat", kg: 80, reps: 5 }); s.save(d); }); await visible("hidden"); return (await store()).workouts.length === 1; });
await run("저장 공간이 꽉 차면 '저장했어요' 대신 알림", { workouts: [] }, async ({ p }) => { await p.click('[data-tab="history"]'); await p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("x", "QuotaExceededError"); }; }); await p.fill("#body-kg", "70"); await p.locator("[data-body-save]").click(); const t = await p.locator("#toast").innerText(); return t.includes("저장하지 못했어요") || t; });
await run("기록 수정에서 다 끄고 탭으로 나가도 기록이 남음", { workouts: [old()] }, async ({ p, store }) => { await openEdit(p); await untick(p, 2); await p.click('[data-tab="stats"]'); await p.waitForTimeout(100); const w = (await store()).workouts; return w.length === 1 && w[0].exercises[0].sets.every((s) => s.done) ? true : w; });
await run("한 세트만 끄고 나가면 알림을 눌러 되돌림", { workouts: [old()] }, async ({ p, store }) => { await openEdit(p); await untick(p, 1); await p.click('[data-tab="stats"]'); const n = (await store()).workouts[0].exercises[0].sets.length; await p.click("#toast"); await p.waitForTimeout(100); const m = (await store()).workouts[0].exercises[0].sets.length; return (n === 1 && m === 2) || [n, m]; });
await run("옛 기록의 세트를 껐다 켜도 이번 주 운동이 안 됨", { workouts: [old()] }, async ({ p, store }) => { await openEdit(p); await untick(p, 1); await p.locator('[data-action="toggle-done"][aria-pressed="false"]').first().click(); await p.locator('[data-action="edit-done"]').first().click(); await p.waitForTimeout(200); const t = (await store()).workouts[0].exercises[0].sets.map((s) => s.doneAt); return t.every((x) => x < NOW - 20 * DAY) || t; });
await run("자정을 넘겨 돌아오면 오늘 날짜로 다시 그림", { workouts: [] }, async ({ p, visible }) => { await p.click('[data-tab="history"]'); const a = await p.locator("[data-body-save]").getAttribute("data-body-save"); await visible("hidden"); await p.evaluate((d) => { const n = Date.now; Date.now = () => n() + d; }, DAY); await visible("visible"); const z = await p.locator("[data-body-save]").getAttribute("data-body-save"); return a !== z || [a, z]; });
await run("달력 버튼이 기록 탭을 하루로 좁히지 않음", { workouts: [old()] }, async ({ p }) => { await p.click('[data-tab="calendar"]'); await p.locator('[data-pl="turn"]').first().click(); await p.click('[data-tab="history"]'); return !(await p.locator("#view").innerText()).includes("전체 보기"); });
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
