// 운동 목록 한꺼번에: out as text and zip, an AI's answer back in, photos, undo, another phone.
//   SHOTS=folder node e2e/share-list.mjs
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { makeZip, readZip } from "../web/js/log/share/zip.js";
const root = new URL("../web", import.meta.url).pathname;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".jpg": "image/jpeg", ".webp": "image/webp" };
const srv = http.createServer((q, r) => { const f = decodeURIComponent(q.url.split("?")[0]); fs.readFile(path.join(root, f), (e, d) => (r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }), r.end(d))); }).listen(8784);
const b = await chromium.launch();
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "OK" : "XX"} ${name} ${ok ? "" : extra}`); };
const jpg = fs.readFileSync(`${root}/img/ex/bench-0.jpg`);
const jpg2 = fs.readFileSync(`${root}/img/ex/squat-0.jpg`);
const seed = {
  customExercises: [{ id: "custom-ap", name: "어시스트 풀업", part: "등", eq: "머신", kind: "weight", primary: ["lats"], secondary: ["forearms", "biceps", "traps"] }],
  folders: [{ id: "f1", name: "회사 헬스장", color: "#22c55e", exIds: ["bench", "custom-ap"], gear: ["barbell", "m-lat"], machines: { "m-lat": { name: "해머", photo: true } } }],
  workouts: [{ id: "w1", start: Date.now() - 9e7, end: Date.now() - 8.7e7, note: "비밀 메모", exercises: [{ exId: "custom-ap", sets: [{ kg: 40, reps: 8, done: true }] }] }],
  body: [{ day: "2026-01-01", kg: 77.7 }], settings: {}, days: {}, plan: { turns: [], items: [] },
};
async function open(data) {
  const c = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
  await c.route(/^https:/, (r) => r.abort());
  await c.addInitScript((d) => {
    if (!localStorage.getItem("workout-log-v1")) localStorage.setItem("workout-log-v1", JSON.stringify(d));
    localStorage.setItem("ai-pose-trainer.appWelcome", "1");
    document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "html{font-size:130%}"; document.head.append(s); });
  }, data);
  const p = await c.newPage();
  p.on("pageerror", (e) => (bad++, console.log("XX 오류", e.message)));
  p.setDefaultTimeout(6000);
  await p.goto("http://localhost:8784/index.html");
  await p.waitForTimeout(400);
  return p;
}
const store = (p) => p.evaluate(async () => (await import("/js/log/store.js")).normalize(JSON.parse(localStorage.getItem("workout-log-v1")))); // as the app sees it
const media = (p) => p.evaluate(async () => { const m = await import("/js/log/media.js"); const out = {}; for (const id of m.mediaIds()) out[id] = (await m.getMedia(id)).size; return out; });
const putMedia = (p, id, buf) => p.evaluate(async ([id, a]) => (await import("/js/log/media.js")).putMedia(id, new Blob([new Uint8Array(a)], { type: "image/jpeg" })), [id, [...buf]]);
const hub = async (p) => { await p.evaluate(async () => (await import("/js/log/manage.js")).openManage(false)); await p.click('[data-sheet="share-open"]'); };
const shot = async (p, n) => process.env.SHOTS && (await p.waitForTimeout(200), await p.screenshot({ path: `${process.env.SHOTS}/share-${n}.png` }));
const fits = (p) => p.evaluate(() => { const s = document.querySelector("#sheet"); return s.scrollWidth <= s.clientWidth + 1 && [...s.querySelectorAll("button, h2, h3, small, b, p, textarea")].every((e) => { const r = e.getBoundingClientRect(); return !r.width || e.closest(".filter-row") || (r.right <= 361 && r.left >= -1 && e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === "inline"); }); });
const file = async (p, sel) => { const [d] = await Promise.all([p.waitForEvent("download"), p.click(sel)]); return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) }; };

const p = await open(seed);
await putMedia(p, "custom-ap", jpg);
await putMedia(p, "m:f1:m-lat", jpg2);
await putMedia(p, "d:secret", jpg2);
await p.evaluate(async () => (await import("/js/log/manage.js")).openManage(false));
await shot(p, "0-manage");
check("관리 화면에 버튼이 들어감", await fits(p));
await p.click('[data-sheet="share-open"]');
await shot(p, "1-hub");
check("첫 화면이 화면 안에", await fits(p));
const txt = await file(p, '[data-sheet="share-file"]');
const text = txt.bytes.toString();
check("글만: 기록은 없음", text.includes("어시스트 풀업") && !/비밀 메모|77\.7|사진\//.test(text), txt.name);
await p.click('[data-sheet="share-copy"]');
check("글 복사", (await p.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "") === text);
await p.click('[data-photos="1"]');
await shot(p, "2-photos");
await p.waitForTimeout(100);
const zip = await file(p, '[data-sheet="share-file"]');
console.log("   ", txt.name, "|", zip.name);
const inside = await readZip(new Blob([zip.bytes]));
check("사진도 함께: zip에 글과 사진 두 장 (달력 사진은 빼고)", inside.map((f) => f.name).join() === "운동목록.txt,사진/어시스트 풀업.jpg,사진/기계_회사 헬스장_랫풀다운.jpg", inside.map((f) => f.name).join());

const answer = `좋아요!\n\`\`\`json\n${JSON.stringify({ 형식: "AI-PT-운동목록", 운동: [
  { 이름: "암풀다운", 카테고리: "케이블", 기록방식: "무게 × 횟수", 주근육: ["광배"], 보조근육: ["삼두", "어깨 뒤"] },
  { 이름: "케이블풀스루아주긴이름의운동입니다정말로길어요", 카테고리: "케이블", 기록방식: "무게 × 횟수", 주근육: ["둔근"], 보조근육: ["햄스트링"] },
  { id: "custom-ap", 기록방식: "보조 무게 × 횟수", 보조근육: ["이두", "등 위쪽", "전완"] },
  { 이름: "이상한 운동", 주근육: ["우주근육"] },
], 폴더: [{ id: "f1", 운동: ["암풀다운", "스쿼트"] }] })}\n\`\`\``;
await p.fill("#share-text", "안녕하세요");
await p.click('[data-sheet="share-read"]');
await p.waitForTimeout(300);
check("목록이 아닌 글은 이유를 알려 주고 글은 남음", /찾지 못했어요/.test(await p.innerText("#toast")) && (await p.inputValue("#share-text")) === "안녕하세요");
const before = await store(p);
await p.fill("#share-text", answer);
await p.click('[data-sheet="share-read"]');
await p.waitForSelector("[data-change]");
await shot(p, "3-preview");
check("미리보기가 화면 안에", await fits(p));
check("보기만 해서는 안 바뀜", JSON.stringify(await store(p)) === JSON.stringify(before));
check("뺀 것도 알려 줌", /이상한 운동: 없는 근육: 우주근육/.test(await p.innerText(".sh-bad")));
await p.click('[data-change="1"]');
check("체크를 끄면 수가 줄어듦", /^3개 적용/.test(await p.innerText('[data-sheet="share-apply"]')));
await p.click('[data-sheet="share-apply"]');
await p.waitForSelector(".sh-done");
await shot(p, "4-done");
const after = await store(p);
const arm = after.customExercises.find((e) => e.name === "암풀다운");
check("추가·수정·폴더", arm?.part === "등" && after.customExercises.length === 2 && after.customExercises[0].kind === "assist" && after.folders[0].exIds.join() === `bench,custom-ap,${arm?.id},squat`, JSON.stringify(after.folders));
check("운동 기록과 몸무게는 그대로", JSON.stringify([after.workouts, after.body]) === JSON.stringify([before.workouts, before.body]));
await p.click('[data-sheet="share-undo"]');
await p.waitForTimeout(200);
const back = await store(p);
check("되돌리기", JSON.stringify([back.customExercises, back.folders, back.exerciseEdits]) === JSON.stringify([before.customExercises, before.folders, before.exerciseEdits]));

// pictures by name, a broken one, and one that nothing is named after
await p.setInputFiles("#share-files", [{ name: "벤치프레스.jpg", mimeType: "image/jpeg", buffer: jpg2 }, { name: "어시스트풀업.png", mimeType: "image/png", buffer: jpg2 }, { name: "스쿼트.jpg", mimeType: "image/jpeg", buffer: Buffer.from("broken") }, { name: "고양이.jpg", mimeType: "image/jpeg", buffer: jpg }]);
await p.waitForSelector("[data-change]");
await shot(p, "5-pictures");
const problems = await p.innerText(".sh-bad");
check("사진 파일만: 이름으로 찾고, 깨진 것과 모르는 것은 뺌", (await p.locator("[data-change]").count()) === 2 && /스쿼트: 사진을 열 수 없어요/.test(problems) && /고양이/.test(problems), problems);
await p.click('[data-sheet="share-apply"]');
await p.waitForSelector(".sh-done");
const m = await media(p);
check("사진이 바뀜", m.bench === jpg2.length && m["custom-ap"] === jpg2.length);
await p.click('[data-sheet="share-undo"]');
await p.waitForTimeout(300);
const m2 = await media(p);
check("사진도 되돌림", !m2.bench && m2["custom-ap"] === jpg.length, JSON.stringify(m2));
await p.setInputFiles("#share-files", [{ name: "x.zip", mimeType: "application/zip", buffer: zip.bytes }]);
await p.waitForTimeout(500);
check("내보낸 것을 그대로 넣으면 바뀌는 것이 없음", /바뀌는 것이 없어요/.test(await p.innerText("#sheet-body")), await p.innerText("#sheet-body"));
await p.click('.set-back');
await p.setInputFiles("#share-files", [{ name: "x.zip", mimeType: "application/zip", buffer: zip.bytes.subarray(0, 5000) }]);
await p.waitForTimeout(300);
check("잘린 zip은 이유를 알려 줌", /압축/.test(await p.innerText("#toast")));

// in the middle, afterwards, and with a full phone
const wait = () => p.waitForSelector("[data-change]");
await hub(p);
await p.fill("#share-text", "붙여넣은 답");
await p.keyboard.press("Escape");
await hub(p);
check("확인 전에 나가도 붙여넣은 글이 남음", (await p.inputValue("#share-text")) === "붙여넣은 답");
await p.setInputFiles("#share-files", [{ name: "벤치프레스.jpg", mimeType: "image/jpeg", buffer: jpg }, { name: "README.md", mimeType: "text/plain", buffer: Buffer.from("안녕") }, { name: "a.heic", mimeType: "image/heic", buffer: Buffer.from("x") }]);
await wait();
check("못 읽는 파일이 섞여도 나머지는 넣음", (await p.locator("[data-change]").count()) === 1 && /README\.md/.test(await p.innerText(".sh-bad")) && /a\.heic/.test(await p.innerText(".sh-bad")));
await p.click('[data-sheet="share-apply"]');
await p.waitForSelector(".sh-done");
await putMedia(p, "bench", jpg2);
await p.click('[data-sheet="share-undo"]');
await p.waitForTimeout(300);
check("되돌려도 그 뒤에 직접 넣은 사진은 남음", (await media(p)).bench === jpg2.length && /직접 바꾼 사진/.test(await p.innerText("#toast")));
await p.fill("#share-text", '{"운동":[{"이름":"나중에 쓸 운동","주근육":["가슴"]}],"폴더":[{"이름":"새 헬스장"}]}');
await p.click('[data-sheet="share-read"]');
await wait();
await p.click('[data-sheet="share-apply"]');
await p.waitForSelector(".sh-done");
await p.evaluate(async () => { const { state } = await import("/js/log/core.js"); state.data.workouts[0].gymId = state.data.folders.at(-1).id; });
await p.click('[data-sheet="share-undo"]');
check("쓰고 있는 폴더가 있으면 되돌리지 않음", /되돌릴 수 없어요/.test(await p.innerText("#toast")) && (await store(p)).folders.length === 2);
await hub(p);
const many = Array.from({ length: 30 }, (_, i) => ({ name: `${i % 2 ? "스쿼트" : "푸시업"}${i > 1 ? i : ""}.jpg`, mimeType: "image/jpeg", buffer: jpg }));
await p.evaluate(() => { const real = window.createImageBitmap; window.createImageBitmap = async (...a) => { await new Promise((r) => setTimeout(r, 500)); return real(...a); }; });
await p.setInputFiles("#share-files", many);
check("읽는 중이라고 나옴", /읽는 중/.test(await p.innerText('[data-sheet="share-pick"]')));
await p.keyboard.press("Escape");
await p.evaluate(async () => (await import("/js/log/picker.js")).openPicker());
await p.waitForTimeout(1200);
check("읽는 동안 나가면 다른 화면을 덮지 않음", (await p.locator("#pick-list").count()) === 1);
await p.keyboard.press("Escape");
await hub(p);
await p.setInputFiles("#share-files", [{ name: "스쿼트.jpg", mimeType: "image/jpeg", buffer: jpg }]);
await wait();
await p.evaluate(() => { const real = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { const q = real.apply(this, a); this.transaction.abort(); return q; }; });
await p.click('[data-sheet="share-apply"]');
await p.waitForSelector(".sh-done");
check("사진 저장 공간이 모자라도 멈추지 않고 알려 줌", /사진 1장은 저장 공간이 모자라/.test(await p.innerText("#sheet-body")));

// another phone: everything arrives, photos too
const q = await open({ workouts: [], settings: {} });
await hub(q);
check("사진이 없으면 '사진도 함께'를 못 고름", await q.isDisabled('[data-photos="1"]'));
await q.setInputFiles("#share-files", [{ name: "x.zip", mimeType: "application/zip", buffer: zip.bytes }]);
await q.waitForSelector("[data-change]");
await shot(q, "6-newphone");
await q.click('[data-sheet="share-apply"]');
await q.waitForSelector(".sh-done");
const d2 = await store(q);
const mm = await media(q);
check("새 폰: 운동·폴더·사진이 모두 옮겨짐", d2.customExercises[0]?.id === "custom-ap" && d2.folders[0]?.exIds.join() === "bench,custom-ap" && mm["custom-ap"] === jpg.length && mm[`m:${d2.folders[0].id}:m-lat`] === jpg2.length, JSON.stringify([d2.folders, mm]));
await q.click('[data-sheet="share-list"]');
await shot(q, "7-list");
await q.keyboard.press("Escape");
await q.evaluate(async () => (await import("/js/log/settings.js")).openSettings("data"));
await q.click('[data-sheet="share-open-data"]');
await q.click('[data-sheet="share-back"]');
check("설정에서 열면 설정으로 돌아감", /백업과 복원/.test(await q.innerText("#sheet-body")));
console.log(bad ? `${bad} XX` : "모두 통과");
await b.close();
srv.close();
process.exit(bad ? 1 : 0);
