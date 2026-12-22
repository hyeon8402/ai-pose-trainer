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
    const m = await Promise.race([answer, wait(150000).then(() => ({ error: { message: "no answer in 150 s" } }))]);
    if (m.error || m.result.exceptionDetails) throw new Error(m.error?.message || m.result.exceptionDetails.exception?.description || "error in the page");
    return m.result.result.value;
  };
}

const IMAGE = `data:image/jpeg;base64,${fs.readFileSync(picture).toString("base64")}`;
const LOOK = `
  const img = new Image(); img.src = ${JSON.stringify(IMAGE)}; await img.decode();
  const c = document.createElement("canvas"); c.width = c.videoWidth = img.width; c.height = c.videoHeight = img.height;
  c.getContext("2d").drawImage(img, 0, 0);
  const look = (d) => { let r; for (let i = 0; i < 2; i++) r = d.detect(c, performance.now()) ?? r; return { model: d.modelName, from: d.model, on: d.delegate, seen: r ? r.filter((p) => p[2] > 0.5).length : 0, points: r?.length ?? 0, world: r?.[0].length === 6 }; };
  const { PoseDetector } = await import("/js/pose.js");
  // the emulator's pretend GPU loads the model but never answers: refuse it, as some phones do
  const make = PoseDetector.prototype._make;
  if (!make.cpu) (PoseDetector.prototype._make = function (on, m) { if (on === "GPU") throw new Error("no GPU"); return make.call(this, on, m); }).cpu = true;`;
const fine = (r, name) => r.model === name && r.from.includes("_capacitor_file_") && r.points === 33 && r.seen > 15 && r.world;

adb("install", "-r", apk);
await net(false);
let run = await open();
process.on("exit", (code) => code && console.log(adb("logcat", "-d", "-t", "400").split("\n").filter((l) => /Capacitor|chromium|AndroidRuntime|lowmemory|ANR/.test(l)).slice(-60).join("\n")));
check("인터넷이 꺼져 있음", await run(`return fetch("https://storage.googleapis.com/", { mode: "no-cors", cache: "no-store" }).then(() => false, () => true)`));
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
const unpack = () => sh(`run-as ${APP} sh -c 'mkdir -p files/web/test && tar xf /data/local/tmp/www.tar -C files/web/test'`);
// how often is the new folder still there after the app was closed? (one after the other / both at once)
const DIR = `/data/user/0/${APP}/files/web/test`;
const kept = async (js) => {
  let n = 0;
  for (let i = 0; i < 4; i++) {
    sh(`am force-stop ${APP}`);
    sh(`run-as ${APP} sh -c 'rm -f shared_prefs/CapWebViewSettings.xml'`);
    run = await open(); // a "new" app: back to the files in the APK
    await wait(4000); // it clears away screens it does not use: put ours there after that
    unpack();
    await run(`const W = Capacitor.Plugins.WebView, path = "${DIR}"; setTimeout(async () => { ${js} }, 200); return 1;`);
    await wait(5000);
    run = await open();
    const now = await run(`return (await Capacitor.Plugins.WebView.getServerBasePath()).path`);
    console.log("   ", now, sh(`run-as ${APP} sh -c 'cat shared_prefs/CapWebViewSettings.xml'`).replace(/\s+/g, " ").slice(-220));
    if (now === DIR) n += 1;
  }
  return n;
};
console.log(`-- one after the other: ${await kept("await W.setServerBasePath({ path }); await W.persistServerBasePath();")} of 4`);
const both = await kept("W.setServerBasePath({ path }); W.persistServerBasePath();");
check("화면 업데이트가 앱을 껐다 켜도 남음", both === 4, `${both} / 4`);
r = await run(`const { path } = await Capacitor.Plugins.WebView.getServerBasePath(); ${LOOK} return { path, ...look(await PoseDetector.create("full")) };`);
check("화면을 업데이트한 뒤에도 (다른 폴더) 비행기 모드에서 열림", r.path.includes("web/test") && fine(r, "full"), JSON.stringify(r));

console.log(sh(`run-as ${APP} sh -c 'ls -lR files/pose'`));
console.log(ok.every(Boolean) ? "모두 통과" : "실패 있음");
process.exit(ok.every(Boolean) ? 0 : 1);
