/**
 * Front and back body figures for the muscle fatigue map. The drawing comes from
 * vue-human-muscle-anatomy (MIT, see body-art.js); each muscle carries data-muscle so it
 * can be coloured and tapped.
 */

import { ART_MUSCLES, ART_OTHER, ART_OUTLINE } from "./body-art.js";
import { MUSCLES } from "./catalog.js";

// The drawing has both figures side by side (front left, back right) in a 1024 x 1024 box;
// this crops the empty space around them.
const VIEW = "14 20 997 1010";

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
  const muscles = Object.entries(ART_MUSCLES)
    .map(([m, d]) => `<path data-muscle="${m}" d="${d}"><title>${MUSCLES[m]?.name ?? m}</title></path>`)
    .join("");
  return `<svg class="body-map" viewBox="${VIEW}" role="img" aria-label="근육 피로도 지도">
  <style>${fill}</style>
  <g class="body-base">${ART_OUTLINE.map((d, i) => `<path d="${d}"${i === 0 ? ' transform="translate(501,1)"' : ""}/>`).join("")}${ART_OTHER.map((d) => `<path d="${d}"/>`).join("")}</g>
  <g class="muscles">${muscles}</g>
  <text x="262" y="1012" text-anchor="middle">앞</text><text x="763" y="1012" text-anchor="middle">뒤</text>
</svg>`;
}
