/**
 * The last 8 seconds of the sensor as a curve: bar speed (wrist) or thigh angle, reps marked green.
 */
import { THIGH_DEFAULTS } from "./thigh.js";

/** trace: [[t, speed, angle]], reps: [{ at }] */
export function drawGraph(c, { trace, thigh, reps }) {
  const ctx = c.getContext("2d");
  const W = c.width, H = c.height;
  ctx.clearRect(0, 0, W, H);
  // wrist: speed -1.2..1.2 m/s around the middle; thigh: angle 0 (top) .. 120° (bottom)
  const y = thigh ? (deg) => 12 + (Math.min(deg, 120) / 120) * (H - 24) : (v) => H / 2 - (v / 1.2) * (H / 2 - 12);
  const lines = thigh ? [0, 45, THIGH_DEFAULTS.parallel, 120] : [-1, -0.5, 0, 0.5, 1];
  ctx.lineWidth = 2;
  for (const v of lines) {
    ctx.strokeStyle = thigh && v === THIGH_DEFAULTS.parallel ? "rgba(16,185,129,.4)" : v === 0 && !thigh ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.04)";
    ctx.beginPath();
    ctx.moveTo(0, y(v));
    ctx.lineTo(W, y(v));
    ctx.stroke();
  }
  ctx.fillStyle = "#8b95a5";
  ctx.font = "22px system-ui";
  if (thigh) {
    ctx.fillText("서 있음 0°", 8, y(0) + 22);
    ctx.fillText(`평행 ${THIGH_DEFAULTS.parallel}°`, 8, y(THIGH_DEFAULTS.parallel) - 6);
  } else {
    ctx.fillText("+1 m/s", 8, y(1) - 6);
    ctx.fillText("0", 8, y(0) - 6);
  }
  const tr = trace;
  if (tr.length > 1) {
    const t1 = tr[tr.length - 1][0];
    const x = (t) => W - ((t1 - t) / 8) * W;
    // soft area under the curve (to the 0 line / to the top for the thigh angle), then the line
    const base = y(0);
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "rgba(255,90,54,.28)");
    grad.addColorStop(0.5, "rgba(255,90,54,.08)");
    grad.addColorStop(1, "rgba(255,90,54,.28)");
    ctx.beginPath();
    tr.forEach((p, i) => {
      const v = thigh ? p[2] : p[1];
      return i ? ctx.lineTo(x(p[0]), y(v)) : ctx.moveTo(x(p[0]), y(v));
    });
    ctx.lineTo(x(tr[tr.length - 1][0]), base);
    ctx.lineTo(x(tr[0][0]), base);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "#ff5a36";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    tr.forEach((p, i) => {
      const v = thigh ? p[2] : p[1];
      return i ? ctx.lineTo(x(p[0]), y(v)) : ctx.moveTo(x(p[0]), y(v));
    });
    ctx.stroke();
    // finished reps as green marks
    ctx.fillStyle = "rgba(16,185,129,.85)";
    for (const r of reps) if (r.at > t1 - 8) ctx.fillRect(x(r.at) - 3, 6, 6, H - 12);
  }
}
