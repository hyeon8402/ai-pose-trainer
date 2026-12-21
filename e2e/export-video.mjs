// 뼈대 영상 저장: analyse a gallery video (the pose model is replaced by recorded landmarks of a
// real squat video, 41946: 3 reps), then save it as an MP4 with the skeleton and the count, and
// cancel one half-way. Needs Playwright (/opt/npm-tools) and ffmpeg/ffprobe.
//   node e2e/export-video.mjs [video=/tmp/ev/test.webm] [out=/tmp/ev]
// The test video is any 540x1170 clip of about 17.7 s, e.g. made with ffmpeg (lavfi).
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";

const root = new URL("../web", import.meta.url).pathname;
const [video = "/tmp/ev/test.webm", out = "/tmp/ev"] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const frames = zlib.gunzipSync(fs.readFileSync(new URL("./41946_heavy_landmarks.json.gz", import.meta.url))).toString();
const STUB = `const F = ${frames};
export const MODELS = {};
export class PoseDetector {
  static async create(n) { const d = new PoseDetector(); d.modelName = n; d.delegate = "GPU"; return d; }
  async useModel(n) { this.modelName = n; }
  detect(video) {
    const t = video.currentTime; let j = 0;
    while (j + 1 < F.length && Math.abs(F[j + 1].t - t) <= Math.abs(F[j].t - t)) j++;
    const fr = F[j]; const W = video.videoWidth, H = video.videoHeight;
    return fr.l ? fr.l.map(([x, y, z, v], k) => [x * W, y * H, v, ...fr.w[k]]) : null;
  }
}`;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webp": "image/webp" };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split("?")[0]);
  if (u === "/js/pose.js") return r.writeHead(200, { "content-type": "text/javascript" }), r.end(STUB);
  const f = path.join(root, u.replace(/\/$/, "/index.html"));
  fs.readFile(f, (e, d) => (e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }), r.end(d))));
}).listen(8797);

const results = [];
const check = (name, ok, info = "") => (results.push(ok), console.log(`${ok ? "OK" : "XX"} ${name}${info ? ` · ${info}` : ""}`));
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, acceptDownloads: true });
await ctx.route("https://**", (rt) => rt.fulfill({ status: 404, body: "" }));
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.goto("http://localhost:8797/camera.html");
await p.waitForTimeout(800);
console.log("encoder:", await p.evaluate(async () => {
  const { pickEncoder } = await import("/js/export-video.js");
  return (await pickEncoder(540, 1170))?.config.codec ?? "none";
}));

const t0 = Date.now();
await p.setInputFiles("#file-input", video);
await p.waitForSelector("body.cam-review", { timeout: 240_000 });
check("영상 분석 끝 → 뼈대 영상 저장 버튼 보임", await p.isVisible("#btn-export"), `${((Date.now() - t0) / 1000).toFixed(1)}s`);
const info = await p.evaluate(() => [document.querySelector("#btn-start").textContent, document.querySelector("#btn-export").textContent]);
check("버튼 두 개 (결과 보기 | 뼈대 영상 저장)", info[0] === "결과 보기" && info[1] === "뼈대 영상 저장", info.join(" | "));

// the result opens by itself when the analysis ends; it has the same button
if (!(await p.evaluate(() => document.querySelector("#result").open))) await p.click("#btn-start");
await p.waitForSelector("#result-export");
check("결과 창에도 버튼", true);
await p.locator("#result-export").scrollIntoViewIfNeeded();
await p.screenshot({ path: `${out}/2_result.png` });
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/1_review.png` });

// cancel half-way
await p.click("#btn-export");
await p.waitForFunction(() => /만드는 중 [1-9]\d?%/.test(document.querySelector("#btn-export").textContent));
await p.screenshot({ path: `${out}/3_making.png` });
check("만드는 동안 영상 닫기·결과 보기 잠김", await p.evaluate(() => document.querySelector("#btn-reset").disabled && document.querySelector("#btn-start").disabled));
await p.click("#btn-export");
await p.waitForFunction(() => document.querySelector("#btn-export").textContent === "뼈대 영상 저장");
check("취소하면 원래대로", await p.evaluate(() => !document.querySelector("#btn-reset").disabled && document.querySelector("video").controls));

// make it
const t1 = Date.now();
const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 300_000 }), p.click("#btn-export")]);
const file = path.join(out, dl.suggestedFilename());
await dl.saveAs(file);
const took = (Date.now() - t1) / 1000;
const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_name,width,height,nb_read_frames,r_frame_rate:format=duration", "-of", "json", file]).toString());
const s = probe.streams[0];
const n = await p.evaluate(() => document.querySelectorAll("video").length && window.__frames);
console.log("file:", path.basename(file), (fs.statSync(file).size / 1e6).toFixed(2), "MB,", s.codec_name, `${s.width}x${s.height}`, s.nb_read_frames, "frames,", Number(probe.format.duration).toFixed(2), "s, made in", took.toFixed(1), "s");
check("MP4 이름", /^workout-squat-skeleton-\d{8}-\d{6}\.mp4$/.test(path.basename(file)), path.basename(file));
check("크기 그대로·프레임 빠짐 없음", s.width === 540 && s.height === 1170 && Math.abs(+s.nb_read_frames - 532) <= 2, `${s.nb_read_frames} frames`);
check("길이", Math.abs(+probe.format.duration - 17.7) < 0.15, probe.format.duration);
for (const t of [1, 4.5, 9, 16.5]) execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(t), "-i", file, "-frames:v", "1", `${out}/frame_${t}.png`]);
check("페이지 오류 없음", errors.length === 0, errors.join(" / "));
console.log(results.every(Boolean) ? "모두 통과" : "실패 있음");
await b.close();
srv.close();
