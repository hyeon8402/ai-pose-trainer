/**
 * Sheet buttons (data-sheet="…") of the settings, backup and AI coach pages.
 */
import { askConfirm } from "../ask.js";
import { dayKey } from "./calc.js";
import { $, state, toast } from "./core.js";
import { forgetGh } from "./ghbackup.js";
import { ghAutoBackup, ghConnect, renderGhBox } from "./github-ui.js";
import { exportBackup, ghRestoreList, wipeAll } from "./restore.js";
import { coachText, openSettings } from "./settings.js";

export const settingsSheetActions = {
  export: exportBackup,
  "gh-connect": ghConnect,
  "gh-open": () => {
    state.ghOpen = true;
    renderGhBox();
  },
  "gh-push": () => ghAutoBackup("직접 백업", { loud: true }),
  "gh-restore": ghRestoreList,
  "gh-off": async () => {
    if (!(await askConfirm("이 폰에서 GitHub 연결을 끊을까요? 저장소에 있는 백업은 그대로 남아요."))) return;
    forgetGh();
    renderGhBox();
    toast("연결을 끊었어요");
  },
  settings: () => openSettings("list"),
  "set-rest": () => openSettings("rest"),
  "set-me": () => openSettings("me"),
  "set-data": () => openSettings("data"),
  "set-ai": () => openSettings("ai"),
  "set-coach": () => openSettings("coach"),
  "coach-export": () => {
    const text = coachText();
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `AI코치-운동기록-${dayKey(Date.now())}.md`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast("파일을 만들었어요. AI 채팅에 올리면 돼요");
  },
  "coach-copy": async () => {
    try {
      await navigator.clipboard.writeText(coachText());
      toast("복사했어요. AI 채팅에 붙여 넣으면 돼요");
    } catch (_e) {
      toast("복사하지 못했어요. 파일로 내보내기를 써 주세요");
    }
  },
  "set-app": () => openSettings("app"),
  import: () => $("import-file").click(),
  "wipe": wipeAll,
};
