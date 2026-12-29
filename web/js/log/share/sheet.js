/**
 * 운동 목록 한꺼번에: the exercises and folders out as a text for another AI (or as a zip with the
 * photos), and its answer back in: pasted, or as files. Shows what would change before doing it.
 * The list itself is list.js, the zip zip.js.
 */
import { dayKey } from "../calc.js";
import { GEAR_GROUPS, exerciseList } from "../catalog.js";
import { $, esc, openSheet, persist, render, sheet, sheetBody, state, toast } from "../core.js";
import { shrinkPhoto } from "../gear.js";
import { openManage } from "../manage.js";
import { deleteMedia, getMedia, mediaIds, putMedia } from "../media.js";
import { openSettings } from "../settings.js";
import { newId } from "../store.js";
import { applyChanges, listText, partOf, plain, planChanges, putPart, readText, samePart } from "./list.js";
import { crc32, makeZip, readZip } from "./zip.js";

const share = {
  from: "manage", // where ‹ goes back to
  photos: false, // 사진도 함께
  text: "", // what was pasted, kept while looking at the preview
  plan: null, // { changes, problems, files }
  undo: null, // { before, after, media: [{ id, old, put }] } of the last import, until the app closes
  busy: false, // reading files or saving photos
};
const GEAR_NAME = Object.fromEntries(GEAR_GROUPS.flatMap(([, items]) => items));

const head = (title, back) => `
  <div class="set-head"><button class="set-back" type="button" data-sheet="${back}" aria-label="뒤로">‹</button><h2>${title}</h2>
    <button class="sheet-close-x" type="button" data-sheet="close" aria-label="닫기">✕</button></div>`;

// ---- the photos that belong to the list ------------------------------------------------------

/** Photos of exercises and of gym machines (not the calendar's): [{ id, name }] */
function ownPhotos() {
  const kept = new Set(mediaIds());
  const out = exerciseList(state.data).filter((e) => !e.deleted && kept.has(e.id)).map((e) => ({ id: e.id, name: e.name }));
  for (const f of state.data.folders) {
    for (const [g, m] of Object.entries(f.machines ?? {})) {
      const id = `m:${f.id}:${g}`;
      if (m.photo && kept.has(id) && GEAR_NAME[g]) out.push({ id, name: `기계_${f.name}_${GEAR_NAME[g]}` });
    }
  }
  return out;
}

const EXT = { "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/jpeg": "jpg" };
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

async function photoFiles() {
  const names = new Map(); // media id → file name
  const files = [];
  const used = new Set();
  for (const { id, name } of ownPhotos()) {
    const blob = await getMedia(id);
    if (!blob) continue;
    const base = name.replace(/[\\/:*?"<>|]/g, " ").replace(/^[\s.]+/, "").trim() || "사진";
    let n = base;
    for (let i = 2; used.has(n.toLowerCase()); i += 1) n = `${base}_${i}`;
    used.add(n.toLowerCase());
    const file = `사진/${n}.${EXT[blob.type] ?? "jpg"}`;
    names.set(id, file);
    files.push({ name: file, bytes: await bytesOf(blob) });
  }
  return { names, files };
}

// ---- out -------------------------------------------------------------------------------------

function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name; // in the app this opens the phone's share sheet (native.js)
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

async function exportFile(button) {
  button.disabled = true;
  try {
    const name = `AI-PT-운동목록-${dayKey(Date.now())}`;
    if (!share.photos) return save(new Blob([listText(state.data)], { type: "text/plain" }), `${name}.txt`);
    const { names, files } = await photoFiles();
    const text = new TextEncoder().encode(listText(state.data, (id) => names.get(id) ?? null));
    save(makeZip([{ name: "운동목록.txt", bytes: text }, ...files]), `${name}-사진.zip`);
  } catch (error) {
    toast(`파일을 만들지 못했어요: ${error.message || error}`, 4000);
  } finally {
    button.disabled = false;
  }
}

/** 폴더 → "AI에게 부탁": that gym alone, with the request already written. */
export function copyFolder(id) {
  const f = state.data.folders.find((x) => x.id === id);
  if (f) copyText(listText(state.data, undefined, f.id), `'${f.name}' 폴더와 부탁할 말을 복사했어요. AI에게 붙여넣고, 받은 답은 'AI로 추가'에 넣으세요`);
}

async function copyText(text = listText(state.data), said = "복사했어요. AI에게 붙여넣고 부탁할 말을 덧붙이세요") {
  try {
    await navigator.clipboard.writeText(text);
  } catch (_error) {
    // no clipboard access: the old way, from a field inside the open sheet
    const t = document.createElement("textarea");
    t.value = text;
    t.style.cssText = "position:fixed;opacity:0";
    sheetBody.append(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    if (!ok) return toast("복사하지 못했어요. '파일로 보내기'를 써 주세요", 3500);
  }
  toast(said, 5000);
}

const hideToast = () => ($("toast").matches(":popover-open") ? $("toast").hidePopover() : ($("toast").hidden = true));

// ---- in --------------------------------------------------------------------------------------

const isImage = (name) => /\.(jpe?g|jfif|png|gif|webp)$/i.test(name);
const print = (bytes) => `${bytes.length}-${crc32(bytes)}`;
const baseName = (name) => name.split("/").pop();
const TYPE = { png: "image/png", gif: "image/gif", webp: "image/webp" };

/** A text file as text: UTF-8, else what Windows' Notepad writes. */
function textOf(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (_error) {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

/**
 * Chosen files → { lists, images: Map(name → bytes), skipped: [text] }, zips opened. A file that
 * is no list does not stop the others; alone, its reason is thrown.
 */
async function readFiles(chosen) {
  const lists = [];
  const images = new Map();
  const skipped = [];
  let why = null;
  for (const file of chosen) {
    try {
      const bytes = await bytesOf(file);
      const all = bytes[0] === 0x50 && bytes[1] === 0x4b ? await readZip(file) : [{ name: file.name.normalize("NFC"), bytes }];
      for (const f of all) {
        if (isImage(f.name)) images.set(f.name, f.bytes);
        else if (/\.(hei[cf]|avif|bmp|tiff?|mp4|mov|pdf|docx?|xlsx?)$/i.test(f.name)) skipped.push(`${baseName(f.name)} (사진은 JPG나 PNG로 바꿔 주세요)`);
        else {
          try {
            lists.push(readText(textOf(f.bytes)));
          } catch (error) {
            why ??= error;
            skipped.push(baseName(f.name));
          }
        }
      }
    } catch (error) {
      why ??= error;
      skipped.push(file.name);
    }
  }
  if (!lists.length && !images.size) throw why ?? new Error(skipped.length ? `읽을 수 없는 파일이에요: ${skipped.join(", ")}` : "읽을 수 있는 글이나 사진이 없어요");
  return { lists, images, skipped };
}

/** The exercise or machine a picture is named after ("벤치프레스.png", "bench.png"). */
function photoTarget(file, list) {
  const name = plain(baseName(file).replace(/\.\w+$/, ""));
  const e = exerciseList(state.data).find((x) => !x.deleted && (plain(x.name) === name || plain(x.id) === name));
  if (e) return { kind: "운동", key: { id: e.id }, same: (x) => x.id === e.id || (!x.id && plain(x.이름) === plain(e.name)) };
  const fresh = list.운동.find((x) => plain(x?.이름) === name);
  if (fresh) return { kind: "운동", key: fresh, same: (x) => x === fresh };
  for (const f of state.data.folders) {
    for (const [g, text] of Object.entries(GEAR_NAME)) {
      if (plain(`기계_${f.name}_${text}`) === name) return { kind: "폴더", key: { id: f.id }, same: (x) => x.id === f.id || (!x.id && plain(x.이름) === plain(f.name)), gear: text };
    }
  }
  return null;
}

/** Pictures the text does not mention go to the exercise they are named after. */
function matchPhotos(list, images) {
  const said = new Set();
  const find = (raw) => (images.has(raw) ? raw : [...images.keys()].find((n) => baseName(n) === baseName(String(raw))));
  for (const x of list.운동) if (x?.사진 && (x.사진 = find(x.사진) ?? "")) said.add(x.사진);
  for (const x of list.폴더) {
    if (!x?.기계사진 || typeof x.기계사진 !== "object") continue;
    for (const [g, p] of Object.entries(x.기계사진)) if ((x.기계사진[g] = find(p) ?? "")) said.add(x.기계사진[g]);
  }
  const lost = [];
  for (const file of images.keys()) {
    if (said.has(file)) continue;
    const t = photoTarget(file, list);
    if (!t) {
      lost.push(baseName(file));
      continue;
    }
    let entry = list[t.kind].find((x) => x && t.same(x));
    if (!entry) list[t.kind].push((entry = { ...t.key }));
    // the text names a picture for it that did not come along: this one, then
    if (t.gear ? entry.기계사진?.[t.gear] : entry.사진) lost.push(`${baseName(file)} (이미 다른 사진이 있어요)`);
    else if (t.gear) entry.기계사진 = { ...entry.기계사진, [t.gear]: file };
    else entry.사진 = file;
  }
  return lost;
}

/** Works out the plan; the caller shows it. */
async function makePlan({ lists, images, skipped = [] }) {
  const list = { 운동: lists.flatMap((l) => l.운동), 폴더: lists.flatMap((l) => l.폴더) };
  const lost = matchPhotos(list, images);
  const kept = new Map();
  if (images.size) for (const id of mediaIds()) if (!id.startsWith("d:")) kept.set(id, print(await bytesOf(await getMedia(id))));
  const plan = planChanges(state.data, list, {
    hasFile: (f) => images.has(f),
    photoIsNew: (to, f) => kept.get(to) !== print(images.get(f)),
  });
  if (skipped.length) plan.problems.push(`읽지 못한 파일: ${skipped.join(", ")}`);
  if (lost.length) plan.problems.push(`이름이 같은 운동이 없는 사진: ${lost.join(", ")}`);
  // a picture that does not open is left out before anything is done
  const files = new Map();
  for (const c of plan.changes) {
    c.photos = await Promise.all(c.photos.map(async (p) => {
      const ext = p.file.split(".").pop().toLowerCase();
      const blob = new Blob([images.get(p.file)], { type: TYPE[ext] ?? "image/jpeg" });
      try {
        (await createImageBitmap(blob)).close();
      } catch (_error) {
        plan.problems.push(`${c.title}: 사진을 열 수 없어요 (${baseName(p.file)})`);
        return null;
      }
      files.set(p.file, ext !== "gif" && blob.size > 400_000 ? await shrinkPhoto(blob, 1280) : blob);
      return p;
    })).then((all) => all.filter(Boolean));
    if (!c.photos.length) c.lines = c.lines.filter((l) => !l.endsWith("사진 넣기"));
  }
  // an entry that only brought a broken picture has nothing left to do; "add"s are counted by place
  plan.changes.forEach((c) => (c.empty = c.type.endsWith("edit") && !c.lines.length));
  return { ...plan, files };
}

function dropPreview() {
  for (const url of share.plan?.urls.values() ?? []) URL.revokeObjectURL(url);
  share.plan = null;
}

const GROUPS = [["add", "새 운동"], ["edit", "고칠 운동"], ["folder-add", "새 폴더"], ["folder-edit", "고칠 폴더"]];
function openPreview() {
  hideToast(); // what an earlier try said
  const { changes, problems, urls } = share.plan;
  const live = changes.filter((c) => !c.empty);
  const row = (c) => `<label class="sh-row"><input type="checkbox" data-change="${changes.indexOf(c)}"${c.doubt ? "" : " checked"}>
      ${c.photos.length ? `<img src="${urls.get(c.photos[0].file)}" alt="">` : ""}
      <span class="grow"><b>${esc(c.title)}</b>${c.lines.map((l) => `<small>${esc(l)}</small>`).join("")}</span></label>`;
  openSheet(`${head("바뀌는 것 확인", "share")}
    <div class="pick-scroll sh-scroll">
    ${live.length ? `<p class="legend">빼고 싶은 것은 체크를 끄세요. 운동 기록은 지워지지 않아요.</p>` : `<p class="muted">${problems.length ? "앱에 넣을 수 있는 것이 없어요. 아래를 AI에게 보여 주고 다시 받아 보세요." : "바뀌는 것이 없어요. 지금 앱에 있는 것과 같아요."}</p>`}
    ${GROUPS.map(([type, name]) => {
      const list = live.filter((c) => c.type === type);
      return list.length ? `<section class="sh-group"><h3>${name} ${list.length}개</h3>${list.map(row).join("")}</section>` : "";
    }).join("")}
    ${problems.length ? `<section class="sh-group sh-bad"><h3>뺀 것 ${problems.length}개</h3>${problems.map((p) => `<p>${esc(p)}</p>`).join("")}</section>` : ""}
    </div>
    ${live.length ? `<div class="sh-foot"><button class="btn primary" type="button" data-sheet="share-apply">${live.length}개 적용하기</button></div>` : `<button class="btn" type="button" data-sheet="share">돌아가기</button>`}`, "tall");
  countChosen();
}
const chosen = () => new Set([...sheetBody.querySelectorAll("[data-change]:checked")].map((b) => Number(b.dataset.change)));
function countChosen() {
  const b = sheetBody.querySelector('[data-sheet="share-apply"]');
  if (!b) return;
  const n = chosen().size;
  b.textContent = n ? `${n}개 적용하기` : "고른 것이 없어요";
  b.disabled = !n;
}
sheetBody.addEventListener("change", (event) => event.target.closest("[data-change]") && countChosen());

async function apply(button) {
  if (!share.plan || button.disabled) return;
  button.disabled = true;
  const { changes, files } = share.plan;
  const picked = chosen();
  const before = partOf(state.data);
  const { counts, photos } = applyChanges(state.data, changes, picked, newId);
  if (persist(true) === false) {
    putPart(state.data, before);
    button.disabled = false;
    return; // the phone is full: persist has said so
  }
  const undo = (share.undo = { before, after: partOf(state.data), media: [] });
  share.text = "";
  if (photos.length) button.textContent = "사진 넣는 중…";
  share.busy = true;
  let lost = 0;
  for (const { id, file } of photos) {
    const blob = files.get(file);
    try {
      const old = await getMedia(id);
      await putMedia(id, blob);
      undo.media.push({ id, old, put: print(await bytesOf(blob)) });
    } catch (_error) {
      lost += 1;
      dropPhotoMark(id, undo);
    }
  }
  share.busy = false;
  const still = button.isConnected && sheet.open; // not gone to another screen meanwhile
  dropPreview();
  render();
  const said = [counts.add && `운동 ${counts.add}개 추가`, counts.edit && `운동 ${counts.edit}개 수정`, counts.folder && `폴더 ${counts.folder}개 정리`, undo.media.length && `사진 ${undo.media.length}장`].filter(Boolean).join(" · ") || "바뀐 것이 없어요";
  const full = lost ? `사진 ${lost}장은 저장 공간이 모자라 못 넣었어요` : "";
  if (!still) return toast([said, full].filter(Boolean).join(". "), 4000);
  hideToast();
  openSheet(`${head("적용했어요", "share")}
    <p class="sh-done">✓ ${said}</p>
    ${full ? `<p class="legend">${full}.</p>` : ""}
    <button class="btn primary" type="button" data-sheet="share-list">운동 목록 보기</button>
    <button class="btn" type="button" data-sheet="share-undo">되돌리기</button>`);
}

/** A machine photo that could not be stored: the folder must not say that it has one. */
async function dropPhotoMark(id, undo) {
  const [, folder, gear] = id.match(/^m:(.+):([^:]+)$/) ?? [];
  if (!folder || mediaIds().includes(id)) return;
  const same = samePart(state.data, undo.after);
  const machines = state.data.folders.find((f) => f.id === folder)?.machines;
  if (!machines?.[gear]) return;
  delete machines[gear].photo;
  if (!machines[gear].name) delete machines[gear];
  persist(true);
  if (same) undo.after = partOf(state.data);
}

/** Can the last import still be taken back? Not once something else was changed, or is in use. */
function canUndo() {
  const u = share.undo;
  if (!u || share.busy || !samePart(state.data, u.after)) return false;
  const made = (list) => {
    const old = new Set(u.before[list].map((x) => x.id));
    return new Set(u.after[list].map((x) => x.id).filter((id) => !old.has(id)));
  };
  const [exercises, gyms] = [made("customExercises"), made("folders")];
  const { workouts, routines, favorites } = state.data;
  return !workouts.some((w) => gyms.has(w.gymId) || w.exercises.some((e) => exercises.has(e.exId)))
    && !routines.some((r) => r.exIds.some((id) => exercises.has(id)))
    && ![...(favorites ?? []), ...(state.pickSelected ?? [])].some((id) => exercises.has(id));
}

async function undo() {
  if (!canUndo()) return toast("그 뒤에 바꾸거나 쓴 것이 있어서 되돌릴 수 없어요", 3500);
  const u = share.undo;
  share.undo = null;
  putPart(state.data, u.before);
  if (!state.data.folders.some((f) => f.id === state.data.settings.lastGym)) state.data.settings.lastGym = null;
  if (persist(true) === false) {
    putPart(state.data, u.after);
    share.undo = u;
    return;
  }
  let own = 0;
  for (const { id, old, put } of u.media) {
    const now = await getMedia(id);
    // a picture put there by hand since then stays
    if (!now || print(await bytesOf(now)) !== put) own += 1;
    else await (old ? putMedia(id, old) : deleteMedia(id)).catch(() => {});
  }
  render();
  openShare();
  toast(own ? "되돌렸어요. 그 뒤에 직접 바꾼 사진은 그대로 뒀어요" : "불러오기 전으로 되돌렸어요", own ? 3500 : 2500);
}

// ---- the first page ----------------------------------------------------------------------------

export function openShare(from) {
  if (typeof from === "string") share.from = from;
  dropPreview();
  const n = ownPhotos().length;
  if (!n) share.photos = false;
  const opt = (on, value, title, small, off = "") => `<button type="button" class="sh-opt${on ? " on" : ""}" role="radio" aria-checked="${on}" data-photos="${value}" ${off}><b>${title}</b><small>${small}</small></button>`;
  openSheet(`${head("AI로 운동 추가·정리", "share-back")}
    <p class="legend">운동 종류와 폴더만 담아요. 운동 기록·몸무게·달력은 들어가지 않아요.</p>
    <section class="sh-card"><h3>1. AI에게 보내기</h3>
      <div class="sh-opts" role="radiogroup" aria-label="사진을 넣을지">
        ${opt(!share.photos, "", "글만", "AI 부탁용")}
        ${opt(share.photos, "1", "사진도 함께", n ? `사진 ${n}장 (zip)` : "넣은 사진이 없어요", n ? "" : "disabled")}
      </div>
      <div class="sh-btns"><button class="btn primary" type="button" data-sheet="share-file">파일로 보내기</button>
        ${share.photos ? "" : `<button class="btn" type="button" data-sheet="share-copy">글 복사하기</button>`}</div>
    </section>
    <section class="sh-card"><h3>2. 받은 답 넣기</h3>
      <textarea id="share-text" class="field" rows="4" placeholder="AI가 준 답을 여기에 붙여넣으세요" aria-label="AI가 준 답"></textarea>
      <div class="sh-btns"><button class="btn primary" type="button" data-sheet="share-read">글 확인</button>
        <button class="btn" type="button" data-sheet="share-pick">파일 고르기</button></div>
      <p class="legend">글, zip, 사진 파일을 여러 개 골라도 돼요. 사진은 파일 이름이 운동 이름과 같으면 그 운동에 들어가요.</p>
      <input type="file" id="share-files" multiple hidden>
    </section>
    ${canUndo() ? `<button class="btn" type="button" data-sheet="share-undo">방금 불러온 것 되돌리기</button>` : ""}`);
  $("share-text").value = share.text;
  $("share-text").addEventListener("input", (event) => (share.text = event.target.value));
  $("share-files").addEventListener("change", (event) => read([...event.target.files]));
  sheetBody.querySelector(".sh-opts").addEventListener("click", (event) => {
    const b = event.target.closest("[data-photos]");
    if (!b) return;
    share.photos = Boolean(b.dataset.photos);
    openShare();
  });
}

/** files, or null for the pasted text */
async function read(files) {
  if (share.busy || (files && !files.length)) return;
  const field = $("share-text");
  const here = () => field.isConnected && sheet.open; // still on this page
  const buttons = [...sheetBody.querySelectorAll(".sh-btns .btn")];
  const button = pressed(files ? "share-pick" : "share-read");
  const label = button.textContent;
  share.busy = true;
  buttons.forEach((b) => (b.disabled = true));
  button.textContent = "읽는 중…";
  try {
    await new Promise((done) => setTimeout(done, 30)); // the words above first
    const plan = await makePlan(files ? await readFiles(files) : { lists: [readText(share.text)], images: new Map() });
    if (!here()) return;
    dropPreview();
    share.plan = { ...plan, urls: new Map([...plan.files].map(([n, b]) => [n, URL.createObjectURL(b)])) };
    openPreview();
  } catch (error) {
    if (here()) toast(/[가-힣]/.test(error.message) ? error.message : "파일을 읽지 못했어요", 5000);
  } finally {
    share.busy = false;
    buttons.forEach((b) => (b.disabled = false));
    button.textContent = label;
    if ($("share-files")) $("share-files").value = ""; // the same file can be chosen again
  }
}
// photos of a preview nobody looks at any more
sheet.addEventListener("close", () => share.busy || dropPreview());

const pressed = (name) => sheetBody.querySelector(`[data-sheet="${name}"]`);
export const shareSheetActions = {
  share: () => openShare(),
  "share-open": () => openShare("manage"),
  "share-open-set": () => openShare("settings"),
  "share-open-data": () => openShare("data"),
  "share-back": () => (share.from === "settings" ? openSettings("ai") : share.from === "data" ? openSettings("data") : openManage()),
  "share-list": () => openManage(share.from === "manage" ? undefined : false),
  "share-file": () => exportFile(pressed("share-file")),
  "share-copy": () => copyText(),
  "share-read": () => read(null),
  "share-pick": () => $("share-files").click(),
  "share-apply": () => apply(pressed("share-apply")),
  "share-undo": undo,
};
