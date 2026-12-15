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
  { muscle: "traps", view: "front", pts: P("205,135 190,150 162,166 186,171 214,170") },
  { muscle: "chest", view: "front", pts: P("222,175 185,171 150,176 128,190 124,215 130,240 145,258 170,270 195,275 222,271") },
  { muscle: "frontDelt", view: "front", pts: P("128,182 106,172 88,182 85,205 95,225 115,240 127,236 124,210") },
  { muscle: "sideDelt", view: "front", pts: P("88,182 78,195 74,220 78,245 90,245 95,225 85,205") },
  { muscle: "biceps", view: "front", pts: P("115,240 95,228 78,245 72,275 74,305 85,330 100,335 112,300 118,270") },
  { muscle: "triceps", view: "front", pts: P("78,245 64,265 57,300 60,330 72,335 74,305 72,275") },
  { muscle: "forearms", view: "front", pts: P("100,335 85,335 60,335 46,360 36,400 34,440 41,458 60,458 80,440 98,400 110,360") },
  { muscle: "abs", view: "front", single: true, pts: P("184,274 264,274 268,320 264,380 252,420 224,430 196,420 184,380 180,320") },
  { muscle: "obliques", view: "front", pts: P("180,276 160,268 140,262 132,290 138,330 150,380 165,410 184,415 184,380 180,320") },
  { muscle: "abductors", view: "front", pts: P("145,425 125,438 112,470 118,490 130,465 150,445") },
  { muscle: "quads", view: "front", pts: P("150,440 125,465 108,510 102,560 108,620 122,665 140,690 160,690 178,668 192,620 196,560 192,500 175,455") },
  { muscle: "adductors", view: "front", pts: P("192,452 212,480 220,505 205,560 195,600 192,560 192,500") },
  { muscle: "calves", view: "front", pts: P("105,730 100,780 108,840 120,850 125,790 120,740") },
  { muscle: "calves", view: "front", pts: P("160,730 176,760 176,810 165,840 155,800 152,750") },
  // ---- back ----
  { muscle: "traps", view: "back", single: true, pts: P("655,110 689,110 700,140 745,160 722,185 700,220 684,280 672,300 660,280 644,220 622,185 599,160 644,140") },
  { muscle: "rearDelt", view: "back", pts: P("600,162 575,165 555,180 548,205 555,228 575,222 598,205 612,185") },
  { muscle: "sideDelt", view: "back", pts: P("555,180 545,200 542,230 552,245 555,228 548,205") },
  { muscle: "upperBack", view: "back", pts: P("612,185 598,205 578,222 580,245 600,262 625,265 644,250 644,220 622,186") },
  { muscle: "lats", view: "back", pts: P("580,245 575,280 585,330 605,370 630,395 655,400 660,360 650,320 644,250 625,265 600,262") },
  { muscle: "lowerBack", view: "back", single: true, pts: P("655,300 689,300 694,360 690,410 654,410 650,360") },
  { muscle: "triceps", view: "back", pts: P("552,245 530,240 505,260 490,300 485,330 510,340 540,330 560,300 570,265") },
  { muscle: "forearms", view: "back", pts: P("485,335 478,370 480,420 488,455 510,458 525,420 540,370 540,335 510,340") },
  { muscle: "obliques", view: "back", pts: P("585,330 578,370 590,410 610,415 605,370") },
  { muscle: "glutes", view: "back", pts: P("672,425 650,410 615,415 598,440 596,490 605,525 630,545 655,545 672,530") },
  { muscle: "abductors", view: "back", pts: P("598,425 585,445 582,480 596,490 598,440") },
  { muscle: "hamstrings", view: "back", pts: P("600,545 580,560 560,600 556,650 565,700 585,735 610,730 630,700 650,650 660,600 660,550 630,548") },
  { muscle: "adductors", view: "back", pts: P("660,548 670,560 668,610 658,630 655,590") },
  { muscle: "calves", view: "back", pts: P("575,700 553,725 542,770 545,820 565,845 590,850 610,840 622,800 622,750 610,715 590,700") },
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
