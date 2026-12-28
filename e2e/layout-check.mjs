// 360px / 412px × font 100 / 130 %: no page wider than the phone, no clipped or overlapping buttons,
// on the log screens (4 tabs, settings, picker) and the sensor page (+ its two sheets).
// node e2e/layout-check.mjs   (Playwright from /opt/npm-tools)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = new URL("../web", import.meta.url).pathname;
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split("?")[0])); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".webp": "image/webp", ".jpg": "image/jpeg" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8782);
const check = () => {
  const vw = document.documentElement.clientWidth;
  const modal = document.querySelector("dialog[open]");
  const vis = (e) => { const s = getComputedStyle(e), q = e.getBoundingClientRect(); return s.display !== "none" && s.visibility !== "hidden" && q.width > 0 && q.height > 0 && !e.closest("[hidden]") && !e.closest("dialog:not([open])"); };
  const shown = (e) => { const q = e.getBoundingClientRect(); let r = { left: q.left, top: q.top, right: q.right, bottom: q.bottom }; for (let a = e.parentElement; a; a = a.parentElement) { const s = getComputedStyle(a); if (["auto", "scroll", "hidden"].includes(s.overflowY) || ["auto", "scroll", "hidden"].includes(s.overflowX)) { const c = a.getBoundingClientRect(); r = { left: Math.max(r.left, c.left), top: Math.max(r.top, c.top), right: Math.min(r.right, c.right), bottom: Math.min(r.bottom, c.bottom) }; } } return r; };
  const btns = [...(modal || document).querySelectorAll("button, a.btn, select, .menu-row")].filter(vis).filter((e) => !e.closest(".calendar") && !e.closest(".wheel"));
  const fixed = (e) => { for (let a = e; a; a = a.parentElement) if (["fixed", "sticky"].includes(getComputedStyle(a).position)) return true; return false; };
  const clipped = btns.filter((e) => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === "visible" && e.tagName !== "SELECT").map((e) => e.id || e.textContent.trim().slice(0, 14));
  const boxes = btns.map((e) => [e, shown(e)]).filter(([, r]) => r.right > r.left + 1 && r.bottom > r.top + 1);
  const overlap = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, A] = boxes[i], [c, C] = boxes[j];
    if (a.contains(c) || c.contains(a) || fixed(a) !== fixed(c)) continue; // fixed bars float over scrolling content by design
    const ix = Math.min(A.right, C.right) - Math.max(A.left, C.left), iy = Math.min(A.bottom, C.bottom) - Math.max(A.top, C.top);
    if (ix > 2 && iy > 2) overlap.push(`${a.id || a.textContent.trim().slice(0, 10)}×${c.id || c.textContent.trim().slice(0, 10)}`);
  }
  const wide = [...document.querySelectorAll("body *")].filter((e) => vis(e) && e.getBoundingClientRect().right > vw + 1 && !e.closest("[style*=overflow], .filter-row, .segmented, .chips-line, svg")).slice(0, 4).map((e) => e.tagName + "." + (e.className?.baseVal ?? e.className));
  return { sw: document.documentElement.scrollWidth, vw, clipped, overlap, wide };
};
const b = await chromium.launch(); let bad = 0, total = 0;
for (const [w, fz] of [[360, 100], [360, 130], [412, 130]]) {
  const p = await b.newPage({ viewport: { width: w, height: 800 } });
  await p.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await p.addInitScript((fz) => { const now = Date.now(); localStorage.setItem("workout-log-v1", JSON.stringify({ workouts: [{ id: "a", start: now - 9e7, end: now - 8.6e7, exercises: [{ exId: "bench", sets: [{ kg: 60, reps: 10, done: true }, { kg: 65, reps: 8, done: true }] }, { exId: "squat", sets: [{ kg: 80, reps: 8, done: true }] }] }], settings: { restSeconds: 90 } })); document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = `html{font-size:${fz}%}`; document.head.append(s); }); }, fz);
  const run = async (label, fn) => { await fn(); await p.waitForTimeout(250); const r = await p.evaluate(check); total++; const ok = r.sw <= r.vw && !r.clipped.length && !r.overlap.length; if (!ok) bad++; console.log(`${ok ? "OK" : "XX"} ${w}/${fz}% ${label}${ok ? "" : " " + JSON.stringify(r)}`); };
  await p.goto("http://localhost:8782/index.html"); await p.waitForTimeout(800);
  for (const t of ["workout", "history", "calendar", "stats", "exercise"]) await run(`tab ${t}`, () => p.click(`[data-tab=${t}]`));
  await p.click("[data-tab=workout]");
  await run("settings", () => p.click("#btn-settings"));
  for (const k of ["set-rest", "set-me", "set-data", "set-app"]) { await run(k, () => p.click(`[data-sheet=${k}]`)); await p.click("[data-sheet=settings]"); }
  await p.keyboard.press("Escape");
  await run("picker", () => p.locator(".btn.free").click());
  await run("picker, three filter rows", async () => {}); // the rows are always shown now (12-20)
  await p.click("#sheet [data-sheet=manage]");
  await p.fill("#manage-search", "zzz"); // a list with nothing in it
  await run("manage, short list", async () => {});
  const add = await p.evaluate(() => document.querySelector("#sheet .add-custom").offsetHeight);
  total++; if (add > 80) bad++;
  console.log(`${add > 80 ? "XX" : "OK"} ${w}/${fz}% 커스텀 운동 추가 is one row · ${add}px`);
  await p.keyboard.press("Escape");
  await p.goto("http://localhost:8782/sensor.html"); await p.waitForTimeout(600);
  await run("sensor", async () => {});
  await run("sensor setup sheet", () => p.click("#setup-bar"));
  await p.keyboard.press("Escape");
  await run("sensor menu", () => p.click("#conn-chip"));
  await p.close();
}
console.log(`${total - bad}/${total} OK`);
await b.close(); srv.close();
