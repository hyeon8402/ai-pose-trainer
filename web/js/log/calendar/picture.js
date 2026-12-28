/**
 * The month as a picture or a PDF, to print or send.
 */
import { isApp, saveFile } from "../../native.js";
import { SHIFTS, holidayOf, isWeekend, itemsOn, monthWeeks, shiftOn, weekBars } from "../plan.js";
import { DOW, besideText, monthText, red } from "./text.js";
import { app, pinch, ui } from "./shared.js";
import { barRows } from "./month.js";
import { head } from "./sheets.js";

/** In the app native.js turns this into the "저장하거나 보낼 곳" sheet; in Chrome it is a download. */
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** The page on the open sheet: drawn once, then sent, printed or looked at from here. */
let page = null; // { name, canvas, png, pdf } (png and pdf are promises, made once)
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

/**
 * The sheet opens at once and the drawn page itself is the preview. Packing it as a PNG takes
 * several times longer than drawing it, so that is done afterwards, while the page is looked at.
 */
export async function shareSheet() {
  const month = ui.month;
  app.openSheet(`${head(monthText(month), "저장하거나 보낼 한 장 (A4 가로)")}
    <div class="pl-paper"><canvas role="img" aria-label="${monthText(month)} 달력" width="${PAGE.w}" height="${PAGE.h}"></canvas></div>
    <p class="legend">두 손가락으로 확대해서 볼 수 있어요.</p>
    ${[["png", "그림"], ["pdf", "PDF"]].map(([kind, name]) => `<div class="pl-out" role="group" aria-label="${name}"><b>${name}</b>
      <button class="btn primary" type="button" data-pl="keep" data-kind="${kind}">저장</button><button class="btn" type="button" data-pl="send" data-kind="${kind}">보내기</button></div>`).join("")}`);
  const box = app.sheetBody.querySelector(".pl-paper");
  const pic = box.querySelector("canvas");
  let zoom = 1.35; // picture height ÷ box height
  const apply = (z) => {
    zoom = z;
    pic.style.height = `${box.clientHeight * z}px`;
  };
  apply(zoom);
  pinch(box, { get: () => zoom, apply, min: () => box.clientWidth / (box.clientHeight * (PAGE.w / PAGE.h)), max: 4 });
  page = { name: month, canvas: pic };
  const mine = page;
  await nextFrame(); // the sheet is on the screen first
  drawMonth(app.data(), month, pic);
  mine.drawn = true;
  await nextFrame();
  if (page === mine && pic.isConnected) pngOf(mine);
}

const pngOf = (p) => (p.png ??= blobOf(p.canvas, "image/png"));
const pdfOf = (p) => (p.pdf ??= monthPdf(p.canvas));

/** In Chrome: the phone's own share sheet when it takes files, else a download. */
async function sendFile(blob, name) {
  const files = [new File([blob], name, { type: blob.type })];
  if (isApp || !navigator.canShare?.({ files })) return download(blob, name);
  try {
    await navigator.share({ files });
  } catch (e) {
    if (e.name !== "AbortError") download(blob, name); // closed by hand: nothing to do
  }
}

/** 저장 · 보내기 of the picture or the PDF; the button says so while the file is being made. */
export async function takePage(button, how) {
  const { kind } = button.dataset;
  const p = page;
  if (!p?.drawn || button.disabled) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "준비 중…";
  try {
    const [blob, name] = kind === "pdf" ? [await pdfOf(p), `${p.name}-달력-인쇄용.pdf`] : [await pngOf(p), `${p.name}-달력.png`];
    if (how === "send") await sendFile(blob, name);
    else if (!(await saveFile(blob, name))) download(blob, name);
  } catch (e) {
    app.toast(`파일을 만들지 못했어요: ${e.message || e}`, 4000);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

const mix = (hex, k) => `rgb(${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * k)).join(",")})`;

const PAGE = { w: 2925, h: 2068 }; // A4 lying sideways at 250 dpi

/** The month on a white page of that size. */
function drawMonth(data, month, c) {
  const W = 2340; // drawn on this size, kept 1.25 times as fine
  const H = 1654;
  const M = 60;
  const g = c.getContext("2d");
  g.scale(1.25, 1.25);
  const font = (px, w = 600) => (g.font = `${w} ${px}px "Noto Sans KR", "Noto Sans CJK KR", system-ui, sans-serif`);
  const text = (s, x, y, { max = 1e4, color = "#16181d", align = "left" } = {}) => {
    let t = String(s);
    while (t.length > 1 && g.measureText(t).width > max) t = `${t.replace(/…$/, "").slice(0, -1)}…`;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(t, x, y);
    return g.measureText(t).width;
  };
  const box = (x, y, w, h, color, r = 8) => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, H);
  g.textBaseline = "middle";
  font(64, 800);
  text(monthText(month), W / 2, 82, { align: "center" });
  const weeks = monthWeeks(month);
  const cw = (W - 2 * M) / 7;
  const top = 200;
  const ch = (H - top - M) / weeks.length;
  g.fillStyle = "#e9ecf1";
  g.fillRect(M, 150, W - 2 * M, 50);
  font(28, 700);
  DOW.forEach((d, i) => text(d, M + cw * (i + 0.5), 176, { align: "center", color: i === 0 ? "#c62828" : i === 6 ? "#1e5fae" : "#333" }));
  const allBars = []; // drawn last, over the lines between the days
  weeks.forEach((week, wi) => {
    const { bars, ids } = weekBars(data, week);
    for (const b of bars) if (week[b.a].slice(0, 7) === month) allBars.push({ ...b, y: top + ch * wi + 62 + b.row * 38 });
    week.forEach((day, di) => {
      const x = M + cw * di;
      const y = top + ch * wi;
      const out = day.slice(0, 7) !== month;
      g.globalAlpha = out ? 0.35 : 1;
      font(36, 800);
      const left = x + 26 + text(Number(day.slice(8)), x + 14, y + 32, { color: red(day) ? "#c62828" : di === 6 ? "#1e5fae" : "#16181d" });
      if (out) return (g.globalAlpha = 1);
      const s = SHIFTS[shiftOn(data, day).key];
      let right = x + cw - 12;
      if (s || (isWeekend(day) && data.plan.turns.length)) {
        font(27, 800);
        box(right - 76, y + 12, 76, 40, s ? mix(s.color, 0.32) : "#d9dce2");
        text(s?.name ?? "미정", right - 38, y + 33, { align: "center", color: "#20242c" });
        right -= 88;
      }
      const hol = holidayOf(day);
      if (hol) {
        font(22, 700);
        text(hol, left, y + 34, { color: "#c62828", max: right - left });
      }
      let ty = y + 62;
      const rows = barRows(bars, di);
      const list = itemsOn(data, day).filter((e) => !ids[di].has(e.it.id));
      ty += rows * 38;
      // one line each: name and time; two when they do not fit side by side
      font(23, 600);
      const wide = (t) => g.measureText(t).width;
      const lines = list.map((e) => {
        const name = e.it.name + (e.note ? ` · ${e.note}` : "");
        const right = besideText(e);
        return { e, name, right, two: Boolean(right) && wide(name) + wide(right) + 12 > cw - 32 };
      });
      const end = y + ch - 4;
      let left2 = lines.length;
      for (const { e, name, right, two } of lines) {
        const h = two ? 60 : 34;
        const more = left2 > 1 ? 30 : 0; // room for "+n개 더" unless this is the last one
        if (ty + h + more > end && !(left2 === 1 && ty + h <= end)) break;
        g.globalAlpha = e.x ? 0.5 : 1;
        box(x + 8, ty, cw - 16, h, mix(e.it.color, 0.36));
        font(23, 600);
        const rw = right ? text(right, x + cw - 16, ty + (two ? 44 : 18), { align: "right" }) : 0;
        const tw = text(name, x + 16, ty + 18, { max: two ? cw - 32 : cw - 44 - rw });
        if (e.x) {
          g.fillStyle = "#16181d";
          g.fillRect(x + 16, ty + 17, tw, 2.5);
        }
        g.globalAlpha = 1;
        ty += h + 4;
        left2 -= 1;
      }
      if (left2) {
        font(22, 700);
        text(`+${left2}개 더`, x + 16, ty + 14, { color: "#5b6270" });
      }
    });
  });
  g.strokeStyle = "#b4bac4";
  g.lineWidth = 2;
  for (let i = 0; i <= 7; i++) g.strokeRect(M + cw * i, 150, 0, H - 150 - M);
  for (let i = 0; i <= weeks.length; i++) g.strokeRect(M, top + ch * i, W - 2 * M, 0);
  for (const b of allBars) {
    const x = M + cw * b.a + (b.start ? 8 : 0);
    const w = cw * (b.b - b.a + 1) - (b.start ? 8 : 0) - (b.end ? 8 : 0);
    g.fillStyle = mix(b.color, 0.45);
    g.beginPath();
    g.roundRect(x, b.y, w, 34, [b.start ? 8 : 0, b.end ? 8 : 0, b.end ? 8 : 0, b.start ? 8 : 0]);
    g.fill();
    font(24, 700);
    text(b.name, x + 10, b.y + 18, { max: w - 20 });
  }
}

const blobOf = (canvas, type, quality) => new Promise((r) => canvas.toBlob(r, type, quality));

/** The same page as a PDF of one A4 sheet lying sideways, so a printer app cannot turn or shrink it. */
async function monthPdf(c) {
  const jpeg = new Uint8Array(await (await blobOf(c, "image/jpeg", 0.95)).arrayBuffer());
  const [w, h] = [841.89, 595.28];
  const draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
  const objects = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`],
    [`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream"],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
  ];
  const parts = [];
  let at = 0;
  const put = (x) => {
    const b = typeof x === "string" ? new TextEncoder().encode(x) : x;
    parts.push(b);
    at += b.length;
  };
  put("%PDF-1.4\n");
  const starts = objects.map((o, i) => {
    const start = at;
    put(`${i + 1} 0 obj\n`);
    o.forEach(put);
    put("\nendobj\n");
    return start;
  });
  const xref = at;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
