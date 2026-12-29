/**
 * The words of the shared exercise list: the app's own, and what else people and AIs call the
 * same muscle, equipment or way of recording.
 */
import { EQUIPMENT, GEAR_GROUPS, MUSCLES } from "../catalog.js";

export const FORMAT = "AI-PT-운동목록";
export const KINDS = [["weight", "무게 × 횟수"], ["assist", "보조 무게 × 횟수"], ["reps", "오직 횟수만"], ["time", "오직 시간만"]];

/** A name to compare: loosely (spaces and signs do not count) or as it is written. */
export const plain = (s) => String(s ?? "").normalize("NFC").toLowerCase().replace(/[\s·_\-()[\]]/g, "");
export const exact = (s) => String(s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const byName = (groups) => new Map(Object.entries(groups).flatMap(([id, names]) => names.split("|").map((n) => [plain(n), id])));
export const MUSCLE_ID = byName(Object.fromEntries(Object.entries({
  chest: "대흉근|가슴 근육|윗가슴|아랫가슴|가슴 상부|가슴 하부|상부 가슴|하부 가슴|대흉근 상부|대흉근 하부|chest|pecs",
  frontDelt: "전면 삼각근|삼각근 전면|전면 어깨|어깨 전면|앞 어깨|front delt|front delts|anterior deltoid",
  sideDelt: "측면 삼각근|삼각근 측면|측면 어깨|어깨 측면|옆 어깨|중간 삼각근|side delt|side delts|lateral deltoid",
  rearDelt: "후면 삼각근|삼각근 후면|후면 어깨|어깨 후면|뒷 어깨|rear delt|rear delts|posterior deltoid",
  biceps: "이두근|상완이두|상완이두근|biceps", triceps: "삼두근|상완삼두|상완삼두근|triceps", forearms: "전완근|팔뚝|forearm|forearms",
  abs: "복직근|코어|코어 근육|abs|core", obliques: "복사근|외복사근|내복사근|obliques",
  traps: "승모|승모근|위쪽 승모|상부 승모|상부 승모근|승모근 상부|승모 상부|traps|upper traps",
  upperBack: "등 위쪽|능형근|등 상부|상부 등|윗등|등 중앙|중부 승모근|하부 승모근|승모근 중부|승모근 하부|승모 중부|승모 하부|upper back|rhomboids|mid back",
  lats: "광배근|활배근|lats|lat", lowerBack: "척추기립근|기립근|하부 등|등 하부|요추|lower back|erectors",
  glutes: "엉덩이|대둔근|둔부|힙|glutes|glute", quads: "대퇴사두근|사두근|사두|앞 허벅지|허벅지 앞|앞벅지|quads|quadriceps",
  hamstrings: "햄스트링근|대퇴이두|대퇴이두근|뒷 허벅지|허벅지 뒤|뒷벅지|hamstring|hamstrings",
  adductors: "내전근군|안쪽 허벅지|허벅지 안쪽|adductor|adductors", abductors: "외전근|엉덩이 옆쪽|중둔근|외전근군|abductor|abductors", calves: "비복근|가자미근|calf|calves",
}).map(([id, more]) => [id, `${MUSCLES[id].name}|${more}`])));
/** "무게 x 횟수", "무게*횟수", "중량과 횟수" are the same thing. */
export const kindKey = (s) => plain(s).replace(/[×x*+&/,]|와|과|및/g, "");
export const KIND_ID = new Map(Object.entries({
  weight: "무게 × 횟수|중량 × 횟수|weight reps", assist: "보조 무게 × 횟수|보조 중량 × 횟수|보조 × 횟수|assist",
  reps: "오직 횟수만|횟수만|횟수|reps", time: "오직 시간만|시간만|시간|초|time",
}).flatMap(([id, names]) => names.split("|").map((n) => [kindKey(n), id])));
export const EQ_ID = byName(Object.fromEntries(EQUIPMENT.map((q) => [q, [q, {
  스미스머신: "스미스|smith|smith machine", 머신: "기계|기구|machine", 맨몸: "맨몸 운동|bodyweight", 케이블: "케이블 머신|cable", 바벨: "barbell", 덤벨: "dumbbell", 케틀벨: "kettlebell", 밴드: "튜빙 밴드|저항 밴드|band", 유산소: "카디오|cardio",
}[q]].filter(Boolean).join("|")])));
export const GEAR = GEAR_GROUPS.flatMap(([, items]) => items);
export const GEAR_NAME = Object.fromEntries(GEAR);
export const GEAR_ID = byName(GEAR_NAME);
export const muscleNames = (ids) => ids.map((m) => MUSCLES[m]?.name).filter(Boolean);
