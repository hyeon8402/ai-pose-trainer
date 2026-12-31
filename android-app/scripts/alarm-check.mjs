// The rest alarm in an emulator (or a phone with a debug build): does Android ring it on time with
// the app in the background, the screen off, the app put to sleep? Used by android-alarm.yml.
//   node scripts/alarm-check.mjs <app-debug.apk> [folder for pictures]
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const [apk, shots] = process.argv.slice(2);
const APP = "io.github.hyeon8402.aipt";
const PORT = 9334;
const raw = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 27 });
const adb = (...a) => raw(...a).toString("utf8").trim();
const sh = (cmd) => adb("shell", cmd);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = [];
const check = (name, pass, info = "") => (ok.push(Boolean(pass)), console.log(`${pass ? "OK" : "XX"} ${name}${info !== "" ? ` · ${info}` : ""}`));
const shot = (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(`${shots}/${name}.png`, raw("exec-out", "screencap", "-p")); } };

/** run(js): the value of an async expression in the app's screen. */
async function attach() {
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
  return async (js) => {
    const id = ++n;
    const answer = new Promise((r) => waiting.set(id, r));
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: `(async () => { ${js} })()`, awaitPromise: true, returnByValue: true } }));
    const m = await Promise.race([answer, wait(30000).then(() => ({ error: { message: "no answer in 30 s" } }))]);
    if (m.error || m.result.exceptionDetails) throw new Error(m.error?.message || m.result.exceptionDetails.exception?.description || "error in the page");
    return m.result.result.value;
  };
}
const launch = () => sh(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
const front = () => /mResumedActivity|topResumedActivity/.test(sh("dumpsys activity activities")) && sh("dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | head -1");
/** Tap the button with this text or id on the phone's own screens. */
async function tap(re) {
  let seen = "";
  for (let i = 0; i < 25; i++) {
    try {
      sh("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml");
      seen = sh("cat /sdcard/ui.xml");
    } catch (_e) { /* something on the screen keeps moving: once more */ }
    const m = seen.split("<node ").find((x) => re.test(x))?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (m) return sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`), true;
    await wait(1000);
  }
  console.log("    on the screen:", [...seen.matchAll(/text="([^"]+)"/g)].map((x) => x[1]).join(" / ").slice(0, 400));
  return false;
}
const log = () => adb("logcat", "-d", "-v", "epoch", "-s", "RestAlarm:*").split("\n").filter((l) => /RestAlarm/.test(l));
const phoneTime = () => Number(sh("date +%s.%N"));
const shown = () => sh("dumpsys notification --noredact").split("NotificationRecord(").slice(1).find((x) => x.includes(`pkg=${APP}`) && x.includes("rest-end")) ?? "";
const START = (s) => `const u = performance.getEntriesByType("resource").map((e) => e.name).find((x) => /log\\/rest\\.js/.test(x)); (await import(u)).startRest(${s}); return 1;`;

/** After the alarm: when it rang (seconds late) and how much of the sound was played. */
async function rang(started, seconds) {
  await wait(Math.max(0, (started + seconds - phoneTime()) * 1000) + 6000);
  const lines = log();
  const at = lines.find((l) => /rang/.test(l));
  const played = lines.find((l) => /played/.test(l))?.match(/played (-?\d+) of (\d+)/);
  return { late: at ? Number(at.trim().split(/\s+/)[0]) - started - seconds : null, inFront: /front: true/.test(at ?? ""), played: played ? played[1] / played[2] : 0, text: lines.map((l) => l.replace(/^.*RestAlarm\s*: /, "")).join(" | ") };
}
/** `rings`: at most two seconds late, and the sound was really going. */
const rings = (r) => r.late !== null && r.late > -0.5 && r.late < 2 && r.played > 0.3;

process.on("exit", (code) => code && console.log(adb("logcat", "-d", "-t", "600").split("\n").filter((l) => /RestAlarm|Capacitor|AndroidRuntime|AudioHardening|hardening|AS\.|ANR/i.test(l)).slice(-60).join("\n")));
console.log(`Android ${sh("getprop ro.build.version.release")} (API ${sh("getprop ro.build.version.sdk")})`);
adb("install", "-r", apk);
// no internet: with it the app would fetch the published screens and test those
sh("cmd connectivity airplane-mode enable");
sh("svc wifi disable");
sh("svc data disable");
sh("settings put global hide_error_dialogs 1"); // a slow emulator: "System UI isn't responding"
await wait(20000);
sh("cmd media_session volume --stream 4 --set 6 || true");
launch();
let run = await attach();
await wait(3000);
// opened again with a workout (the page may not write its own data over it on the way out)
let ready = false;
for (let n = 0; n < 4 && !ready; n++) {
  await run(`const now = Date.now(); localStorage.setItem("ai-pose-trainer.appWelcome", "1");
    localStorage.setItem("workout-log-v1", JSON.stringify({ customExercises: [], folders: [], routines: [], body: [], days: {}, settings: { restSeconds: 20 },
      workouts: [{ id: "w1", start: now - 6e5, end: null, title: "가슴", rating: null, note: "", exercises: [{ exId: "bench", sets: [1, 2, 3, 4].map(() => ({ kg: 60, reps: 8, done: false })) }] }] }));
    localStorage.setItem("ai-pose-trainer.focus", JSON.stringify({ id: "w1", i: 0 }));
    Storage.prototype.setItem = () => {}; setTimeout(() => location.reload(), 50); return 1;`);
  for (let i = 0; i < 20 && !ready; i++) {
    await wait(1000);
    ready = await run(`return document.readyState === "complete" && Boolean(document.querySelector(".dock-go"));`).catch(() => false);
  }
  if (!ready) console.log("   ", await run(`return location.href + " · " + document.body.innerText.slice(0, 300);`).catch((e) => e.message));
}
check("시험용 운동이 열림", ready);
await wait(2000);

// 1. the first rest asks for the notification
adb("logcat", "-c");
let t0 = phoneTime();
await run(`document.querySelector(".dock-go").click(); return 1;`);
await wait(2500);
shot("1-permission");
check("첫 휴식에 알림 허락을 물어봄", /permissioncontroller/.test(front()), front());
check("허락 누르기", await tap(/permission_allow_button"/));
sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`); // for the rest of the checks, if the tap missed
await wait(1000);
check("정확한 알람으로 맡겨짐", /io\.github\.hyeon8402\.aipt/.test(sh("dumpsys alarm")) && /RestAlarmReceiver/.test(sh("dumpsys alarm")));
let r = await rang(t0, 20);
check("앱 화면에서: 울리고 알림은 안 남김", rings(r) && r.inFront && !shown(), JSON.stringify(r));

// 2. another app in front
const inBackground = async (name, seconds, how) => {
  adb("logcat", "-c");
  const t = phoneTime();
  await run(START(seconds));
  await wait(700);
  const before = `${front()} · ${await run(`return JSON.stringify({ url: location.href, seen: document.visibilityState, alarm: Boolean(Capacitor.Plugins.RestAlarm), rest: localStorage.getItem("ai-pose-trainer.rest"), set: JSON.parse(localStorage.getItem("workout-log-v1"))?.settings, bar: document.querySelector("#rest-bar")?.hidden, w: JSON.parse(localStorage.getItem("workout-log-v1"))?.workouts?.length });`)}`;
  shot(`before-${seconds}-${ok.length}`);
  console.log("   ", before, "|", log().map((l) => l.replace(/^.*RestAlarm\s*: /, "")).join(" | "));
  await how();
  const x = await rang(t, seconds);
  check(name, rings(x) && !x.inFront, JSON.stringify(x));
  return x;
};
await inBackground("다른 앱을 쓰는 중에 울림", 15, async () => sh("input keyevent HOME"));
let n = shown();
check("알림: 다음 할 세트", /휴식 끝/.test(n) && /벤치프레스/.test(n) && /2세트/.test(n), n.match(/android\.text=.*/)?.[0]);
sh("cmd statusbar expand-notifications");
await wait(1500);
shot("2-notification");
check("알림을 누르면", await tap(/text="[^"]*벤치프레스[^"]*2세트/));
await wait(2500);
shot("3-back");
check("앱으로 돌아오고 알림은 사라짐", /aipt/.test(front()) && !shown(), front());
check("하던 운동이 열려 있음", await run(`return Boolean(document.querySelector("#dock")) && /벤치/.test(document.body.innerText);`));

// 3. skipping it: nothing rings
adb("logcat", "-c");
t0 = phoneTime();
await run(START(8));
await run(`document.querySelector('[data-rest="skip"]').click(); return 1;`);
sh("input keyevent HOME");
r = await rang(t0, 8);
check("건너뛴 휴식은 안 울림", r.late === null && !shown(), r.text);
launch();
await wait(2000);

// 4. the camera page (a different page of the app)
adb("logcat", "-c");
t0 = phoneTime();
await run(START(20));
await run(`setTimeout(() => (location.href = "sensor.html"), 100); return 1;`);
await wait(4000);
console.log("   ", front());
shot("4-sensor");
r = await rang(t0, 20);
check("센서 화면에 가 있어도 울림", rings(r), JSON.stringify(r));
sh(`am force-stop ${APP}`);
launch();
run = await attach();
await wait(4000);

// 5. the screen off, and the phone fast asleep
await inBackground("화면을 끄면", 20, async () => sh("input keyevent SLEEP"));
sh("input keyevent WAKEUP");
sh("wm dismiss-keyguard");
launch();
await wait(2500);
await inBackground("화면 끄고 깊은 절전(doze)", 30, async () => {
  sh("input keyevent SLEEP");
  sh("dumpsys battery unplug");
  await wait(1000);
  console.log(sh("dumpsys deviceidle force-idle"));
});
sh("dumpsys deviceidle unforce");
sh("dumpsys battery reset");
sh("input keyevent WAKEUP");
sh("wm dismiss-keyguard");
launch();
await wait(2500);

// 6. Android threw the app out of memory
await inBackground("앱이 메모리에서 내려가도 울림", 25, async () => {
  sh("input keyevent HOME");
  await wait(3000);
  sh(`am kill ${APP}`);
  await wait(1000);
  let pid = "";
  try { pid = sh(`pidof ${APP}`); } catch (_e) { /* gone */ }
  console.log(pid ? "(app still running)" : "(app is gone)");
});
check("그때도 알림이 보임", /휴식 끝/.test(shown()));
launch();
run = await attach();
await wait(3000);

// 7. only vibrating
adb("logcat", "-c");
const v = await run(`return Capacitor.Plugins.RestAlarm.test({ level: 0, vibrate: true });`);
await wait(2500);
check("진동만: 소리는 안 냄", !log().some((l) => /played/.test(l)) && v.volume > 0, JSON.stringify(v));
check("진동을 알람으로 울림", /aipt/.test(sh("dumpsys vibrator_manager || dumpsys vibrator")));

console.log(ok.every(Boolean) ? "모두 통과" : "실패 있음");
process.exit(ok.every(Boolean) ? 0 : 1);
