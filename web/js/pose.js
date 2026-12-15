/**
 * Webcam frame -> body landmarks, using MediaPipe's PoseLandmarker (Tasks Vision for the web).
 * Runs entirely in the browser: video frames never leave the device.
 *
 * The library is loaded on demand (not at page load), so the page still opens and can show
 * a helpful message when the download fails, e.g. offline on the very first visit.
 * The library version is pinned: change VERSION below to upgrade.
 */
const VERSION = "0.10.21";
const LIBRARY_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
// "full" is more accurate than "lite" and still runs in real time on recent phones.
// "heavy" is the most accurate but much slower: it is an option, not the default.
// If the chosen model cannot be loaded, the detector falls back to the next one.
const MODEL_BASE = "https://storage.googleapis.com/mediapipe-models/pose_landmarker";
export const MODELS = {
  heavy: `${MODEL_BASE}/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`,
  full: `${MODEL_BASE}/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
  lite: `${MODEL_BASE}/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
};

export class PoseDetector {
  constructor(library, fileset) {
    this.library = library; // the loaded MediaPipe module
    this.fileset = fileset;
    this.landmarker = null;
    this.delegate = null; // "GPU" or "CPU"
    this.modelName = null; // "heavy", "full" or "lite"
    this._lastTimestamp = -1;
    this._switching = false;
  }

  /** Download and start the pose model (needs the internet the first time). */
  static async create(preferred = "full") {
    const library = await import(`${LIBRARY_URL}/vision_bundle.mjs`);
    const fileset = await library.FilesetResolver.forVisionTasks(`${LIBRARY_URL}/wasm`);
    const detector = new PoseDetector(library, fileset);
    const order = preferred === "heavy" ? ["heavy", "full", "lite"] : ["full", "lite"];
    let lastError = null;
    for (const name of order) {
      try {
        await detector.useModel(name);
        return detector;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  /**
   * Switch to another model. On failure the current model keeps running and the error
   * is thrown, so the caller can tell the user.
   */
  async useModel(name) {
    const url = MODELS[name];
    if (!url) throw new Error(`unknown model ${name}`);
    let lastError = null;
    for (const delegate of ["GPU", "CPU"]) {
      try {
        const landmarker = await this._make(delegate, url);
        const old = this.landmarker;
        Object.assign(this, { landmarker, delegate, model: url, modelName: name });
        if (old && old.close) {
          try {
            old.close();
          } catch (_error) {
            /* already closed */
          }
        }
        return;
      } catch (error) {
        lastError = error; // GPU is not available everywhere: fall back to CPU
      }
    }
    throw lastError;
  }

  _make(delegate, model = this.model) {
    return this.library.PoseLandmarker.createFromOptions(this.fileset, {
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }

  /**
   * Returns 33 [x, y, visibility, wx, wy, wz] landmarks (pixels for drawing, then MediaPipe's
   * 3D world coordinates in metres for camera-independent joint angles), or null when
   * nobody is detected.
   */
  detect(video, nowMs) {
    if (!this.landmarker) return null;
    const timestamp = Math.max(Math.round(nowMs), this._lastTimestamp + 1); // must increase
    this._lastTimestamp = timestamp;

    let result;
    try {
      result = this.landmarker.detectForVideo(video, timestamp);
    } catch (error) {
      this._fallbackToCpu();
      return null;
    }
    const pose = result && result.landmarks && result.landmarks[0];
    if (!pose) return null;
    const world = result.worldLandmarks && result.worldLandmarks[0];
    const w = video.videoWidth;
    const h = video.videoHeight;
    return pose.map((p, i) => {
      const point = [p.x * w, p.y * h, p.visibility ?? 1];
      const q = world && world[i];
      if (q) point.push(q.x, q.y, q.z);
      return point;
    });
  }

  /** Some phones fail on the GPU at the first frame: silently switch to the CPU. */
  _fallbackToCpu() {
    if (this.delegate !== "GPU" || this._switching) return;
    this._switching = true;
    this._make("CPU")
      .then((landmarker) => {
        this.landmarker = landmarker;
        this.delegate = "CPU";
      })
      .catch(() => {})
      .finally(() => {
        this._switching = false;
      });
  }
}