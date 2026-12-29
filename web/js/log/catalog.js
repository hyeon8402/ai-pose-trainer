/**
 * Muscles and the built-in exercise list for the workout log.
 *
 * Each exercise names its primary muscles (they do most of the work) and secondary
 * muscles (they help). The fatigue map counts a set fully for primary muscles and half
 * for secondary ones. `kind` decides what a set records:
 *   weight: kg x reps    reps: reps (optional added kg)    time: seconds
 *   assist: kg of help x reps (assisted pull-up, dip): lifted = body weight - help
 * `camera` links an exercise to the camera counter (camera.html).
 * (Written for the Korean fork; not part of the original project.)
 */

export const MUSCLES = {
  chest: { name: "가슴", large: true },
  frontDelt: { name: "어깨 앞", large: false },
  sideDelt: { name: "어깨 옆", large: false },
  rearDelt: { name: "어깨 뒤", large: false },
  biceps: { name: "이두", large: false },
  triceps: { name: "삼두", large: false },
  forearms: { name: "전완", large: false },
  abs: { name: "복근", large: false },
  obliques: { name: "옆구리", large: false },
  traps: { name: "승모 위쪽", large: false },
  upperBack: { name: "등 가운데", large: true }, // middle and lower trapezius, rhomboids
  lats: { name: "광배", large: true },
  lowerBack: { name: "허리", large: true },
  glutes: { name: "둔근", large: true },
  quads: { name: "대퇴사두", large: true },
  hamstrings: { name: "햄스트링", large: true },
  adductors: { name: "내전근", large: false },
  abductors: { name: "엉덩이 옆", large: false },
  calves: { name: "종아리", large: false },
};


const ex = (id, name, part, primary, secondary = [], kind = "weight", extra = {}) => ({
  id, name, part, primary, secondary, kind, ...extra,
});

export const EXERCISES = [
  // 가슴
  ex("bench", "벤치프레스", "가슴", ["chest"], ["frontDelt", "triceps"], "weight", { camera: "Bench press" }),
  ex("incline-bench", "인클라인 벤치프레스", "가슴", ["chest", "frontDelt"], ["triceps"], "weight", { camera: "Bench press" }),
  ex("db-bench", "덤벨 벤치프레스", "가슴", ["chest"], ["frontDelt", "triceps"], "weight", { camera: "Bench press" }),
  ex("incline-db", "인클라인 덤벨프레스", "가슴", ["chest", "frontDelt"], ["triceps"], "weight", { camera: "Bench press" }),
  ex("chest-press", "체스트 프레스 머신", "가슴", ["chest"], ["frontDelt", "triceps"], "weight", { camera: "Chest press" }),
  ex("pec-deck", "펙덱 플라이", "가슴", ["chest"], ["frontDelt"]),
  ex("cable-fly", "케이블 크로스오버", "가슴", ["chest"], ["frontDelt"]),
  ex("dips", "딥스", "가슴", ["chest", "triceps"], ["frontDelt"], "reps"),
  ex("pushup", "푸시업", "가슴", ["chest"], ["frontDelt", "triceps", "abs"], "reps", { camera: "Push-up" }),
  // 등
  ex("pullup", "풀업", "등", ["lats"], ["biceps", "upperBack", "forearms"], "reps"),
  ex("lat-pulldown", "랫풀다운", "등", ["lats"], ["biceps", "upperBack", "forearms"]),
  ex("barbell-row", "바벨 로우", "등", ["upperBack", "lats"], ["biceps", "rearDelt", "lowerBack", "forearms"]),
  ex("db-row", "원암 덤벨 로우", "등", ["lats", "upperBack"], ["biceps", "rearDelt", "forearms"]),
  ex("cable-row", "시티드 케이블 로우", "등", ["upperBack", "lats"], ["biceps", "rearDelt", "forearms"]),
  ex("machine-row", "머신 로우", "등", ["upperBack", "lats"], ["biceps", "rearDelt", "forearms"]),
  ex("deadlift", "데드리프트", "등", ["lowerBack", "glutes", "hamstrings"], ["quads", "traps", "forearms", "upperBack"]),
  ex("rdl", "루마니안 데드리프트", "하체", ["hamstrings", "glutes"], ["lowerBack", "forearms"]),
  ex("back-ext", "백 익스텐션", "등", ["lowerBack"], ["glutes", "hamstrings"], "reps"),
  ex("shrug", "슈러그", "등", ["traps"], ["forearms"]),
  // 어깨
  ex("ohp", "오버헤드 프레스", "어깨", ["frontDelt"], ["sideDelt", "triceps", "traps"]),
  ex("db-shoulder", "덤벨 숄더프레스", "어깨", ["frontDelt"], ["sideDelt", "triceps"]),
  ex("shoulder-machine", "숄더 프레스 머신", "어깨", ["frontDelt"], ["sideDelt", "triceps"]),
  ex("lateral-raise", "사이드 레터럴 레이즈", "어깨", ["sideDelt"], ["traps"]),
  ex("rear-fly", "리어 델트 플라이", "어깨", ["rearDelt"], ["upperBack"]),
  ex("face-pull", "페이스풀", "어깨", ["rearDelt"], ["upperBack", "traps"]),
  // 팔
  ex("barbell-curl", "바벨 컬", "팔", ["biceps"], ["forearms"]),
  ex("db-curl", "덤벨 컬", "팔", ["biceps"], ["forearms"]),
  ex("hammer-curl", "해머 컬", "팔", ["biceps", "forearms"]),
  ex("pushdown", "케이블 푸시다운", "팔", ["triceps"]),
  ex("overhead-ext", "오버헤드 익스텐션", "팔", ["triceps"]),
  ex("skull-crusher", "라잉 트라이셉스 익스텐션", "팔", ["triceps"]),
  // 하체
  ex("squat", "스쿼트", "하체", ["quads", "glutes"], ["adductors", "lowerBack"], "weight", { camera: "Squat" }),
  ex("front-squat", "프론트 스쿼트", "하체", ["quads"], ["glutes", "adductors", "abs", "upperBack"], "weight", { camera: "Squat" }),
  ex("leg-press", "레그 프레스", "하체", ["quads"], ["glutes", "adductors"]),
  ex("hack-squat", "핵 스쿼트", "하체", ["quads"], ["glutes", "adductors"]),
  ex("lunge", "런지", "하체", ["quads", "glutes"], ["adductors", "hamstrings"]),
  ex("split-squat", "불가리안 스플릿 스쿼트", "하체", ["quads", "glutes"], ["adductors"]),
  ex("leg-ext", "레그 익스텐션", "하체", ["quads"]),
  ex("leg-curl", "레그 컬", "하체", ["hamstrings"], ["calves"]),
  ex("hip-thrust", "힙 쓰러스트", "하체", ["glutes"], ["hamstrings"]),
  ex("adduction", "힙 어덕션", "하체", ["adductors"]),
  ex("abduction", "힙 어브덕션", "하체", ["abductors"], ["glutes"]),
  ex("calf-raise", "카프 레이즈", "하체", ["calves"]),
  ex("bw-squat", "맨몸 스쿼트", "하체", ["quads", "glutes"], [], "reps", { camera: "Squat" }),
  // 복근
  ex("crunch", "크런치", "복근", ["abs"], [], "reps"),
  ex("cable-crunch", "케이블 크런치", "복근", ["abs"], ["obliques"]),
  ex("leg-raise", "행잉 레그 레이즈", "복근", ["abs"], ["obliques", "forearms"], "reps"),
  ex("plank", "플랭크", "복근", ["abs"], ["obliques"], "time"),
  ex("side-plank", "사이드 플랭크", "복근", ["obliques"], ["abs"], "time"),
  // 유산소 (피로도에는 넣지 않아요)
  ex("treadmill", "러닝머신", "유산소", [], [], "time"),
  ex("bike", "실내 자전거", "유산소", [], [], "time"),
  ex("stairs", "천국의 계단", "유산소", [], ["calves", "glutes"], "time"),
];

// Built-in exercises have two photos each (start and end of the movement) in img/ex/,
// shown one after the other like a GIF. Source: free-exercise-db (public domain),
// see img/ex/SOURCES.md.
for (const e of EXERCISES) e.img = `img/ex/${e.id}`;

/** Lifting straps make sense here: the grip only helps (and it is no curl). */
export const canStrap = (e) => Boolean(e?.secondary?.includes("forearms") && !e.primary.includes("biceps"));
/** The helping muscles of an exercise as it was done: with straps the forearms had little to do. */
export const helpersOf = (e, entry) => (entry?.strap && canStrap(e) ? e.secondary.filter((m) => m !== "forearms") : e.secondary ?? []);

/** Equipment, for the picker's third filter row. */
export const EQUIPMENT = ["맨몸", "중량맨몸", "유산소", "스트레칭", "덤벨", "바벨", "스미스머신", "밴드", "머신", "케이블", "케틀벨", "기타"];
const EQUIPMENT_OF = {"bench": "바벨", "incline-bench": "바벨", "db-bench": "덤벨", "incline-db": "덤벨", "chest-press": "머신", "pec-deck": "머신", "cable-fly": "케이블", "dips": "맨몸", "pushup": "맨몸", "pullup": "맨몸", "lat-pulldown": "머신", "barbell-row": "바벨", "db-row": "덤벨", "cable-row": "케이블", "machine-row": "머신", "deadlift": "바벨", "rdl": "바벨", "back-ext": "맨몸", "shrug": "바벨", "ohp": "바벨", "db-shoulder": "덤벨", "shoulder-machine": "머신", "lateral-raise": "덤벨", "rear-fly": "머신", "face-pull": "케이블", "barbell-curl": "바벨", "db-curl": "덤벨", "hammer-curl": "덤벨", "pushdown": "케이블", "overhead-ext": "케이블", "skull-crusher": "바벨", "squat": "바벨", "front-squat": "바벨", "leg-press": "머신", "hack-squat": "머신", "lunge": "덤벨", "split-squat": "덤벨", "leg-ext": "머신", "leg-curl": "머신", "hip-thrust": "바벨", "adduction": "머신", "abduction": "머신", "calf-raise": "머신", "bw-squat": "맨몸", "crunch": "맨몸", "cable-crunch": "케이블", "leg-raise": "맨몸", "plank": "맨몸", "side-plank": "맨몸", "treadmill": "유산소", "bike": "유산소", "stairs": "유산소"};
for (const e of EXERCISES) e.eq = EQUIPMENT_OF[e.id] ?? "기타";

/** Muscle groups for the picker's second filter row: an exercise belongs to a group when
 * one of its primary muscles is in it (cardio goes by its part). */
export const MUSCLE_GROUPS = {
  가슴: ["chest"],
  등: ["lats", "upperBack", "lowerBack"],
  어깨: ["frontDelt", "sideDelt", "rearDelt"],
  삼두: ["triceps"],
  이두: ["biceps"],
  전완: ["forearms"],
  복근: ["abs", "obliques"],
  둔근: ["glutes", "abductors"],
  햄스트링: ["hamstrings"],
  대퇴사두: ["quads", "adductors"],
  승모: ["traps"],
  종아리: ["calves"],
  유산소: [],
};

/** The body part an exercise belongs to, worked out from its first primary muscle. */
export function partFor(primary, eq) {
  if (eq === "유산소") return "유산소";
  const m = primary[0];
  if (!m) return "유산소";
  if (m === "chest") return "가슴";
  if (["lats", "upperBack", "lowerBack", "traps"].includes(m)) return "등";
  if (["frontDelt", "sideDelt", "rearDelt"].includes(m)) return "어깨";
  if (["biceps", "triceps", "forearms"].includes(m)) return "팔";
  if (["abs", "obliques"].includes(m)) return "복근";
  return "하체";
}
export function inMuscleGroup(e, group) {
  if (group === "전체") return true;
  if (group === "유산소") return e.part === "유산소";
  return e.primary.some((m) => MUSCLE_GROUPS[group]?.includes(m));
}

/**
 * Look up an exercise by id. `list` (the user's own and edited exercises, as made by
 * exerciseList) is searched first, so the user's changes win over the built-in list.
 */
export function findExercise(id, list = []) {
  return list.find((e) => e.id === id) || EXERCISES.find((e) => e.id === id) || null;
}

const FIELDS = ["name", "part", "kind", "eq", "primary", "secondary", "imgFrom"];

/**
 * Every exercise as the user sees it: built-in ones with the user's edits applied, then
 * the user's own. Hidden ones stay in the list (old records still need their names) but
 * carry hidden: true; edited built-ins carry edited: true, own ones mine: true.
 */
export function exerciseList({ customExercises = [], exerciseEdits = {}, hiddenExercises = [] } = {}) {
  const hidden = new Set(hiddenExercises);
  const builtIn = EXERCISES.map((e) => {
    const edit = exerciseEdits[e.id];
    const changed = edit ? Object.fromEntries(FIELDS.filter((f) => f in edit).map((f) => [f, edit[f]])) : {};
    return { ...e, ...changed, edited: Boolean(edit), hidden: hidden.has(e.id) };
  });
  const own = customExercises.map((e) => ({ ...e, mine: true, hidden: hidden.has(e.id) || Boolean(e.deleted) }));
  return [...own, ...builtIn];
}

/** How a built-in exercise was originally defined (for "restore default"). */
export const builtInExercise = (id) => EXERCISES.find((e) => e.id === id) || null;

// ---- gym equipment (for filling a gym folder) ----------------------------------------
// What a gym can have, at the level you'd tick off walking around it. An exercise is doable
// there when every item it needs is ticked. Only items some built-in exercise needs are listed.
export const GEAR_GROUPS = [
  ["프리웨이트", [["body", "맨몸 운동"], ["barbell", "바벨"], ["dumbbell", "덤벨"], ["bench", "벤치"], ["rack", "스쿼트 랙"], ["bar", "풀업·딥스 바"]]],
  ["케이블", [["cable", "케이블"]]],
  ["머신", [["m-chest", "체스트 프레스"], ["m-pec", "펙덱 (리어 델트)"], ["m-lat", "랫풀다운"], ["m-row", "로우 머신"], ["m-shoulder", "숄더 프레스"], ["m-legpress", "레그 프레스"], ["m-hack", "핵 스쿼트"], ["m-legext", "레그 익스텐션"], ["m-legcurl", "레그 컬"], ["m-hip", "힙 어덕션·어브덕션"], ["m-calf", "카프 레이즈"], ["m-backext", "백 익스텐션"]]],
  ["유산소", [["treadmill", "러닝머신"], ["bike", "실내 자전거"], ["stairs", "천국의 계단"]]],
];
export const GEAR_IDS = GEAR_GROUPS.flatMap(([, items]) => items.map(([id]) => id));
export const GEAR_NEEDS = {
  bench: ["barbell", "bench"], "incline-bench": ["barbell", "bench"], "db-bench": ["dumbbell", "bench"], "incline-db": ["dumbbell", "bench"],
  "chest-press": ["m-chest"], "pec-deck": ["m-pec"], "cable-fly": ["cable"], dips: ["bar"], pushup: ["body"],
  pullup: ["bar"], "lat-pulldown": ["m-lat"], "barbell-row": ["barbell"], "db-row": ["dumbbell", "bench"], "cable-row": ["cable"], "machine-row": ["m-row"],
  deadlift: ["barbell"], rdl: ["barbell"], "back-ext": ["m-backext"], shrug: ["barbell"],
  ohp: ["barbell", "rack"], "db-shoulder": ["dumbbell"], "shoulder-machine": ["m-shoulder"], "lateral-raise": ["dumbbell"], "rear-fly": ["m-pec"], "face-pull": ["cable"],
  "barbell-curl": ["barbell"], "db-curl": ["dumbbell"], "hammer-curl": ["dumbbell"], pushdown: ["cable"], "overhead-ext": ["cable"], "skull-crusher": ["barbell", "bench"],
  squat: ["barbell", "rack"], "front-squat": ["barbell", "rack"], "leg-press": ["m-legpress"], "hack-squat": ["m-hack"], lunge: ["dumbbell"], "split-squat": ["dumbbell", "bench"],
  "leg-ext": ["m-legext"], "leg-curl": ["m-legcurl"], "hip-thrust": ["barbell", "bench"], adduction: ["m-hip"], abduction: ["m-hip"], "calf-raise": ["m-calf"],
  "bw-squat": ["body"], crunch: ["body"], "cable-crunch": ["cable"], "leg-raise": ["bar"], plank: ["body"], "side-plank": ["body"],
  treadmill: ["treadmill"], bike: ["bike"], stairs: ["stairs"],
};
/** Built-in exercises doable with this gear (custom exercises are added by hand). */
export function exercisesForGear(gear) {
  const has = new Set(gear);
  return EXERCISES.filter((e) => GEAR_NEEDS[e.id] && GEAR_NEEDS[e.id].every((g) => has.has(g))).map((e) => e.id);
}
