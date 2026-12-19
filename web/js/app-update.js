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

import { bytesToBase64, isApp } from "./native.js?v=20261219f";

export const SITE = "https://hyeon8402.github.io/ai-pose-trainer/";
const REPO_API = "https://api.github.com/repos/hyeon8402/ai-pose-trainer/releases?per_page=20";
const STAGED = "ai-pose-trainer.webStaged";
const WELCOME = "ai-pose-trainer.appWelcome";
const APK_SNOOZE = "ai-pose-trainer.apkSnooze";
const P = globalThis.Capacitor?.Plugins ?? {};

/** Which files to fetch for `remote`, given the files this app runs now (`local`). */
export function plan(local, remote) {
  if (!remote?.files || remote.version === local?.version) return null;
  const files = Object.entries(remote.files).map(([path, sha]) => ({ path, sha, same: local?.files?.[path] === sha }));
  return { version: remote.version, files, changed: files.filter((f) => !f.same).length };
}

const getJson = (url) => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

/** Downloads a newer version of the screens into the app's storage; returns it or null. */
export async function downloadScreens(onProgress = () => {}) {
  const [local, remote] = await Promise.all([getJson("app-files.json"), getJson(`${SITE}app-files.json?t=${Date.now()}`)]);
  const p = plan(local, remote);
  if (!p) return null;
  const staged = readStaged();
  if (staged?.version === p.version) return staged;
  const dir = `web/${p.version}`;
  let done = 0;
  for (const f of p.files) {
    // unchanged files come from the copy the app runs now; changed ones from GitHub Pages
    const url = f.same ? f.path : `${SITE}${f.path}?v=${f.sha.slice(0, 10)}`;
    const r = await fetch(url, { cache: f.same ? "default" : "no-store" });
    if (!r.ok) throw new Error(`${f.path}: ${r.status}`);
    const data = bytesToBase64(new Uint8Array(await r.arrayBuffer()));
    await P.Filesystem.writeFile({ path: `${dir}/${f.path}`, data, directory: "DATA", recursive: true });
    onProgress(++done, p.files.length);
  }
  await P.Filesystem.writeFile({ path: `${dir}/app-files.json`, data: bytesToBase64(new TextEncoder().encode(JSON.stringify(remote))), directory: "DATA", recursive: true });
  const { uri } = await P.Filesystem.getUri({ path: dir, directory: "DATA" });
  const s = { version: p.version, path: decodeURI(uri.replace(/^file:\/\//, "")), changed: p.changed, at: Date.now() };
  localStorage.setItem(STAGED, JSON.stringify(s));
  return s;
}

function readStaged() {
  try {
    return JSON.parse(localStorage.getItem(STAGED) || "null");
  } catch (_e) {
    return null;
  }
}

/** Switch to the downloaded screens (the WebView reloads from there, and keeps using them). */
export async function applyScreens(s = readStaged()) {
  if (!s?.path || !P.WebView) return false;
  localStorage.removeItem(STAGED);
  await P.WebView.setServerBasePath({ path: s.path });
  await P.WebView.persistServerBasePath();
  return true;
}

/** Old downloaded versions that are no longer used. */
async function cleanUp(current) {
  try {
    const { files } = await P.Filesystem.readdir({ path: "web", directory: "DATA" });
    for (const f of files) {
      const name = f.name ?? f;
      if (name !== current && name !== readStaged()?.version) await P.Filesystem.rmdir({ path: `web/${name}`, directory: "DATA", recursive: true }).catch(() => {});
    }
  } catch (_e) {}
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
    "position:fixed;left:10px;right:10px;top:calc(10px + env(safe-area-inset-top, 0px));z-index:99;background:#1b202c;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:12px 14px;color:#e7eaf0;font:14px/1.45 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45);display:grid;gap:10px";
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
  document.body.append(b);
  return b;
}

async function run() {
  // 1. a version downloaded last time: switch to it now, before anything is in use
  const local = await getJson("app-files.json");
  const staged = readStaged();
  if (staged && staged.version !== local?.version) {
    if (await applyScreens(staged).catch(() => false)) return; // the page reloads
  }
  if (local?.version) cleanUp(local.version);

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
    const info = await P.App?.getInfo?.();
    const apk = info && (await newerApk(info.build));
    const snooze = Number(localStorage.getItem(APK_SNOOZE) || 0);
    if (apk && !(snooze === apk.build)) {
      banner(`<b>앱 새 버전이 있어요</b> (${info.build} → ${apk.build}, ${Math.round(apk.size / 1048576)}MB)<br>받은 파일을 열면 설치돼요. 기록은 그대로 남아요.`, [
        ["나중에", () => localStorage.setItem(APK_SNOOZE, String(apk.build))],
        ["받기", () => window.open(apk.url, "_blank"), true],
      ]);
    }
  } catch (_e) {}
  // 1. newer screens: download quietly, switch next time the app opens
  try {
    const s = await downloadScreens();
    if (s && !document.getElementById("app-banner")) {
      banner(`<b>새 화면이 준비됐어요</b> (바뀐 파일 ${s.changed}개). 다음에 앱을 열 때 바뀌어요.`, [
        ["나중에", null],
        ["지금 바꾸기", () => applyScreens(s), true],
      ]);
    }
  } catch (_e) {}
}

if (isApp) setTimeout(run, 800);
