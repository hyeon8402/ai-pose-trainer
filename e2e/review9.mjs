// GPT review 9 (camera controls): layout states × sizes × font scale. The pose model is stubbed
// (no network) and the camera is Chromium's fake one; the counting code itself is untouched.
// node e2e/review9.mjs [outdir]   (Playwright from /opt/npm-tools)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = new URL("../web", import.meta.url).pathname;
const out = process.argv[2] || "/tmp/r9"; fs.mkdirSync(out, { recursive: true });
const STUB = `export const MODELS = {}; export class PoseDetector { static async create(n) { const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; } async useModel(n) { this.modelName = n; } detect() { return null; } }`;
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split("?")[0]);
  if (u === "/js/pose.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(STUB); }
  const f = path.join(root, u.replace(/\/$/, "/index.html"));
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "text/html" }); r.end(d); });
}).listen(8772);
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const results = [];
async function check(p, label) {
  const r = await p.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const vis = (e) => { const s = getComputedStyle(e); const q = e.getBoundingClientRect(); return s.display !== "none" && s.visibility !== "hidden" && q.width > 0 && q.height > 0 && !e.closest("[hidden]") && !e.closest("dialog:not([open])"); };
    const modal = document.querySelector("dialog[open]"); // a modal covers the page: check only what is in it
    const btns = [...(modal || document).querySelectorAll("button, .ex-row, select, input[type=checkbox]")].filter(vis);
    const small = btns.filter((e) => { const q = e.getBoundingClientRect(); return (q.height < 44 || q.width < 44) && e.type !== "checkbox"; }).map((e) => `${e.id || e.className || e.textContent.trim().slice(0, 12)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
    const clipped = btns.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2).map((e) => e.id || e.textContent.trim().slice(0, 14));
    // the part actually on screen: cut by any scrolling/clipping ancestor
    const shown = (e) => {
      let q = e.getBoundingClientRect(), r = { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
      for (let a = e.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a).overflowY;
        if (o === "auto" || o === "scroll" || o === "hidden") {
          const c = a.getBoundingClientRect();
          r = { left: Math.max(r.left, c.left), top: Math.max(r.top, c.top), right: Math.min(r.right, c.right), bottom: Math.min(r.bottom, c.bottom) };
        }
      }
      return r;
    };
    const boxes = btns.map((e) => [e, shown(e)]).filter(([, r]) => r.right > r.left && r.bottom > r.top);
    const overlap = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, A] = boxes[i], [c, C] = boxes[j];
      if (a.contains(c) || c.contains(a)) continue;
      const ix = Math.min(A.right, C.right) - Math.max(A.left, C.left), iy = Math.min(A.bottom, C.bottom) - Math.max(A.top, C.top);
      if (ix > 2 && iy > 2) overlap.push(`${a.id || a.textContent.trim().slice(0, 8)}×${c.id || c.textContent.trim().slice(0, 8)}`);
    }
    return { scrollW: document.documentElement.scrollWidth, vw, small, clipped, overlap };
  });
  const ok = r.scrollW <= r.vw && !r.clipped.length && !r.overlap.length;
  results.push({ label, ok, ...r });
}
const sizes = (process.env.ONE ? [["360x800", 360, 800]] : [["360x800", 360, 800], ["412x900", 412, 900], ["736x350가로", 736, 350]]);
for (const [name, w, h] of sizes) for (const fz of [100, 125, 130]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await p.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await p.addInitScript((fz) => { localStorage.setItem("rec-on-start", "on"); localStorage.setItem("prep-seconds", "5"); document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = `html{font-size:${fz}%}`; document.head.append(s); }); }, fz);
  await p.goto("http://localhost:8772/camera.html"); await p.waitForTimeout(600);
  const tag = `${name}_${fz}`;
  await check(p, `${tag} 켜기 전`); if (fz !== 125) await p.screenshot({ path: `${out}/${tag}_0_켜기전.png` });
  await p.click("#btn-camera"); await p.waitForSelector("body.cam-live", { timeout: 15000 }); await p.waitForTimeout(500);
  await check(p, `${tag} 준비`); if (fz !== 125) await p.screenshot({ path: `${out}/${tag}_1_준비.png` });
  await p.click("#ex-row"); await p.waitForTimeout(150); await check(p, `${tag} 운동목록`); await p.click("#ex-row");
  await p.click("#btn-start"); await p.waitForTimeout(400);
  const cd = await p.textContent("#btn-start");
  await check(p, `${tag} 준비시간(${cd})`);
  await p.waitForTimeout(5200);
  const st = await p.evaluate(() => [document.getElementById("btn-start").textContent, document.body.classList.contains("cam-rec"), document.getElementById("btn-rec").textContent]);
  await check(p, `${tag} 세트중 ${st.join("/")}`); if (fz !== 125) await p.screenshot({ path: `${out}/${tag}_2_세트중.png` });
  await p.click("#btn-start"); await p.waitForTimeout(600);
  const after = await p.evaluate(() => [document.getElementById("btn-start").textContent, document.body.classList.contains("cam-rec")]);
  results.push({ label: `${tag} 세트 종료 → 자동녹화 저장됨`, ok: after[0].startsWith("시작") && !after[1], after });
  await p.click("#btn-cam-settings"); await p.waitForTimeout(200); await check(p, `${tag} 설정`); if (fz !== 125) await p.screenshot({ path: `${out}/${tag}_3_설정.png` });
  await p.click("#cam-settings-close");
  await p.close();
}
// manual recording then start: the manual one keeps going after the set ends; flip hidden while recording
{
  const p = await b.newPage({ viewport: { width: 360, height: 800 } });
  await p.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await p.addInitScript(() => { localStorage.setItem("rec-on-start", "on"); localStorage.setItem("prep-seconds", "0"); });
  await p.goto("http://localhost:8772/camera.html"); await p.click("#btn-camera"); await p.waitForSelector("body.cam-live");
  await p.waitForTimeout(500);
  await p.click("#btn-rec"); await p.waitForTimeout(300);
  const flipHidden = await p.evaluate(() => getComputedStyle(document.getElementById("btn-flip")).display === "none");
  const label = await p.textContent("#btn-start");
  await p.click("#btn-start"); await p.waitForTimeout(600); await p.click("#btn-start"); await p.waitForTimeout(400);
  const still = await p.evaluate(() => document.body.classList.contains("cam-rec"));
  results.push({ label: "수동 녹화 후 시작: 전환 숨김·'시작'(중복 녹화 안 함)·세트 끝나도 녹화 계속", ok: flipHidden && label === "시작" && still, flipHidden, label, still });
  await p.close();
}
console.log(results.map((r) => `${r.ok ? "OK " : "XX "} ${r.label}${r.ok ? "" : " " + JSON.stringify({ sw: r.scrollW, vw: r.vw, clipped: r.clipped, overlap: r.overlap, after: r.after })}${r.small?.length ? "  (44px 미만: " + r.small.join(", ") + ")" : ""}`).join("\n"));
await b.close(); srv.close();
