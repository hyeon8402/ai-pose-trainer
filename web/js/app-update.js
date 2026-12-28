// Android app only (does nothing in Chrome): keeping the app up to date, and a first-run note.
//
// 1. Screens: the app opens the web files it carries, so it works without internet. When
//    online it compares them with GitHub Pages (app-files.json: every file's SHA-1, written
//    by android-app/scripts/prepare-www.mjs in CI), downloads only the changed files into the
//    app's storage, and the next time the app opens it switches to them (Capacitor's
//    WebView.setServerBasePath + persistServerBasePath). A new app install goes back to the
//    files inside it (Capacitor does that by itself), so nothing can get stuck.
// 2. The app itself (Bluetooth and other native parts, rare): GitHub Releases "app-<number>";
//    if newer than this app, a banner offers the APK (Android asks to confirm the install).
// 3. First run: how to bring the workout records over from Chrome (separate storage).

import { STAGED, createScreens } from "./app-screens.js";
import { isApp } from "./native.js";

export const SITE = "https://hyeon8402.github.io/ai-pose-trainer/";
const REPO_API = "https://api.github.com/repos/hyeon8402/ai-pose-trainer/releases?per_page=20";
const WELCOME = "ai-pose-trainer.appWelcome";
// for as long as the app stays open (sessionStorage):
const OPENED = "ai-pose-trainer.opened"; // it has been started: other pages do not switch the screens
const LATER = "ai-pose-trainer.screensLater"; // the version "나중에" was said to
const APK_SNOOZE = "ai-pose-trainer.apkSnooze";
const P = globalThis.Capacitor?.Plugins ?? {};

const screens = createScreens({ fs: P.Filesystem, site: SITE });
const { getJson, readStaged } = screens;

/** Switch to the downloaded screens (the WebView reloads from there, and keeps using them). */
export async function applyScreens(s = readStaged()) {
  if (!s?.path || !P.WebView) return false;
  localStorage.removeItem(STAGED);
  await P.WebView.setServerBasePath({ path: s.path });
  await P.WebView.persistServerBasePath();
  return true;
}

/** The newest "app-<number>" release on GitHub, if newer than this app. */
export async function newerApk(build) {
  const list = await getJson(REPO_API);
  const rel = (list || []).filter((r) => /^app-\d+$/.test(r.tag_name) && !r.draft).sort((a, b) => b.tag_name.slice(4) - a.tag_name.slice(4))[0];
  if (!rel || Number(rel.tag_name.slice(4)) <= Number(build)) return null;
  const apk = rel.assets?.find((a) => a.name.endsWith(".apk"));
  return apk ? { build: Number(rel.tag_name.slice(4)), url: apk.browser_download_url, size: apk.size, notes: rel.body || "" } : null;
}

// ---- small banner at the top of the screen ------------------------------------------------
function banner(html, buttons) {
  document.getElementById("app-banner")?.remove();
  const b = document.createElement("div");
  b.id = "app-banner";
  b.style.cssText =
    "position:fixed;left:10px;right:10px;top:calc(10px + env(safe-area-inset-top, 0px));z-index:1000;background:#1b202c;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:12px 14px;color:#e7eaf0;font:14px/1.45 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45);display:grid;gap:10px";
  b.innerHTML = `<div>${html}</div><div style="display:flex;gap:8px;justify-content:flex-end"></div>`;
  for (const [label, fn, primary] of buttons) {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.style.cssText = `border:0;border-radius:11px;padding:8px 12px;font:inherit;font-weight:700;color:#fff;background:${primary ? "linear-gradient(135deg,#ff5a3c,#ff8c42)" : "#262c3a"}`;
    btn.onclick = async () => {
      b.remove();
      await fn?.();
    };
    b.lastElementChild.append(btn);
  }
  if (!buttons.length) b.lastElementChild.remove();
  document.body.append(b);
  return b;
}

const mb = (b) => (b / 1048576).toFixed(1);

/** Download the APK inside the app and open Android's install screen. */
export async function updateApp(apk) {
  const I = P.AppInstaller;
  if (!I) {
    // an app from before this feature: the browser downloads it
    window.open(apk.url, "_blank");
    return;
  }
  const { allowed } = await I.canInstall();
  if (!allowed) {
    banner("<b>처음 한 번만 허용이 필요해요</b><br>다음 화면에서 <b>이 출처 허용</b>을 켜고 뒤로 돌아오면 이어서 받아요.", [
      ["취소", null],
      [
        "허용하러 가기",
        async () => {
          const h = await P.App?.addListener?.("resume", async () => {
            h?.remove?.();
            if ((await I.canInstall()).allowed) updateApp(apk);
          });
          await I.allowInstall();
        },
        true,
      ],
    ]);
    return;
  }
  const b = banner(`<b>앱 새 버전 받는 중</b> <span id="apk-pct">0%</span><div style="height:6px;border-radius:3px;background:#262c3a;margin-top:8px;overflow:hidden"><div id="apk-bar" style="height:100%;width:0;background:linear-gradient(90deg,#ff5a3c,#ff8c42)"></div></div>`, []);
  const total = apk.size || 1;
  const h = await I.addListener("progress", (p) => {
    const pct = Math.min(100, Math.round((p.received / (p.total > 0 ? p.total : total)) * 100));
    const t = document.getElementById("apk-pct");
    if (t) t.textContent = `${pct}% (${mb(p.received)} / ${mb(p.total > 0 ? p.total : total)}MB)`;
    const bar = document.getElementById("apk-bar");
    if (bar) bar.style.width = pct + "%";
  });
  try {
    await I.downloadAndInstall({ url: apk.url });
    b.remove();
    banner("<b>설치 화면이 열렸어요</b><br><b>업데이트</b>를 누르면 끝나요. 기록은 그대로 남아요.", [["확인", null, true]]);
  } catch (e) {
    b.remove();
    banner(`<b>받지 못했어요</b><br>${String(e?.message || e)}`, [
      ["닫기", null],
      ["다시 시도", () => updateApp(apk), true],
    ]);
  } finally {
    h?.remove?.();
  }
}

/** Look for a newer app on GitHub. quiet: at app start (silent when none, respects "나중에"). */
export async function checkApp({ quiet = false } = {}) {
  const info = await P.App?.getInfo?.();
  if (!info) return;
  if (!quiet) banner("앱 새 버전 확인 중...", []);
  const apk = await newerApk(info.build).catch(() => null);
  if (!apk) {
    if (quiet) return;
    if (!navigator.onLine) return void banner("인터넷에 연결되지 않아 확인하지 못했어요", [["확인", null, true]]);
    // the button also checks the screens (they normally update by themselves at the next start)
    banner("화면 새 버전 확인 중...", []);
    let s = null;
    try {
      s = await screens.download((done, all) => {
        const t = document.querySelector("#app-banner div");
        if (t) t.textContent = `화면 새 버전 받는 중 ${done}/${all}`;
      });
    } catch (e) {
      return void banner(`<b>새 화면을 다 받지 못했어요</b><br>지금 화면은 그대로 쓸 수 있어요. 다시 시도하면 이어서 받아요.<br><small style="opacity:.6">${String(e?.message || e)}</small>`, [
        ["닫기", null],
        ["다시 시도", () => checkApp(), true],
      ]);
    }
    if (s) {
      banner(`<b>새 화면을 받았어요</b> (바뀐 파일 ${s.changed}개)`, [
        ["다음에 열 때", null],
        ["지금 바꾸기", () => applyScreens(s), true],
      ]);
    } else banner(`<b>최신 버전이에요</b> (앱 ${info.build} · 화면도 최신)`, [["확인", null, true]]);
    return;
  }
  if (quiet && Number(localStorage.getItem(APK_SNOOZE) || 0) === apk.build) return;
  banner(`<b>앱 새 버전이 있어요</b> (${info.build} → ${apk.build}, ${mb(apk.size)}MB)<br>앱 안에서 받아 바로 설치해요. 기록은 그대로 남아요.`, [
    ["나중에", () => localStorage.setItem(APK_SNOOZE, String(apk.build))],
    ["업데이트", () => updateApp(apk), true],
  ]);
}

if (isApp) {
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("[data-app-update]")) return;
    // the settings sheet is a modal dialog, which would sit above the banner
    for (const d of document.querySelectorAll("dialog[open]")) d.close();
    checkApp();
  });
}

async function run() {
  // 1. a version downloaded last time: switch to it now, before anything is in use
  const local = await getJson("app-files.json");
  const staged = readStaged();
  // `base`: the screens it was downloaded over. Others now = a newer app was installed since, and
  // the download is the older one.
  const starting = !sessionStorage.getItem(OPENED); // not on coming back from the camera page
  sessionStorage.setItem(OPENED, "1");
  if (starting && staged && staged.version !== local?.version && (!staged.base || staged.base === local?.version)) {
    if (await applyScreens(staged).catch(() => false)) return; // the page reloads
  }
  if (local?.version) screens.cleanUp(local.version);

  // 3. first run: the records are still in Chrome
  if (!localStorage.getItem(WELCOME)) {
    banner(
      "<b>AI PT 앱에 오신 걸 환영해요</b><br>크롬에서 쓰던 운동 기록은 따로 저장돼 있어요. 옮기려면: <b>크롬</b>에서 운동 기록 → 설정 → <b>백업 저장</b> → 이 앱에서 설정 → <b>불러오기</b>로 그 파일을 골라요.",
      [["알겠어요", () => localStorage.setItem(WELCOME, "1"), true]],
    );
  }

  if (!navigator.onLine) return;
  // 2. a newer app (native part)
  try {
    await checkApp({ quiet: true });
  } catch (_e) {}
  // 1. newer screens: download quietly, switch next time the app opens
  try {
    const s = await screens.download();
    if (s && sessionStorage.getItem(LATER) !== s.version && !document.getElementById("app-banner")) {
      banner(`<b>새 화면이 준비됐어요</b> (바뀐 파일 ${s.changed}개). 다음에 앱을 열 때 바뀌어요.`, [
        ["나중에", () => sessionStorage.setItem(LATER, s.version)],
        ["지금 바꾸기", () => applyScreens(s), true],
      ]);
    }
  } catch (_e) {}
}

if (isApp) setTimeout(run, 800);
