// The end of a rest: in the app Android rings it (a pretend RestAlarm plugin here), in Chrome and
// in older apps the page's own sound does. The real alarm: android-app/scripts/alarm-check.mjs.
//   SHOTS=folder node e2e/rest-alarm.mjs
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const root = new URL("../web", import.meta.url).pathname;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const srv = http.createServer((q, r) => { const f = decodeURIComponent(q.url.split("?")[0]); fs.readFile(path.join(root, f), (e, d) => (r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }), r.end(d))); }).listen(8788);
const b = await chromium.launch();
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "OK" : "XX"} ${name} ${ok ? "" : JSON.stringify(extra)}`); };
const now = Date.now();
const seed = (settings) => ({
  customExercises: [], folders: [], routines: [], body: [], days: {}, settings: { restSeconds: 90, ...settings },
  workouts: [{ id: "w1", start: now - 6e5, end: null, title: "가슴", rating: null, note: "", exercises: [{ exId: "bench", sets: [{ kg: 60, reps: 8, done: false }, { kg: 60, reps: 8, done: false }] }, { exId: "squat", sets: [{ kg: 100, reps: 5, done: false }] }] }],
});

/** kind: "new" (has the alarm), "old" (an app without it), "refused" (Android says no), "chrome" */
async function open(kind, settings = {}, volume = 0.5) {
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "ko-KR" });
  await c.route(/^https:/, (r) => r.abort());
  await c.addInitScript(([d, kind, volume]) => {
    if (!localStorage.getItem("workout-log-v1")) localStorage.setItem("workout-log-v1", JSON.stringify(d));
    localStorage.setItem("ai-pose-trainer.appWelcome", "1");
    if (!localStorage.getItem("ai-pose-trainer.focus")) localStorage.setItem("ai-pose-trainer.focus", JSON.stringify({ id: "w1", i: 0 }));
    window.calls = [];
    window.plays = 0;
    window.tones = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.plays++; return play.call(this); };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (t) { window.tones++; return start.call(this, t); };
    if (kind === "chrome") return;
    const say = (name, answer) => async (o) => { window.calls.push([name, o]); if (kind === "refused" && name === "schedule") throw new Error("NOT_ALLOWED"); return answer; };
    const any = new Proxy({}, { get: (_, k) => (k === "then" ? undefined : async () => ({})) });
    const Plugins = { App: any, Haptics: { vibrate: say("buzz") }, WebView: any };
    if (kind !== "old") Plugins.RestAlarm = { schedule: say("schedule", { exact: true, notify: true, volume }), cancel: say("cancel"), test: say("test", { volume }), requestPermissions: say("ask", {}) };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "android", convertFileSrc: (x) => x, Plugins };
  }, [seed(settings), kind, volume]);
  const p = await c.newPage();
  p.on("pageerror", (e) => (bad++, console.log("XX 오류", kind, e.message)));
  p.setDefaultTimeout(5000);
  await p.goto("http://localhost:8788/index.html");
  await p.waitForSelector("#dock");
  const calls = async (name) => (await p.evaluate(() => window.calls)).filter((x) => !name || x[0] === name).map((x) => (name ? x[1] : x[0]));
  const last = async () => (await calls()).filter((x) => x === "schedule" || x === "cancel").at(-1);
  const heard = () => p.evaluate(() => ({ plays: window.plays, tones: window.tones }));
  const finishRest = () => p.evaluate(async () => { (await import("/js/log/core.js")).state.rest.end = Date.now() - 50; await new Promise((r) => setTimeout(r, 500)); });
  return { p, c, calls, last, heard, finishRest };
}

let t = await open("new");
await t.p.click(".dock-go");
await t.p.waitForTimeout(300);
let s = (await t.calls("schedule")).at(-1);
check("세트 완료 → 안드로이드에 알람을 맡김", s && s.inMs > 88000 && s.inMs <= 90000 && s.level === 1 && s.vibrate === true, s);
check("알림 글: 다음 할 세트", s.title === "휴식 끝" && /^다음: .*벤치프레스.*2세트.*60kg × 8$/.test(s.text), s);
check("알림 허락은 첫 휴식에 한 번 물어봄", (await t.calls("ask")).length === 1);
check("조용한 소리 파일은 안 틂 (듣던 음악이 안 멈춤)", (await t.heard()).plays === 0);
const before = s.inMs;
await t.p.click('#rest-bar [data-rest="10"], #rest-bar [data-rest="15"], #rest-bar [data-rest="30"]');
await t.p.waitForTimeout(200);
s = (await t.calls("schedule")).at(-1);
check("＋를 누르면 알람도 늦춰짐", s.inMs > before + 5000 && (await t.last()) === "schedule", s);
await t.p.goto("http://localhost:8788/index.html");
await t.p.waitForSelector("#dock");
await t.p.waitForTimeout(300);
s = (await t.calls("schedule")).at(-1);
check("다른 화면에 다녀와도 남은 시간으로 이어짐, 다시 안 물어봄", s && s.inMs > before && (await t.calls("ask")).length === 0, s);
await t.finishRest();
check("앱 화면이 켜져 있어도 두 번 울리지 않음", (await t.heard()).tones === 0 && (await t.calls("buzz")).length === 0, await t.heard());
check("끝난 뒤 울리는 알람을 끊지 않음", (await t.last()) === "schedule");
await t.p.click('#rest-bar [data-rest="skip"]');
await t.p.waitForTimeout(150);
check("건너뛰기 → 알람 취소", (await t.last()) === "cancel");

// settings
await t.p.evaluate(async () => (await import("/js/log/settings.js")).openSettings("rest"));
await t.p.waitForTimeout(400);
const page = await t.p.innerText("#sheet-body");
check("설정: 앱에서는 알람 음량 안내, 옛 안내 없음", /알람 음량/.test(page) && !/미디어 볼륨|조용한 소리/.test(page) && !(await t.p.locator("#set-bg-alarm").count()), page);
check("설정: 진동만 고르기", (await t.p.locator("#set-alarm option").allInnerTexts()).join() === "끔,진동만,작게,보통,크게");
if (process.env.SHOTS) await t.p.screenshot({ path: `${process.env.SHOTS}/alarm-settings.png` });
await t.p.selectOption("#set-alarm", "vibrate");
await t.p.waitForTimeout(150);
s = (await t.calls("test")).at(-1);
check("진동만: 소리 없이 진동으로 들려줌", s?.level === 0 && s.vibrate === true, s);
await t.p.evaluate(async () => (await import("/js/log/rest.js")).startRest(60));
await t.p.waitForTimeout(150);
s = (await t.calls("schedule")).at(-1);
check("진동만: 알람도 소리 0", s.level === 0 && s.vibrate === true, s);
await t.p.selectOption("#set-alarm", "low");
await t.p.waitForTimeout(150);
s = (await t.calls("schedule")).at(-1);
check("휴식 중에 크기를 바꾸면 이번 알람부터", s.level === 0.35 && s.inMs < 60000 && s.inMs > 50000, s);
await t.p.selectOption("#set-alarm", "off");
await t.p.waitForTimeout(150);
check("끔: 알람을 맡기지 않음", (await t.last()) === "cancel");
await t.finishRest();
check("끔: 소리도 진동도 없음", (await t.heard()).tones === 0 && !(await t.calls("buzz")).length);
await t.c.close();

t = await open("new", {}, 0);
await t.p.click(".dock-go");
await t.p.waitForTimeout(400);
check("폰 알람 음량이 0이면 알려 줌", /알람 음량이 0/.test(await t.p.evaluate(() => document.body.innerText)));
await t.c.close();

t = await open("refused");
await t.p.click(".dock-go");
await t.p.waitForTimeout(300);
await t.finishRest();
check("안드로이드가 거절하면 화면이 직접 울림", (await t.heard()).tones >= 9, await t.heard());
await t.c.close();

for (const kind of ["old", "chrome"]) {
  t = await open(kind, { sound: false });
  await t.p.evaluate(async () => (await import("/js/log/settings.js")).openSettings("rest"));
  check(`${kind}: 전에 "끔"이던 사람은 "진동만" (하던 그대로)`, (await t.p.inputValue("#set-alarm")) === "vibrate");
  check(`${kind}: 설정 글은 전과 같음`, /미디어 볼륨/.test(await t.p.innerText("#sheet-body")) && (await t.p.locator("#set-bg-alarm").count()) === 1);
  await t.p.selectOption("#set-alarm", "high");
  await t.p.evaluate(async () => (await import("/js/log/rest.js")).startRest(60));
  await t.p.waitForTimeout(300);
  check(`${kind}: 소리 파일 방식 그대로`, (await t.heard()).plays === 1, await t.heard());
  await t.c.close();
}
console.log(bad ? `문제 ${bad}` : "모두 통과");
await b.close();
srv.close();
process.exit(bad ? 1 : 0);
