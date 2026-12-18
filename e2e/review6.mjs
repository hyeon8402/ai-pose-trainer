// Reproduce GPT review 6 (collab/reviews/2026-12-18_6_GPT_본인스쿼트검토.md). node e2e/review6.mjs
import fs from "node:fs"; import zlib from "node:zlib";
import { LandmarkFilter } from "../web/js/filter.js"; import { SquatCounter } from "../web/js/exercises.js";
const SIZE = { my27159: [614, 672], my42071: [574, 578], my29689: [570, 598], my28993: [632, 914] };
const load = (v, m) => JSON.parse(zlib.gunzipSync(fs.readFileSync(`e2e/${v}_${m}_landmarks.json.gz`)).toString());
export function run(v, m, { fps = 30, pick = false, hip = true } = {}) {
  const [W, H] = SIZE[v]; const frames = load(v, m);
  const f = new LandmarkFilter({ pick, estimate: pick }); const c = new SquatCounter(); c.setUp(null); c.HIP_RETURN = hip;
  const dur = frames.at(-1).t; let j = 0;
  for (let i = 0; i <= Math.floor(dur * fps); i++) {
    const t = i / fps;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    c.update(f.apply(fr.l ? fr.l.map(([x, y, z, vv], k) => [x * W, y * H, vv, ...fr.w[k]]) : null, 100 + t), 100 + t);
  }
  c.finish(100 + dur); return c;
}
const fmt = (c) => `${c.count}/${c.attempts.filter((a) => !a.full).length}/${c.attempts.filter((a) => a.full && a.check).length}`;
if (process.argv[1]?.endsWith("review6.mjs")) {
  console.log("== 27159 full attempts (base / pick)");
  for (const pick of [false, true]) for (const a of run("my27159", "full", { pick }).attempts)
    console.log(pick ? "pick" : "base", (a.start - 100).toFixed(2), (a.end - 100).toFixed(2), a.full ? a.check ?? "ok" : "half", "by", a.doneBy ?? "-", "ecc", a.eccentric?.toFixed(2), "v", a.meanVelocity?.toFixed(3));
  console.log("== speeds (29689 heavy, 42071 full)");
  for (const [v, m] of [["my29689", "heavy"], ["my42071", "full"], ["my27159", "heavy"]]) console.log(v, m, run(v, m).attempts.filter((a) => a.full).map((a) => a.meanVelocity?.toFixed(3)).join(" "));
  console.log("== fps sweep (counted/unfinished/check)");
  for (const v of Object.keys(SIZE)) for (const m of ["heavy", "full"]) console.log(v, m, [10, 15, 20, 24, 30].map((fps) => `${fps}Hz ${fmt(run(v, m, { fps }))}`).join("  "));
}
