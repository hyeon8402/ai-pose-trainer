/**
 * A gym's equipment: which machines and dumbbells it has, with photos.
 */
import { GEAR_GROUPS, exercisesForGear } from "./catalog.js";
import { weightRange, weightRanges } from "./coach.js";
import { deleteMedia, mediaUrl, putMedia } from "./media.js";
import { FOLDER_SVG, ICON, esc, folderColor, toast } from "./core.js";
import { MACHINE_GEAR } from "./gyms.js";

/** Shrink a photo to at most 720 px on its long side as a JPEG (a machine photo, ~60–120 KB). */
export async function shrinkPhoto(file, max = 720) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob((b) => r(b || file), "image/jpeg", 0.8));
  } catch (_e) {
    return file;
  }
}

/**
 * "이 헬스장에 있는 기구": tick what the gym has, and (optional) note each machine — a photo and
 * its model name, e.g. "해머스트렝스 45도". Resolves { gear, machines, photos } or null.
 * The count on the button is how many built-in exercises that gear allows.
 */
export function askGear(f) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dialog gear-dialog";
    const sel = new Set(f.gear ?? ["body"]);
    const notes = Object.fromEntries(Object.entries(f.machines ?? {}).map(([g, m]) => [g, { name: m.name ?? "", photo: m.photo ? mediaUrl(`m:${f.id}:${g}`) : null }]));
    const photos = {}; // gear -> Blob (new) | null (removed)
    const dbs = new Set(f.dumbbells ?? []);
    const label = Object.fromEntries(GEAR_GROUPS.flatMap(([, items]) => items));
    const groupHtml = ([g, items]) => `<section class="gear-group" data-group="${esc(g)}"><b>${g} <span class="gear-count"></span></b><div>${items.map(([id, t]) => `<button type="button" class="gear-chip${sel.has(id) ? " on" : ""}" data-g="${id}" aria-pressed="${sel.has(id)}">${esc(t)}</button>`).join("")}</div></section>`;
    d.innerHTML = `<form method="dialog" class="gear-page">
      <header class="gear-top"><button type="button" class="gear-back ask-cancel" aria-label="뒤로">‹</button><h2>기구 선택</h2></header>
      <div class="gear-groups">
        <div class="gear-head"><span class="gear-tile" style="--fc:${esc(folderColor(f))}">${FOLDER_SVG}</span>
          <div><h3>${esc(f.name)}에 있는 기구</h3><p>고른 기구로 할 수 있는 운동을 폴더에 담아요. 담은 뒤에도 더하거나 뺄 수 있어요.</p></div></div>
        ${GEAR_GROUPS.map(groupHtml).join("")}
        <section class="db-notes" hidden><b>덤벨 무게 <small>(선택)</small></b><p>있는 무게를 적어 두면 AI 코치용 기록에 같이 들어가요.</p>
          <div class="db-fill"><input type="number" inputmode="decimal" class="db-from" placeholder="1" aria-label="시작 kg"><span>~</span><input type="number" inputmode="decimal" class="db-to" placeholder="10" aria-label="끝 kg"><span>kg,</span><input type="number" inputmode="decimal" class="db-step" placeholder="1" aria-label="간격 kg"><span>kg씩</span><button type="button" class="btn small db-add">채우기</button></div>
          <div class="db-chips"></div></section>
        <section class="machine-notes"><b>기계 사진·이름 <small>(선택)</small></b><p>헬스장마다 기계가 달라요. 사진과 이름을 남기면 운동할 때 보여요.</p><div class="mn-rows"></div></section>
      </div>
      <input type="file" accept="image/*" class="mn-file" hidden>
      <div class="ask-actions gear-foot"><button type="button" class="btn ask-cancel">${f.gear ? "취소" : "건너뛰기"}</button><button type="submit" class="btn primary ask-ok"></button></div>
    </form>`;
    document.body.append(d);
    const ok = d.querySelector(".ask-ok");
    const rows = () => {
      const list = [...sel].filter(MACHINE_GEAR);
      d.querySelector(".machine-notes").hidden = !list.length;
      d.querySelector(".mn-rows").innerHTML = list.map((g) => {
        const n = notes[g] ?? {};
        return `<div class="mn-row" data-g="${g}"><button type="button" class="mn-photo" aria-label="${esc(label[g])} 사진">${n.photo ? `<img src="${n.photo}" alt="">` : ICON.photo}</button>
          <label><small>${esc(label[g])}</small><input type="text" maxlength="40" placeholder="기계 이름 (예: 해머스트렝스)" value="${esc(n.name ?? "")}"></label>
          ${n.photo ? `<button type="button" class="mn-del" aria-label="사진 지우기">✕</button>` : ""}</div>`;
      }).join("");
    };
    const dbRows = () => {
      d.querySelector(".db-notes").hidden = !sel.has("dumbbell");
      const w = [...dbs].sort((a, b) => a - b);
      d.querySelector(".db-chips").innerHTML = w.length
        ? `${w.map((v) => `<button type="button" class="db-chip" data-kg="${v}" aria-label="${v}kg 빼기">${v}<i>✕</i></button>`).join("")}<span class="db-sum">${w.length}개 · ${esc(weightRanges(w))}</span><button type="button" class="db-clear">모두 지우기</button>`
        : `<span class="db-sum">예) 1~10kg 1kg씩 채우고, 12~40kg 2kg씩 한 번 더. 없는 무게는 눌러서 빼요.</span>`;
    };
    const sync = () => {
      dbRows();
      const n = exercisesForGear([...sel]).length;
      ok.textContent = `${n}종목 담기`;
      ok.disabled = !n && !f.gear;
      GEAR_GROUPS.forEach(([g, items], i) => {
        d.querySelectorAll(".gear-count")[i].textContent = `${items.filter(([id]) => sel.has(id)).length}/${items.length}`;
      });
    };
    d.querySelector(".gear-groups").addEventListener("input", (e) => {
      const row = e.target.closest(".mn-row");
      if (row) (notes[row.dataset.g] ??= {}).name = e.target.value;
    });
    let photoFor = null;
    d.querySelector(".gear-groups").addEventListener("click", (e) => {
      const chip = e.target.closest(".gear-chip");
      if (chip) {
        const id = chip.dataset.g;
        sel.has(id) ? sel.delete(id) : sel.add(id);
        chip.classList.toggle("on", sel.has(id));
        chip.setAttribute("aria-pressed", String(sel.has(id)));
        sync();
        if (MACHINE_GEAR(id)) rows();
        return;
      }
      if (e.target.closest(".db-add")) {
        const num = (c) => Number(d.querySelector(c).value || d.querySelector(c).placeholder);
        const add = weightRange(num(".db-from"), num(".db-to"), num(".db-step"));
        if (!add.length) return toast("시작·끝·간격을 확인해 주세요");
        add.forEach((v) => dbs.add(v));
        d.querySelector(".db-from").value = d.querySelector(".db-to").value = d.querySelector(".db-step").value = "";
        return dbRows();
      }
      const chipKg = e.target.closest(".db-chip");
      if (chipKg) {
        dbs.delete(Number(chipKg.dataset.kg));
        return dbRows();
      }
      if (e.target.closest(".db-clear")) {
        dbs.clear();
        return dbRows();
      }
      const row = e.target.closest(".mn-row");
      if (!row) return;
      if (e.target.closest(".mn-photo")) {
        photoFor = row.dataset.g;
        d.querySelector(".mn-file").click();
      } else if (e.target.closest(".mn-del")) {
        photos[row.dataset.g] = null;
        notes[row.dataset.g].photo = null;
        rows();
      }
    });
    d.querySelector(".mn-file").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file || !photoFor) return;
      const blob = await shrinkPhoto(file);
      photos[photoFor] = blob;
      (notes[photoFor] ??= {}).photo = URL.createObjectURL(blob);
      rows();
    });
    let result = null;
    d.querySelectorAll(".ask-cancel").forEach((b) => b.addEventListener("click", () => d.close()));
    d.querySelector("form").addEventListener("submit", () => {
      const machines = {};
      for (const g of [...sel].filter(MACHINE_GEAR)) {
        const n = notes[g] ?? {};
        const name = (n.name ?? "").trim().slice(0, 40);
        if (name || n.photo) machines[g] = { ...(name ? { name } : {}), ...(n.photo ? { photo: true } : {}) };
      }
      result = { gear: [...sel], machines, photos, dumbbells: sel.has("dumbbell") ? [...dbs].sort((a, b) => a - b) : [] };
    });
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    rows();
    sync();
    d.showModal();
  });
}

/** Store what askGear returned on the folder: machine notes, and the photos in media. */
export async function saveMachines(f, res) {
  for (const [g, blob] of Object.entries(res.photos)) {
    try {
      if (blob) await putMedia(`m:${f.id}:${g}`, blob);
      else await deleteMedia(`m:${f.id}:${g}`);
    } catch (_e) {
      toast("기계 사진을 저장하지 못했어요");
    }
  }
  for (const g of Object.keys(f.machines ?? {})) if (!res.machines[g] && mediaUrl(`m:${f.id}:${g}`)) await deleteMedia(`m:${f.id}:${g}`).catch(() => {});
  if (Object.keys(res.machines).length) f.machines = res.machines;
  else delete f.machines;
  if (res.dumbbells?.length) f.dumbbells = res.dumbbells;
  else delete f.dumbbells;
}
