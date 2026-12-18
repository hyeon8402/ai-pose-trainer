// Replay precomputed landmarks through one exercise counter (both filters) at 30 fps.
// node e2e/replay-ex.mjs <json[.gz]> <width> <height> "<Exercise name>"
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../web/js/filter.js";
import { EXERCISES } from "../web/js/exercises.js";
const [file, W, H, name = "Squat"] = process.argv.slice(2);
const buf = fs.readFileSync(file);
const frames = JSON.parse(file.endsWith(".gz") ? zlib.gunzipSync(buf).toString() : buf.toString());
const dur = frames.at(-1).t;
for (const pick of [false, true]) {
  const f = new LandmarkFilter({ pick, estimate: pick });
  const c = new EXERCISES[name]();
  c.setUp(null);
  let j = 0;
  for (let i = 0; i <= Math.floor(dur * 30); i++) {
    const t = i / 30;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * +W, y * +H, v, ...fr.w[k]]) : null;
    c.update(f.apply(raw, 100 + t), 100 + t);
  }
  c.finish(100 + dur);
  const r = (v, d = 0) => (v == null ? "-" : Number(v).toFixed(d));
  console.log(pick ? "pick" : "base", "count", c.count, "avg score", r(c.summary().avgScore));
  for (const a of c.attempts) console.log(`  ${r(a.start - 100, 1)}-${r(a.end - 100, 1)}s ${a.full ? a.check ?? "ok" : "half"} min ${r(a.minAngle)}° top ${r(a.topAngle)}° ecc ${r(a.eccentric, 1)}s v ${r(a.meanVelocity, 2)} score ${r(a.score)}`);
}
