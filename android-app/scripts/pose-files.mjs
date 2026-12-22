// Puts the body tracking (MediaPipe) into the APK, so the camera works without internet:
//   assets/pose/   vision_bundle.mjs, the wasm (SIMD: every phone since 2020; others use the
//                  internet as before), the "full" model, and files.json with sizes and SHA-256
// They stay out of web/ and out of app-files.json, so the site and the app's screen updates
// don't grow. "heavy" is only described in files.json: PoseFilesPlugin downloads it once.
//   node scripts/pose-files.mjs [outDir]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const lib = path.resolve(here, "../node_modules/@mediapipe/tasks-vision");
const out = path.resolve(process.argv[2] || path.join(here, "../android/app/src/main/assets/pose"));
const url = (m) => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${m}/float16/1/pose_landmarker_${m}.task`;
// what these files must be: a changed file stops the build
const SHA256 = {
  full: "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1", // 9.4 MB
  heavy: "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b", // 30.7 MB
};

const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
async function model(name) {
  const r = await fetch(url(name));
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const data = Buffer.from(await r.arrayBuffer());
  const got = sha256(data);
  console.log(`${name}: ${data.length} bytes, sha256 ${got}`);
  if (SHA256[name] !== got) throw new Error(`${name}: not the expected file (${SHA256[name]})`);
  return data;
}

const [full, heavy] = await Promise.all([model("full"), model("heavy")]);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const files = [
  ["vision_bundle.mjs", fs.readFileSync(path.join(lib, "vision_bundle.mjs"))],
  ["vision_wasm_internal.js", fs.readFileSync(path.join(lib, "wasm/vision_wasm_internal.js"))],
  ["vision_wasm_internal.wasm", fs.readFileSync(path.join(lib, "wasm/vision_wasm_internal.wasm"))],
  ["pose_landmarker_full.task", full],
].map(([name, data]) => {
  fs.writeFileSync(path.join(out, name), data);
  return { name, size: data.length, sha256: sha256(data) };
});
const { version } = JSON.parse(fs.readFileSync(path.join(lib, "package.json"), "utf8"));
const id = sha256(JSON.stringify(files)).slice(0, 12);
fs.writeFileSync(path.join(out, "files.json"), JSON.stringify({ version, id, files, heavy: { name: "pose_landmarker_heavy.task", url: url("heavy"), size: heavy.length, sha256: sha256(heavy) } }, null, 1));
console.log(`${out}: ${(files.reduce((n, f) => n + f.size, 0) / 1048576).toFixed(1)} MB, tasks-vision ${version}`);
