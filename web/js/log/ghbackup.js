// Automatic backup to a private GitHub repository.
//
// The workout log lives only in this browser. This copies it to a private repo with the
// GitHub REST "contents" API, straight from the phone (no server of ours in between):
//   backup/data.json   the log (workouts, routines, folders, custom exercises, settings)
//   backup/media.json  photos/GIFs the user added to exercises — only uploaded when they changed
//   backup/photos/     calendar photos, one file each, uploaded once: a single file with all
//                      of them would be sent again (and kept again) for every new photo
// Every upload is a commit, so the repo's history is the list of older backups.
//
// The access token (a fine-grained token limited to that one repo) is kept in this
// browser's localStorage under its own key. It is never part of the log, never in a
// backup file, and never in this public app's code.

const KEY = "gh-backup-v1";
const API = "https://api.github.com";
export const DATA_PATH = "backup/data.json";
export const MEDIA_PATH = "backup/media.json";
export const photoPath = ({ day, id }) => `backup/photos/${day}_${id}.jpg`;
export const DEFAULT_REPO = "hyeon8402/workout-backup";

/** { token, repo, lastAt, lastError, mediaHash, photosDone, pending } */
export function ghConfig(storage = globalThis.localStorage) {
  try {
    const c = JSON.parse(storage.getItem(KEY) || "{}");
    return { repo: DEFAULT_REPO, ...c };
  } catch (_error) {
    return { repo: DEFAULT_REPO };
  }
}

export function saveGhConfig(patch, storage = globalThis.localStorage) {
  const next = { ...ghConfig(storage), ...patch };
  try {
    storage.setItem(KEY, JSON.stringify(next));
  } catch (_error) {
    /* storage full: the next try will say so */
  }
  return next;
}

export function forgetGh(storage = globalThis.localStorage) {
  const { repo } = ghConfig(storage);
  storage.setItem(KEY, JSON.stringify({ repo }));
}

export const ghReady = (c = ghConfig()) => Boolean(c.token && /^[\w.-]+\/[\w.-]+$/.test(c.repo || ""));

/** UTF-8 text (or bytes) → base64, in chunks so big backups don't blow the call stack. */
export function toBase64(text) {
  const bytes = text instanceof Uint8Array ? text : new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Short, stable fingerprint of a string (to skip re-uploading unchanged photos). */
export function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `${text.length}-${(h >>> 0).toString(36)}`;
}

async function call(c, path, options = {}) {
  const res = await fetch(`${API}/repos/${c.repo}${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${c.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.headers || {}),
    },
  });
  if (res.ok) return res;
  const status = res.status;
  if (status === 401) throw new Error("열쇠(토큰)가 틀렸거나 만료됐어요. 새로 만들어 넣어 주세요.");
  if (status === 403) throw new Error("이 열쇠로는 저장소에 쓸 수 없어요. 권한(Contents: Read and write)을 확인해 주세요.");
  if (status === 404) {
    const e = new Error(`저장소 ${c.repo}를 찾을 수 없어요. 이름과 열쇠의 저장소 선택을 확인해 주세요.`);
    e.status = 404;
    throw e;
  }
  throw new Error(`GitHub 응답 오류 (${status})`);
}

/** Check that the token can see the repo and that it is private. */
export async function checkRepo(c = ghConfig()) {
  const info = await (await call(c, "")).json();
  if (!info.private) throw new Error("이 저장소는 공개 저장소예요. 기록이 다 보이니 비공개 저장소를 써 주세요.");
  if (info.permissions && !info.permissions.push) throw new Error("이 열쇠로는 저장소에 쓸 수 없어요 (읽기 전용).");
  return info;
}

async function currentSha(c, path) {
  try {
    const meta = await (await call(c, `/contents/${path}`)).json();
    return meta.sha || null;
  } catch (error) {
    if (error.status === 404) return null; // first backup
    throw error;
  }
}

async function putFile(c, path, text, message) {
  const sha = await currentSha(c, path);
  await call(c, `/contents/${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, content: toBase64(text), ...(sha ? { sha } : {}) }),
  });
}

/**
 * Calendar photos not in the repo yet, one file each. The repo is asked again whether it is
 * still private first. Each finished one is remembered, so a cut-off upload goes on from there.
 */
async function pushPhotos(c, photos, getPhoto) {
  const done = new Set(c.photosDone || []);
  const todo = photos.filter((p) => !done.has(p.id));
  if (!todo.length) return;
  await checkRepo(c);
  for (const p of todo) {
    const blob = await getPhoto(p.id);
    if (!blob) continue; // not on this phone
    const path = photoPath(p);
    if (!(await currentSha(c, path))) {
      const content = toBase64(new Uint8Array(await blob.arrayBuffer()));
      await call(c, `/contents/${path}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: `눈바디 사진 (${p.day})`, content }),
      });
    }
    done.add(p.id);
    saveGhConfig({ photosDone: [...done] });
  }
}

/** A calendar photo from the repo, or null if it is not there. */
export async function fetchPhoto(photo) {
  try {
    const res = await call(ghConfig(), `/contents/${photoPath(photo)}`, { headers: { Accept: "application/vnd.github.raw+json" } });
    return new Blob([await res.arrayBuffer()], { type: "image/jpeg" });
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/**
 * Upload a backup. dataText is the log's backup text without photos; mediaText is the
 * exercise photos' backup text, uploaded only when it changed since the last upload;
 * photos are the calendar's ([{ day, id }], read with getPhoto(id)).
 */
export async function pushBackup({ dataText, mediaText, label, photos = [], getPhoto }) {
  const c = ghConfig();
  if (!ghReady(c)) throw new Error("GitHub 백업이 연결되지 않았어요");
  const when = new Date().toLocaleString("ko-KR", { hour12: false });
  await putFile(c, DATA_PATH, dataText, `백업: ${label || "운동 기록"} (${when})`);
  let mediaHash = c.mediaHash;
  if (mediaText) {
    const h = hashText(mediaText);
    if (h !== c.mediaHash) {
      await putFile(c, MEDIA_PATH, mediaText, `사진 백업 (${when})`);
      mediaHash = h;
    }
  }
  await pushPhotos(c, photos, getPhoto);
  return saveGhConfig({ lastAt: Date.now(), lastError: null, pending: false, mediaHash });
}

/** Older backups of the log: [{ sha, date, message }], newest first. */
export async function listBackups(limit = 30) {
  const c = ghConfig();
  const list = await (await call(c, `/commits?path=${encodeURIComponent(DATA_PATH)}&per_page=${limit}`)).json();
  return list.map((x) => ({ sha: x.sha, date: x.commit?.committer?.date || x.commit?.author?.date, message: x.commit?.message || "" }));
}

/** The text of a file as it was at a commit (or now). null if it does not exist. */
export async function fetchFile(path, ref) {
  const c = ghConfig();
  try {
    const res = await call(c, `/contents/${path}${ref ? `?ref=${ref}` : ""}`, { headers: { Accept: "application/vnd.github.raw+json" } });
    return await res.text();
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}
