// GPT review 8: restoring a backup — cancel, back (Esc) and an outside tap must leave the records as they were.
// Needs Playwright (here /opt/npm-tools). node e2e/review8.mjs
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = new URL("../web", import.meta.url).pathname;
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".html") ? "text/html" : "application/octet-stream" }); r.end(d); }); }).listen(8768);
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, acceptDownloads: true }); const p = await ctx.newPage();
await p.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
const mk = (n, base) => Array.from({ length: n }, (_, i) => ({ id: `${base}${i}`, start: Date.now() - (i + 1) * 864e5, end: Date.now() - (i + 1) * 864e5 + 36e5, exercises: [] }));
await p.addInitScript(({ w }) => { if (!localStorage.getItem("workout-log-v1")) localStorage.setItem("workout-log-v1", JSON.stringify({ workouts: w, settings: { restSeconds: 90, heightCm: 175 } })); }, { w: mk(2, "now") });
await p.goto("http://localhost:8768/index.html"); await p.waitForTimeout(1200);
const backup = await p.evaluate(async (w) => { const s = await import("/js/log/store.js?v=20261219a"); return s.backupText(s.load({ getItem: () => JSON.stringify({ workouts: w }) })); }, mk(5, "bk"));
fs.writeFileSync("/tmp/bk.json", backup);
const count = () => p.evaluate(() => JSON.parse(localStorage.getItem("workout-log-v1")).workouts.filter((w) => w.end).length);
const openData = async () => { await p.click("#btn-settings"); await p.click("[data-sheet='set-data']"); await p.waitForTimeout(200); };
const pick = async () => { await p.setInputFiles("#import-file", "/tmp/bk.json"); await p.waitForSelector("[data-choice='merge']"); };
const out = [];
await openData(); await p.screenshot({ path: "/tmp/after_data.png" }); await pick(); await p.screenshot({ path: "/tmp/after_restore.png" });
await p.click("button.btn[data-choice='cancel']"); await p.waitForTimeout(300); out.push(["취소 버튼", await count(), await p.locator("[data-sheet='set-data'], #import-file").count() > 0]);
await pick(); await p.keyboard.press("Escape"); await p.waitForTimeout(300); out.push(["뒤로(Esc)", await count(), await p.evaluate(() => document.getElementById("sheet").open)]);
await openData(); await pick(); await p.mouse.click(206, 5); await p.waitForTimeout(300); out.push(["바깥 터치", await count()]);
await openData(); await pick(); await p.click("[data-choice='replace']"); await p.waitForSelector("text=전체 교체할까요?"); await p.screenshot({ path: "/tmp/after_replace.png" });
await p.click("button.btn[data-choice='cancel']"); await p.waitForTimeout(300); out.push(["교체→취소", await count()]);
await pick(); await p.click("[data-choice='replace']"); await p.keyboard.press("Escape"); await p.waitForTimeout(300); out.push(["교체→뒤로", await count()]);
await openData(); await pick(); await p.click("[data-choice='merge']"); await p.waitForTimeout(500); out.push(["합치기", await count()]);
await openData(); await pick(); await p.click("[data-choice='replace']"); await p.click("button[data-choice='replace']"); await p.waitForTimeout(500); out.push(["전체 교체", await count()]);
// wipe
await openData(); await p.click("[data-sheet='wipe']"); await p.waitForSelector("text=지워지는 것"); await p.screenshot({ path: "/tmp/after_wipe.png" });
await p.click("[data-choice='wipe']"); await p.waitForTimeout(200); out.push(["삭제 한 번 누름", await count(), await p.locator("[data-choice='wipe']").innerText()]);
await p.click("button.btn[data-choice='cancel']"); await p.waitForTimeout(200); out.push(["삭제→취소", await count()]);
await p.click("[data-sheet='wipe']"); await p.click("[data-choice='wipe']"); await p.click("[data-choice='wipe']"); await p.waitForTimeout(300); out.push(["삭제 두 번", await count(), await p.evaluate(() => JSON.parse(localStorage.getItem("workout-log-v1")).settings.heightCm)]);
// list screenshot
await p.click("#btn-settings"); await p.waitForTimeout(300); await p.screenshot({ path: "/tmp/after_list.png" });
await p.click("[data-sheet='set-rest']"); await p.waitForTimeout(300); await p.screenshot({ path: "/tmp/after_rest.png" });
console.log(JSON.stringify(out));
await b.close(); srv.close();
