/**
 * Workout log app (index.html): puts the screens together. Tabs, first drawing, saving on leaving.
 * Everything is stored on the phone.
 * (Written for the Korean fork; not part of the original project.)
 */
import { dayKey } from "./calc.js";
import { placeCalendar, renderCalendar } from "./calendar/month.js";
import { loadAll } from "./media.js";
import { askToKeep } from "./store.js";
import { $, reloadIfChanged, setScreen, persist, render, setTab, state, view } from "./core.js";
import { retryGh, sendCalendar } from "./github-ui.js";
import { openSettings, updateSensorBadge } from "./settings.js";
import { renderHistory } from "./history.js";
import { renderWorkout } from "./workout-screens.js";
import { renderExerciseStats, renderStats } from "./stats.js";
import { finishEdit, tickElapsed } from "./workout-actions.js";
import { keepFocus, restoreFocus } from "./dock.js";
import { resumeRest } from "./rest.js";
// These listen as soon as they are loaded; the order is the order the listeners run in.
import "./sheet-events.js";
import "./calendar-tab.js";
import "./view-events.js";
import "./gestures.js";

const TITLES = { workout: "홈", history: "기록", calendar: "달력", stats: "통계", exercise: "종목별 기록" };

function showTab(tab) {
  if (state.editId) finishEdit(true);
  if (tab === "exercise" && state.tab === tab) state.statsEx = null; // tapped again: back to the list
  state.resultId = null;
  state.tab = tab;
  for (const b of $("tabs").children) {
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("title").textContent = TITLES[tab];
  render();
  window.scrollTo(0, 0);
}

let drawnDay = null;
function draw() {
  drawnDay = dayKey(Date.now());
  const renderers = { workout: renderWorkout, history: renderHistory, calendar: () => renderCalendar(state.data), stats: renderStats, exercise: renderExerciseStats };
  view.innerHTML = state.resultId ? renderWorkout() : renderers[state.tab]();
  document.body.classList.toggle("focusing", Boolean($("dock")));
  keepFocus();
  if (state.tab === "workout") tickElapsed();
  if (state.tab === "calendar") placeCalendar();
}
setScreen({ draw, showTab });

// ---- wiring -------------------------------------------------------------------
$("tabs").addEventListener("click", (event) => {
  const b = event.target.closest("[data-tab]");
  if (b) setTab(b.dataset.tab);
});
$("btn-settings").addEventListener("click", () => openSettings("list"));
updateSensorBadge();

// save right away when leaving the page
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    persist(true);
    sendCalendar();
  } else {
    if (reloadIfChanged() || dayKey(Date.now()) !== drawnDay) render(); // "오늘" may be yesterday by now
    retryGh();
  }
});
// a set saved on the camera or sensor page: back (the page is brought back as it was), or a second tab
window.addEventListener("pageshow", (event) => event.persisted && reloadIfChanged() && render());
window.addEventListener("storage", () => reloadIfChanged() && render());

askToKeep().then((kept) => (state.persisted = kept));
state.pickPart = state.data.settings.lastPick || null;
restoreFocus();
setTab("workout");
resumeRest();
loadAll().then(render); // the user's own pictures, then draw again with them
