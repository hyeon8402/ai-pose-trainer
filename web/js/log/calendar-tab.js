/**
 * Connects the calendar tab (calendar.js) to the log's data, sheet and backup.
 */
import { initCalendar } from "./calendar.js";
import { closeSheet, guardSheet, leaveSheet, openSheet, persist, render, setTab, sheetBody, state, toast, view } from "./core.js";
import { calendarBackup } from "./github-ui.js";

initCalendar({
  view,
  sheetBody,
  openSheet,
  closeSheet,
  toast,
  guard: guardSheet,
  leave: leaveSheet,
  data: () => state.data,
  changed(saved = true) {
    if (saved) {
      persist(true);
      calendarBackup();
    }
    render();
  },
  openRecords(day) {
    state.calDay = day;
    state.calMonth = new Date(`${day.slice(0, 7)}-01T00:00`).getTime();
    setTab("history");
  },
});
