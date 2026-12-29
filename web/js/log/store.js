/**
 * Saving the workout log in the phone's browser (localStorage), plus backup files.
 *
 * Nothing leaves the phone. Because clearing the browser's data would also clear the log,
 * the app asks the browser to keep it ("persistent storage") and offers a backup file.
 * (Written for the Korean fork; not part of the original project.)
 */

import { mergePlan, normalizePlan } from "./plan.js";

export const STORAGE_KEY = "workout-log-v1";
export const BACKUP_KIND = "ai-pose-trainer-workout-log";

export function emptyData() {
  return {
    version: 1,
    workouts: [], // finished and running workouts (a running one has end: null)
    customExercises: [],
    exerciseEdits: {}, // built-in exercise id -> { name, part, kind, primary, secondary }
    hiddenExercises: [], // ids hidden from the exercise picker
    folders: [], // [{ id, name, color?, gear?, exIds }] gear: what the gym has (catalog GEAR_IDS) e.g. one per gym, holding what can be done there
    favorites: [], // exercise ids marked ♥ in the picker
    routines: [], // [{ id, name, exIds, lastUsed }] saved lists of exercises to start from
    body: [], // [{ day: "YYYY-MM-DD", kg, smm }] body weight and skeletal muscle mass (kg), one per day
    days: {}, // "YYYY-MM-DD" -> { photos: [{ id, at }] } what the calendar keeps for a day (plan.js adds shift and ex)
    plan: { turns: [], items: [] }, // work shifts and events, see plan.js
    settings: { restSeconds: 90, sound: true, alarmVolume: "high", bgAlarm: true },
  };
}

/** Fill in anything missing, so older or hand-edited data still loads. */
export function normalize(raw) {
  const base = emptyData();
  if (!raw || typeof raw !== "object") return base;
  const data = { ...base, ...raw, settings: { ...base.settings, ...(raw.settings || {}) } };
  data.workouts = (Array.isArray(raw.workouts) ? raw.workouts : [])
    .filter((w) => w && typeof w.start === "number")
    .map((w) => ({
      id: String(w.id ?? newId()),
      start: w.start,
      end: typeof w.end === "number" ? w.end : null,
      note: typeof w.note === "string" ? w.note : "",
      ...(typeof w.title === "string" && w.title ? { title: w.title } : {}),
      ...(w.planned === true && w.end == null ? { planned: true } : {}),
      ...(Number.isInteger(w.rating) && w.rating >= 1 && w.rating <= 5 ? { rating: w.rating } : {}),
      ...(typeof w.gymId === "string" && w.gymId ? { gymId: w.gymId } : {}),
      exercises: (Array.isArray(w.exercises) ? w.exercises : []).map((e) => ({
        exId: String(e.exId),
        ...(typeof e.note === "string" && e.note ? { note: e.note } : {}),
        ...(Number.isFinite(e.rest) && e.rest >= 0 && e.rest <= 600 ? { rest: e.rest } : {}),
        ...(e.strap === true ? { strap: true } : {}), // done with lifting straps
        sets: (Array.isArray(e.sets) ? e.sets : []).map(normalizeSet),
      })),
    }));
  data.customExercises = (Array.isArray(raw.customExercises) ? raw.customExercises : []).filter(
    (e) => e && e.id && e.name,
  );
  data.exerciseEdits =
    raw.exerciseEdits && typeof raw.exerciseEdits === "object" && !Array.isArray(raw.exerciseEdits)
      ? raw.exerciseEdits
      : {};
  data.hiddenExercises = Array.isArray(raw.hiddenExercises) ? raw.hiddenExercises.map(String) : [];
  data.favorites = Array.isArray(raw.favorites) ? [...new Set(raw.favorites.map(String))] : [];
  data.routines = (Array.isArray(raw.routines) ? raw.routines : [])
    .filter((r) => r && r.id && typeof r.name === "string")
    .map((r) => ({
      id: String(r.id),
      name: r.name,
      exIds: Array.isArray(r.exIds) ? r.exIds.map(String) : [],
      ...(typeof r.lastUsed === "number" ? { lastUsed: r.lastUsed } : {}),
    }));
  data.body = normalizeBody(raw.body);
  data.days = normalizeDays(raw.days);
  data.plan = normalizePlan(raw.plan);
  data.folders = (Array.isArray(raw.folders) ? raw.folders : [])
    .filter((f) => f && f.id && typeof f.name === "string")
    .map((f) => ({ id: String(f.id), name: f.name, ...(typeof f.color === "string" && /^#[0-9a-f]{6}$/i.test(f.color) ? { color: f.color } : {}), ...(Array.isArray(f.gear) ? { gear: [...new Set(f.gear.filter((g) => typeof g === "string"))] } : {}), ...machinesOf(f), ...dumbbellsOf(f), exIds: Array.isArray(f.exIds) ? [...new Set(f.exIds.map(String))] : [] }));
  return data;
}

/** A gym folder's machine notes: { [gearId]: { name } } (photos live in media as "m:<folder>:<gear>"). */
/** Dumbbell weights a gym has, kg: positive, at most 200, 0.25 steps, sorted, no repeats. */
function dumbbellsOf(f) {
  if (!Array.isArray(f.dumbbells)) return {};
  const w = [...new Set(f.dumbbells.map(Number).filter((v) => Number.isFinite(v) && v > 0 && v <= 200).map((v) => Math.round(v * 4) / 4))].sort((a, b) => a - b);
  return w.length ? { dumbbells: w } : {};
}

function machinesOf(f) {
  if (!f.machines || typeof f.machines !== "object") return {};
  const out = {};
  for (const [g, m] of Object.entries(f.machines)) {
    const name = typeof m?.name === "string" ? m.name.trim().slice(0, 40) : "";
    if (name || m?.photo) out[g] = { ...(name ? { name } : {}), ...(m?.photo ? { photo: true } : {}) };
  }
  return Object.keys(out).length ? { machines: out } : {};
}

// ---- body weight and skeletal muscle mass -----------------------------------------
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const BODY_RANGE = { kg: [20, 300], smm: [5, 150] };
const bodyNum = (v, key) => {
  const n = v === "" || v == null ? NaN : Number(v);
  const [lo, hi] = BODY_RANGE[key];
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 10) / 10 : null;
};

/** One entry per day (the last one wins), sorted by day, numbers in sane ranges. */
function normalizeBody(raw) {
  const byDay = new Map();
  for (const b of Array.isArray(raw) ? raw : []) {
    if (!b || !DAY_RE.test(b.day)) continue;
    const e = { day: b.day, kg: bodyNum(b.kg, "kg"), smm: bodyNum(b.smm, "smm") };
    if (e.kg !== null || e.smm !== null) byDay.set(e.day, e);
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/**
 * Set (or clear) the body record of a day. Empty / out-of-range values are dropped; a day
 * with neither number is removed. Returns the entry or null.
 */
export function setBody(data, day, { kg = null, smm = null } = {}) {
  if (!DAY_RE.test(day)) throw new Error("bad day");
  data.body = (data.body || []).filter((b) => b.day !== day);
  const e = { day, kg: bodyNum(kg, "kg"), smm: bodyNum(smm, "smm") };
  if (e.kg === null && e.smm === null) return null;
  data.body.push(e);
  data.body.sort((a, b) => (a.day < b.day ? -1 : 1));
  return e;
}

// ---- what the calendar keeps for a day ---------------------------------------------
export const MAX_DAY_PHOTOS = 3;

/** Days with something in them. Fields this version does not know are kept as they are. */
function normalizeDays(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [day, d] of Object.entries(raw)) {
    if (!DAY_RE.test(day) || !d || typeof d !== "object" || Array.isArray(d)) continue;
    const { photos, ...rest } = d;
    const seen = new Set();
    const list = (Array.isArray(photos) ? photos : [])
      .filter((p) => p && /^[\w-]+$/.test(p.id) && !seen.has(p.id) && seen.add(p.id))
      .map((p) => ({ id: p.id, at: Number.isFinite(p.at) ? p.at : 0 }));
    if (list.length || Object.keys(rest).length) out[day] = { ...rest, ...(list.length ? { photos: list } : {}) };
  }
  return out;
}

/** Two sets of days as one: `mine` wins, photos of both are kept. */
function mergeDays(mine, theirs) {
  const out = { ...theirs };
  for (const [day, d] of Object.entries(mine || {})) {
    const photos = [...(d.photos || []), ...(theirs[day]?.photos || [])];
    out[day] = { ...theirs[day], ...d, photos };
  }
  return normalizeDays(out);
}

export const dayPhotos = (data, day) => data.days?.[day]?.photos || [];
/** Days that have a photo, oldest first. */
export const photoDays = (data) => Object.keys(data.days || {}).filter((k) => dayPhotos(data, k).length).sort();
/** Every photo: [{ day, id }], oldest day first. */
export const allPhotos = (data) => photoDays(data).flatMap((day) => dayPhotos(data, day).map(({ id }) => ({ day, id })));

/** @returns false when the day is full */
export function addDayPhoto(data, day, id, at = Date.now()) {
  if (!DAY_RE.test(day)) throw new Error("bad day");
  const list = dayPhotos(data, day);
  if (list.length >= MAX_DAY_PHOTOS) return false;
  data.days = { ...data.days, [day]: { ...data.days?.[day], photos: [...list, { id, at }] } };
  return true;
}

export function removeDayPhoto(data, day, id) {
  if (!data.days?.[day]) return;
  const photos = dayPhotos(data, day).filter((p) => p.id !== id);
  data.days = normalizeDays({ ...data.days, [day]: { ...data.days[day], photos } });
}

/** The record of a day, and the latest earlier value of each number (for the change). */
export function bodyOn(data, day) {
  const list = data.body || [];
  const entry = list.find((b) => b.day === day) || null;
  const before = list.filter((b) => b.day < day);
  const last = (key) => [...before].reverse().find((b) => b[key] !== null) || null;
  return { entry, prevKg: last("kg"), prevSmm: last("smm") };
}

export function normalizeSet(s = {}) {
  const num = (v) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    kg: num(s.kg),
    reps: num(s.reps),
    sec: num(s.sec),
    type: ["normal", "warmup", "compound", "super", "tri", "drop", "amrap", "failure", "assisted"].includes(s.type) ? s.type : "normal",
    rir: num(s.rir),
    done: Boolean(s.done),
    ...(typeof s.doneAt === "number" ? { doneAt: s.doneAt } : {}),
    // grip for this set; "normal" is left out
    ...(["wide", "narrow", "under", "neutral", "mixed"].includes(s.grip) ? { grip: s.grip } : {}),
    // rest after this set, in seconds; missing = the exercise's (or the app's) default
    ...(typeof s.rest === "number" && Number.isFinite(s.rest) && s.rest >= 0 && s.rest <= 600 ? { rest: Math.round(s.rest) } : {}),
    ...(s.cam && typeof s.cam === "object" ? { cam: normalizeCam(s.cam) } : {}),
  };
}

/** Camera-counter results kept with a set: { score, velocityLoss, … }, see set-result.js. */
function normalizeCam(cam) {
  const out = {};
  for (const key of ["score", "velocityLoss", "meanVelocity", "depth", "lower", "reps"]) {
    if (typeof cam[key] === "number" && Number.isFinite(cam[key])) out[key] = cam[key];
  }
  if (/^(live|file)-(lite|full|heavy)$/.test(cam.via)) out.via = cam.via;
  if (/^\d{1,16}-\d{1,16}$/.test(cam.clip)) out.clip = cam.clip;
  return out;
}

/** Which log exercise a camera exercise is. */
export const CAMERA_TO_LOG = { Squat: "squat", "Hack squat": "hack-squat", "Push-up": "pushup", "Bench press": "bench", "Chest press": "chest-press" };

const entryFor = (w, exId) => {
  // the same exercise may be in the plan twice: the one with sets still to do comes first
  const same = (w?.exercises ?? []).filter((e) => e.exId === exId);
  return same.find((e) => e.sets.some((x) => !x.done)) ?? same.at(-1);
};
/** The weight planned for the next set of this exercise in the running workout, or null. */
export const plannedKg = (data, exId) => entryFor(data.workouts.find((x) => x.end === null), exId)?.sets.find((x) => !x.done)?.kg ?? null;

/**
 * Add a finished camera set to the log: to today's running workout (one is started if
 * there is none, so the next sets join it). Returns the workout.
 */
export function addCameraSet(data, { exId, kg = null, reps, startedAt, cam = {}, now = Date.now() }) {
  let w = data.workouts.find((x) => x.end === null);
  if (!w) {
    w = { id: newId(), start: Math.min(startedAt ?? now, now), end: null, note: "", exercises: [] };
    data.workouts.push(w);
  } else if (w.planned) {
    // a set done with the camera starts a workout that was only planned
    delete w.planned;
    w.start = Math.min(startedAt ?? now, now);
  }
  let entry = entryFor(w, exId);
  if (!entry) {
    entry = { exId, sets: [] };
    w.exercises.push(entry);
  }
  // fill the first empty, unfinished set if there is one (pre-filled from last time), else add one
  const set = normalizeSet({ kg, reps, done: true, doneAt: now, cam });
  const empty = entry.sets.findIndex((x) => !x.done);
  if (empty >= 0) {
    const { type, grip, rest, kg: planned } = entry.sets[empty]; // what was planned for this set
    entry.sets[empty] = normalizeSet({ ...set, kg: set.kg ?? planned, type, grip, rest });
  }
  else entry.sets.push(set);
  return w;
}

let counter = 0;
export function newId() {
  counter += 1;
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function load(storage = globalThis.localStorage) {
  try {
    const text = storage && storage.getItem(STORAGE_KEY);
    return normalize(text ? JSON.parse(text) : null);
  } catch (_error) {
    return emptyData();
  }
}

/** @returns true when saved */
export function save(data, storage = globalThis.localStorage) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (_error) {
    return false;
  }
}

/** Ask the browser not to clear this site's data when space runs low. */
export async function askToKeep() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (_error) {
    /* not supported */
  }
  return false;
}

/** `media`: the user's own pictures as { exerciseId: dataURL } (optional). */
export function backupText(data, media = {}) {
  return JSON.stringify({ kind: BACKUP_KIND, exportedAt: new Date().toISOString(), data, media }, null, 1);
}

/** The pictures inside a backup file's text ({} if none). */
export function backupMedia(text) {
  try {
    const parsed = JSON.parse(text);
    return parsed && parsed.media && typeof parsed.media === "object" ? parsed.media : {};
  } catch (_error) {
    return {};
  }
}

/**
 * Read a backup file's text. With merge, workouts already in `current` (same id) are
 * kept and only new ones are added. Throws a Korean message on a wrong file.
 */
export function restoreBackup(text, current, { merge = true } = {}) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_error) {
    throw new Error("백업 파일을 읽을 수 없어요 (JSON이 아니에요)");
  }
  if (!parsed || parsed.kind !== BACKUP_KIND || !parsed.data) {
    throw new Error("이 앱의 백업 파일이 아니에요");
  }
  const incoming = normalize(parsed.data);
  if (!merge) return incoming;
  if (current.workouts.some((w) => w.end === null)) {
    // a backup made in the middle of a workout: only one can be running
    incoming.workouts = incoming.workouts.flatMap((w) => {
      if (w.end !== null) return [w];
      const exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.done) })).filter((e) => e.sets.length);
      const times = exercises.flatMap((e) => e.sets.map((s) => s.doneAt ?? w.start));
      const { planned, ...rest } = w;
      return exercises.length ? [{ ...rest, exercises, end: Math.max(w.start, ...times) }] : [];
    });
  }
  const ids = new Set(current.workouts.map((w) => w.id));
  const customIds = new Set(current.customExercises.map((e) => e.id));
  return {
    ...current,
    workouts: [...current.workouts, ...incoming.workouts.filter((w) => !ids.has(w.id))],
    customExercises: [
      ...current.customExercises,
      ...incoming.customExercises.filter((e) => !customIds.has(e.id)),
    ],
    // changes already made on this phone win; the backup only fills in the rest
    exerciseEdits: { ...incoming.exerciseEdits, ...current.exerciseEdits },
    hiddenExercises: [...new Set([...current.hiddenExercises, ...incoming.hiddenExercises])],
    favorites: [...new Set([...current.favorites, ...incoming.favorites])],
    routines: [...current.routines, ...incoming.routines.filter((r) => !current.routines.some((c) => c.id === r.id))],
    // body records: this phone's entry wins on the same day
    body: normalizeBody([...incoming.body, ...(current.body || [])]),
    days: mergeDays(current.days, incoming.days),
    plan: mergePlan(current.plan, incoming.plan),
    folders: [
      ...current.folders,
      ...incoming.folders.filter((f) => !current.folders.some((c) => c.id === f.id)),
    ],
  };
}

/** Part of the day for a workout title, e.g. "저녁". */
export function dayPart(ms) {
  const h = new Date(ms).getHours();
  if (h < 5) return "새벽";
  if (h < 11) return "아침";
  if (h < 14) return "점심";
  if (h < 17) return "오후";
  if (h < 21) return "저녁";
  return "밤";
}
