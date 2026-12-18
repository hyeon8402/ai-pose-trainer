// Same replay as replay-all.mjs, with the numbers of the app's comparison table, and the
// count the old code would give without the stand check (to see what that rule changes).
import fs from "node:fs";
import zlib from "node:zlib";
import { LandmarkFilter } from "../web/js/filter.js";
import { SquatCounter } from "../web/js/exercises.js";
const [file, W = 540, H = 1170] = process.argv.slice(2);
const buf = fs.readFileSync(file);
const frames = JSON.parse(file.endsWith(".gz") ? zlib.gunzipSync(buf).toString() : buf.toString());
const dur = frames.at(-1).t;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const f1 = (v, d = 1) => (v == null ? "-" : v.toFixed(d));
for (const noStand of [false, true]) for (const pick of [false, true]) {
  const f = new LandmarkFilter({ pick, estimate: pick });
  const c = new SquatCounter();
  if (noStand) c._checkStand = () => {};
  c.setUp(null);
  let j = 0, hipRaw = 0, hipLost = 0;
  for (let i = 0; i <= Math.floor(dur * 30); i++) {
    const t = i / 30;
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const fr = frames[j];
    const raw = fr.l ? fr.l.map(([x, y, z, v], k) => [x * W, y * H, v, ...fr.w[k]]) : null;
    const lm = f.apply(raw, 100 + t);
    if (raw && Math.max(raw[23][2], raw[24][2]) >= 0.4) { hipRaw++; if (Math.max(lm[23][2], lm[24][2]) < 0.4) hipLost++; }
    c.update(lm, 100 + t);
  }
  c.finish(100 + dur);
  const full = c.attempts.filter((a) => a.full && !a.check);
  const ts = { both: 0, one: 0, held: 0, missing: 0 };
  for (const a of full) for (const k in ts) ts[k] += a.torsoSeen?.[k] ?? 0;
  const n = Object.values(ts).reduce((a, b) => a + b, 0) || 1;
  if (noStand && pick) continue;
  console.log(`${noStand ? "(stand 규칙 없이) " : ""}${pick ? "보정" : "기존"} | 횟수 ${c.count} 확인 ${c.attempts.filter((a) => a.check).map((a) => a.check).join(",") || "-"} | 깊이 ${f1(avg(full.map((a) => a.depth)), 0)} 몸통최대 ${f1(avg(full.map((a) => a.formValue)), 0)} 내려감 ${f1(avg(full.map((a) => a.eccentric)))} 속도 ${f1(avg(full.map((a) => a.meanVelocity).filter(Boolean)), 2)} | 골반놓침 ${hipLost}/${hipRaw} | 몸통 양쪽 ${Math.round((100 * ts.both) / n)}% 한쪽 ${Math.round((100 * ts.one) / n)}% 유지 ${Math.round((100 * ts.held) / n)}% 없음 ${Math.round((100 * ts.missing) / n)}%`);
}
