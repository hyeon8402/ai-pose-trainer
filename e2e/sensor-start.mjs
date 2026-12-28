// Sensor page with a fake Bluetooth sensor replaying a real recording (4× speed):
// 세트 시작 → 준비 시간 → counting → 세트 끝. node e2e/sensor-start.mjs [csv.gz] (Playwright)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const root = new URL("../web", import.meta.url).pathname;
const csvPath = process.argv[2] || new URL("../web/tests/data/sensor_bench_touchgo.csv.gz", import.meta.url).pathname;
const rows = zlib.gunzipSync(fs.readFileSync(csvPath)).toString().trim().split("\n").slice(1).map((l) => l.split(",").map(Number));
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split("?")[0])); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "text/html" }); r.end(d); }); }).listen(8775);
const b = await chromium.launch(); const p = await (await b.newContext({ acceptDownloads: true, viewport: { width: 400, height: 1100 }, deviceScaleFactor: 2 })).newPage(); const _unused = ({ viewport: { width: 400, height: 1100 }, deviceScaleFactor: 2 });
p.on("pageerror", (e) => console.log("pageerror", e.message)); p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("console", m.text()); });
await p.addInitScript(({ rows }) => {
  localStorage.setItem("ai-pose-trainer.sensorPrep", "3");
  const SPEED = 4;
  const listeners = {};
  const chr = (uuid) => ({
    uuid, addEventListener: (ev, f) => (listeners[uuid] = f), startNotifications: async () => { if (uuid.startsWith("6e5a1001")) start(); },
    readValue: async () => new DataView(new Uint8Array([88, 0, 3]).buffer), writeValue: async () => {}, writeValueWithoutResponse: async () => {},
  });
  function start() {
    let i = 0, seq = 0; const t0 = performance.now(), d0 = rows[0][0];
    const timer = setInterval(() => {
      const due = d0 + ((performance.now() - t0) / 1000) * SPEED;
      while (i < rows.length && rows[i][0] <= due) {
        const n = Math.min(6, rows.length - i), buf = new DataView(new ArrayBuffer(8 + n * 12));
        buf.setUint8(0, 1); buf.setUint8(1, n); buf.setUint16(2, seq++ & 0xffff, true); buf.setUint32(4, Math.round(rows[i][0] * 1000), true);
        for (let k = 0; k < n; k++) { const r = rows[i + k], o = 8 + k * 12; [r[1] * 1000, r[2] * 1000, r[3] * 1000, r[4] * 10, r[5] * 10, r[6] * 10].forEach((x, j) => buf.setInt16(o + j * 2, Math.round(x), true)); }
        i += n; listeners["6e5a1001-3c2b-4c7a-9f1e-a1b2c3d4e5f6"]?.({ target: { value: buf } });
      }
      window.__dataT = (rows[Math.min(i, rows.length - 1)][0] - d0);
      if (i >= rows.length) { clearInterval(timer); window.__done = true; }
    }, 20);
  }
  const device = { id: "fake", name: "AI PT Sensor", addEventListener() {}, gatt: { connected: false, async connect() { this.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async (u) => chr(u) }) }; }, disconnect() { this.connected = false; } } };
  Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => device, getDevices: async () => [] }, configurable: true });
}, { rows });
await p.goto("http://localhost:8775/sensor.html"); await p.waitForTimeout(500);
await p.click("#btn-connect");
const at = async (sec) => { while ((await p.evaluate(() => window.__dataT ?? 0)) < sec) await p.waitForTimeout(50); };
const reps = () => p.textContent("#v-reps");
await p.waitForTimeout(1500); console.log("dataT", await p.evaluate(() => window.__dataT), await p.textContent("#dev-line"), await p.textContent("#toast")); await at(5.5);
console.log("idle (before start), reps shown:", await reps(), "| button:", await p.textContent("#btn-set"));
await p.click("#btn-set"); await p.waitForTimeout(300);
console.log("prep:", await p.textContent("#btn-set"), "| countdown in the count spot:", await p.textContent("#v-reps"), await p.textContent("#v-reps-label"));
await p.screenshot({ path: "/tmp/s_prep.png" });
await at(19); console.log("counting from ~", (await p.evaluate(() => window.__dataT)).toFixed(1), "s | button:", await p.textContent("#btn-set"), "| reps:", await reps());
await at(39.8); await p.waitForTimeout(200);
console.log("near end, live reps:", await reps());
await p.screenshot({ path: "/tmp/s_count.png" });
await p.click("#btn-set"); await p.waitForTimeout(300);
console.log("after 세트 끝: reps", await reps(), "| button:", await p.textContent("#btn-set"), "| result shown:", await p.isVisible("#result"));
await p.waitForFunction(() => window.__done); await p.waitForTimeout(300);
console.log("frozen after more data:", await reps());
await p.click("#btn-drop"); await p.waitForTimeout(100); console.log("마지막 반복 빼기:", await reps(), "| rows:", await p.locator("#rep-rows tr").count());
await p.click("#btn-undrop"); await p.waitForTimeout(100); console.log("되돌리기:", await reps());
const dl = p.waitForEvent("download"); await p.click("#btn-csv"); const d = await dl; const txt = fs.readFileSync(await d.path(), "utf8");
console.log("CSV head:\n" + txt.split("\n").filter((l) => l.startsWith("#")).join("\n"), "\nrows:", txt.split("\n").filter((l) => /^[0-9]/.test(l)).length);
await p.screenshot({ path: "/tmp/s_done.png", fullPage: true });
await p.click('a[href="index.html"]'); console.log(`${(await p.innerText(".confirm-dialog h2")).includes("그냥 나갈까요") ? "OK" : "XX"} 저장 안 한 세트: 나갈 때 물어봄`);
await p.click(".confirm-dialog .ask-cancel"); console.log(`${p.url().includes("sensor.html") && (await reps()) !== "0" ? "OK" : "XX"} 안 나가면 센 횟수가 그대로`);
await b.close(); srv.close();
