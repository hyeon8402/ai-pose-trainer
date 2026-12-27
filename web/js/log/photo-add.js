/**
 * Adding body photos from the history tab.
 */
import { addPhotos } from "./photos.js";
import { $, persist, render, state, toast } from "./core.js";
import { ghAutoBackup } from "./github-ui.js";

export async function onPhotoAdd(input) {
  const day = input.dataset.photoAdd;
  const files = [...input.files];
  input.value = "";
  if (!files.length) return;
  toast("사진 용량을 줄이는 중...", 8000);
  const r = await addPhotos(() => state.data, day, files);
  persist(true);
  const typed = ["body-kg", "body-smm"].map((k) => [k, $(k)?.value]); // typed but not saved yet
  render();
  for (const [k, v] of typed) if (v && $(k)) $(k).value = v;
  toast(
    [r.added ? `사진 ${r.added}장을 넣었어요` : "", r.over ? `하루 3장까지라 ${r.over}장은 뺐어요` : "", r.failed ? `${r.failed}장은 저장하지 못했어요` : ""].filter(Boolean).join(" · "),
    r.over || r.failed ? 4500 : 2500,
  );
  if (r.added) ghAutoBackup("눈바디 사진");
}
