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
await run("기록 수정에서 다 끄고 '지울까요?'에 취소하면 세트가 그대로", { workouts: [old()] }, async ({ p, store }) => { await openEdit(p); await untick(p, 2); await p.locator('[data-action="edit-done"]').first().click(); await p.click(".confirm-dialog .ask-cancel"); await p.waitForTimeout(150); const n = await p.locator('[data-action="toggle-done"]').count(); await p.click('[data-tab="stats"]'); await p.waitForTimeout(100); const w = (await store()).workouts; return (n === 2 && w[0].exercises[0].sets.length === 2) || [n, w]; });
await run("몸무게를 잘못 넣어도 그날 기록이 남음", { workouts: [], body: [{ day: new Date(NOW - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10), kg: 75, smm: 33.9 }] }, async ({ p, store }) => { await p.click('[data-tab="history"]'); await p.fill("#body-kg", "750"); await p.locator("[data-body-save]").click(); await p.click('[data-tab="stats"]'); await p.click('[data-tab="history"]'); const v = await p.inputValue("#body-kg"); return (v === "750" && /* what was typed waits, nothing is stored */ (await store()).body[0].kg === 75) || v; });
await run("61.25kg은 다시 건드려도 61.25kg", { workouts: [{ id: "r", start: NOW - 6e5, end: null, note: "", exercises: [{ exId: "bench", sets: [{ kg: 61.25, reps: 10, done: false }, { kg: 60, reps: 10, done: false }] }] }] }, async ({ p, store }) => { await p.click('[data-action="focus"]').catch(() => {}); const v = await p.inputValue('[data-field="kg"] >> nth=0'); for (let i = 0; i < 3; i++) { await p.click('[data-action="toggle-done"] >> nth=0'); await p.waitForTimeout(80); } await p.waitForTimeout(700); const kg = (await store()).workouts[0].exercises[0].sets[0].kg; return (v === "61.25" && kg === 61.25) || [v, kg]; });
await run("카메라: 저장 안 한 세트는 나갈 때·새로 시작할 때 물어봄", { workouts: [] }, async ({ p }) => { await p.goto(URL_.replace("index", "camera")); await p.waitForTimeout(300); await p.evaluate(async () => { const { app } = await import("/js/cam/state.js"); app.counter = { attempts: [{}], summary: () => ({ reps: 5, attempts: [] }) }; }); await p.click(".back-link"); const q = await p.innerText(".confirm-dialog h2"); await p.click(".confirm-dialog .ask-ok"); await p.waitForURL(/index/); return q.includes("그냥 나갈까요") || q; });
const doing = () => ({ workouts: [{ id: "r", start: NOW - 6e5, end: null, note: "", exercises: [{ exId: "bench", sets: [{ kg: 60, reps: 10, done: false }, { kg: 60, reps: 10, done: false }] }] }], settings: { restSeconds: 90 } });
const leftOf = async (p) => { const [m, s] = (await p.innerText("#rest-time")).split(":").map(Number); return m * 60 + s; };
await run("휴식 중에 다시 열리거나 카메라에 다녀와도 타이머가 이어짐", doing(), async ({ p }) => {
  await p.click('[data-action="focus"]').catch(() => {}); await p.click('[data-action="toggle-done"]'); await p.click('[data-rest="15"]'); await p.waitForTimeout(1200);
  await p.reload(); await p.waitForTimeout(300); const a = [await p.isVisible("#rest-bar"), await leftOf(p)];
  await p.goto(URL_.replace("index", "camera")); await p.waitForTimeout(1500); await p.goto(URL_); await p.waitForTimeout(300); const z = await leftOf(p);
  await p.click('[data-rest="skip"]'); await p.reload(); await p.waitForTimeout(300); const gone = !(await p.isVisible("#rest-bar"));
  return (a[0] && a[1] <= 104 && a[1] >= 100 && z < a[1] && z > 90 && gone) || [a, z, gone];
});
await run("끝난 지 오래된 휴식, 운동이 없을 때의 휴식은 안 살아남", doing(), async ({ p }) => {
  const put = (end) => p.evaluate((end) => localStorage.setItem("ai-pose-trainer.rest", JSON.stringify({ end: Date.now() + end, total: 90 })), end);
  await put(-200e3); await p.reload(); await p.waitForTimeout(250); const a = await p.isVisible("#rest-bar");
  await put(-20e3); await p.reload(); await p.waitForTimeout(400); const over = await p.innerText("#rest-time");
  await p.goto(URL_.replace("index", "camera")); await p.evaluate((k) => { const d = JSON.parse(localStorage[k]); d.workouts = []; localStorage[k] = JSON.stringify(d); }, KEY); await p.goto(URL_); await p.waitForTimeout(250);
  return (!a && over.startsWith("+0:2") && !(await p.isVisible("#rest-bar"))) || [a, over];
});
await run("이름으로 찾으면 부위·장비를 골라 놨어도 나옴", { workouts: [], hiddenExercises: ["ohp"] }, async ({ p }) => {
  const n = (sel) => p.locator(`${sel} .pick-row`).count(); const out = [];
  await p.evaluate(async () => (await import("/js/log/picker.js")).openPicker()); await p.click('#pick-row2 button:has-text("등")'); await p.click('#pick-row3 button:has-text("덤벨")');
  await p.fill("#pick-search", "벤치프레스"); out.push(await n("#pick-list") > 0);
  await p.click('#pick-row2 button:has-text("가슴")'); out.push((await p.inputValue("#pick-search")) === "");
  await p.keyboard.press("Escape"); await p.evaluate(async () => (await import("/js/log/manage.js")).openManage(false)); await p.click('#manage-row2 button:has-text("등")');
  await p.fill("#manage-search", "벤치프레스"); out.push(await n("#manage-list") > 0);
  const name = await p.evaluate(async () => { const c = await import("/js/log/core.js"); return c.exName("ohp"); }); await p.fill("#manage-search", name); out.push(/숨김/.test(await p.innerText("#manage-list")));
  return out.every(Boolean) || out;
});
const set = (kg, reps, done = true) => ({ kg, reps, done, rir: null, type: "normal" });
await run("어시스트 풀업: 기록 방식을 바꾸면 보조가 줄어든 세트가 기록이 되고, 볼륨은 몸무게에서 뺌", {
  customExercises: [{ id: "ap", name: "어시스트 풀업", part: "등", eq: "머신", kind: "weight", primary: ["lats"], secondary: ["biceps"], mine: true }],
  body: [{ day: "2026-01-01", kg: 75 }],
  workouts: [{ id: "o", start: NOW - 9e7, end: NOW - 8.7e7, note: "", exercises: [{ exId: "ap", sets: [set(40, 8)] }] }, { id: "r", start: NOW - 6e5, end: null, note: "", exercises: [{ exId: "ap", sets: [set(60, 8, false), set(35, 8, false), set(0, 1, false)] }] }],
}, async ({ p, store }) => {
  await p.setViewportSize({ width: 360, height: 780 }); await p.addStyleTag({ content: "html{font-size:130%}" });
  const out = []; const shot = async (n) => process.env.SHOTS && (await p.waitForTimeout(250), await p.screenshot({ path: `${process.env.SHOTS}/assist-${n}.png` }));
  await p.evaluate(async () => (await import("/js/log/exercise-form.js")).openExerciseForm("ap", "manage"));
  await p.click('#sheet button:has-text("기록 방식")'); await shot(1); await p.click('#sheet [data-opt="kind"][data-v="assist"]'); await shot(2);
  await p.click('#sheet [data-sheet="save-exercise"], #sheet .form-save, #sheet button:has-text("저장")'); await p.waitForTimeout(150); out.push((await store()).customExercises[0].kind === "assist");
  for (let i = 0; i < 3 && (await p.locator("#sheet[open]").count()); i++) await p.keyboard.press("Escape");
  await p.click('[data-tab="workout"]'); if (!(await p.locator(".focus").count())) await p.click('[data-action="focus"]');
  await p.click('[data-action="toggle-done"] >> nth=0'); await p.waitForTimeout(80); out.push((await p.locator(".is-pr").count()) === 0);
  await p.click('[data-action="toggle-done"] >> nth=1'); await p.waitForTimeout(80); out.push((await p.locator(".is-pr").count()) === 1);
  const rec = (await p.innerText(".rec-grid")).replace(/\s+/g, " "); out.push(/35 ?kg 최소 보조/.test(rec) && /440 ?kg 총 볼륨/.test(rec)); await shot(3);
  await p.click('[data-action="toggle-done"] >> nth=2'); await p.waitForTimeout(80); out.push((await store()).workouts.find((w) => w.id === "r").exercises[0].sets[2].done === true);
  await p.click('[data-tab="history"]'); out.push(/보조 40kg × 8/.test(await p.innerText("#view"))); await shot(4);
  await p.click('[data-tab="exercise"]'); await p.click("[data-exstat]"); out.push(/최소 보조/.test(await p.innerText("#view"))); await shot(5);
  return out.every(Boolean) || [out, rec];
});
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
