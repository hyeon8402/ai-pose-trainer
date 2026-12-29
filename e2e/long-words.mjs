// Long words without a space (names, notes, folders) and large letters: nothing may make a
// screen or a sheet wider than the phone, or push a button out of it.
//   node e2e/long-words.mjs [folder for pictures]
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const root = new URL("../web", import.meta.url).pathname;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };
const srv = http.createServer((q, r) => fs.readFile(path.join(root, decodeURIComponent(q.url.split("?")[0])), (e, d) => (r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(q.url.split("?")[0])] || "application/octet-stream" }), r.end(d)))).listen(8783);
const b = await chromium.launch();
let bad = 0;
const L = "라잉트라이셉스익스텐션머신".repeat(4).slice(0, 40);
const seed = (L) => {
  if (localStorage.getItem("workout-log-v1")) return;
  const now = Date.now();
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const sets = (done) => [{ kg: 61.25, reps: 10, done }, { kg: 100, reps: 8, done }];
  localStorage.setItem("ai-pose-trainer.appWelcome", "1");
  localStorage.setItem("workout-log-v1", JSON.stringify({
    customExercises: [{ id: "c1", name: L, group: "삼두", equipment: "머신", kind: "weight", primary: ["triceps"], secondary: [], mine: true }],
    routines: [{ id: "r1", name: L, exIds: ["bench", "c1", "squat"] }],
    folders: [{ id: "f1", name: L.slice(0, 15), exIds: ["bench", "c1"] }],
    workouts: [{ id: "a", start: now - 9e6, end: now - 8.6e6, title: L, note: `힘들다${"ㅋ".repeat(40)}`, exercises: [{ exId: "c1", sets: sets(true), note: L }, { exId: "bench", sets: sets(true) }] }],
    body: [{ day, kg: 75.5, smm: 33.9 }], settings: { restSeconds: 90 }, days: {},
    plan: { turns: [{ week: "2026-12-21", shift: "day" }], items: [{ id: "p1", kind: "once", day, name: L, time: "09:00", end: "10:00", memo: L, color: "#d0605e" }, { id: "p2", kind: "once", day, name: `${L}둘`.slice(-40), color: "#4b8bd0" }] },
  }));
};
/** What sticks out of the phone, or of the sheet it is in (rows that scroll sideways are fine). */
const look = (width) => { // the phone's width: innerWidth grows with a page that is too wide
  const open = [...document.querySelectorAll("dialog[open]")].at(-1);
  const out = [];
  const scrolls = (e) => { for (let p = e.parentElement; p && p !== open && p !== document.body; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false; };
  for (const e of (open || document.body).querySelectorAll("*")) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || e.closest("svg") || scrolls(e)) continue;
    if (r.right > width + 1 || r.left < -1) out.push(`${e.tagName.toLowerCase()}.${String(e.className).replace(/\s+/g, ".")} ${Math.round(r.left)}~${Math.round(r.right)}`);
  }
  const wide = document.documentElement.scrollWidth;
  return { wide: wide > width ? wide : 0, sheet: open && open.scrollWidth > open.clientWidth + 1 ? open.scrollWidth : 0, out: out.slice(0, 4) };
};
for (const [w, fz] of [[360, 130], [412, 130], [412, 100]]) {
  const c = await b.newContext({ viewport: { width: w, height: 780 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await c.route(/^https:/, (r) => r.abort());
  await c.addInitScript(seed, L);
  await c.addInitScript((fz) => document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = `html{font-size:${fz}%}`; document.head.append(s); }), fz);
  const p = await c.newPage();
  p.on("pageerror", (e) => (bad++, console.log("XX", e.message)));
  p.setDefaultTimeout(4000);
  const step = async (name, act) => {
    try { await act(); } catch (e) { bad++; return console.log(`XX ${w}/${fz}% ${name}: ${e.message.split("\n")[0]}`); }
    await p.waitForTimeout(250);
    const r = await p.evaluate(look, w);
    const ok = !r.wide && !r.sheet && !r.out.length;
    if (!ok) bad++;
    console.log(`${ok ? "OK" : "XX"} ${w}/${fz}% ${name}${ok ? "" : ` ${JSON.stringify(r)}`}`);
    if (shots) await p.screenshot({ path: `${shots}/${w}-${fz}-${name.replace(/[ /]/g, "_")}.png` });
  };
  const esc = async () => { for (let i = 0; i < 3 && (await p.locator("dialog[open]").count()); i++) await p.keyboard.press("Escape"); };
  const tab = (t) => p.evaluate((t) => document.querySelector(`[data-tab=${t}]`).click(), t);
  const mod = (file, name, ...a) => p.evaluate(async ([file, name, a]) => { (await import(file))[name](...a); }, [file, name, a]);
  await p.goto("http://localhost:8783/index.html");
  await p.waitForTimeout(500);
  const go = (o) => p.evaluate(async (o) => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); const { state, render } = await import("/js/log/core.js"); Object.assign(state, { editId: null, resultId: null }, o); render(); }, o);
  await step("운동 결과", () => go({ tab: "workout", resultId: "a" }));
  await step("종목", () => go({ tab: "exercise" }));
  await step("헬스장 고르기", async () => {
    await go({ tab: "workout" });
    await p.evaluate(async () => { const { state } = await import("/js/log/core.js"); import("/js/log/gyms.js").then((g) => g.chooseGym(state.data.workouts[0])); });
    await p.waitForSelector(".ask-opt");
    const cut = await p.evaluate(() => { const l = document.querySelector(".ask-list"); return l.scrollWidth - l.clientWidth; });
    if (cut > 1) throw new Error(`rows cut off by ${cut}px`);
  });
  await p.reload();
  await p.waitForTimeout(400);
  for (const t of ["workout", "history", "calendar", "stats", "exercise"]) await step(`tab ${t}`, () => tab(t));
  await tab("calendar");
  await step("day sheet", () => p.click(".pl-day.today"));
  await step("item sheet", () => p.click("#sheet .pl-row"));
  await step("event form", () => p.click('#sheet [data-pl="edit"]'));
  await esc();
  await step("which event", async () => { await p.click('[data-pl="menu"]'); await p.click('.pl-menu [data-tool="delete"]'); await p.click(".pl-day.today", { position: { x: 8, y: 8 } }); });
  await step("delete dialog", () => p.click('#sheet [data-pl="tool-pick"]'));
  await p.click(".ask-cancel").catch(() => {});
  await p.click('[data-pl="stamp-end"]').catch(() => {});
  await step("event list", async () => { await p.click('[data-pl="menu"]'); await p.click('.pl-menu [data-pl="list"]'); });
  await esc();
  await step("picker", () => mod("/js/log/picker.js", "openPicker"));
  await esc();
  await step("manage", () => mod("/js/log/manage.js", "openManage", false));
  await esc();
  await tab("workout");
  await step("routine workout", () => p.click(".routine-go"));
  await step("workout begun", () => p.click('[data-action="begin"]'));
  await step("one exercise", () => p.click('[data-action="focus"] >> nth=1'));
  await step("tick a set", () => p.click('[data-action="toggle-done"]'));
  await p.goto("http://localhost:8783/sensor.html?ex=c1");
  await p.waitForTimeout(500);
  await step("sensor", async () => {});
  await step("sensor setup", () => p.click("#setup-bar"));
  await c.close();
}
console.log(bad ? `${bad} XX` : "모두 통과");
await b.close();
srv.close();
process.exit(bad ? 1 : 0);
