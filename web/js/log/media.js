/**
 * The user's own exercise pictures (photo or GIF), kept in the browser's IndexedDB
 * because GIFs are too big for localStorage. Nothing is uploaded anywhere.
 * (Written for the Korean fork; not part of the original project.)
 */

const DB = "workout-log-media";
const STORE = "media";
const urls = new Map(); // exercise id -> object URL, ready for <img src>

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("no room")); // a full phone ends here, not in onerror
  });
}

/** Load every picture once at start, so drawing the screen can stay synchronous. */
export async function loadAll() {
  try {
    const db = await open();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve();
        setUrl(cursor.key, cursor.value);
        cursor.continue();
      };
      request.onerror = () => resolve();
    });
  } catch (_error) {
    /* IndexedDB unavailable (private mode): pictures just aren't kept */
  }
}

function setUrl(id, blob) {
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  if (blob) urls.set(id, URL.createObjectURL(blob));
  else urls.delete(id);
}

export const mediaUrl = (id) => urls.get(id) || null;

export async function putMedia(id, blob) {
  await run("readwrite", (store) => store.put(blob, id));
  setUrl(id, blob);
}

export async function deleteMedia(id) {
  await run("readwrite", (store) => store.delete(id));
  setUrl(id, null);
}

/** The kept ids (exercise id, "m:<folder>:<gear>" machine photo, "d:<id>" calendar photo). */
export const mediaIds = () => [...urls.keys()];

/** One picture as it is kept, or null. */
export async function getMedia(id) {
  return (await run("readonly", (store) => store.get(id))) || null;
}

/** Pictures as data URLs, for the backup file; `want(id)` picks which. */
export async function exportMedia(want = () => true) {
  const out = {};
  try {
    const db = await open();
    const entries = await new Promise((resolve) => {
      const list = [];
      const request = db.transaction(STORE, "readonly").objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const c = request.result;
        if (!c) return resolve(list);
        if (want(c.key)) list.push([c.key, c.value]);
        c.continue();
      };
      request.onerror = () => resolve(list);
    });
    for (const [id, blob] of entries) out[id] = await blobToDataUrl(blob);
  } catch (_error) {
    /* nothing to add */
  }
  return out;
}

/** @returns how many pictures could not be stored */
export async function importMedia(map = {}) {
  let failed = 0;
  for (const [id, dataUrl] of Object.entries(map)) {
    try {
      const blob = await (await fetch(dataUrl)).blob();
      await putMedia(id, blob);
    } catch (_error) {
      failed += 1; // broken, or no room left
    }
  }
  return failed;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
