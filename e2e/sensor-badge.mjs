// 홈 센서 배지: 다른 블루투스 기기(시계)만 연결돼 있을 때 "연결됨"이 뜨면 안 됨
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = "/home/claude/ai-pose-trainer/web";
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); const f = path.join(root, u.replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } const ext = path.extname(f); r.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" }[ext] || "application/octet-stream" }); r.end(d); }); }).listen(8795);
const b = await chromium.launch();
for (const [label, connected] of [["시계만 연결", [{ id: "WATCH", name: "Galaxy Watch7 (ABCD)" }]], ["센서 연결", [{ id: "AA:BB", name: "AI PT IMU" }]], ["아무것도 없음", []]]) {
  const c = await b.newContext({ viewport: { width: 412, height: 915 } });
  await c.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
  await c.addInitScript((connected) => {
    localStorage.setItem("ai-pose-trainer.sensorDevice", JSON.stringify({ id: "AA:BB", name: "AI PT IMU" }));
    localStorage.setItem("ai-pose-trainer.appWelcome", "1");
    const dev = (d) => ({ ...d, gatt: { getPrimaryService: async () => { throw new Error("no"); } } });
    Object.defineProperty(navigator, "bluetooth", { value: { native: true, connectedIds: async () => connected.map((d) => d.id), getDevices: async () => [...connected, { id: "AA:BB", name: "AI PT IMU" }].map(dev) }, configurable: true });
  }, connected);
  const p = await c.newPage(); await p.goto("http://localhost:8795/index.html"); await p.waitForTimeout(1200);
  console.log(label, "→", (await p.locator("#sensor-badge").innerText()).replace(/\s+/g, " "));
  await c.close();
}
await b.close(); srv.close();
