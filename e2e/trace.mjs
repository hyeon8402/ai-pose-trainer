// node e2e/trace.mjs <json[.gz]> W H "Exercise" [step]  — counter's angle, stage, thresholds over time
import fs from "node:fs"; import zlib from "node:zlib";
import { LandmarkFilter } from "../web/js/filter.js"; import { EXERCISES } from "../web/js/exercises.js";
const [file, W, H, name = "Squat", step = 6] = process.argv.slice(2);
const buf = fs.readFileSync(file);
const frames = JSON.parse(file.endsWith(".gz") ? zlib.gunzipSync(buf).toString() : buf.toString());
const f = new LandmarkFilter(); const c = new EXERCISES[name](); c.setUp(null);
let j = 0; const out = [];
for (let i = 0; i <= Math.floor(frames.at(-1).t * 30); i++) {
  const t = i / 30;
  while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
  const fr = frames[j];
  const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * +W, y * +H, v, ...fr.w[k]]) : null;
  const s = c.update(f.apply(raw, 100 + t), 100 + t);
  if (i % +step === 0) { const th = c.thresholds(); out.push(`${t.toFixed(1)}:${s?.angle == null ? "-" : Math.round(s.angle)}${s?.stage === "down" ? "v" : c._descending ? "d" : "^"}[${Math.round(th.up)}/${Math.round(th.start)}]`); }
}
for (let k = 0; k < out.length; k += 8) console.log(out.slice(k, k + 8).join(" "));
