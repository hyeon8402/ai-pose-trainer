/**
 * Android app only: getting newer screens (the web files) from GitHub Pages into the app's own
 * storage. app-update.js decides when; this does the downloading, so node can test it.
 *
 * The rules, learned on a real phone (2026-12-28, "Missing parent directory"):
 *   - one download at a time: the start-up check and the button share the same one;
 *   - old versions are cleared away BEFORE a download starts, never beside it, and the version
 *     being downloaded is never cleared;
 *   - a download that was cut off goes on where it stopped;
 *   - every file is checked against its SHA-1, and that all of them are there, before the app may
 *     switch to them. A hole in the version the app runs now is filled from the internet.
 */
import { bytesToBase64 } from "./native.js";

export const STAGED = "ai-pose-trainer.webStaged"; // a finished download, waiting for the next start
export const PARTIAL = "ai-pose-trainer.webPartial"; // { version, done }: one that is not finished

/** Which files to fetch for `remote`, given the files this app runs now (`local`). */
export function plan(local, remote) {
  if (!remote?.files || remote.version === local?.version) return null;
  const files = Object.entries(remote.files).map(([path, sha]) => ({ path, sha, same: local?.files?.[path] === sha }));
  return { version: remote.version, files, changed: files.filter((f) => !f.same).length };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Try again a few times: a phone's connection or storage may stumble once. */
async function retry(fn, times = 3, pause = 300) {
  for (let n = 1; ; n++) {
    try {
      return await fn(n);
    } catch (error) {
      if (n >= times) throw error;
      await sleep(pause * n);
    }
  }
}

async function sha1(bytes) {
  if (!globalThis.crypto?.subtle) return null;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** fs: Capacitor's Filesystem; site: where the newest screens are. */
export function createScreens({ fs, site, storage = globalThis.localStorage, fetch = (...a) => globalThis.fetch(...a), pause = 300 }) {
  const read = (key) => {
    try {
      return JSON.parse(storage.getItem(key) || "null");
    } catch (_e) {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch (_e) {
      /* storage full: only the resuming is lost */
    }
  };
  const getJson = (url) => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const readStaged = () => read(STAGED);

  let clearing = Promise.resolve();
  /** Remove old downloaded versions; `current` is the one the app runs now. */
  function cleanUp(current) {
    clearing = (async () => {
      const keep = [current, readStaged()?.version, read(PARTIAL)?.version];
      const { files } = await fs.readdir({ path: "web", directory: "DATA" });
      for (const f of files) {
        const name = f.name ?? f;
        if (!keep.includes(name)) await fs.rmdir({ path: `web/${name}`, directory: "DATA", recursive: true }).catch(() => {});
      }
    })().catch(() => {});
    return clearing;
  }

  async function getFile(f) {
    const load = async (url, cache) => {
      const r = await fetch(url, { cache });
      if (!r.ok) throw new Error(`${f.path}: ${r.status}`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      const sha = await sha1(bytes);
      if (sha && sha !== f.sha) throw new Error(`${f.path}: 내용이 달라요`);
      return bytes;
    };
    // unchanged files come from the copy the app runs now; changed ones from GitHub Pages
    if (f.same) {
      try {
        return await load(f.path, "default");
      } catch (_e) {
        /* missing or damaged here: from the internet */
      }
    }
    return retry((n) => load(`${site}${f.path}?v=${f.sha.slice(0, 10)}${n > 1 ? `-${n}` : ""}`, "no-store"), 3, pause);
  }

  const put = (path, bytes) => {
    const data = bytesToBase64(bytes);
    return retry(() => fs.writeFile({ path, data, directory: "DATA", recursive: true }), 3, pause);
  };

  /** Which files of the version are not in the app's storage. */
  async function holes(dir, files) {
    const there = new Set();
    for (const d of new Set(files.map((f) => f.path.split("/").slice(0, -1).join("/")))) {
      const r = await fs.readdir({ path: d ? `${dir}/${d}` : dir, directory: "DATA" }).catch(() => ({ files: [] }));
      for (const f of r.files) if (f.size !== 0) there.add(`${d ? `${d}/` : ""}${f.name ?? f}`);
    }
    return files.filter((f) => !there.has(f.path));
  }

  async function run(tell) {
    const [local, remote] = await Promise.all([getJson("app-files.json"), getJson(`${site}app-files.json?t=${Date.now()}`)]);
    const p = plan(local, remote);
    if (!p) return null;
    const staged = readStaged();
    if (staged?.version === p.version) {
      staged.base = local?.version ?? null; // still the newest, whatever app it now sits on
      write(STAGED, staged);
      return staged;
    }
    await clearing;
    const dir = `web/${p.version}`;
    const before = read(PARTIAL);
    let done = before?.version === p.version ? Math.min(before.done, p.files.length) : 0;
    write(PARTIAL, { version: p.version, done });
    tell(done, p.files.length);
    for (; done < p.files.length; ) {
      const f = p.files[done];
      await put(`${dir}/${f.path}`, await getFile(f));
      done += 1;
      if (done % 10 === 0) write(PARTIAL, { version: p.version, done });
      tell(done, p.files.length);
    }
    for (const f of await holes(dir, p.files)) await put(`${dir}/${f.path}`, await getFile(f));
    if ((await holes(dir, p.files)).length) {
      storage.removeItem(PARTIAL); // start over next time
      throw new Error("받은 파일이 다 저장되지 않았어요");
    }
    await put(`${dir}/app-files.json`, new TextEncoder().encode(JSON.stringify(remote)));
    const { uri } = await fs.getUri({ path: dir, directory: "DATA" });
    const s = { version: p.version, path: decodeURI(uri.replace(/^file:\/\//, "")), changed: p.changed, base: local?.version ?? null, at: Date.now() };
    storage.setItem(STAGED, JSON.stringify(s));
    storage.removeItem(PARTIAL);
    return s;
  }

  let running = null;
  const listeners = new Set();
  /** Download a newer version, if there is one. Returns it (see STAGED) or null. */
  function download(onProgress) {
    if (onProgress) listeners.add(onProgress);
    running ??= run((done, all) => listeners.forEach((f) => f(done, all))).finally(() => {
      running = null;
      listeners.clear();
    });
    return running;
  }

  return { cleanUp, download, readStaged, getJson };
}
