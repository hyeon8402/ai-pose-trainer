/**
 * Muscle fatigue map (3D or picture) and what one muscle needs to recover.
 */
import { bodyMapSvg, fatigueColor } from "./body.js";
import { FATIGUE, muscleFatigue } from "./calc.js";
import { MUSCLES } from "./catalog.js";
import { $, DOW, esc, exList, exName, render, state } from "./core.js";

/** The fatigue map in 3D (the default), unless the phone can't or the user picked a picture. */
const is3d = () => (state.data.settings.bodyStyle ?? "3d") === "3d" && !state.no3d;
const fatigueNow = () => muscleFatigue(state.data.workouts, Date.now() + state.st.fatigueAt * 3600 * 1000, exList());
const MAP3D = "./body3d.js";
function attach3d(fatigue) {
  requestAnimationFrame(async () => {
    const host = $("map3d-host");
    if (!host) return;
    const current = () => host.isConnected && host === $("map3d-host");
    const toPicture = () => {
      state.no3d = true; // stays on the picture for this visit
      host.querySelector(".map3d-loading")?.remove();
    };
    try {
      const mod = await import(MAP3D);
      if (!current()) return;
      const ok = await mod.mount3d(host, fatigue, {
        picked: state.pickedMuscle,
        onPick: (m) => {
          state.pickedMuscle = m;
          const f = fatigueNow();
          const at = Date.now() + state.st.fatigueAt * 3600 * 1000;
          const el = $("fatigue-detail");
          if (el && f[m]) el.innerHTML = muscleDetail(m, f[m], at);
          showBubble(m, f[m], at);
          mod.recolor3d(f, m);
        },
        onClear: () => {
          state.pickedMuscle = null;
          const el = $("fatigue-detail");
          if (el) el.innerHTML = fatigueHint();
          showBubble(null);
          mod.recolor3d(fatigueNow(), null);
        },
      });
      if (!current()) return;
      if (!ok) return toPicture();
      // the slider may have moved while the model loaded: colour for what is on screen now
      mod.recolor3d(fatigueNow(), state.pickedMuscle ?? null);
      host.addEventListener("map3d-lost", () => {
        state.no3d = true;
        render();
      }, { once: true });
    } catch (e) {
      console.warn("3D map failed", e);
      if (current()) toPicture();
    }
  });
}

/** The answer next to the picture: the details under it are below the screen's edge on a phone. */
const bubble = (m, f, at) => `<b>${MUSCLES[m].name} ${Math.round(f.percent)}%</b><span>${recoverText(f, at)}</span>`;
function showBubble(m, f, at) {
  const el = $("map-bubble");
  if (!el) return;
  el.hidden = !m || !f;
  if (m && f) el.innerHTML = bubble(m, f, at);
}

const fatigueHint = () =>
  `<span class="muted small-text">${state.data.workouts.length ? "그림에서 부위를 누르면 자세히 볼 수 있어요" : "운동 기록을 쌓으면 부위별 부하가 색으로 표시돼요"}</span>`;

export function fatigueCard() {
  const st = state.st;
  const at = Date.now() + st.fatigueAt * 3600 * 1000;
  const fatigue = muscleFatigue(state.data.workouts, at, exList());
  if (is3d()) attach3d(fatigue);
  const picked = state.pickedMuscle && fatigue[state.pickedMuscle];
  const d = new Date(at);
  const label = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]}) ${d.getHours()}시`;
  const list = Object.entries(fatigue).sort((a, b) => b[1].percent - a[1].percent);
  return `
  <section class="card">
    <h2>근육 피로도</h2>
    <div class="map-box"><div class="map-bubble" id="map-bubble" role="status" ${picked ? "" : "hidden"}>${picked ? bubble(state.pickedMuscle, picked, at) : ""}</div>
    ${is3d() ? `<div id="fatigue-map" class="map3d"><div class="map3d-host" id="map3d-host">${bodyMapSvg(fatigue, "photo")}<span class="map3d-loading">3D 불러오는 중…</span></div><p class="map3d-hint">옆으로 밀어 돌리기 · 두 번 탭하면 그 부위 확대 · 부위를 누르면 자세히</p></div>` : `<div id="fatigue-map">${bodyMapSvg(fatigue, state.data.settings.bodyStyle)}</div>`}</div>
    <div class="fatigue-legend">${[["낮음", 10], ["보통", 40], ["높음", 70], ["매우 높음", 95]]
      .map(([t, p]) => `<span><i style="background:${fatigueColor(p)}"></i>${t}</span>`)
      .join("")}<span><i class="none"></i>색 없음 · 5% 미만</span></div>
    <p class="time-label"><b id="fatigue-when">${label}</b> <span class="muted small-text" id="fatigue-rel">${relText(st.fatigueAt)}</span></p>
    <input type="range" class="time-slider" id="fatigue-time" min="-168" max="72" step="1" value="${st.fatigueAt}" aria-label="피로도를 볼 시간">
    <div class="row between small-text muted"><span>7일 전</span><button class="btn small" type="button" data-st="fatigueAt" data-v="0">지금</button><span>3일 뒤</span></div>
    <div id="fatigue-detail">${picked
      ? muscleDetail(state.pickedMuscle, picked, at)
      : fatigueHint()}</div>
    <details class="tips"><summary>부위별 상태</summary>
      <div class="bars" id="fatigue-bars">${fatigueBars(list)}</div>
      <p class="legend">최근 7일 세트로 계산한 추정치예요. 큰 근육은 약 30시간, 작은 근육은 약 26시간마다 피로가 절반으로 줄어든다고 보고(한계까지 한 세트는 더 천천히), 주 근육은 1세트, 보조 근육은 0.5세트로 세요. 힘든 세트 8개를 방금 했으면 100%예요. RIR이 낮을수록(힘들게 할수록) 더 쌓이고, RIR을 안 적으면 최근 3개월 최고 기록과 무게·횟수를 비교해서 가벼운 세트는 적게 세고, 비교할 기록이 없으면 RIR 2로 봐요. 한계까지 했는지는 알 수 없으니 RIR 0이나 세트 타입 '실패'로 적어 주세요. 18시간 안에 쓴 부위는 낮게 나와도 '회복됨' 대신 '가볍게 씀'으로 보여요. 실제 회복은 잠·식사·컨디션에 따라 달라요.</p>
    </details>
  </section>`;
}
const relText = (h) => (h === 0 ? "지금" : h < 0 ? `${-h >= 24 ? `${Math.floor(-h / 24)}일 ` : ""}${-h % 24 ? `${-h % 24}시간 ` : ""}전` : `${h >= 24 ? `${Math.floor(h / 24)}일 ` : ""}${h % 24 ? `${h % 24}시간 ` : ""}뒤 (예상)`);
const fatigueBars = (list) =>
  list
    .map(([m, f]) => `<div class="bar-row"><span>${MUSCLES[m].name}</span><div class="bar"><div style="width:${Math.min(100, f.percent)}%;background:${fatigueColor(f.percent)}"></div></div><b>${Math.round(f.percent)}%</b></div>`)
    .join("");

/** Moving the time slider: redraw only the map and labels (keeps the slider under the finger). */
export function onFatigueTime(hours) {
  state.st.fatigueAt = hours;
  const at = Date.now() + hours * 3600 * 1000;
  const fatigue = muscleFatigue(state.data.workouts, at, exList());
  const d = new Date(at);
  if (is3d() && $("map3d-host")?.classList.contains("ready")) {
    import(MAP3D).then((b) => b.recolor3d(fatigue));
  } else if (state.data.settings.bodyStyle === "drawing") {
    $("fatigue-map").innerHTML = bodyMapSvg(fatigue, "drawing");
  } else {
    // photo: only recolour, so the picture does not flicker while dragging
    $("fatigue-map").querySelectorAll("[data-muscle]").forEach((el) => {
      const percent = fatigue[el.dataset.muscle]?.percent ?? 0;
      el.setAttribute("fill", percent < 5 ? "transparent" : fatigueColor(percent));
    });
  }
  $("fatigue-when").textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]}) ${d.getHours()}시`;
  $("fatigue-rel").textContent = relText(hours);
  $("fatigue-bars").innerHTML = fatigueBars(Object.entries(fatigue).sort((a, b) => b[1].percent - a[1].percent));
  const picked = state.pickedMuscle && fatigue[state.pickedMuscle];
  if (picked) $("fatigue-detail").innerHTML = muscleDetail(state.pickedMuscle, picked, at);
  showBubble(picked ? state.pickedMuscle : null, picked, at);
}

function recoverText(f, at = Date.now()) {
  if (f.percent < FATIGUE.recoveredBelow) {
    if (f.lastAt && at - f.lastAt < FATIGUE.recentHours * 3600e3) return "가볍게 씀 (최근)";
    return f.percent < 5 ? "거의 안 씀" : "회복됨";
  }
  const h = Math.ceil(f.hoursToRecover);
  return h >= 24 ? `약 ${Math.floor(h / 24)}일 ${h % 24}시간 뒤 회복` : `약 ${h}시간 뒤 회복`;
}

/** Tapped muscle: %, state, which exercises made it, and how many sets had no RIR. */
function muscleDetail(m, f, at) {
  const total = Object.values(f.sources || {}).reduce((a, b) => a + b, 0);
  const src = Object.entries(f.sources || {}).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([id, v]) => `<span class="chip">${esc(exName(id))} ${total ? Math.round((v / total) * 100) : 0}%</span>`).join("");
  return `<div class="row between"><b>${MUSCLES[m].name}</b><span>${Math.round(f.percent)}% · ${recoverText(f, at)}</span></div>
    ${src ? `<div class="chips-line">${src}</div>` : ""}
    ${f.noRir ? `<span class="muted small-text">${f.guessed ? `RIR을 안 적은 세트 ${f.guessed}개는 최고 기록과 비교해 짐작했어요` : `RIR을 안 적은 세트 ${f.noRir}개는 RIR 2로 계산했어요`}</span>` : ""}`;
}
