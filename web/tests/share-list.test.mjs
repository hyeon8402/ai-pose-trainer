// The exercise list as text for another AI, and what its answer changes.
import test from "node:test";
import assert from "node:assert/strict";
import { applyChanges, listText, partOf, planChanges, putPart, readText, samePart } from "../js/log/share/list.js";
import { crc32, makeZip, readZip } from "../js/log/share/zip.js";
import { exerciseList } from "../js/log/catalog.js";
import { emptyData, normalize } from "../js/log/store.js";

const mine = () => ({
  ...emptyData(),
  customExercises: [
    { id: "custom-ap", name: "어시스트 풀업", part: "등", eq: "머신", kind: "weight", primary: ["lats"], secondary: ["forearms", "biceps", "traps"] },
    { id: "custom-old", name: "옛 운동", part: "등", eq: "기타", kind: "weight", primary: ["lats"], secondary: [], deleted: true },
  ],
  hiddenExercises: ["custom-old", "bike"],
  folders: [{ id: "f1", name: "회사 헬스장", color: "#22c55e", exIds: ["bench", "custom-ap"], gear: ["barbell", "m-lat"], dumbbells: [5, 7.5], machines: { "m-lat": { name: "해머", photo: true } } }],
  workouts: [{ id: "w", start: 1, end: 2, note: "비밀 메모", exercises: [{ exId: "bench", sets: [] }] }],
  body: [{ day: "2026-12-01", kg: 77.7, smm: null }],
});
let n = 0;
const id = () => `new${(n += 1)}`;
const all = (changes) => new Set(changes.map((_, i) => i));
const ex = (d, name) => exerciseList(d).find((e) => e.name === name);

test("our own text read back changes nothing, and holds no records", () => {
  const d = mine();
  const text = listText(d);
  assert.deepEqual(planChanges(d, readText(text)), { changes: [], problems: [] });
  for (const secret of ["비밀 메모", "77.7", "옛 운동"]) assert.ok(!text.includes(secret), secret);
});

test("on an empty phone the text brings everything", () => {
  const from = mine();
  from.exerciseEdits = { bench: { name: "바벨 벤치프레스" } };
  const d = emptyData();
  const { changes, problems } = planChanges(d, readText(listText(from)));
  assert.deepEqual(problems, []);
  applyChanges(d, changes, all(changes), id);
  const again = normalize(JSON.parse(JSON.stringify(d)));
  assert.equal(listText(again).replaceAll(again.folders[0].id, "f1"), listText({ ...from, customExercises: from.customExercises.slice(0, 1), hiddenExercises: ["bike"], folders: [{ ...from.folders[0], machines: { "m-lat": { name: "해머" } } }] }));
});

test("an answer with talk around it: add, edit, folder", () => {
  const d = mine();
  const answer = `네! 정리했어요.
\`\`\`json
{"형식": "AI-PT-운동목록", "운동": [
  {"이름": "암풀다운", "카테고리": "케이블", "기록방식": "무게 x 횟수", "주근육": ["광배근"], "보조근육": ["삼두", "어깨 뒤", "광배"],},
  {"id": "custom-ap", "기록방식": "보조 무게×횟수", "보조근육": ["이두", "등 위쪽", "전완"]},
  {"id": "bench", "이름": "벤치프레스"},
], "폴더": [{"이름": "회사헬스장", "운동": ["암풀다운", "벤치프레스", "스쿼트", "없는운동"], "뺄운동": ["어시스트 풀업"]}]}
\`\`\`
더 필요하면 {말씀}해 주세요.`;
  const { changes, problems } = planChanges(d, readText(answer));
  assert.deepEqual(changes.map((c) => [c.type, c.title]), [["add", "암풀다운"], ["edit", "어시스트 풀업"], ["folder-edit", "회사 헬스장"]]);
  assert.deepEqual(changes[1].lines, ["기록 방식: 무게 × 횟수 → 보조 무게 × 횟수", "보조 근육: 전완, 이두, 승모 위쪽 → 이두, 등 가운데, 전완"]);
  assert.deepEqual(problems, ["회사 헬스장 폴더: 모르는 이름이라 뺐어요 (없는운동)"]);
  const before = partOf(d);
  const records = JSON.stringify([d.workouts, d.body]);
  applyChanges(d, changes, all(changes), id);
  const arm = ex(d, "암풀다운");
  assert.deepEqual([arm.part, arm.eq, arm.kind, arm.primary, arm.secondary], ["등", "케이블", "weight", ["lats"], ["triceps", "rearDelt"]]);
  assert.equal(ex(d, "어시스트 풀업").kind, "assist");
  assert.deepEqual(d.folders[0].exIds, ["bench", arm.id, "squat"]);
  assert.equal(JSON.stringify([d.workouts, d.body]), records);
  assert.ok(!samePart(d, before));
  putPart(d, before);
  assert.ok(samePart(d, before));
});

test("a change that was unticked is not done, nor put in the folder", () => {
  const d = mine();
  const { changes } = planChanges(d, readText('{"운동":[{"이름":"새거","주근육":"가슴"}],"폴더":[{"이름":"집","운동":["새거","푸시업"],"색":"#112233"}]}'));
  applyChanges(d, changes, new Set([1]), id);
  assert.equal(ex(d, "새거"), undefined);
  assert.deepEqual(d.folders[1].exIds, ["pushup"]);
});

test("words the app does not know leave the entry out", () => {
  const { changes, problems } = planChanges(mine(), readText(JSON.stringify({ 운동: [
    { 이름: "A", 주근육: ["우주근육"] }, { 이름: "B", 카테고리: "우주선", 주근육: ["가슴"] }, { 이름: "C" }, { 이름: "가".repeat(41), 주근육: ["가슴"] },
    { id: "squat", 이름: "벤치 프레스" }, { 이름: "D", 주근육: ["가슴"] }, { 이름: "d", 주근육: ["가슴"] }, null, { 주근육: ["가슴"] },
  ] })));
  assert.deepEqual(changes.map((c) => c.title), ["d"]); // "D" before it is the same one
  assert.equal(problems.length, 7, problems.join("\n"));
});

test("a built-in one keeps only what differs, and goes back to none", () => {
  const d = mine();
  const go = (t) => { const { changes } = planChanges(d, readText(t)); applyChanges(d, changes, all(changes), id); };
  go('{"운동":[{"id":"bench","보조근육":["삼두"],"숨김":true}]}');
  assert.deepEqual(d.exerciseEdits.bench, { secondary: ["triceps"] });
  assert.ok(d.hiddenExercises.includes("bench"));
  go('{"운동":[{"id":"bench","보조근육":["삼두","어깨 앞"],"숨김":false}]}');
  assert.equal(d.exerciseEdits.bench, undefined);
  assert.ok(!d.hiddenExercises.includes("bench"));
});

test("messages for what is not a list", () => {
  assert.throws(() => readText(""), /없어요/);
  assert.throws(() => readText("안녕하세요"), /찾지 못했어요/);
  assert.throws(() => readText('{"형식":"AI-PT-운동목록","운동":[{"이름":"가'), /잘렸/);
  assert.throws(() => readText('{"kind":"ai-pose-trainer-workout-log","data":{"workouts":[]}}'), /전체 백업/);
});

test("photos: only those that came along and differ", () => {
  const files = { "사진/a.jpg": 1, "사진/m.jpg": 1 };
  const t = JSON.stringify({ 운동: [{ id: "bench", 사진: "사진/a.jpg" }, { id: "squat", 사진: "사진/none.jpg" }, { 이름: "새거", 주근육: ["가슴"], 사진: "사진/a.jpg" }], 폴더: [{ id: "f1", 기계사진: { 랫풀다운: "사진/m.jpg" } }] });
  const opts = { hasFile: (f) => f in files, photoIsNew: (to) => to !== "bench" };
  const d = mine();
  const { changes } = planChanges(d, readText(t), opts);
  const { photos } = applyChanges(d, changes, all(changes), id);
  assert.deepEqual(photos.map((p) => [p.id.replace(/new\d+/, "N"), p.file]), [["custom-N", "사진/a.jpg"], ["m:f1:m-lat", "사진/m.jpg"]]);
});

test("zip: written and read back, Korean names; one packed by another program", async () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const files = [{ name: "운동목록.txt", bytes: new TextEncoder().encode("가나다") }, { name: "사진/벤치.jpg", bytes: new Uint8Array([1, 2, 3]) }];
  assert.deepEqual(await readZip(makeZip(files)), files);
  await assert.rejects(readZip(new Blob(["not a zip"])), /압축/);
});

const names = (d, i = 0) => d.folders[i].exIds.map((x) => exerciseList(d).find((e) => e.id === x)?.name);
const go = (d, text, only) => { const p = planChanges(d, readText(text)); applyChanges(d, p.changes, only ?? all(p.changes), id); return p; };
const A = '{"형식":"AI-PT-운동목록","운동":[{"이름":"암풀다운","주근육":["광배"]}]}';

test("answers in several boxes all count, also below our own text", () => {
  const F = '{"폴더":[{"이름":"회사 헬스장","운동":["암풀다운"]}]}';
  for (const t of [`${A}\n그리고\n${F}`, `${listText(mine())}\n${A}\n${F}`]) {
    const d = mine();
    assert.deepEqual(go(d, t).problems, []);
    assert.deepEqual(names(d), ["벤치프레스", "어시스트 풀업", "암풀다운"]);
  }
  const d = mine(); // "before" and "after": the later one
  go(d, '{"운동":[{"id":"bench","보조근육":["삼두","어깨 앞"]}]} 변경 후: {"운동":[{"id":"bench","보조근육":["삼두"]}]}');
  assert.deepEqual(ex(d, "벤치프레스").secondary, ["triceps"]);
});

test("cut off anywhere: refused, never read as something smaller", () => {
  const whole = listText(mine());
  const from = whole.lastIndexOf('"형식"') + 30;
  for (const at of [from, whole.indexOf('"폴더": [\n') + 60, whole.length - 12]) assert.throws(() => readText(whole.slice(0, at)), /잘렸/, whole.slice(at - 20, at));
  const answer = JSON.stringify({ 운동: [{ id: "bench", 숨김: true }], 폴더: [{ 이름: "회사 헬스장", 운동: ["벤치프레스"], 기구: ["바벨"] }] });
  for (const at of [40, answer.length - 20, answer.length - 1]) assert.throws(() => readText(`네!\n${answer.slice(0, at)}`), /잘렸/);
  assert.throws(() => readText(`${A}\n${answer.slice(0, 60)}`), /잘렸/, "a second box cut off");
});

test("what AIs and phones do to JSON", () => {
  for (const t of [
    '{"운동":[\n  {"이름":"암풀다운", // 새 운동\n "주근육":["광배"]}, /* 끝 */\n]}',
    "{“운동”:[{“이름”:“암풀다운”,“주근육”:[“광배”]}]}",
    "{'운동':[{'이름':'암풀다운','주근육':['광배']}]}",
    '[{"이름":"암풀다운","주근육":["광배"]}]',
    '{"이름":"암풀다운","주 근육":"광배근"}',
    "{&quot;운동&quot;:[{&quot;이름&quot;:&quot;암풀다운&quot;,&quot;주근육&quot;:[&quot;Lats&quot;]}]}",
    '{"운동":[{"이름":"암풀\n다운","주근육":["광배"]}]}',
  ]) {
    const { changes, problems } = planChanges(mine(), readText(t));
    assert.deepEqual([changes.length, changes[0]?.values.primary, problems], [1, ["lats"], []], t);
  }
  assert.throws(() => readText("| 이름 | 근육 |\n|---|---|\n| 암풀다운 | 광배 |"), /표로는/);
  const d = mine(); // curly quotes that belong to a name
  d.customExercises[0].name = "“슈퍼” 로우";
  assert.deepEqual(planChanges(d, readText(listText(d))), { changes: [], problems: [] });
});

test("other words for the same thing; none and null do not empty anything", () => {
  const { changes, problems } = planChanges(emptyData(), readText(JSON.stringify({ 운동: [
    { 이름: "A", 카테고리: "Cable", "기록 방식": "중량x횟수", 주근육: ["대퇴이두근"], "보조 근육": "삼각근 후면, 승모근 중부" },
    { 이름: "B", 카테고리: "케이블 머신", 기록방식: "횟수만", 주근육: ["상완삼두근"], 보조근육: ["없음"] },
    { id: "bench", 이름: null, 주근육: [], 보조근육: null, 숨김: "true" },
  ] })));
  assert.deepEqual(problems, []);
  assert.deepEqual(changes.map((c) => [c.values.eq, c.values.kind, c.values.primary, c.values.secondary, c.hidden]), [
    ["케이블", "weight", ["hamstrings"], ["rearDelt", "upperBack"], false], ["케이블", "reps", ["triceps"], [], false], [undefined, undefined, undefined, undefined, true],
  ]);
});

test("folders: only adds unless told to take out, and says what it left", () => {
  const d = mine();
  const p = go(d, '{"폴더":[{"id":"f1","운동":["벤치프레스"],"기구":["케이블"],"덤벨":[10,"12.5kg"]}]}');
  assert.deepEqual(d.folders[0].dumbbells, [5, 7.5, 10, 12.5]);
  assert.deepEqual(names(d), ["벤치프레스", "어시스트 풀업"]);
  assert.match(p.problems.join(), /답에 없는 운동 1개는 빼지 않고/);
  go(d, '{"폴더":[{"id":"f1","뺄운동":["어시스트풀업"],"뺄기구":["케이블"],"뺄덤벨":[5]}]}');
  assert.deepEqual([names(d), d.folders[0].gear, d.folders[0].dumbbells], [["벤치프레스"], ["barbell", "m-lat"], [7.5, 10, 12.5]]);
  go(d, '{"운동":[{"id":"bench","이름":"Bench Press"}],"폴더":[{"id":"f1","뺄운동":["Bench Press"]}]}');
  assert.deepEqual(names(d), []);
});

test("an id made up by the AI that is another exercise is not ticked", () => {
  const { changes } = planChanges(mine(), readText('{"운동":[{"id":"cable-row","이름":"케이블 하이 로우","카테고리":"머신","주근육":["등 위쪽"]},{"id":"bench","이름":"Bench Press"}]}'));
  assert.deepEqual(changes.map((c) => Boolean(c.doubt)), [true, false]);
});

test("swapping names, and a chain of new names with one unticked", () => {
  const d = mine();
  go(d, '{"운동":[{"id":"bench","이름":"스쿼트"},{"id":"squat","이름":"벤치프레스"}]}');
  assert.deepEqual([d.exerciseEdits.bench.name, d.exerciseEdits.squat.name], ["스쿼트", "벤치프레스"]);
  const e = mine();
  go(e, '{"운동":[{"id":"bench","이름":"바벨 벤치"},{"id":"chest-press","이름":"벤치프레스"}]}', new Set([1]));
  assert.equal(exerciseList(e).filter((x) => x.name === "벤치프레스").length, 1);
});

test("names that differ only in signs, twins and folders of one name move to another phone", () => {
  const from = mine();
  from.customExercises = ["무브 A", "무브-A", "쌍둥이", "쌍둥이"].map((name, i) => ({ id: `custom-${i}`, name, part: "등", eq: "기타", kind: "weight", primary: i ? ["lats"] : [], secondary: [], ...(i === 1 ? { imgFrom: "squat" } : {}) }));
  from.exerciseEdits = { squat: { name: "백 스쿼트" } };
  from.folders = [{ id: "fold-1", name: "집", exIds: ["custom-0", "bench"] }, { id: "fold-2", name: "집", exIds: ["custom-1"] }];
  assert.deepEqual(planChanges(from, readText(listText(from))), { changes: [], problems: [] });
  const d = emptyData();
  assert.deepEqual(go(d, listText(from)).problems, []);
  assert.deepEqual(d.customExercises.map((e) => e.name), ["무브 A", "무브-A", "쌍둥이", "쌍둥이 (2)"]);
  assert.equal(d.customExercises[1].imgFrom, "squat");
  assert.deepEqual(d.folders.map((f) => [f.id, f.exIds]), [["fold-1", ["custom-0", "bench"]], ["fold-2", ["custom-1"]]]);
});

test("strange values do not get in", () => {
  const { changes } = planChanges(mine(), { 운동: [{ id: ["bench"], 이름: { a: 1 } }, { id: "__proto__", 이름: "constructor", 주근육: ["가슴"] }, 3], 폴더: [{ 이름: "집", 색: ["#112233"], 운동: [{ 이름: "벤치프레스" }, null, {}], 덤벨: "x" }, 5] });
  assert.deepEqual(changes.map((c) => [c.type, c.title, c.id]), [["add", "constructor", null], ["folder-add", "집", null]]);
  assert.deepEqual(changes[1].folder.put, ["bench"]);
  const t = Date.now();
  assert.throws(() => readText("[".repeat(9000) + "가".repeat(200000)));
  assert.ok(Date.now() - t < 3000);
});

test("the old names of the muscles are still read", () => {
  const p = planChanges(emptyData(), readText('{"운동":[{"이름":"A","주근육":["승모"],"보조근육":["등 위쪽","외전근"]},{"이름":"B","주근육":["승모 위쪽"],"보조근육":["등 가운데","엉덩이 옆"]}]}'));
  assert.deepEqual(p.problems, []);
  for (const c of p.changes) assert.deepEqual([c.values.primary, c.values.secondary], [["traps"], ["upperBack", "abductors"]]);
});
