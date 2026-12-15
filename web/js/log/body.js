/**
 * Front and back body figures for the muscle fatigue map, drawn from simple shapes.
 * Each muscle shape carries data-muscle so it can be coloured and tapped.
 * (Drawn for the Korean fork; not part of the original project.)
 */

import { MUSCLES } from "./catalog.js";

const W = 160; // width of one figure; the centre line is x = 80

/** Mirror a shape on the left half to the right half. */
const mirrorX = (x) => W - x;

const ellipse = (m, cx, cy, rx, ry, both = true) =>
  [[cx, cy], ...(both ? [[mirrorX(cx), cy]] : [])].map(
    ([x, y]) => `<ellipse data-muscle="${m}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`,
  );

const polygon = (m, points, both = true) => {
  const left = points.map(([x, y]) => `${x},${y}`).join(" ");
  const right = points.map(([x, y]) => `${mirrorX(x)},${y}`).join(" ");
  return [`<polygon data-muscle="${m}" points="${left}"/>`, ...(both ? [`<polygon data-muscle="${m}" points="${right}"/>`] : [])];
};

const rect = (m, x, y, w, h, r) => [`<rect data-muscle="${m}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`];

/** Plain body outline under the muscles. */
function silhouette() {
  const parts = [
    `<circle cx="80" cy="24" r="17"/>`,
    `<rect x="72" y="36" width="16" height="14" rx="5"/>`,
    `<rect x="48" y="46" width="64" height="120" rx="24"/>`,
  ];
  for (const flip of [false, true]) {
    const x = (v, w = 0) => (flip ? mirrorX(v) - w : v);
    parts.push(
      `<rect x="${x(28, 20)}" y="56" width="20" height="72" rx="10"/>`,
      `<rect x="${x(24, 18)}" y="118" width="18" height="56" rx="9"/>`,
      `<circle cx="${x(32)}" cy="182" r="9"/>`,
      `<rect x="${x(53, 27)}" y="156" width="27" height="96" rx="13"/>`,
      `<rect x="${x(55, 22)}" y="244" width="22" height="84" rx="11"/>`,
      `<ellipse cx="${x(68)}" cy="334" rx="12" ry="6"/>`,
    );
  }
  return `<g class="body-base">${parts.join("")}</g>`;
}

function front() {
  return [
    ...polygon("traps", [[70, 44], [58, 52], [72, 54]]),
    ...ellipse("frontDelt", 47, 64, 11, 13),
    ...ellipse("sideDelt", 36, 70, 6, 12),
    ...polygon("chest", [[78, 56], [58, 58], [52, 74], [60, 90], [78, 92]]),
    ...ellipse("biceps", 38, 98, 8, 18),
    ...ellipse("forearms", 33, 142, 7, 22),
    ...rect("abs", 67, 96, 26, 62, 9),
    ...polygon("obliques", [[64, 98], [54, 104], [56, 146], [65, 156]]),
    ...ellipse("abductors", 55, 170, 5, 11),
    ...ellipse("quads", 66, 206, 12, 40),
    ...ellipse("adductors", 77, 190, 4, 22),
    ...ellipse("calves", 63, 288, 7, 26),
  ].join("");
}

function back() {
  return [
    ...polygon("traps", [[80, 42], [56, 58], [80, 98]], true),
    ...ellipse("rearDelt", 47, 66, 11, 12),
    ...ellipse("sideDelt", 36, 70, 6, 12),
    ...ellipse("upperBack", 70, 82, 8, 14),
    ...polygon("lats", [[62, 84], [51, 98], [60, 140], [76, 128], [72, 98]]),
    ...ellipse("triceps", 38, 98, 8, 18),
    ...ellipse("forearms", 33, 142, 7, 22),
    ...rect("lowerBack", 70, 128, 20, 30, 7),
    ...ellipse("abductors", 54, 166, 5, 11),
    ...ellipse("glutes", 69, 174, 13, 16),
    ...ellipse("hamstrings", 67, 222, 11, 34),
    ...ellipse("adductors", 77, 208, 4, 18),
    ...ellipse("calves", 65, 288, 9, 27),
  ].join("");
}

/** Colour for a fatigue percentage. */
export function fatigueColor(percent) {
  if (percent < 5) return "#3a4352"; // untouched
  if (percent < 30) return "#3fbf6a"; // recovered
  if (percent < 60) return "#f2c14e";
  if (percent < 90) return "#ff8c42";
  return "#ff5b5b";
}

/** The SVG for both figures, coloured by `fatigue` ({ muscle: { percent } }). */
export function bodyMapSvg(fatigue) {
  const fill = Object.keys(MUSCLES)
    .map((m) => `[data-muscle="${m}"]{fill:${fatigueColor(fatigue[m]?.percent ?? 0)}}`)
    .join("");
  return `<svg class="body-map" viewBox="0 0 ${W * 2 + 20} 350" role="img" aria-label="근육 피로도 지도">
  <style>${fill}</style>
  <g transform="translate(0,4)">${silhouette()}<g class="muscles">${front()}</g>
    <text x="80" y="346" text-anchor="middle">앞</text></g>
  <g transform="translate(${W + 20},4)">${silhouette()}<g class="muscles">${back()}</g>
    <text x="80" y="346" text-anchor="middle">뒤</text></g>
</svg>`;
}
