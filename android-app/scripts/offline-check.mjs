// The app in an emulator (or a phone with a debug build), without internet: does the body
// tracking load from the phone and find a person? Used by .github/workflows/android-offline.yml.
//   node scripts/offline-check.mjs <app-debug.apk> <picture with a person>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [apk, picture] = process.argv.slice(2);
const www = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../www");
const APP = "io.github.hyeon8402.aipt";
const PORT = 9333;
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 1 << 26 }).trim();
const sh = (cmd) => adb("shell", cmd);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = [];
const check = (name, pass, info = "") => (ok.push(Boolean(pass)), console.log(`${pass ? "OK" : "XX"} ${name}${info !== "" ? ` · ${info}` : ""}`));

async function net(on) {
  sh(`cmd connectivity airplane-mode ${on ? "disable" : "enable"}`);
  sh(`svc wifi ${on ? "enable" : "disable"}`);
  sh(`svc data ${on ? "enable" : "disable"}`);
  for (let i = 0; i < 30; i++) {
    let up = true;
    try { sh("ping -c 1 -W 2 8.8.8.8"); } catch (_e) { up = false; }
    if (up === on) return;
    await wait(2000);
  }
  if (on) console.log("(ping does not answer; going on)");
}

/** Start the app fresh; returns run(js): the value of an async expression in its screen. */
async function open() {
  sh(`am force-stop ${APP}`);
  sh(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await wait(1000);
    try {
      adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${sh(`pidof ${APP}`)}`);
      page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === "page" && x.url.startsWith("https://localhost"));
    } catch (_e) { /* not up yet */ }
  }
  if (!page) throw new Error("the app's screen did not open");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  await wait(3000);
  return async (js) => {
    const id = ++n;
    const answer = new Promise((r) => waiting.set(id, r));
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: `(async () => { ${js} })()`, awaitPromise: true, returnByValue: true } }));
    const m = await Promise.race([answer, wait(300000).then(() => ({ error: { message: "no answer in 5 min" } }))]);
    if (m.error || m.result.exceptionDetails) throw new Error(m.error?.message || m.result.exceptionDetails.exception?.description || "error in the page");
    return m.result.result.value;
  };
}

const IMAGE = `data:image/jpeg;base64,${fs.readFileSync(picture).toString("base64")}`;
const LOOK = `
  const img = new Image(); img.src = ${JSON.stringify(IMAGE)}; await img.decode();
  const c = document.createElement("canvas"); c.width = c.videoWidth = img.width; c.height = c.videoHeight = img.height;
  c.getContext("2d").drawImage(img, 0, 0);
  const look = (d) => { let r; for (let i = 0; i < 5; i++) r = d.detect(c, performance.now()) ?? r; return { model: d.modelName, from: d.model, on: d.delegate, seen: r ? r.filter((p) => p[2] > 0.5).length : 0, points: r?.length ?? 0, world: r?.[0].length === 6 }; };
  const { PoseDetector } = await import("/js/pose.js");`;
const fine = (r, name) => r.model === name && r.from.includes("_capacitor_file_") && r.points === 33 && r.seen > 15 && r.world;

adb("install", "-r", apk);
await net(false);
let run = await open();
process.on("exit", (code) => code && console.log(adb("logcat", "-d", "-t", "400").split("\n").filter((l) => /Capacitor|chromium|AndroidRuntime|lowmemory|ANR/.test(l)).slice(-60).join("\n")));
check("인터넷이 꺼져 있음", await run(`return fetch("https://storage.googleapis.com/", { mode: "no-cors", cache: "no-store" }).then(() => false, () => true)`));
// each step by itself, to see where it stops when it does
const step = async (name, js, ms = 90000) => {
  const t = Date.now();
  const v = await Promise.race([run(js), wait(ms).then(() => "NO ANSWER")]).catch((e) => `ERROR ${e.message}`);
  console.log(`-- ${name}: ${JSON.stringify(v)} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  return v;
};
await step("webview", "return navigator.userAgent");
await step("copy out of the APK", `globalThis.R = await Capacitor.Plugins.PoseFiles.prepare(); return R;`);
await step("read them", `const o = {}; for (const f of ["vision_bundle.mjs", "vision_wasm_internal.js", "vision_wasm_internal.wasm", "pose_landmarker_full.task"]) { const x = await fetch(Capacitor.convertFileSrc(R.dir) + "/" + f); o[f] = [x.status, x.headers.get("content-type"), (await x.arrayBuffer()).byteLength]; } return o;`);
await step("library", `globalThis.L = await import(Capacitor.convertFileSrc(R.dir) + "/vision_bundle.mjs"); return Object.keys(L).length;`);
await step("fileset", `globalThis.F = await L.FilesetResolver.forVisionTasks(Capacitor.convertFileSrc(R.dir)); return F;`);
const made = (d) => step(`model on the ${d}`, `globalThis.M = await L.PoseLandmarker.createFromOptions(F, { baseOptions: { modelAssetPath: Capacitor.convertFileSrc(R.dir) + "/pose_landmarker_full.task", delegate: "${d}" }, runningMode: "VIDEO", numPoses: 1 }); return true;`, 120000);
const looked = (d) => step(`a picture on the ${d}`, `const img = new Image(); img.src = ${JSON.stringify(IMAGE)}; await img.decode(); const t = performance.now(); const r = M.detectForVideo(img, t); return [img.width, img.height, r.landmarks[0]?.length ?? 0, Math.round(performance.now() - t) + " ms"];`, 120000);
if ((await made("CPU")) === true) await looked("CPU");
if ((await made("GPU")) === true) await looked("GPU");
let r = await run(`${LOOK} return look(await PoseDetector.create("full"));`);
check("비행기 모드, 첫 실행: Full이 폰 안에서 열리고 사람을 찾음", fine(r, "full"), JSON.stringify(r));
r = await run(`${LOOK} const d = await PoseDetector.create("full"); const failed = await d.useModel("heavy").then(() => false, () => true); return { failed, ...look(d) };`);
check("비행기 모드, Heavy를 아직 안 받음: Full로 계속", r.failed && fine(r, "full"), JSON.stringify(r));
r = await run(`${LOOK} return look(await PoseDetector.create("heavy"));`);
check("비행기 모드, Heavy로 시작해도 Full로 열림", fine(r, "full"), JSON.stringify(r));

await net(true);
run = await open();
r = await run(`${LOOK} const seen = []; const d = await PoseDetector.create("heavy", (x) => seen.push(x)); return { steps: seen.length, last: seen.at(-1), ...look(d) };`);
check("인터넷이 되면 Heavy를 받아 폰에 보관", fine(r, "heavy") && r.steps > 5 && r.last <= 1, JSON.stringify(r));

await net(false);
run = await open();
r = await run(`${LOOK} const seen = []; const d = await PoseDetector.create("heavy", (x) => seen.push(x)); return { steps: seen.length, ...look(d) };`);
check("다시 비행기 모드: Heavy도 폰에서 열림", fine(r, "heavy") && r.steps === 0, JSON.stringify(r));

// the newer screens downloaded by the app are served from another folder than the APK's
execFileSync("tar", ["cf", "/tmp/www.tar", "-C", www, "."]);
adb("push", "/tmp/www.tar", "/data/local/tmp/www.tar");
sh("chmod 644 /data/local/tmp/www.tar");
sh(`run-as ${APP} sh -c 'mkdir -p files/web/test && tar xf /data/local/tmp/www.tar -C files/web/test'`);
await run(`setTimeout(() => Capacitor.Plugins.WebView.setServerBasePath({ path: "/data/data/${APP}/files/web/test" }).then(() => Capacitor.Plugins.WebView.persistServerBasePath()), 200); return 1;`);
await wait(6000);
run = await open();
r = await run(`const { path } = await Capacitor.Plugins.WebView.getServerBasePath(); ${LOOK} return { path, ...look(await PoseDetector.create("full")) };`);
check("화면을 업데이트한 뒤에도 (다른 폴더) 비행기 모드에서 열림", r.path.includes("web/test") && fine(r, "full"), JSON.stringify(r));

console.log(sh(`run-as ${APP} sh -c 'ls -lR files/pose'`));
console.log(ok.every(Boolean) ? "모두 통과" : "실패 있음");
process.exit(ok.every(Boolean) ? 0 : 1);
