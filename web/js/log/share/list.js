/**
 * The exercise list and the folders as a text another AI (or a person) can read and change, and
 * back: what such a text would change here. Workout records are never in it and never touched.
 * No DOM here, so node can test it.
 *
 * Rules when reading: what the text leaves out stays as it is (an AI often answers with only a
 * part), nothing is ever deleted, an entry with a word the app does not know is left out and
 * reported, and a text that was cut off is refused: nothing is dropped without saying so.
 */
import { EQUIPMENT, MUSCLES, builtInExercise, exerciseList, partFor } from "../catalog.js";
import { EXAMPLE, isObject, readText } from "./read.js";
import { EQ_ID, FORMAT, GEAR, GEAR_ID, GEAR_NAME, KINDS, KIND_ID, MUSCLE_ID, exact, kindKey, muscleNames, plain } from "./words.js";

export { FORMAT, KINDS, plain, readText };

const NAME_MAX = 40;

// ---- writing --------------------------------------------------------------------------------

const visible = (data) => exerciseList(data).filter((e) => !e.deleted);

/** `photoOf(mediaId)` gives the name of the picture file that goes along, or null. */
export function listOf(data, photoOf = () => null) {
  const list = visible(data);
  const name = new Map(list.map((e) => [e.id, e.name]));
  return {
    형식: FORMAT,
    운동: list.map((e) => ({
      id: e.id,
      이름: e.name,
      카테고리: e.eq ?? "기타",
      기록방식: KINDS.find(([k]) => k === e.kind)?.[1] ?? KINDS[0][1],
      주근육: muscleNames(e.primary ?? []),
      보조근육: muscleNames(e.secondary ?? []),
      ...(e.imgFrom && name.has(e.imgFrom) ? { 비슷한동작: name.get(e.imgFrom) } : {}),
      ...(e.hidden ? { 숨김: true } : {}),
      ...(photoOf(e.id) ? { 사진: photoOf(e.id) } : {}),
    })),
    폴더: (data.folders ?? []).map((f) => {
      const machines = Object.entries(f.machines ?? {}).filter(([g]) => GEAR_NAME[g]);
      const names = machines.filter(([, m]) => m.name).map(([g, m]) => [GEAR_NAME[g], m.name]);
      const photos = machines.map(([g]) => [GEAR_NAME[g], photoOf(`m:${f.id}:${g}`)]).filter(([, p]) => p);
      return {
        id: f.id,
        이름: f.name,
        ...(f.color ? { 색: f.color } : {}),
        운동: f.exIds.map((id) => name.get(id)).filter(Boolean),
        ...(f.gear ? { 기구: f.gear.map((g) => GEAR_NAME[g]).filter(Boolean) } : {}),
        ...(f.dumbbells ? { 덤벨: f.dumbbells } : {}),
        ...(names.length ? { 기계이름: Object.fromEntries(names) } : {}),
        ...(photos.length ? { 기계사진: Object.fromEntries(photos) } : {}),
      };
    }),
  };
}

/** One exercise or folder on a line: short, and easy to compare by eye. */
function lines(list) {
  const rows = (xs) => xs.map((x) => `    ${JSON.stringify(x)}`).join(",\n");
  return `{\n  "형식": ${JSON.stringify(list.형식)},\n  "운동": [\n${rows(list.운동)}\n  ],\n  "폴더": [\n${rows(list.폴더)}\n  ]\n}`;
}


/** One folder with its exercises, and the names of all the others (they can be put in it). */
function folderPart(list, id) {
  const folder = list.폴더.find((f) => f.id === id);
  if (!folder) return null;
  const inside = list.운동.filter((e) => folder.운동.includes(e.이름));
  return { ...list, 운동: inside, 폴더: [folder], 밖: list.운동.filter((e) => !inside.includes(e) && !e.숨김).map((e) => e.이름) };
}

/** The whole text: what the reader has to know first, then the list. `folderId`: that folder alone, with a request. */
export function listText(data, photoOf, folderId = null) {
  const whole = listOf(data, photoOf);
  const part = folderId ? folderPart(whole, folderId) : null;
  const list = part ?? whole;
  return `# AI PT 운동 목록

이 글은 개인 운동 기록 앱 "AI PT"의 운동 종류와 폴더(헬스장) 목록이야. 운동 기록과 개인 정보는 들어 있지 않아.
내가 부탁하는 대로 목록을 고치거나 더해 줘. 네 답을 앱에 그대로 붙여넣을 거야.

## 답하는 방법

1. 답은 아래 목록과 같은 모양의 JSON 하나를 \`\`\`json 코드 상자에 담아 줘. "형식"도 그대로 넣어 줘.
2. **바꾸거나 더할 운동과 폴더만** 써 줘. 안 쓴 것은 앱에 그대로 남아.
3. 있는 운동을 고칠 때는 id를 그대로 두고, 새 운동은 id를 빼 줘.
4. 새 운동에는 이름, 카테고리, 기록방식, 주근육, 보조근육을 모두 써 줘. 이름은 ${NAME_MAX}자까지야.
5. 아래에 있는 말만 써 줘. 다른 말을 쓰면 앱이 못 읽어.
   - 근육: ${Object.values(MUSCLES).map((m) => m.name).join(", ")}
   - 카테고리: ${EQUIPMENT.join(", ")}
   - 기록방식: ${KINDS.map(([, n]) => n).join(", ")} (보조 무게는 어시스트 풀업처럼 기계가 몸을 받쳐 주는 운동)
   - 기구: ${GEAR.map(([, n]) => n).join(", ")}
6. 새 운동의 주근육은 가장 많이 쓰는 1~2개, 보조근육은 확실히 돕는 것만 0~3개가 알맞아. 피로도 계산에 쓰여. 이미 맞는 운동은 이 개수에 맞추려고 바꾸지 마. 주근육은 유산소 말고는 비울 수 없어.
7. 폴더의 "운동", "기구", "덤벨"(kg)은 **더할 것만** 쓰면 돼. 목록에서 빠뜨려도 폴더에서 빠지지 않아. 뺄 것은 "뺄운동", "뺄기구", "뺄덤벨"에 써 줘. 폴더 이름을 바꿀 때도 id를 그대로 둬.
8. 지우기는 안 돼. 안 쓰는 운동은 "숨김": true, 다시 보이게 하려면 "숨김": false로 해 줘.
9. JSON 안에는 설명이나 // 주석을 쓰지 말고, 길면 여러 상자로 나눠도 돼.
10. 확실하지 않으면 지어내지 말고 코드 상자 밖에서 물어봐 줘.

답 예시:

\`\`\`json
${EXAMPLE}
\`\`\`

## 지금 목록 (운동 ${list.운동.length}개, 폴더 ${list.폴더.length}개)

\`\`\`json
${lines(list)}
\`\`\`
${part ? `
앱에 이미 있지만 이 폴더에는 없는 운동 (새로 만들지 말고, 폴더의 "운동"에 이름만 쓰면 담겨): ${part.밖.join(", ") || "없음"}

## 부탁

'${part.폴더[0].이름}' 폴더에 적힌 기구로 할 수 있는 운동 중에 빠진 것을 이 폴더에 더해 줘. 앱에 없는 운동은 새로 만들어 줘.
` : ""}`;
}

// ---- reading --------------------------------------------------------------------------------
/** Field names as an AI may write them ("기록 방식", "주동근") → ours. */
const FIELD = new Map(Object.entries({
  id: "id", 이름: "이름|운동이름|운동명|name", 카테고리: "카테고리|장비|분류", 기록방식: "기록방식|기록방법", 주근육: "주근육|주동근|주요근육", 보조근육: "보조근육|보조근|협력근|부근육",
  비슷한동작: "비슷한동작", 숨김: "숨김|숨기기", 사진: "사진", 삭제: "삭제|지우기", 색: "색|색상", 운동: "운동|더할운동|담을운동", 뺄운동: "뺄운동|제외운동|뺀운동",
  기구: "기구|더할기구", 뺄기구: "뺄기구", 덤벨: "덤벨|더할덤벨", 뺄덤벨: "뺄덤벨", 기계이름: "기계이름", 기계사진: "기계사진", 형식: "형식",
}).flatMap(([id, names]) => names.split("|").map((n) => [plain(n), id])));
const fields = (raw) => {
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = FIELD.get(plain(k));
    if (key && v !== null && v !== undefined && !(key in out)) out[key] = v;
  }
  if (typeof out.id !== "string" || !out.id.trim()) delete out.id;
  return out;
};
const NONE = /^(없음|-|–|none|x|해당없음)?$/i;
/** Names out of an array or "a, b"; a folder's exercise may also come as { 이름 }. */
const listed = (v) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,，/]/) : [])
    .map((x) => (isObject(x) ? x.이름 ?? x.name ?? "" : x))
    .filter((x) => typeof x === "string" || typeof x === "number")
    .map((x) => String(x).trim())
    .filter((x) => !NONE.test(x));

/** Values for the app out of one entry; words it does not know go to `bad`. */
function readValues(raw, bad) {
  const out = {};
  if (raw.이름 !== undefined) {
    if (typeof raw.이름 !== "string" && typeof raw.이름 !== "number") bad.push("이름을 읽을 수 없어요");
    else {
      out.name = String(raw.이름).normalize("NFC").replace(/\s+/g, " ").trim();
      if (!out.name) delete out.name;
      else if (out.name.length > NAME_MAX) bad.push(`이름이 ${NAME_MAX}자를 넘어요`);
    }
  }
  if (raw.카테고리 !== undefined) {
    out.eq = EQ_ID.get(plain(raw.카테고리));
    if (!out.eq) bad.push(`없는 카테고리: ${raw.카테고리}`);
  }
  if (raw.기록방식 !== undefined) {
    out.kind = KIND_ID.get(kindKey(raw.기록방식));
    if (!out.kind) bad.push(`없는 기록 방식: ${raw.기록방식}`);
  }
  for (const [key, field] of [["주근육", "primary"], ["보조근육", "secondary"]]) {
    if (raw[key] === undefined) continue;
    const ids = listed(raw[key]).map((n) => [n, MUSCLE_ID.get(plain(n))]);
    const unknown = ids.filter(([, id]) => !id).map(([n]) => n);
    if (unknown.length) bad.push(`없는 근육: ${unknown.join(", ")}`);
    out[field] = [...new Set(ids.map(([, id]) => id).filter(Boolean))];
  }
  if (raw.숨김 !== undefined) out.hidden = /^(true|예|네|1)$/i.test(String(raw.숨김)) ? true : /^(false|아니오|아니요|0)$/i.test(String(raw.숨김)) ? false : undefined;
  if (out.hidden === undefined) delete out.hidden;
  return out;
}

const sameList = (a = [], b = []) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const or = (s) => s || "없음";
const show = {
  name: (v) => v,
  eq: (v) => v ?? "기타",
  kind: (v) => KINDS.find(([k]) => k === v)?.[1] ?? "",
  primary: (v) => or(muscleNames(v ?? []).join(", ")),
  secondary: (v) => or(muscleNames(v ?? []).join(", ")),
};
const LABEL = { name: "이름", eq: "카테고리", kind: "기록 방식", primary: "주 근육", secondary: "보조 근육" };

/** Look a name up as it is written, else loosely when only one is meant. */
function finder(pairs) {
  const strict = new Map();
  const loose = new Map();
  for (const [name, value] of pairs) {
    if (!strict.has(exact(name))) strict.set(exact(name), value);
    const k = plain(name);
    loose.set(k, loose.has(k) && loose.get(k) !== value ? null : value);
  }
  return (name) => strict.get(exact(name)) ?? loose.get(plain(name)) ?? undefined;
}

/** The same exercise or folder twice (two boxes, "before" and "after"): the later one adds to it. */
function collapse(raws, problems, what) {
  const by = new Map();
  for (const r of raws) {
    if (!isObject(r)) {
      problems.push(`읽을 수 없는 ${what} 한 줄`);
      continue;
    }
    const x = fields(r);
    const key = x.id ? `#${x.id}` : exact(x.이름);
    const before = by.get(key);
    const both = (k) => (before?.[k] !== undefined && x[k] !== undefined && what === "폴더" ? { [k]: [...new Set([...listed(before[k]), ...listed(x[k])])] } : {});
    by.set(key, before ? { ...before, ...x, ...both("운동"), ...both("뺄운동"), ...both("기구"), ...both("뺄기구") } : x);
  }
  return [...by.values()];
}

/**
 * What the text would change: { changes, problems }.
 *   change: { type: "add" | "edit" | "folder-add" | "folder-edit", title, lines: [text],
 *             id?, values?, hidden?, folder?, doubt?, photos: [{ to, file }] }
 * `doubt`: it may be another exercise than meant, so it is not ticked by itself.
 * `hasFile(name)` tells whether a picture came along; `photoIsNew(mediaId, name)` whether it differs.
 */
export function planChanges(data, list, { hasFile = () => false, photoIsNew = () => true } = {}) {
  const changes = [];
  const problems = [];
  const now = exerciseList(data);
  const alive = now.filter((e) => !e.deleted);
  const byId = new Map(now.map((e) => [e.id, e]));
  const findNow = finder(alive.map((e) => [e.name, e.id]));
  const takePhoto = (raw, to, lines, photos) => {
    if (typeof raw !== "string" || !raw || !hasFile(raw) || (to && !photoIsNew(to, raw))) return;
    photos.push({ to, file: raw });
    lines.push("사진 넣기");
  };

  // ---- which exercise each entry is, and what every exercise will be called
  const entries = [];
  const met = new Set();
  for (const raw of collapse(list.운동, problems, "운동")) {
    const bad = [];
    const v = readValues(raw, bad);
    const known = byId.get(raw.id) ?? byId.get(v.name ? findNow(v.name) : undefined);
    const title = v.name || known?.name || (raw.id ? `이름 없는 운동 (${String(raw.id).slice(0, 40)})` : "이름 없는 운동");
    const why = bad.length ? bad.join(" · ") : raw.삭제 ? "지우기는 앱에서만 돼요" : !known && !v.name ? "이름이 없어요" : known && met.has(known.id) ? "같은 운동이 두 번 나와서 처음 것만 썼어요" : "";
    if (why) {
      problems.push(`${title}: ${why}`);
      continue;
    }
    if (known) met.add(known.id);
    if (v.primary && !v.primary.length) delete v.primary; // never emptied by an answer
    entries.push({ raw, v, known, title });
  }
  const names = new Map(alive.map((e) => [e.id, e.name])); // exercise → its name afterwards
  for (const e of entries) if (e.known) names.set(e.known.id, e.v.name ?? e.known.name);
  const uses = new Map();
  for (const n of names.values()) uses.set(exact(n), (uses.get(exact(n)) ?? 0) + 1);

  // ---- exercises
  const news = []; // [name, index of its change]
  for (const { raw, v, known, title } of entries) {
    if (v.secondary || v.primary) v.secondary = (v.secondary ?? known?.secondary ?? []).filter((m) => !(v.primary ?? known?.primary ?? []).includes(m));
    const photos = [];
    if (!known) {
      const own = /^custom-[\w-]{1,40}$/.test(raw.id ?? ""); // from another phone: keeps its id
      if (!v.primary && v.eq !== "유산소" && !own) {
        problems.push(`${title}: 주 근육이 없어요`);
        continue;
      }
      const { hidden, ...values } = v;
      const full = { eq: "기타", kind: "weight", primary: [], secondary: [], ...values };
      for (let i = 2; uses.has(exact(full.name)); i += 1) full.name = `${v.name} (${i})`; // two of the same name on the other phone
      uses.set(exact(full.name), 1);
      const lines = ["eq", "kind", "primary", "secondary"].map((k) => `${LABEL[k]}: ${show[k](full[k])}`);
      if (hidden) lines.push("숨긴 채로 넣기");
      takePhoto(raw.사진, null, lines, photos);
      news.push([v.name, changes.length]);
      changes.push({ type: "add", title: full.name, lines, id: own ? raw.id : null, values: full, hidden: hidden === true, like: raw.비슷한동작, photos });
      continue;
    }
    const renamed = v.name && plain(v.name) !== plain(known.name) && [...names].some(([other, n]) => other !== known.id && plain(n) === plain(v.name));
    if (renamed || (uses.get(exact(names.get(known.id))) > 1 && (known.deleted || (v.name && exact(v.name) !== exact(known.name))))) {
      problems.push(`${title}: 같은 이름의 다른 운동이 이미 있어요`);
      names.set(known.id, known.name);
      continue;
    }
    const lines = [];
    const values = {};
    for (const k of ["name", "eq", "kind", "primary", "secondary"]) {
      if (v[k] === undefined) continue;
      if (Array.isArray(v[k]) ? sameList(v[k], known[k]) : v[k] === (known[k] ?? (k === "eq" ? "기타" : undefined))) continue;
      values[k] = v[k];
      lines.push(`${LABEL[k]}: ${show[k](known[k])} → ${show[k](v[k])}`);
    }
    const doubt = Boolean(values.name && plain(values.name) !== plain(known.name) && (values.eq || values.primary || values.kind));
    if (doubt) lines.unshift("⚠ 이름과 내용이 함께 바뀌어요. 다른 운동이면 체크하지 마세요");
    const hidden = known.deleted ? false : v.hidden;
    const turn = hidden !== undefined && hidden !== Boolean(known.hidden);
    if (turn) lines.push(known.deleted ? "지웠던 운동 되살리기" : hidden ? "숨기기" : "다시 보이기");
    takePhoto(raw.사진, known.id, lines, photos);
    changes.push({ type: "edit", title: known.name, lines, id: known.id, values, ...(turn ? { hidden } : {}), like: raw.비슷한동작, ...(doubt ? { doubt } : {}), photos });
  }

  // names as they will be, then as they were; a new exercise is { add: index of its change }
  const added = news.map(([n, add]) => [n, { add }]);
  const findNew = finder([...[...names].map(([id, n]) => [n, id]), ...added]);
  const find = (n) => findNew(n) ?? findNow(n);
  for (const c of changes) {
    const like = c.like && find(c.like);
    delete c.like;
    if (typeof like !== "string" || like === c.id || !byId.get(like)?.img || byId.get(c.id)?.imgFrom === like) continue;
    c.values.imgFrom = like;
    c.lines.push(`비슷한 동작: ${names.get(like) ?? byId.get(like).name}`);
  }
  const place = new Map(); // an "edit" with nothing to do goes; the others keep their order
  const kept = changes.filter((c, i) => (c.lines.length ? place.set(i, place.size) : false));

  // ---- folders
  const folders = data.folders ?? [];
  const findFolder = finder(folders.map((f) => [f.name, f.id]));
  for (const raw of collapse(list.폴더, problems, "폴더")) {
    const name = typeof raw.이름 === "string" ? raw.이름.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 30) : "";
    const f = folders.find((x) => x.id === raw.id) ?? folders.find((x) => name && x.id === findFolder(name));
    const title = f?.name || name;
    if (!title) {
      problems.push("이름 없는 폴더는 뺐어요");
      continue;
    }
    if (raw.삭제) {
      problems.push(`${title} 폴더: 지우기는 앱에서만 돼요`);
      continue;
    }
    const lines = [];
    const folder = { put: [], drop: [], gear: [], dropGear: [], machines: {} };
    const unknown = [];
    const label = (x) => (typeof x === "string" ? names.get(x) ?? byId.get(x)?.name : changes[x.add].title);
    const wanted = listed(raw.운동);
    let had = 0;
    for (const n of wanted) {
      const x = find(n);
      if (!x) unknown.push(n);
      else if (typeof x === "string" && f?.exIds.includes(x)) had += 1;
      else if (!folder.put.some((y) => (y.add ?? y) === (x.add ?? x))) folder.put.push(x);
    }
    if (folder.put.length) lines.push(`담기 ${folder.put.length}개: ${folder.put.map(label).join(", ")}`);
    const drops = listed(raw.뺄운동);
    for (const n of drops) {
      const x = find(n);
      if (typeof x === "string" && f?.exIds.includes(x)) folder.drop.push(x);
      else if (!x) unknown.push(n);
    }
    if (folder.drop.length) lines.push(`빼기 ${folder.drop.length}개: ${folder.drop.map(label).join(", ")}`);
    if (f && had && had < f.exIds.length && !folder.put.length && !drops.length) problems.push(`${title} 폴더: 답에 없는 운동 ${f.exIds.length - had}개는 빼지 않고 그대로 뒀어요`);
    if (f && name && name !== f.name && raw.id === f.id) {
      if (folders.some((x) => x !== f && exact(x.name) === exact(name))) problems.push(`${title} 폴더: '${name}' 폴더가 이미 있어서 이름은 그대로 뒀어요`);
      else {
        folder.name = name;
        lines.push(`이름: ${f.name} → ${name}`);
      }
    }
    if (typeof raw.색 === "string" && /^#[0-9a-f]{6}$/i.test(raw.색) && raw.색.toLowerCase() !== (f?.color ?? "").toLowerCase()) {
      folder.color = raw.색;
      if (f) lines.push("색 바꾸기");
    }
    for (const [key, to, ok] of [["기구", folder.gear, (g) => !f?.gear?.includes(g)], ["뺄기구", folder.dropGear, (g) => f?.gear?.includes(g)]]) {
      for (const n of listed(raw[key])) {
        const g = GEAR_ID.get(plain(n));
        if (!g) unknown.push(n);
        else if (ok(g) && !to.includes(g)) to.push(g);
      }
    }
    if (folder.gear.length) lines.push(`기구 더하기: ${folder.gear.map((g) => GEAR_NAME[g]).join(", ")}`);
    if (folder.dropGear.length) lines.push(`기구 빼기: ${folder.dropGear.map((g) => GEAR_NAME[g]).join(", ")}`);
    const kgs = (v) => (Array.isArray(v) ? v : []).map((x) => parseFloat(x)).filter((x) => x > 0 && x <= 200).map((x) => Math.round(x * 4) / 4);
    const old = f?.dumbbells ?? [];
    const kg = [...new Set([...old, ...kgs(raw.덤벨)])].filter((x) => !kgs(raw.뺄덤벨).includes(x)).sort((a, b) => a - b);
    if (JSON.stringify(kg) !== JSON.stringify(old)) {
      folder.dumbbells = kg;
      const [more, less] = [kg.filter((x) => !old.includes(x)), old.filter((x) => !kg.includes(x))];
      if (more.length) lines.push(`덤벨 더하기: ${more.join(", ")}kg`);
      if (less.length) lines.push(`덤벨 빼기: ${less.join(", ")}kg`);
    }
    const photos = [];
    for (const [n, model] of Object.entries(isObject(raw.기계이름) ? raw.기계이름 : {})) {
      const g = GEAR_ID.get(plain(n));
      const text = typeof model === "string" ? model.trim().slice(0, 40) : "";
      if (!g) unknown.push(n);
      else if (text && text !== f?.machines?.[g]?.name) {
        folder.machines[g] = { name: text };
        lines.push(`${GEAR_NAME[g]} 기계 이름: ${text}`);
      }
    }
    for (const [n, file] of Object.entries(isObject(raw.기계사진) ? raw.기계사진 : {})) {
      const g = GEAR_ID.get(plain(n));
      if (!g || typeof file !== "string" || !hasFile(file) || (f && !photoIsNew(`m:${f.id}:${g}`, file))) continue;
      photos.push({ gear: g, file });
      lines.push(`${GEAR_NAME[g]} 기계 사진 넣기`);
    }
    if (unknown.length) problems.push(`${title} 폴더: 모르는 이름이라 뺐어요 (${unknown.join(", ")})`);
    folder.put = folder.put.map((x) => (typeof x === "string" ? x : { add: place.get(x.add) }));
    if (!f) kept.push({ type: "folder-add", title, lines: lines.length ? lines : ["빈 폴더"], id: /^[\w-]{4,40}$/.test(raw.id ?? "") ? raw.id : null, folder: { ...folder, name }, photos });
    else if (lines.length) kept.push({ type: "folder-edit", title, lines, id: f.id, folder, photos });
  }
  return { changes: kept, problems };
}

/** What a built-in exercise's edit has to keep: only what differs from the original. */
export function builtInEdit(id, values) {
  const original = builtInExercise(id);
  const edit = {};
  for (const key of ["name", "part", "kind", "eq", "imgFrom"]) if ((values[key] ?? null) !== (original[key] ?? null)) edit[key] = values[key];
  for (const key of ["primary", "secondary"]) if (!sameList(values[key], original[key])) edit[key] = values[key];
  return Object.keys(edit).length ? edit : null;
}

/** Do the chosen changes in `data`. @returns { counts, photos: [{ id: media id, file }] } */
export function applyChanges(data, changes, chosen, newId) {
  const photos = [];
  const madeId = new Map(); // index of an "add" → its new exercise id
  const hidden = new Set(data.hiddenExercises);
  const counts = { add: 0, edit: 0, folder: 0 };
  // with some unticked, a new name may still belong to another one: then the old name stays
  const names = new Map(exerciseList(data).filter((e) => !e.deleted).map((e) => [e.id, e.name]));
  changes.forEach((c, i) => chosen.has(i) && c.type === "edit" && c.values.name && names.set(c.id, c.values.name));
  const free = (id, name) => ![...names].some(([other, n]) => other !== id && exact(n) === exact(name));
  changes.forEach((c, i) => {
    if (!chosen.has(i)) return;
    if (c.type === "add") {
      const id = c.id && !data.customExercises.some((e) => e.id === c.id) ? c.id : `custom-${newId()}`;
      data.customExercises.push({ id, ...c.values, part: partFor(c.values.primary, c.values.eq) });
      madeId.set(i, id);
      if (c.hidden) hidden.add(id);
      photos.push(...c.photos.map((p) => ({ id, file: p.file })));
      counts.add += 1;
    } else if (c.type === "edit") {
      const e = exerciseList(data).find((x) => x.id === c.id);
      const own = data.customExercises.find((x) => x.id === c.id);
      const values = { ...c.values };
      if (values.name && !free(c.id, values.name)) delete values.name;
      const next = { name: e.name, eq: e.eq, kind: e.kind, primary: e.primary, secondary: e.secondary, imgFrom: e.imgFrom, ...values };
      next.part = values.primary || values.eq ? partFor(next.primary, next.eq) : e.part;
      if (own) Object.assign(own, values, { part: next.part });
      else {
        const edit = builtInEdit(c.id, next);
        if (edit) data.exerciseEdits[c.id] = edit;
        else delete data.exerciseEdits[c.id];
      }
      if (c.hidden === true) hidden.add(c.id);
      if (c.hidden === false) {
        hidden.delete(c.id);
        if (own) delete own.deleted;
      }
      photos.push(...c.photos.map((p) => ({ id: c.id, file: p.file })));
      counts.edit += 1;
    } else {
      const g = c.folder;
      const put = g.put.map((x) => (typeof x === "string" ? x : madeId.get(x.add))).filter(Boolean);
      let f = data.folders.find((x) => x.id === c.id);
      const isNew = !f;
      if (isNew) data.folders.push((f = { id: c.id ?? newId(), name: g.name, exIds: [] }));
      const before = JSON.stringify(f);
      if (g.name) f.name = g.name;
      if (g.color) f.color = g.color;
      f.exIds = [...new Set([...f.exIds.filter((id) => !g.drop.includes(id)), ...put])];
      if (g.gear.length || g.dropGear.length) f.gear = [...(f.gear ?? []).filter((x) => !g.dropGear.includes(x)), ...g.gear];
      if (g.dumbbells?.length) f.dumbbells = g.dumbbells;
      else if (g.dumbbells) delete f.dumbbells;
      for (const [id, m] of Object.entries(g.machines)) (f.machines ??= {})[id] = { ...f.machines?.[id], ...m };
      for (const p of c.photos) {
        (f.machines ??= {})[p.gear] = { ...f.machines?.[p.gear], photo: true };
        photos.push({ id: `m:${f.id}:${p.gear}`, file: p.file });
      }
      if (isNew || c.photos.length || JSON.stringify(f) !== before) counts.folder += 1;
    }
  });
  data.hiddenExercises = [...hidden];
  return { counts, photos };
}

/** The part of the data an import can change, for 되돌리기. */
const PART = ["customExercises", "exerciseEdits", "hiddenExercises", "folders"];
export const partOf = (data) => structuredClone(Object.fromEntries(PART.map((k) => [k, data[k]])));
export const putPart = (data, part) => Object.assign(data, structuredClone(part));
export const samePart = (data, part) => JSON.stringify(PART.map((k) => data[k])) === JSON.stringify(PART.map((k) => part[k]));
