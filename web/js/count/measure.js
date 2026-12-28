/**
 * Angles between landmarks, and turning a measurement into a 0..1 score.
 */
/**
 * Angle in degrees at point b, formed by points a-b-c.
 * Points are [x, y, visibility] or [x, y, visibility, wx, wy, wz]. When all three carry
 * 3D world coordinates the angle is measured in 3D, so it stays correct whether the
 * camera sees the body from the side, at 45 degrees or from the front.
 */
export function calculateAngle(a, b, c) {
  if (a.length >= 6 && b.length >= 6 && c.length >= 6) {
    const u = [a[3] - b[3], a[4] - b[4], a[5] - b[5]];
    const v = [c[3] - b[3], c[4] - b[4], c[5] - b[5]];
    const len = Math.hypot(...u) * Math.hypot(...v);
    if (len > 1e-9) {
      const cos = Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / len));
      return (Math.acos(cos) * 180) / Math.PI;
    }
  }
  const radians =
    Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(a[1] - b[1], a[0] - b[0]);
  const angle = Math.abs((radians * 180) / Math.PI);
  return angle > 180 ? 360 - angle : angle;
}

/**
 * Angle in degrees between the torso (hip -> shoulder) and "up".
 * `up` is the true up direction in camera coordinates (x right, y down, z away from the
 * camera), worked out from the phone's tilt sensor; without a sensor it is [0, -1, 0],
 * which assumes the phone stands upright. With 3D world coordinates this also measures
 * leaning toward or away from the camera (a front view); otherwise it uses the picture.
 */
export function torsoAngle(shoulder, hip, up = [0, -1, 0]) {
  let t;
  let u;
  if (shoulder.length >= 6 && hip.length >= 6) {
    t = [shoulder[3] - hip[3], shoulder[4] - hip[4], shoulder[5] - hip[5]];
    u = up;
  } else {
    t = [shoulder[0] - hip[0], shoulder[1] - hip[1], 0];
    u = [up[0], up[1], 0]; // the part of "up" that lies in the picture
  }
  const len = Math.hypot(...t) * Math.hypot(...u);
  if (len < 1e-9) return null;
  const cos = Math.max(-1, Math.min(1, (t[0] * u[0] + t[1] * u[1] + t[2] * u[2]) / len));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Height of point b relative to point a, as an angle in degrees: +90 straight above,
 * 0 level, negative below. Measured against true up (same `up` as torsoAngle), in 3D when
 * both points have world coordinates. Used for squat depth: knee -> hip is about +90
 * standing, 0 at parallel (hip level with the knee) and negative below parallel.
 */
export function elevation(a, b, up = [0, -1, 0]) {
  let v;
  let u;
  if (a.length >= 6 && b.length >= 6) {
    v = [b[3] - a[3], b[4] - a[4], b[5] - a[5]];
    u = up;
  } else {
    v = [b[0] - a[0], b[1] - a[1], 0];
    u = [up[0], up[1], 0];
  }
  const len = Math.hypot(...v) * Math.hypot(...u);
  if (len < 1e-9) return null;
  const s = Math.max(-1, Math.min(1, (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / len));
  return (Math.asin(s) * 180) / Math.PI;
}

/** Squat depth in words, from the knee -> hip elevation (degrees). */
export function depthLabel(deg) {
  if (deg === null || deg === undefined) return null;
  if (deg < -5) return "below parallel";
  if (deg <= 10) return "parallel";
  if (deg <= 35) return "half";
  return "quarter";
}

/** 1 at `full`, 0 at `zero`, straight line between (works in either direction). */
export function linScore(value, full, zero) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const t = (value - zero) / (full - zero);
  return Math.max(0, Math.min(1, t));
}
