/**
 * Front and back body figures for the muscle fatigue map. The drawing comes from
 * vue-human-muscle-anatomy (MIT, see body-art.js); each muscle carries data-muscle so it
 * can be coloured and tapped.
 */

import { ART_MUSCLES, ART_OTHER, ART_OUTLINE } from "./body-art.js";
import { PHOTO, regionPolygons, smoothPath } from "./body-photo.js";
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

/**
 * The fatigue map, coloured by `fatigue` ({ muscle: { percent } }).
 * style "photo" (default): the realistic picture with coloured muscle regions on top;
 * style "drawing": the vector drawing from vue-human-muscle-anatomy.
 */
export function bodyMapSvg(fatigue, style = "photo") {
  return style === "drawing" ? drawingSvg(fatigue) : photoSvg(fatigue); // "3d" → photo until the model loads
}

let photoShapes = null;
function photoSvg(fatigue) {
  photoShapes = photoShapes || regionPolygons().map((r) => ({ muscle: r.muscle, d: smoothPath(r.points) }));
  const shapes = photoShapes
    .map(({ muscle, d }) => {
      const percent = fatigue[muscle]?.percent ?? 0;
      const fill = percent < 5 ? "transparent" : fatigueColor(percent);
      return `<path data-muscle="${muscle}" d="${d}" fill="${fill}"><title>${MUSCLES[muscle]?.name ?? muscle}</title></path>`;
    })
    .join("");
  return `<svg class="body-map photo" viewBox="0 0 ${PHOTO.width} ${PHOTO.height + 40}" role="img" aria-label="근육 피로도 지도">
  <defs><mask id="body-silhouette" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="${PHOTO.width}" height="${PHOTO.height}">
    <image href="${PHOTO.src}" width="${PHOTO.width}" height="${PHOTO.height}"/></mask></defs>
  <image href="${PHOTO.src}" width="${PHOTO.width}" height="${PHOTO.height}"/>
  <g class="muscles" mask="url(#body-silhouette)">${shapes}</g>
  <text x="${PHOTO.front}" y="${PHOTO.height + 32}" text-anchor="middle">앞</text><text x="${PHOTO.back}" y="${PHOTO.height + 32}" text-anchor="middle">뒤</text>
</svg>`;
}

function drawingSvg(fatigue) {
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
