/**
 * Muscle regions traced over img/body.webp (front and back figures side by side in an
 * 897 x 1000 picture with a transparent background, made by the app's author with Gemini). Each entry is a polygon for
 * the figure's right side (viewer's left); it is mirrored around the figure's centre line
 * unless `single` is set. Coordinates are in picture pixels.
 */
export const PHOTO = { src: "img/body.webp", width: 897, height: 1000, front: 224, back: 672 };

const P = (s) => s.trim().split(/\s+/).map((pair) => pair.split(",").map(Number));

export const REGIONS = [
  // ---- front ----
  { muscle: "traps", view: "front", pts: P("198,124 185,146 136,167 166,171 196,168 208,152") },
  { muscle: "chest", view: "front", pts: P("222,174 186,169 146,172 128,186 124,212 128,236 144,255 170,265 198,266 222,262") },
  { muscle: "frontDelt", view: "front", pts: P("134,169 106,172 92,186 89,210 98,230 116,238 126,228 125,196") },
  { muscle: "sideDelt", view: "front", pts: P("104,173 84,186 75,212 75,240 86,246 96,230 89,208 94,186") },
  { muscle: "biceps", view: "front", pts: P("116,238 97,231 82,248 75,278 76,308 86,330 100,332 111,300 117,268") },
  { muscle: "triceps", view: "front", pts: P("76,244 63,266 56,298 58,328 71,330 75,305 75,276") },
  { muscle: "forearms", view: "front", pts: P("100,334 84,332 58,332 45,358 37,396 36,434 44,452 60,452 78,432 95,396 106,358") },
  { muscle: "abs", view: "front", single: true, pts: P("186,268 262,268 266,318 262,378 250,418 224,428 198,418 186,378 182,318") },
  { muscle: "obliques", view: "front", pts: P("182,270 162,264 142,258 135,288 140,330 151,378 166,408 185,414 185,378 182,318") },
  { muscle: "abductors", view: "front", pts: P("148,414 132,436 121,468 124,488 135,464 152,438") },
  { muscle: "quads", view: "front", pts: P("152,438 130,466 112,512 106,562 110,620 124,664 142,688 160,688 176,666 190,620 194,562 190,502 175,454") },
  { muscle: "adductors", view: "front", pts: P("190,450 210,478 218,504 204,558 194,598 191,558 190,502") },
  { muscle: "calves", view: "front", pts: P("111,728 102,776 107,834 118,844 123,788 120,738") },
  { muscle: "calves", view: "front", pts: P("158,728 173,758 173,808 163,836 153,798 151,748") },
  // ---- back ----
  { muscle: "traps", view: "back", single: true, pts: P("654,102 690,102 702,134 766,162 728,184 700,222 683,276 672,296 661,276 644,222 616,184 578,162 642,134") },
  { muscle: "rearDelt", view: "back", pts: P("614,185 578,163 554,178 544,205 542,235 568,228 596,208 614,190") },
  { muscle: "sideDelt", view: "back", pts: P("576,163 546,176 527,205 522,237 541,236 545,205 555,179") },
  { muscle: "upperBack", view: "back", pts: P("615,187 596,208 570,228 572,245 598,255 626,255 644,243 643,220 620,189") },
  { muscle: "lats", view: "back", pts: P("572,246 573,280 584,326 602,362 628,382 652,384 656,348 648,308 644,245 626,256 598,256") },
  { muscle: "lowerBack", view: "back", single: true, pts: P("660,296 684,296 692,354 689,408 655,408 652,354") },
  { muscle: "triceps", view: "back", pts: P("568,229 542,236 522,238 504,264 491,302 492,334 514,338 538,332 558,298 569,262") },
  { muscle: "forearms", view: "back", pts: P("491,336 482,370 482,416 490,450 510,452 524,416 536,370 537,336 514,340") },
  { muscle: "obliques", view: "back", pts: P("586,332 582,370 592,408 610,412 604,366") },
  { muscle: "glutes", view: "back", pts: P("672,422 650,408 616,414 600,438 598,488 606,524 630,542 655,542 672,528") },
  { muscle: "abductors", view: "back", pts: P("602,422 590,444 588,480 598,488 600,438") },
  { muscle: "hamstrings", view: "back", pts: P("602,544 582,560 562,600 558,648 566,696 584,724 608,720 628,694 648,648 658,600 658,550 630,546") },
  { muscle: "adductors", view: "back", pts: P("658,548 668,560 666,608 656,628 654,588") },
  { muscle: "calves", view: "back", pts: P("576,712 554,734 543,776 546,822 564,844 588,848 608,838 620,800 620,752 608,720 590,710") },
];

/** Every polygon, mirrored where needed, as SVG points strings: [{ muscle, points }]. */
export function regionPolygons() {
  const out = [];
  for (const r of REGIONS) {
    const cx = PHOTO[r.view];
    const str = (pts) => pts.map(([x, y]) => `${x},${y}`).join(" ");
    out.push({ muscle: r.muscle, points: str(r.pts) });
    if (!r.single) out.push({ muscle: r.muscle, points: str(r.pts.map(([x, y]) => [2 * cx - x, y])) });
  }
  return out;
}

/** A smooth closed curve through the points (Catmull-Rom turned into cubic Béziers). */
export function smoothPath(points) {
  const p = points.trim().split(" ").map((s) => s.split(",").map(Number));
  const n = p.length;
  const at = (i) => p[(i + n) % n];
  let d = `M${at(0)[0]},${at(0)[1]}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1.map((v) => v.toFixed(1)).join(",")} ${c2.map((v) => v.toFixed(1)).join(",")} ${p2[0]},${p2[1]}`;
  }
  return `${d}Z`;
}
