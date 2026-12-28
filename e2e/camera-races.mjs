// Camera page when things overlap: a stop, a page change or another button while the AI model is
// still loading; a video that can't be opened; saving twice. Fake camera, recorded landmarks, slow
// fake model.   node e2e/camera-races.mjs [web source folder, not a built copy]     (Playwright from /opt/npm-tools, ffmpeg)
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
const root = process.argv[2] ?? new URL("../web", import.meta.url).pathname;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "races-"));
const frames = zlib.gunzipSync(fs.readFileSync(new URL("./my28993_heavy_landmarks.json.gz", import.meta.url))).toString();
const clip = (name, s) => (execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=gray:s=270x480:r=30:d=${s}`, "-c:v", "libvpx", "-g", "30", "-y", `${tmp}/${name}`]), `${tmp}/${name}`);
const [set, short] = [clip("set.webm", 9), clip("short.webm", 2)];
const live = `${tmp}/live.webm`; // like a browser's own recording: no length written in it
fs.writeFileSync(live, execFileSync("ffmpeg", ["-v", "error", "-i", short, "-c", "copy", "-live", "1", "-f", "webm", "-"]));
fs.writeFileSync(`${tmp}/bad.mp4`, "not a video");
const STUB = `const F = ${frames}; const wait = () => new Promise((r) => setTimeout(r, window.slow ?? 0)); window.made = 0;
export class PoseDetector { static async create(n) { window.made++; await wait(); const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; } async useModel(n) { await wait(); this.modelName = n; }
 detect(v) { const t = v.currentTime; let j = 0; while (j + 1 < F.length && F[j + 1].t <= t) j++; const f = F[j]; return f.l ? f.l.map(([x, y, , s], k) => [x * 270, y * 480, s, ...f.w[k]]) : null; } }`;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const srv = http.createServer((q, r) => { const u = q.url.split("?")[0]; const f = path.join(root, u); r.setHeader("content-type", TYPES[path.extname(u)] || "application/octet-stream"); if (u === "/js/pose.js") return r.end(STUB); fs.readFile(f, (e, d) => { if (e) r.statusCode = 404; r.end(d); }); }).listen(8799);
const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
let bad = 0;
const run = async (name, fn) => {
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ["camera"] });
  await c.route("https://**", (r) => r.abort());
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto("http://localhost:8799/camera.html?exercise=Squat&ex=front-squat"); await p.waitForTimeout(300);
  const app = () => p.evaluate(async () => { const { app: a } = await import("/js/cam/state.js"); return { live: a.stream?.getTracks()[0].readyState ?? null, file: a.file?.name ?? null, running: a.running, reps: a.counter.count, attempts: a.counter.attempts.length, times: a.repTimes.length, model: a.detector?.modelName, made: window.made, status: document.querySelector("#status").textContent, start: document.querySelector("#btn-start").textContent, open: document.querySelector("#result").open }; });
  const hide = () => p.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  const analysed = () => p.waitForSelector("body.cam-review", { timeout: 90_000 });
  let out; try { out = await fn({ p, app, hide, analysed }); } catch (e) { out = e.message.split("\n")[0]; }
  if (errs.length) out = errs.join(" | ");
  if (out !== true) bad++;
  console.log(out === true ? "OK" : "XX", name, out === true ? "" : JSON.stringify(out)); await c.close();
};
const is = (s, want) => Object.entries(want).every(([k, v]) => s[k] === v) || s;

await run("모델 받는 중 화면을 나가면 카메라가 안 켜짐", async ({ p, app, hide }) => { await p.evaluate(() => (window.slow = 600)); await p.click("#btn-camera"); await hide(); await p.waitForTimeout(1200); return is(await app(), { live: null, status: "카메라 꺼짐" }); });
await run("카메라 켜는 중 영상을 고르면 영상만 열림, 모델은 한 번만", async ({ p, app }) => { await p.evaluate(() => (window.slow = 600)); await p.click("#btn-camera"); await p.setInputFiles("#file-input", set); await p.waitForTimeout(2000); return is(await app(), { live: null, file: "set.webm", made: 1 }); });
await run("두 번째 영상을 모델 받는 중 멈추면 앞 영상 결과가 안 나옴", async ({ p, app, analysed }) => { await p.setInputFiles("#file-input", set); await analysed(); await p.click("#close-result"); await p.evaluate(async () => { (await import("/js/cam/state.js")).app.detector.modelName = "full"; window.slow = 1500; }); await p.setInputFiles("#file-input", short); await p.waitForTimeout(500); await p.click("#btn-start"); return is(await app(), { attempts: 0, open: false, start: "다시 분석", status: "분석을 멈췄어요" }); });
await run("길이가 안 적힌 녹화 영상도 끝까지 분석", async ({ p, analysed, app }) => { await p.setInputFiles("#file-input", live); await analysed(); return is(await app(), { running: false }); });
await run("못 여는 영상 뒤에 카메라 켜기가 보임", async ({ p, analysed }) => { await p.setInputFiles("#file-input", short); await analysed(); await p.setInputFiles("#file-input", `${tmp}/bad.mp4`); await p.waitForTimeout(500); return (await p.isVisible("#btn-camera")) && (await p.locator("#splash-error").innerText()).includes("열지 못했어요"); });
await run("분석 뒤 운동을 바꾸면 다시 분석", async ({ p, analysed, app }) => { await p.setInputFiles("#file-input", set); await analysed(); await p.click("#close-result"); await p.click("#ex-row"); await p.click('[data-exercise="Hack squat"]'); return is(await app(), { attempts: 0, start: "다시 분석" }); });
await run("영상 분석 뒤 카메라는 기본 모델, 횟수 0", async ({ p, analysed, app }) => { await p.setInputFiles("#file-input", set); await analysed(); await p.click("#close-result"); await p.click("#btn-reset"); await p.click("#btn-camera"); await p.waitForSelector("body.cam-live"); await p.waitForTimeout(300); return is(await app(), { live: "live", model: "full", reps: 0 }); });
await run("한 번 저장한 결과는 다시 저장 안 됨, 고른 운동(프론트 스쿼트)으로 저장", async ({ p, analysed, app }) => { await p.setInputFiles("#file-input", set); await analysed(); const s = await app(); if (s.times !== s.attempts) return s; await p.click("#save-log"); await p.click("#close-result"); await p.click("#btn-start"); const d = await p.evaluate(() => JSON.parse(localStorage.getItem("workout-log-v1")).workouts[0].exercises.map((e) => [e.exId, e.sets.length])); return (await p.isDisabled("#save-log")) && JSON.stringify(d) === '[["front-squat",1]]' ? true : d; });
await run("모델 바꾸는 중에는 시작할 수 없음", async ({ p, app }) => { await p.click("#btn-camera"); await p.waitForSelector("body.cam-live"); await p.evaluate(() => (window.slow = 1200)); await p.click("#btn-cam-settings"); await p.click("#btn-model"); await p.click("#cam-settings-close"); const off = await p.isDisabled("#btn-start"); await p.waitForTimeout(1600); return off && !(await p.isDisabled("#btn-start")) && is(await app(), { model: "heavy" }); });
await run("카메라를 못 바꾸고 되돌리지도 못하면 처음 화면으로", async ({ p }) => { await p.click("#btn-camera"); await p.waitForSelector("body.cam-live"); await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("x", "NotReadableError"); }; }); await p.click("#btn-flip"); await p.waitForTimeout(500); return p.isVisible("#btn-camera"); });
await b.close(); srv.close(); fs.rmSync(tmp, { recursive: true }); process.exit(bad ? 1 : 0);
