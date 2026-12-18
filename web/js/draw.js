/** Skeleton drawing on a <canvas>. Landmarks are [x, y, visibility] in pixel coordinates. */

// Landmark index pairs forming the skeleton (body only, no face details).
export const POSE_CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
];
export const BODY_POINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

const VISIBLE = 0.4;

export function drawSkeleton(ctx, landmarks, width, height) {
  ctx.clearRect(0, 0, width, height);
  if (!landmarks) return;

  const lineWidth = Math.max(3, width / 220);
  ctx.lineCap = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = "#ff7b63";
  for (const [a, b] of POSE_CONNECTIONS) {
    if (landmarks[a][2] > VISIBLE && landmarks[b][2] > VISIBLE) {
      ctx.beginPath();
      ctx.moveTo(landmarks[a][0], landmarks[a][1]);
      ctx.lineTo(landmarks[b][0], landmarks[b][1]);
      ctx.stroke();
    }
  }
  ctx.fillStyle = "#34d399";
  for (const i of BODY_POINTS) {
    if (landmarks[i][2] > VISIBLE) {
      ctx.beginPath();
      ctx.arc(landmarks[i][0], landmarks[i][1], lineWidth * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
const SIDE_LEFT = new Set([11, 13, 15, 23, 25, 27, 29, 31]);
const BODY_LINKS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
];

/**
 * Body-profile comparison drawing (added for the Korean fork). Left side orange, right side
 * blue; joints of the virtual skeleton (estimates) are dashed and hollow, with how long ago
 * they were last really seen. Hidden joints are simply not drawn.
 *   layers: [{ lm, est (Map index -> {x, y, age}) | null, faded }]
 */
export function drawLayers(ctx, layers, width, height) {
  ctx.clearRect(0, 0, width, height);
  const lw = Math.max(3, width / 220);
  ctx.lineCap = "round";
  for (const { lm, est, faded } of layers) {
    if (!lm) continue;
    ctx.globalAlpha = faded ? 0.45 : 1;
    const pt = (i) => (lm[i]?.[2] > 0.4 ? { x: lm[i][0], y: lm[i][1], est: false } : est?.has(i) ? { ...est.get(i), est: true } : null);
    for (const [a, b] of BODY_LINKS) {
      const pa = pt(a);
      const pb = pt(b);
      if (!pa || !pb) continue;
      ctx.strokeStyle = faded ? "#ff7b63" : SIDE_LEFT.has(a) && SIDE_LEFT.has(b) ? "#ffa53c" : !SIDE_LEFT.has(a) && !SIDE_LEFT.has(b) ? "#4da3ff" : "#e6e9f0";
      ctx.lineWidth = lw;
      ctx.setLineDash(pa.est || pb.est ? [lw * 2.5, lw * 2] : []);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      const p = pt(i);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, lw * 1.6, 0, Math.PI * 2);
      if (p.est) {
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = lw * 0.7;
        ctx.stroke();
        ctx.fillStyle = "#fbbf24";
        ctx.font = `${Math.round(lw * 4)}px sans-serif`;
        ctx.fillText(`추정 ${p.age.toFixed(1)}s`, p.x + lw * 2.5, p.y - lw * 2);
      } else {
        ctx.fillStyle = faded ? "#ff7b63" : "#34d399";
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
}
