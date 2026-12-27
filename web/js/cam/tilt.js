/**
 * How the phone is tilted, so that angles are measured against true up.
 */
import { app } from "./state.js";

// 폰이 얼마나 기울어져 세워졌는지 알아야 몸통(등받이) 각도를 '진짜 수직' 기준으로 잴 수 있어요.

/** iPhone needs permission from a tap; Android just starts sending. */
let tiltOn = false; // one listener for the page, however often the camera is turned on
export async function startTiltSensor() {
  if (tiltOn) return;
  if (!("DeviceOrientationEvent" in window)) return;
  try {
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const answer = await DeviceOrientationEvent.requestPermission();
      if (answer !== "granted") return;
    }
  } catch (_error) {
    return;
  }
  if (tiltOn) return;
  tiltOn = true;
  window.addEventListener("deviceorientation", (event) => {
    if (event.beta === null || event.gamma === null) return;
    app.orientation = { beta: event.beta, gamma: event.gamma };
  });
}

/**
 * True "up" in camera coordinates (x right, y down, z away from the camera), from the
 * W3C device orientation angles. Device axes: x to the right of the screen, y to its top,
 * z out of the screen toward the user.
 */
export function upInCamera() {
  const o = app.orientation;
  if (!o) return null;
  const rad = Math.PI / 180;
  const b = o.beta * rad;
  const g = o.gamma * rad;
  const ux = -Math.cos(b) * Math.sin(g);
  const uy = Math.sin(b);
  const uz = Math.cos(b) * Math.cos(g);
  // The camera picture follows the screen when the phone is turned sideways.
  const a = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * rad;
  const sx = ux * Math.cos(a) - uy * Math.sin(a); // toward the right of the picture
  const sy = ux * Math.sin(a) + uy * Math.cos(a); // toward the top of the picture
  // The back camera looks out of the back (-z); the selfie camera looks at the user (+z)
  // and its raw picture is left-right swapped compared with the screen.
  return app.facing === "environment" ? [sx, -sy, -uz] : [-sx, -sy, uz];
}

/** How far the phone is tilted: sideways in the picture, and forward/back. */
export function phoneTilt(up) {
  const deg = 180 / Math.PI;
  const side = Math.atan2(up[0], -up[1]) * deg; // 0 = picture is level
  const pitch = Math.asin(Math.max(-1, Math.min(1, up[2]))) * deg; // + = camera looks up
  return { side, pitch };
}
