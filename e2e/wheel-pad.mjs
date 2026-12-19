// Rest-time wheel: band lines up with the chosen numbers; tapping the middle number opens a number pad. node e2e/wheel-pad.mjs (Playwright)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = new URL("../web", import.meta.url).pathname;
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "text/html" }); r.end(d); }); }).listen(8770);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 385, height: 800 }, deviceScaleFactor: 2.8 });
await p.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
await p.addInitScript(() => localStorage.setItem("workout-log-v1", JSON.stringify({ workouts: [], settings: { restSeconds: 155 } })));
await p.goto("http://localhost:8770/index.html"); await p.waitForTimeout(800);
await p.click("#btn-settings"); await p.click("[data-sheet='set-rest']"); await p.waitForTimeout(600);
console.log(JSON.stringify(await p.evaluate(() => {
  const wrap = document.querySelector(".wheel-wrap"), r = wrap.getBoundingClientRect(), cs = getComputedStyle(wrap, "::before");
  const band = { top: r.top + parseFloat(cs.top) - parseFloat(cs.height) / 2, h: cs.height, w: cs.width, transform: cs.transform };
  const sels = [...document.querySelectorAll(".wheel .sel")].map((e) => { const q = e.getBoundingClientRect(); return { t: q.top, h: q.height, l: q.left, w: q.width }; });
  const units = [...document.querySelectorAll(".wheel-unit")].map((e) => { const q = e.getBoundingClientRect(); return { t: q.top, h: q.height, l: q.left }; });
  return { wrap: { top: r.top, h: r.height, l: r.left, w: r.width }, band, sels, units, scroll: [...document.querySelectorAll(".wheel")].map((w) => w.scrollTop) };
})));
await p.screenshot({ path: "/tmp/wheel_after.png", clip: { x: 0, y: 60, width: 385, height: 360 } });
await p.locator(".wheel[data-wheel=sec] .sel").click(); await p.waitForTimeout(200);
console.log("focused", await p.evaluate(() => document.activeElement?.name));
await p.screenshot({ path: "/tmp/wheel_pad.png", clip: { x: 0, y: 60, width: 385, height: 360 } });
await p.keyboard.type("33"); await p.keyboard.press("Enter"); await p.waitForTimeout(500);
console.log("after", await p.evaluate(() => [document.getElementById("rest-value").textContent, JSON.parse(localStorage.getItem("workout-log-v1")).settings.restSeconds, [...document.querySelectorAll(".wheel .sel")].map(e=>e.textContent)]));
await p.locator(".wheel[data-wheel=min] .sel").click(); await p.keyboard.type("1"); await p.keyboard.press("Enter"); await p.keyboard.type("90"); await p.keyboard.press("Enter"); await p.waitForTimeout(500);
console.log("after2", await p.evaluate(() => [document.getElementById("rest-value").textContent, [...document.querySelectorAll(".wheel .sel")].map(e=>e.textContent)]));
await p.locator(".wheel[data-wheel=min] .sel").click(); await p.keyboard.type("4"); await p.mouse.click(190, 700); await p.waitForTimeout(500);
console.log("after3 (tap outside)", await p.evaluate(() => [document.getElementById("rest-value").textContent, document.getElementById("sheet").open]));
await p.screenshot({ path: "/tmp/wheel_after2.png", clip: { x: 0, y: 60, width: 385, height: 360 } });
await b.close(); srv.close();
