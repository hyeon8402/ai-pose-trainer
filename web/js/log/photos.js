/**
 * Body photos on the calendar (눈바디): the day's card, the big view and the two-day
 * comparison. (Written for the Korean fork.)
 *
 * What is kept: data.days[day].photos = [{ id, at }] in the log, and the picture itself in
 * the media store as "d:<id>". Pictures are redrawn at most 1080 px long before they are
 * kept, which also drops what the camera wrote into the file (place, phone model).
 */
import { MAX_DAY_PHOTOS, addDayPhoto, bodyOn, dayPhotos, newId, photoDays, removeDayPhoto } from "./store.js";
import { deleteMedia, mediaUrl, putMedia } from "./media.js";
import { askConfirm } from "../ask.js";

const LONG_SIDE = 1080;
const QUALITY = 0.8;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const at0 = (day) => new Date(`${day}T00:00`);
const dayLabel = (day) => `${at0(day).getFullYear()}. ${at0(day).getMonth() + 1}. ${at0(day).getDate()} (${WEEK[at0(day).getDay()]})`;
const shortLabel = (day) => `${day.slice(2, 4)}.${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`;
const kgText = (n) => `${Math.round(n * 10) / 10}kg`;

/** A smaller JPEG of a photo. Throws when the picture cannot be read (never keeps the original). */
export async function shrinkBodyPhoto(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", QUALITY));
  if (!blob) throw new Error("no picture");
  return blob;
}

const img = (id, alt) => {
  const url = mediaUrl(`d:${id}`);
  return url ? `<img src="${url}" alt="${alt}">` : `<span class="photo-gone">사진 없음</span>`;
};

/** The card under the calendar for one day ("" for days to come). */
export function photoCard(data, day, today, label) {
  if (day > today) return "";
  const list = dayPhotos(data, day);
  const room = MAX_DAY_PHOTOS - list.length;
  return `
  <section class="card photo-card">
    <div class="row between"><h2>눈바디 <span class="muted small-text">${label}${list.length ? ` · ${list.length}/${MAX_DAY_PHOTOS}` : ""}</span></h2>
      ${photoDays(data).length > 1 ? `<button class="btn small" type="button" data-photo-compare="${day}">비교</button>` : ""}</div>
    ${list.length ? `<div class="photo-row">${list.map((p, i) => `<button type="button" class="photo-thumb" data-photo-open="${p.id}" data-photo-day="${day}" aria-label="사진 ${i + 1} 크게 보기">${img(p.id, "")}</button>`).join("")}</div>` : ""}
    ${room > 0
      ? `<div class="photo-add">
      <label class="btn">사진 찍기<input type="file" accept="image/*" capture="user" data-photo-add="${day}"></label>
      <label class="btn">앨범에서 고르기<input type="file" accept="image/*" multiple data-photo-add="${day}"></label>
    </div>`
      : `<p class="muted small-text">하루 ${MAX_DAY_PHOTOS}장까지 넣을 수 있어요</p>`}
  </section>`;
}

/** Shrink and keep the chosen pictures. Returns { added, failed, over }. */
export async function addPhotos(getData, day, files) {
  const out = { added: 0, failed: 0, over: 0 };
  for (const file of files) {
    if (dayPhotos(getData(), day).length >= MAX_DAY_PHOTOS) {
      out.over += 1;
      continue;
    }
    const id = newId();
    try {
      await putMedia(`d:${id}`, await shrinkBodyPhoto(file));
    } catch (_error) {
      out.failed += 1;
      continue;
    }
    // the picture first, then the note of it: a note never points at a picture that failed
    if (addDayPhoto(getData(), day, id)) out.added += 1;
    else await deleteMedia(`d:${id}`);
  }
  return out;
}

function dialog(cls, label) {
  const d = document.createElement("dialog");
  d.className = `photo-dialog ${cls}`;
  d.setAttribute("aria-label", label);
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  return d;
}

/** One photo, full screen; the day's others are a tap on the dots or ‹ › away. */
export function openPhoto(data, day, id, { onChange }) {
  const d = dialog("photo-view", "눈바디 사진");
  let now = id;
  const draw = () => {
    const list = dayPhotos(data, day);
    const i = Math.max(0, list.findIndex((p) => p.id === now));
    now = list[i].id;
    const b = bodyOn(data, day).entry;
    d.innerHTML = `
      <div class="photo-top"><button class="btn small" type="button" data-p="close" aria-label="닫기">✕</button>
        <div class="grow"><b>${dayLabel(day)}</b><small>${[b?.kg ? `체중 ${kgText(b.kg)}` : "", b?.smm ? `골격근 ${kgText(b.smm)}` : ""].filter(Boolean).join(" · ") || "몸 기록 없음"}</small></div>
        <button class="btn small photo-del" type="button" data-p="del">지우기</button></div>
      <div class="photo-stage">${img(now, `${dayLabel(day)} 사진 ${i + 1}`)}</div>
      <div class="photo-bottom">
        ${list.length > 1 ? `<button class="btn" type="button" data-p="prev" aria-label="앞 사진" ${i === 0 ? "disabled" : ""}>‹</button><span class="photo-count">${i + 1} / ${list.length}</span><button class="btn" type="button" data-p="next" aria-label="다음 사진" ${i === list.length - 1 ? "disabled" : ""}>›</button>` : ""}
        ${photoDays(data).length > 1 ? `<button class="btn primary grow" type="button" data-p="compare">다른 날과 비교</button>` : ""}
      </div>`;
  };
  d.addEventListener("click", async (e) => {
    const p = e.target.closest("[data-p]")?.dataset.p;
    const list = dayPhotos(data, day);
    const i = list.findIndex((x) => x.id === now);
    if (p === "close") d.close();
    else if (p === "prev" || p === "next") {
      now = list[i + (p === "next" ? 1 : -1)]?.id ?? now;
      draw();
    } else if (p === "compare") {
      d.close();
      openCompare(data, day, now);
    } else if (p === "del") {
      if (!(await askConfirm("이 사진을 지울까요?"))) return;
      const next = (list[i + 1] || list[i - 1])?.id;
      removeDayPhoto(data, day, now);
      await deleteMedia(`d:${now}`).catch(() => {});
      onChange();
      if (!next) return d.close();
      now = next;
      draw();
    }
  });
  draw();
  d.showModal();
}

/**
 * Two photos side by side: the oldest one and the chosen day's at first. Tap a side to pick
 * it, then a picture in the strip below to put it there. The earlier day is always left.
 */
export function openCompare(data, day, id) {
  const all = photoDays(data).flatMap((k) => dayPhotos(data, k).map((p) => ({ day: k, id: p.id })));
  const d = dialog("photo-compare", "눈바디 비교");
  let right = all.find((p) => p.id === id) || all.findLast((p) => p.day === day) || all.at(-1);
  let left = all.find((p) => p.day !== right.day);
  let side = "left";
  const order = () => {
    if (left.day > right.day) {
      [left, right] = [right, left];
      side = side === "left" ? "right" : "left";
    }
  };
  const draw = (scroll = false) => {
    order();
    const was = d.querySelector(".photo-strip")?.scrollLeft ?? 0;
    const [a, b] = [bodyOn(data, left.day).entry, bodyOn(data, right.day).entry];
    const diff = (key, name) => {
      if (!a?.[key] || !b?.[key]) return "";
      const v = Math.round((b[key] - a[key]) * 10) / 10;
      return `<span>${name} <b>${v > 0 ? "+" : v < 0 ? "−" : "±"}${kgText(Math.abs(v))}</b></span>`;
    };
    const days = Math.round((at0(right.day) - at0(left.day)) / 864e5);
    const pane = (p, which, body) => `<button type="button" class="photo-pane ${side === which ? "on" : ""}" data-side="${which}" aria-pressed="${side === which}" aria-label="${which === "left" ? "왼쪽" : "오른쪽"} 사진 바꾸기">
        ${img(p.id, dayLabel(p.day))}<span class="photo-tag"><b>${shortLabel(p.day)}</b>${body?.kg ? ` ${kgText(body.kg)}` : ""}</span></button>`;
    d.innerHTML = `
      <div class="photo-top"><button class="btn small" type="button" data-p="close" aria-label="닫기">✕</button>
        <div class="grow"><b>눈바디 비교</b><small>${days ? `${days}일 차이` : "같은 날"}</small></div></div>
      <div class="photo-pair">${pane(left, "left", a)}${pane(right, "right", b)}</div>
      <div class="photo-diff">${diff("kg", "체중") + diff("smm", "골격근") || `<span class="muted">두 날 모두 몸 기록이 있으면 변화가 나와요</span>`}</div>
      <p class="photo-hint">바꿀 쪽을 누른 다음 아래에서 사진을 고르세요</p>
      <div class="photo-strip">${all.map((p) => `<button type="button" class="${p.id === left.id || p.id === right.id ? "on" : ""}" data-pick="${p.id}" aria-label="${dayLabel(p.day)}">${img(p.id, "")}<small>${shortLabel(p.day)}</small></button>`).join("")}</div>`;
    const strip = d.querySelector(".photo-strip");
    strip.scrollLeft = scroll ? strip.scrollWidth : was;
  };
  d.addEventListener("click", (e) => {
    if (e.target.closest("[data-p=close]")) return d.close();
    const s = e.target.closest("[data-side]");
    if (s) {
      side = s.dataset.side;
      return draw();
    }
    const pick = e.target.closest("[data-pick]");
    if (!pick) return;
    const p = all.find((x) => x.id === pick.dataset.pick);
    if (p.id === (side === "left" ? right : left).id) return; // already on the other side
    if (side === "left") left = p;
    else right = p;
    draw();
  });
  draw();
  d.showModal();
  draw(true);
}
