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
  { muscle: "traps", view: "front", pts: P("194,134 182,148 138,166 166,170 194,167 202,152") },
  { muscle: "chest", view: "front", pts: P("222,173 186,169 144,171 128,188 125,214 130,238 146,255 172,263 202,264 222,260") },
  { muscle: "frontDelt", view: "front", pts: P("138,169 110,172 98,190 96,214 104,234 118,238 128,232 126,196") },
  { muscle: "sideDelt", view: "front", pts: P("108,172 86,186 76,212 76,238 88,244 102,234 95,214 97,190") },
  { muscle: "biceps", view: "front", pts: P("118,239 102,236 86,246 76,276 76,308 86,328 100,330 111,298 117,268") },
  { muscle: "triceps", view: "front", pts: P("76,244 63,266 56,298 58,326 71,328 75,305 75,276") },
  { muscle: "forearms", view: "front", pts: P("100,332 84,331 58,331 45,358 37,396 36,434 44,450 60,450 78,430 95,394 105,358") },
  { muscle: "abs", view: "front", single: true, pts: P("186,266 262,266 266,318 262,378 250,418 224,428 198,418 186,378 182,318") },
  { muscle: "obliques", view: "front", pts: P("182,268 162,263 142,258 135,288 140,330 151,378 166,408 185,414 185,378 182,318") },
  { muscle: "abductors", view: "front", pts: P("147,414 133,436 122,466 125,486 136,462 151,438") },
  { muscle: "quads", view: "front", pts: P("152,438 132,466 113,512 107,562 111,620 125,662 142,686 160,686 176,664 189,620 193,562 189,502 175,454") },
  { muscle: "adductors", view: "front", pts: P("190,450 209,478 217,504 203,558 194,596 191,558 190,502") },
  { muscle: "calves", view: "front", pts: P("112,726 102,774 107,834 118,844 123,788 120,738") },
  { muscle: "calves", view: "front", pts: P("157,726 172,756 172,806 162,834 153,796 151,746") },
  // ---- back ----
  { muscle: "traps", view: "back", single: true, pts: P("655,102 689,102 700,132 726,152 768,160 742,174 720,184 710,212 696,252 682,286 672,300 662,286 648,252 634,212 624,184 602,174 576,160 618,152 644,132") },
  { muscle: "rearDelt", view: "back", pts: P("622,186 602,175 576,162 554,186 546,212 545,232 568,224 594,208 616,192") },
  { muscle: "sideDelt", view: "back", pts: P("574,163 548,176 530,202 523,228 526,236 544,232 546,212 554,186") },
  { muscle: "upperBack", view: "back", pts: P("624,187 595,209 570,226 572,250 600,255 630,254 646,246 634,212") },
  { muscle: "lats", view: "back", pts: P("572,252 574,282 586,322 602,356 622,378 644,378 652,344 652,296 646,248 630,255 600,256") },
  { muscle: "lowerBack", view: "back", single: true, pts: P("662,296 682,296 694,350 688,404 672,414 656,404 650,350") },
  { muscle: "triceps", view: "back", pts: P("568,228 544,234 522,237 504,264 492,300 494,330 514,336 536,330 556,298 568,260") },
  { muscle: "forearms", view: "back", pts: P("493,334 482,368 482,414 490,448 510,450 524,414 535,368 536,334 514,338") },
  { muscle: "obliques", view: "back", pts: P("588,342 584,376 592,408 608,408 602,366") },
  { muscle: "glutes", view: "back", pts: P("672,422 650,410 618,416 601,440 599,488 606,524 630,540 655,540 672,526") },
  { muscle: "abductors", view: "back", pts: P("600,424 589,446 588,482 597,490 599,440") },
  { muscle: "hamstrings", view: "back", pts: P("602,544 582,560 562,600 558,648 566,692 586,706 610,704 630,684 648,644 656,598 656,550 630,546") },
  { muscle: "adductors", view: "back", pts: P("657,548 667,560 665,606 656,624 654,588") },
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
