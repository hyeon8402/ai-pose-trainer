/**
 * The AI model: loaded once, changed for a video (the big one) or by the switch.
 */
import { LandmarkFilter } from "../filter.js";
import { PoseDetector } from "../pose.js";
import { MODEL_KO } from "./text.js";
import { app, saveSetting } from "./state.js";
import { notify, renderControls, renderModel, setStatus } from "./ui.js";

/** The AI model, loaded once: two buttons pressed in a row share one load. */
let loadingDetector = null;
export async function ensureDetector() {
  if (app.detector) return app.detector;
  loadingDetector ??= PoseDetector.create(app.heavy ? "heavy" : "full", heavyProgress).finally(() => (loadingDetector = null));
  app.detector = await loadingDetector;
  return app.detector;
}

/** The app downloads the "heavy" model once, the first time it is used. */
function heavyProgress(part) {
  setStatus(`정확도 우선 모델을 폰에 받는 중... ${Math.round(part * 100)}% (처음 한 번만)`);
}

/** Switch the pose model if needed; returns the model actually in use. */
export async function ensureModel(name) {
  if (app.detector.modelName === name) return name;
  setStatus(name === "heavy" ? "정확도 우선 모델 불러오는 중... (처음엔 오래 걸려요)" : "기본 모델로 바꾸는 중...");
  try {
    await app.detector.useModel(name);
  } catch (_error) {
    notify(`${MODEL_KO[name]} 모델을 못 불러와서 ${MODEL_KO[app.detector.modelName]} 모델을 써요`, 5000);
  }
  return app.detector.modelName;
}

export async function toggleModel() {
  if (app.running || app.switching || !app.detector) return;
  const want = !app.heavy;
  app.switching = true;
  renderControls();
  setStatus(want ? "정확도 우선 모델 불러오는 중... (처음엔 오래 걸려요)" : "기본 모델로 바꾸는 중...");
  try {
    await app.detector.useModel(want ? "heavy" : "full");
    app.heavy = want;
    saveSetting("heavy-model", want ? "on" : "off");
    app.filter.reset();
    app.fps = 0; // measure the new model's speed from scratch
    notify(want ? "정확도 우선 모델로 바꿨어요. FPS를 확인해 보세요" : "기본 모델로 바꿨어요", 5000);
  } catch (_error) {
    notify("모델을 바꾸지 못했어요. 인터넷 연결을 확인해 주세요", 5000);
  } finally {
    app.switching = false;
    renderModel();
    renderControls();
    app.filter = new LandmarkFilter(); // bone lengths differ between the models
  }
}
