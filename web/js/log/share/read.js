/**
 * The exercise list out of an AI's answer: finds the JSON between the talk, puts right what AIs
 * and phones do to it, and refuses a text that was cut off.
 */
import { FORMAT, plain } from "./words.js";

/** The example in our own text; it is not part of anybody's list. */
export const EXAMPLE = `{"형식": "${FORMAT}", "운동": [{"이름": "암풀다운", "카테고리": "케이블", "기록방식": "무게 × 횟수", "주근육": ["광배"], "보조근육": ["삼두", "어깨 뒤"]}], "폴더": [{"이름": "회사 헬스장", "운동": ["암풀다운"]}]}`;

export const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const CUT = "글이 중간에 잘렸거나 모양이 깨졌어요. AI에게 'JSON을 끝까지 다시 줘'라고 해 보세요";
/** Does JSON of a list start here? (not a folder's line, which also has "운동") */
const LIST_START = /^\{\s*"(형식|운동|폴더)"\s*:/;
/** An exercise or a folder on its own, the way a list's lines look. */
const ENTRY_START = /^\{\s*"(id|이름)"\s*:/;

/**
 * Every whole {...} or [...] in a text that is JSON, outermost first; `broken` when one that
 * should have been a list (or a line of one) is cut off or is no JSON.
 */
function jsonIn(text) {
  const found = [];
  let broken = false;
  let tries = 0;
  for (let i = 0; i < text.length && tries < 400; i += 1) {
    if (text[i] !== "{" && text[i] !== "[") continue;
    tries += 1;
    let depth = 0;
    let quoted = false;
    let end = -1;
    for (let j = i; j < text.length; j += 1) {
      const c = text[j];
      if (quoted) {
        if (c === "\\") j += 1;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === "{" || c === "[") depth += 1;
      else if ((c === "}" || c === "]") && --depth === 0) {
        end = j;
        break;
      }
    }
    const value = end < 0 ? undefined : tryJson(text.slice(i, end + 1));
    if (value !== undefined) {
      found.push(value);
      i = end;
    } else if (LIST_START.test(text.slice(i, i + 80)) || (text[i] === "[" && ENTRY_START.test(text.slice(i + 1, i + 200).trimStart()))) {
      broken = true;
      if (end < 0) break; // all that follows is inside it
      i = end;
    }
  }
  return { found, broken };
}
function tryJson(s) {
  // what AIs and phones often get wrong: a comma before the closing bracket, a line broken in a name
  for (const t of [s, s.replace(/,(\s*[}\]])/g, "$1").replace(/[\r\n\t]+/g, " ")]) {
    try {
      return JSON.parse(t);
    } catch (_error) {
      /* next */
    }
  }
  return undefined;
}

const ofExercise = (x) => Object.keys(x).some((k) => ["주근육", "주동근", "보조근육", "기록방식", "카테고리", "숨김"].includes(plain(k)));
const objects = (v) => Array.isArray(v) && v.length > 0 && v.every(isObject);
/** { 운동, 폴더 } out of one JSON value, or null when it is something else. */
function listIn(v) {
  if (objects(v)) {
    // a bare array: exercises, or folders (whose 운동 is a list of names)
    if (v.some(ofExercise)) return { 운동: v, 폴더: [] };
    if (v.some((x) => Array.isArray(x.운동) && "이름" in x)) return { 운동: [], 폴더: v };
    return null;
  }
  if (!isObject(v)) return null;
  const line = ("이름" in v || "id" in v) && !("형식" in v);
  if (line) return ofExercise(v) ? { 운동: [v], 폴더: [] } : Array.isArray(v.운동) ? { 운동: [], 폴더: [v] } : null;
  if (!Array.isArray(v.운동) && !Array.isArray(v.폴더)) return null;
  return { 운동: Array.isArray(v.운동) ? v.운동 : [], 폴더: Array.isArray(v.폴더) ? v.폴더 : [] };
}

/** The list out of an answer (text around it is fine). Throws a Korean message. */
export function readText(text) {
  const raw = String(text ?? "").replace(/[\u200b\ufeff]/g, "").replace(/\u00a0/g, " ").replaceAll(EXAMPLE, "");
  if (!raw.trim()) throw new Error("붙여넣은 글이 없어요");
  // as it is; then with what chat apps and AIs do to quotes, and with comments taken out
  const quotes = raw.replace(/&quot;/g, '"').replace(/[\u201c\u201d\u201e\uff02]/g, '"').replace(/，/g, ",").replace(/：/g, ":");
  const bare = quotes.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[\s,{}[\]"])\/\/[^\n]*/g, "$1");
  const tries = [raw, quotes, bare, ...(/['‘’]형식['‘’]|['‘’]운동['‘’]/.test(bare) ? [bare.replace(/['‘’]/g, '"')] : [])];
  let broken = false;
  for (const src of tries) {
    const got = jsonIn(src);
    const lists = got.found.map(listIn).filter(Boolean);
    broken ||= got.broken;
    if (got.broken || !lists.length) continue;
    return { 운동: lists.flatMap((l) => l.운동), 폴더: lists.flatMap((l) => l.폴더) };
  }
  if (/"(kind|workouts)"\s*:/.test(raw)) throw new Error("이 파일은 전체 백업이에요. 설정 → 백업과 복원에서 불러와 주세요");
  if (broken || /"(운동|폴더|주근육)"/.test(quotes)) throw new Error(CUT);
  if (/^\s*\|.*\|/m.test(raw)) throw new Error("표로는 읽을 수 없어요. AI에게 '아까 알려준 JSON 모양으로 줘'라고 해 보세요");
  throw new Error("운동 목록을 찾지 못했어요. AI가 준 답을 코드 상자까지 모두 복사해 주세요");
}
