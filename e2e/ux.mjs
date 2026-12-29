// The 2026-12-29 screens: the bar while working out, the weight sheet, home, records of a day,
// the exercise list, the calendar form, leaving a form, a folder for an AI, backup.
//   SHOTS=folder SIZE=360x780/130 node e2e/ux.mjs
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const root = new URL("../web", import.meta.url).pathname;
const [, W, H, F] = (process.env.SIZE || "412x915/100").match(/(\d+)x(\d+)\/(\d+)/).map(Number);
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".jpg": "image/jpeg", ".webp": "image/webp" };
const srv = http.createServer((q, r) => { const f = decodeURIComponent(q.url.split("?")[0]); fs.readFile(path.join(root, f), (e, d) => (r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }), r.end(d))); }).listen(8787);
const b = await chromium.launch();
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "OK" : "XX"} ${name} ${ok ? "" : extra}`); };
const DAY = 864e5, now = Date.now();
const set = (kg, reps, more = {}) => ({ kg, reps, done: true, ...more });
const wk = (id, ago, title, exercises) => ({ id, start: now - ago * DAY - 4e6, end: now - ago * DAY, title, gymId: "f1", rating: 4, note: "", exercises: exercises.map(([exId, sets]) => ({ exId, sets })) });
const seed = {
  customExercises: [{ id: "custom-ap", name: "어시스트 풀업", part: "등", eq: "머신", kind: "assist", primary: ["lats"], secondary: ["biceps"] }],
  folders: [{ id: "f1", name: "회사 헬스장", color: "#22c55e", exIds: ["bench", "db-bench", "custom-ap"], gear: ["barbell", "dumbbell"], dumbbells: [10, 14, 20], machines: {} }],
  routines: [
    { id: "r1", name: "가슴·삼두 날", exIds: ["bench", "db-bench", "dips", "pushup"], lastUsed: now - DAY },
    { id: "r2", name: "등·이두 날", exIds: ["custom-ap", "lat-pulldown"], lastUsed: now - 4 * DAY },
    { id: "r3", name: "하체 날", exIds: ["squat", "leg-press"], lastUsed: now - 3 * DAY }],
  workouts: [
    wk("w3", 4, "등·이두 날", [["custom-ap", [set(40, 8), set(37.5, 8)]]]), wk("w2", 3, "하체 날", [["squat", [set(100, 5), set(100, 5)]]]),
    wk("w1", 0.3, "가슴·삼두 날", [["bench", [set(40, 10, { type: "warmup" }), set(60, 10), set(60, 8), set(62.5, 8), set(65, 6), set(60, 8)]], ["db-bench", [set(14, 10), set(14, 9)]], ["dips", [set(null, 10), set(null, 8)]]])],
  body: [{ day: "2026-12-01", kg: 79.5 }, { day: "2026-12-15", kg: 78.4 }, { day: "2026-12-28", kg: 77.7 }],
  settings: { restSeconds: 90, lastGym: "f1", bodyStyle: "photo" }, days: {},
  plan: { turns: [], items: [{ id: "p1", kind: "week", name: "수영", dow: 3, from: "2026-12-02", time: "16:50", end: "17:40", color: "#d0605e" }, { id: "p2", kind: "once", name: "병원", day: "2026-12-20", color: "#4b8bd0" }] },
};
const c = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
await c.route(/^https:/, (r) => r.abort());
await c.addInitScript(([d, f]) => {
  if (!localStorage.getItem("workout-log-v1")) localStorage.setItem("workout-log-v1", JSON.stringify(d));
  localStorage.setItem("ai-pose-trainer.appWelcome", "1");
  document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = `html{font-size:${f}%}`; document.head.append(s); });
}, [seed, F]);
const p = await c.newPage();
p.on("pageerror", (e) => (bad++, console.log("XX 오류", e.message)));
p.on("console", (m) => m.type() === "error" && !/ERR_FAILED|404/.test(m.text()) && (bad++, console.log("XX 콘솔", m.text())));
p.setDefaultTimeout(5000);
await p.goto("http://localhost:8787/index.html");
await p.waitForTimeout(500);
let n = 0;
const shot = async (name) => { await p.waitForTimeout(350); const w = await p.evaluate(() => document.documentElement.scrollWidth); check(`${name}: 옆으로 안 넘침`, w <= W, w); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${String(++n).padStart(2, "0")}-${name}.png` }); };
const store = () => p.evaluate(async () => { (await import("/js/log/core.js")).persist(true); return JSON.parse(localStorage.getItem("workout-log-v1")); });
const text = (s) => p.innerText(s);
const tab = (t) => p.click(`#tabs [data-tab="${t}"]`);
const live = async () => (await store()).workouts.find((w) => w.end === null);
/** Does the middle of an element answer a tap (nothing lies over it)? */
const free = (s) => p.evaluate((s) => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return Boolean(t && (e === t || e.contains(t))); }, s);

// ---- home
await shot("홈");
check("홈: 몸 상태가 한 줄로", /가슴 \d+%/.test(await text(".home-row")));
check("홈: 쉰 부위 중 가장 오래된 루틴을 추천하고 맨 위에", /등·이두 날[\s\S]*오늘 추천/.test(await text(".card.routine")));
check("홈: 카메라는 아래 버튼", (await p.getAttribute(".bottom-action a", "href")) === "camera.html" && !(await p.locator(".hero-card").count()));
await p.click('[data-action="repeat-last"]');
await p.waitForSelector('[data-action="begin"]');
check("지난 운동 다시: 지난번 세트 그대로", (await live()).exercises.map((e) => e.sets.length).join() === "6,2,2");
await p.click('[data-action="begin"]');
await p.waitForSelector("#dock");

// ---- working out
await shot("운동중");
const top = await p.evaluate(() => document.querySelector(".focus-sets .check").getBoundingClientRect().top);
check("첫 ✓가 화면 위쪽 절반에", top < H * (F > 100 ? 0.6 : 0.42), top);
check("다음 할 일 버튼: 웜업", /웜업 완료/.test(await text(".dock-go")) && /40kg × 10/.test(await text(".dock-go")));
await p.click(".dock-go");
check("웜업은 휴식 없이 다음으로", /1세트 완료/.test(await text(".dock-go")) && (await p.locator("#rest-bar").isHidden()));
await p.click(".dock-go");
await p.waitForTimeout(500);
await shot("휴식중");
const boxes = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const [d, b, g] = [r("#dock"), r("#rest-bar"), r(".dock-go")]; return { in: b.top >= d.top && b.bottom <= g.top + 1 && b.left >= d.left && b.right <= d.right, d: [d.top, d.bottom], b: [b.top, b.bottom], g: g.top }; });
check("휴식 줄이 아래 칸 안에 (버튼을 안 가림)", boxes.in, JSON.stringify(boxes));
check("휴식 중에도 버튼들이 눌림", (await free(".dock-go")) && (await free('[data-rest="skip"]')) && (await free("#rest-time")));
check("다음 세트가 아래 칸에 안 가림", await free(".focus-sets .set-row.next .check"));
await p.click('.set-row[data-si="1"] .check');
check("✓를 풀면 그 휴식도 멈춤", await p.locator("#rest-bar").isHidden());
await p.click('.set-row[data-si="1"] .check');

// weight sheet
await p.click('.set-row[data-si="2"] input[data-field="kg"]');
await p.waitForSelector("#wp-kg");
check("무게를 누르면 창이 열리고 키패드는 안 뜸", (await p.evaluate(() => document.activeElement.id)) !== "wp-kg");
await shot("무게창");
await p.click('[data-sheet="wp-up"]');
check("＋ 는 2.5kg", (await p.inputValue("#wp-kg")) === "62.5");
await p.click("#wp-kg");
await p.keyboard.type("65");
check("숫자를 누르고 치면 통째로 바뀜", (await p.inputValue("#wp-kg")) === "65");
check("최근 무게 표시", (await p.locator('[data-wp="65"].on').count()) === 1);
await p.locator("#wp-all").setChecked(true);
await p.click('[data-sheet="wp-ok"]');
check("남은 세트도 같은 무게로, 한 세트는 그대로", (await live()).exercises[0].sets.map((s) => s.kg).join() === "40,60,65,65,65,65");
await p.click('.set-row[data-si="2"] input[data-field="reps"]');
await p.keyboard.type("5");
check("횟수를 누르고 치면 통째로 바뀜", (await p.inputValue('.set-row[data-si="2"] input[data-field="reps"]')) === "5" && /65kg × 5/.test(await text(".dock-go")));

// coming back, undo
await p.click('[data-action="all-done"]');
check("모든 세트 완료 뒤 되돌리기", /되돌려요/.test(await text("#toast")) && (await live()).exercises[0].sets.every((s) => s.done));
await p.click("#toast");
check("되돌리면 한 세트만 남음", (await live()).exercises[0].sets.filter((s) => s.done).length === 2);
await p.click('.set-row[data-si="5"] .set-more');
await p.click('[data-sheet="sm-delete"]');
await p.click("#toast");
check("⋯ 메뉴로 지운 세트도 되돌림", (await live()).exercises[0].sets.length === 6);
for (let i = 0; i < 4; i++) { await p.click(".dock-go"); await p.waitForTimeout(60); }
check("다 하면 다음 운동", /다음: 덤벨 벤치프레스/.test(await text(".dock-go")), await text(".dock-go"));
await shot("세트끝");
await p.click(".dock-go");
check("다음 운동으로 감", /덤벨 벤치프레스/.test(await text(".focus-name h2")));
await p.goto("http://localhost:8787/camera.html").catch(() => {});
await p.goto("http://localhost:8787/index.html");
await p.waitForSelector("#dock");
check("카메라에 다녀와도 하던 운동", /덤벨 벤치프레스/.test(await text(".focus-name h2")));
await p.click('.set-row[data-si="0"] input[data-field="kg"]');
await p.click('[data-sheet="wp-up"]');
check("덤벨은 헬스장에 있는 무게로", (await p.inputValue("#wp-kg")) === "20", await p.inputValue("#wp-kg"));
await p.keyboard.press("Escape");
await p.click('[data-action="memo"]');
await p.fill("#focus-memo", "의자 4");
await p.click(".dock-go");
check("메모는 남아 있음", (await live()).exercises[1].note === "의자 4" && (await p.locator("#focus-memo").isVisible()));
await p.click(".dock-go");
await p.click(".dock-go"); // 딥스
await p.click(".dock-go");
await p.click(".dock-go");
check("모두 하면 운동 완료", /운동 완료/.test(await text(".dock-go")));
await p.click(".dock-go");
await p.click('[data-sheet="finish-ok"]');
await p.waitForSelector(".res-hero");
check("결과 화면에서는 아래 칸이 없고 제목이 돌아옴", !(await p.locator("#dock").count()) && (await p.locator(".app-header").isVisible()));

await tab("workout");
await p.click('[data-routine-start="r2"]');
await p.click('[data-action="begin"]');
await p.click('[data-action="focus"] >> nth=1');
await p.click('[data-action="strap"]');
check("스트랩: 켜지고 저장됨", (await p.getAttribute('[data-action="strap"]', "aria-pressed")) === "true" && (await live()).exercises.at(-1).strap === true, JSON.stringify(await live()));
await shot("스트랩");
await p.fill('.set-row[data-si="0"] input[data-field="kg"]', "50");
await p.fill('.set-row[data-si="0"] input[data-field="reps"]', "10");
await p.click('.set-row[data-si="0"] .check');
await p.click('[data-action="overview"]');
await p.click('[data-action="finish"]');
await p.click('[data-sheet="finish-ok"]');
await p.click('[data-action="result-home"]');
await p.click('[data-routine-start="r2"]');
check("스트랩: 다음 운동에도 켜져 있음", (await live()).exercises.at(-1).strap === true);
await p.click('[data-action="workout-menu"]');
await p.click('[data-sheet="cancel-workout"]');
await p.click(".confirm-dialog .ask-ok");

// ---- records
await tab("history");
await p.click(".calendar button.has >> nth=0");
await shot("기록-날짜");
const order = await p.evaluate(() => document.querySelector(".w-card").getBoundingClientRect().top < document.querySelector(".body-card").getBoundingClientRect().top);
check("누른 날의 운동이 몸 기록보다 위", order);
await p.click(".w-more");
await p.click('[data-sheet="w-result"]');
check("기록에서 연 결과는 기록 탭에", (await text("#title")) === "기록" && /기록으로/.test(await text('[data-action="result-home"]')));
await p.click('[data-action="result-home"]');
check("기록으로 돌아옴", (await p.locator(".calendar").count()) === 1);
await p.fill("#body-kg", "76.2");
await tab("stats");
await shot("통계");
await p.evaluate(() => document.querySelector('[data-muscle="chest"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
await p.waitForTimeout(200);
check("누른 근육의 피로도가 그림 옆에", /가슴 \d+%/.test(await text("#map-bubble")));
await shot("통계-근육");
await tab("history");
check("쓰던 몸무게가 남아 있음", (await p.inputValue("#body-kg")) === "76.2");

// ---- exercises
await tab("exercise");
await shot("종목");
check("종목: 최근 한 순서 목록", /랫풀다운/.test(await text(".ex-line")) && /보조 37.5kg/.test(await text(".ex-index")));
await p.click('[data-exstat="bench"]');
await shot("종목-하나");
await p.click(".ex-back");
await p.click('[data-action="manage"]');
await p.click('[data-mpart="f:f1"]');
await shot("폴더");
await p.click('[data-sheet="folder-ai"]');
await p.waitForTimeout(200);
const copied = await p.evaluate(() => navigator.clipboard.readText());
check("폴더 하나만 부탁할 말과 함께 복사", /'회사 헬스장' 폴더에 적힌 기구/.test(copied) && /"폴더 1개|폴더 1개/.test(copied) && copied.includes("앱에 이미 있지만") && !/"이름":"스쿼트"/.test(copied));
await p.click('[data-sheet="rename-folder"]');
await shot("폴더바꾸기");
await p.click(".ask-remove");
check("폴더 지우기: 함께 지워지는 것을 알려 줌", /덤벨 무게는 함께/.test(await text(".confirm-dialog")));
await p.click(".confirm-dialog .ask-cancel");
await p.click('[data-sheet="new"]');
await p.fill("#ex-name", "새 운동");
await p.click('[data-panel="primary"]');
await shot("근육고르기");
check("완료 버튼이 보임", await p.evaluate(() => { const r = document.querySelector(".bottom-panel > .btn.primary").getBoundingClientRect(); return r.bottom <= innerHeight && r.top > 0; }));
await p.click(".bottom-panel > .btn.primary");
await p.click('[data-sheet="form-back"]');
check("쓰던 운동을 두고 나가면 물어봄", /쓰던 내용이 있어요/.test(await text(".confirm-dialog")));
await shot("물어보기");
await p.click(".confirm-dialog .ask-cancel");
check("계속 쓰기: 이름이 그대로", (await p.inputValue("#ex-name")) === "새 운동");
await p.keyboard.press("Escape");
await p.click(".confirm-dialog .ask-ok");
await p.waitForTimeout(150);
check("그냥 닫기: 닫힘", !(await p.evaluate(() => document.getElementById("sheet").open)));

// ---- calendar
await tab("calendar");
const day = await p.evaluate(() => [...document.querySelectorAll("[data-pl-day]")].map((e) => e.dataset.plDay).findLast((d) => d.endsWith("-30")));
await p.click(`[data-pl-day="${day}"]`);
await p.click('#sheet [data-pl="add"]');
await shot("일정추가");
check("하루가 기본이고 날짜가 버튼에", (await p.getAttribute('[data-kind="once"]', "aria-pressed")) === "true" && /30일에 저장/.test(await text("#pf-save")));
await p.click('[data-pl="reuse"]:has-text("수영")');
check("최근 일정: 이름·시간 채움, 하루 그대로", (await p.inputValue("#pf-name")) === "수영" && (await p.inputValue("#pf-time")) === "16:50" && (await p.getAttribute('[data-kind="once"]', "aria-pressed")) === "true");
await p.mouse.click(W / 2, 8);
check("바깥을 눌러도 물어봄", (await p.locator(".confirm-dialog").count()) === 1);
await p.click(".confirm-dialog .ask-cancel");
await p.fill("#pf-name", "자동차 검사");
await p.click("#pf-save");
await p.waitForTimeout(100);
const made = (await store()).plan.items.at(-1);
check("그날 하루만 들어감", made.kind === "once" && made.day === day && made.name === "자동차 검사");
await p.click('#sheet [data-pl="add"]');
await p.click("#sheet .set-back");
check("아무것도 안 썼으면 묻지 않음", !(await p.locator(".confirm-dialog").count()) && (await p.locator('#sheet [data-pl="add"]').count()) === 1);
await p.click('#sheet .pl-row:has-text("수영")');
await p.click('#sheet [data-pl="wipe"]');
await p.click('#sheet [data-pl="stop"]');
await p.click('#sheet [data-pl="gone-back"]');
await p.waitForTimeout(100);
check("이날부터 모두 지운 것을 되돌림", (await store()).plan.items.some((i) => i.name === "수영" && !i.to));
await p.click("#sheet .sheet-close-x");

// ---- settings
await p.click("#btn-settings");
await p.click('[data-sheet="set-ai"]');
await shot("AI부탁");
await p.click('[data-sheet="share-open-set"]');
await shot("AI로추가");
await p.click('#sheet [data-sheet="share-back"]');
await p.click('#sheet [data-sheet="settings"]');
await p.click('[data-sheet="manage"]');
await p.click('[data-sheet="manage-back"]');
check("설정에서 연 종목 관리는 설정으로", /설정/.test(await text("#sheet h2")));
await p.click('[data-sheet="set-data"]');
const got = p.waitForEvent("download");
await p.click('[data-sheet="export"]');
await got;
await p.waitForTimeout(200);
check("마지막 파일 백업 날짜", /마지막 파일 백업: 방금/.test(await text(".backup-card")));
await shot("백업");
// in the app: the share sheet closed without choosing is not a backup
const a = await c.newPage();
await a.addInitScript(() => { localStorage.removeItem("ai-pose-trainer.fileBackup"); let n = 0; globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: { writeFile: async () => ({ uri: "file:///x" }), appendFile: async () => ({}) }, Share: { share: async () => { if (!n++) throw new Error("Share canceled"); return {}; } } } }; });
a.on("pageerror", (e) => (bad++, console.log("XX 오류", e.message)));
await a.goto("http://localhost:8787/index.html");
await a.click("#btn-settings");
await a.click('[data-sheet="set-data"]');
await a.click('[data-sheet="export"]');
await a.waitForTimeout(300);
check("앱: 공유를 취소하면 저장했다고 하지 않음", /백업하지 않았어요/.test(await a.innerText("#toast")) && /파일 백업: 아직 없음/.test(await a.innerText(".backup-card")), await a.innerText("#toast"));
await a.click('[data-sheet="export"]');
await a.waitForTimeout(300);
check("앱: 보냈으면 보냈다고 하고 날짜를 남김", /백업 파일을 보냈어요/.test(await a.innerText("#toast")) && /방금/.test(await a.innerText(".backup-card")));
console.log(bad ? `XX ${bad}` : "모두 통과");
await b.close();
srv.close();
process.exit(bad ? 1 : 0);
