/**
 * Wheel picker: drag up or down to choose minutes and seconds.
 */
import { sheetBody, toast } from "./core.js";

// ---- wheel picker (drag up/down to choose minutes and seconds) -----------------
const WHEEL_ITEM = 40; // px, must match .wheel > div height in css/log/
const MINUTES = Array.from({ length: 11 }, (_, i) => i); // 0..10
const SECONDS = Array.from({ length: 12 }, (_, i) => i * 5); // 0..55

function wheel(name, values, current, unit) {
  return `<div class="wheel-col"><div class="wheel" data-wheel="${name}" tabindex="0" role="listbox" aria-label="${unit}">
    ${values.map((v) => `<div data-value="${v}" role="option" ${v === current ? 'aria-selected="true" class="sel"' : ""}>${String(v).padStart(2, "0")}</div>`).join("")}
  </div><span class="wheel-unit">${unit}</span></div>`;
}

/** The wheel's values, with an exact value typed on the keypad (e.g. 33 s) slotted in. */
const withValue = (values, v) => (values.includes(v) ? values : [...values, v].sort((x, y) => x - y));

/** Minutes + seconds wheels for a duration. */
export function durationWheels(seconds) {
  const m = Math.min(MINUTES.at(-1), Math.floor(seconds / 60));
  const sec = seconds % 60;
  return `<div class="wheel-wrap">${wheel("min", MINUTES, m, "분")}${wheel("sec", withValue(SECONDS, sec), sec, "초")}</div>
    <p class="wheel-hint">가운데 숫자를 누르면 키패드로 입력해요</p>`;
}

/**
 * Make the wheels in the open sheet scrollable; onChange(totalSeconds) after each settle.
 * Tapping the number in the middle opens the phone's number pad for typing it instead.
 */
export function initWheels(onChange) {
  const wrap = sheetBody.querySelector(".wheel-wrap");
  const wheels = [...sheetBody.querySelectorAll("[data-wheel]")];
  const byName = (n) => wheels.find((w) => w.dataset.wheel === n);
  const value = (w) => Number(w.querySelector(".sel")?.dataset.value ?? 0);
  const total = () => value(byName("min")) * 60 + value(byName("sec"));
  const itemsOf = (w) => [...w.children];
  const pick = (w, index) => {
    itemsOf(w).forEach((item, i) => {
      item.classList.toggle("sel", i === index);
      if (i === index) item.setAttribute("aria-selected", "true");
      else item.removeAttribute("aria-selected");
    });
  };
  const indexAt = (w) => Math.max(0, Math.min(w.children.length - 1, Math.round(w.scrollTop / WHEEL_ITEM)));
  // The band sits on the middle of the wheels (where the chosen number snaps) and spans the
  // numbers + 분/초. Measured from the wheels' boxes, not from the moving numbers, so it never
  // jumps while a wheel is still settling.
  const align = () => {
    if (!wrap?.isConnected || !wheels.length) return;
    const wr = wrap.getBoundingClientRect();
    const r = wheels[0].getBoundingClientRect();
    wrap.style.setProperty("--band-y", `${(r.top + r.height / 2 - wr.top).toFixed(1)}px`);
    const parts = [...wrap.querySelectorAll(".wheel, .wheel-unit")].map((e) => e.getBoundingClientRect());
    const l = Math.min(...parts.map((p) => p.left)) - 14, rgt = Math.max(...parts.map((p) => p.right)) + 14;
    wrap.style.setProperty("--band-x", `${((l + rgt) / 2 - wr.left).toFixed(1)}px`);
    wrap.style.setProperty("--band-w", `${(rgt - l).toFixed(1)}px`);
  };
  const scrollToValue = (w, v, smooth) => {
    const i = itemsOf(w).findIndex((it) => Number(it.dataset.value) === v);
    if (i < 0) return;
    pick(w, i);
    w.scrollTo({ top: i * WHEEL_ITEM, behavior: smooth ? "smooth" : "auto" });
  };

  for (const w of wheels) {
    const start = Math.max(0, itemsOf(w).findIndex((i) => i.classList.contains("sel")));
    w.scrollTop = start * WHEEL_ITEM;
    let timer = null;
    const settle = () => {
      if (!w.isConnected) return; // the sheet changed before the wheel stopped
      pick(w, indexAt(w));
      align();
      onChange(total());
    };
    w.addEventListener("scroll", () => {
      pick(w, indexAt(w));
      clearTimeout(timer);
      timer = setTimeout(settle, 140);
    });
    // tap a number to jump to it; tap the chosen one to type it; arrow keys for keyboards
    w.addEventListener("click", (event) => {
      const item = event.target.closest("[data-value]");
      if (!item) return;
      if (item.classList.contains("sel")) return openPad(w.dataset.wheel);
      w.scrollTo({ top: itemsOf(w).indexOf(item) * WHEEL_ITEM, behavior: "smooth" });
    });
    w.addEventListener("keydown", (event) => {
      if (event.key === "Enter") return openPad(w.dataset.wheel);
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      w.scrollBy({ top: event.key === "ArrowUp" ? -WHEEL_ITEM : WHEEL_ITEM, behavior: "smooth" });
    });
  }
  requestAnimationFrame(align);
  setTimeout(align, 300); // after the sheet has finished opening

  // ---- number pad: two boxes over the band, 분 and 초 ----
  function openPad(focus) {
    if (!wrap || wrap.querySelector(".wheel-pad")) return;
    const t = total();
    const pad = document.createElement("form");
    pad.className = "wheel-pad";
    pad.innerHTML = `
      <input name="min" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" aria-label="분" value="${String(Math.floor(t / 60)).padStart(2, "0")}"><span>분</span>
      <input name="sec" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" aria-label="초" value="${String(t % 60).padStart(2, "0")}"><span>초</span>
      <button class="btn primary small" type="submit">확인</button>`;
    wrap.append(pad);
    wrap.classList.add("typing");
    const [mi, si] = pad.querySelectorAll("input");
    const first = focus === "sec" ? si : mi;
    first.focus();
    first.select();
    let closed = false;
    const close = (apply) => {
      if (closed) return;
      closed = true;
      if (apply) {
        const max = MINUTES.at(-1);
        let m = parseInt(mi.value || "0", 10) || 0;
        let sec = parseInt(si.value || "0", 10) || 0;
        m += Math.floor(sec / 60); // 90초 → 1분 30초
        sec %= 60;
        if (m > max) {
          toast(`최대 ${max}분까지 돼요`);
          m = max;
          sec = 0;
        }
        const sw = byName("sec");
        if (!itemsOf(sw).some((it) => Number(it.dataset.value) === sec)) {
          const vals = withValue(itemsOf(sw).map((it) => Number(it.dataset.value)), sec);
          sw.innerHTML = vals.map((v) => `<div data-value="${v}" role="option">${String(v).padStart(2, "0")}</div>`).join("");
        }
        scrollToValue(byName("min"), m, false);
        scrollToValue(sw, sec, false);
        onChange(total());
      }
      pad.remove();
      wrap.classList.remove("typing");
      setTimeout(align, 60);
    };
    mi.addEventListener("input", () => {
      mi.value = mi.value.replace(/\D/g, "");
      if (mi.value.length >= 2) {
        si.focus();
        si.select();
      }
    });
    si.addEventListener("input", () => (si.value = si.value.replace(/\D/g, "")));
    mi.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        si.focus();
        si.select();
      }
    });
    pad.addEventListener("submit", (e) => {
      e.preventDefault();
      close(true);
    });
    pad.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // keep the sheet open
        close(false);
      }
    });
    // tapping elsewhere (or the keyboard's 완료) keeps what was typed
    pad.addEventListener("focusout", () =>
      setTimeout(() => {
        if (!pad.contains(document.activeElement)) close(true);
      }, 0),
    );
  }
}
