// Replays precomputed (lite model) landmarks of a video through both filters at 30 fps,
// like the app's video analysis (nearest frame by time). Prints each attempt.
import fs from "node:fs";
import { LandmarkFilter } from "../web/js/filter.js";
import { SquatCounter } from "../web/js/exercises.js";
const [file, W = 540, H = 1170] = process.argv.slice(2);
const frames = JSON.parse(fs.readFileSync(file, "utf8"));
const dur = frames.at(-1).t;
let j = 0;
for (const pick of [false, true]) {
  const f = new LandmarkFilter({ pick, estimate: pick });
  const c = new SquatCounter();
  c.setUp(null);
  j = 0;
  for (let i = 0; i <= Math.floor(dur * 30); i++) {
    const t = i / 30;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * W, y * H, v, ...fr.w[k]]) : null;
    c.update(f.apply(raw, 100 + t), 100 + t);
  }
  c.finish(100 + dur);
  console.log(pick ? "pick" : "base", "count", c.count, JSON.stringify(c.attempts.map((a) => [+(a.end - 100).toFixed(2), a.full ? a.check ?? "ok" : "half"])));
}
