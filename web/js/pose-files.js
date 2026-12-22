// Where the pose tracker (library, wasm, models) is loaded from.
//
//   in the app   the copies on the phone, no internet needed (PoseFilesPlugin, app-9 and later):
//                "full" came with the app; "heavy" is downloaded once, the first time it is used
//   otherwise    the internet, as before — also when the phone's copy can't be used

const P = () => globalThis.Capacitor?.Plugins?.PoseFiles;
const toUrl = (path) => globalThis.Capacitor.convertFileSrc(path);

/** The phone's copy of the library, or null: { base, full, heavy } (addresses; heavy "" if not there yet). */
export async function phoneCopy(version) {
  if (!globalThis.Capacitor?.isNativePlatform?.() || !P()) return null;
  try {
    const r = await P().prepare();
    if (r.version !== version) return null; // newer screens in an older app: a model must match its library
    const base = toUrl(r.dir);
    return { base, full: `${base}/pose_landmarker_full.task`, heavy: r.heavy ? toUrl(r.heavy) : "" };
  } catch (error) {
    console.warn("pose files", error);
    return null;
  }
}

/** The address of the phone's own "heavy" model, downloading it first if needed; "" when that fails. */
export async function phoneHeavy(onProgress = () => {}) {
  let listener = null;
  try {
    listener = await P().addListener("progress", (p) => p.total > 0 && onProgress(p.received / p.total));
    const { path } = await P().heavy();
    return toUrl(path);
  } catch (error) {
    console.warn("heavy model", error);
    return "";
  } finally {
    listener?.remove?.();
  }
}
