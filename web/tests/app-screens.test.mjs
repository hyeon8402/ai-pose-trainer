import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { PARTIAL, STAGED, createScreens } from "../js/app-screens.js";

const sha = (t) => crypto.createHash("sha1").update(t).digest("hex");
const manifest = (version, files) => ({ version, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)])) });
const tick = () => new Promise((r) => setTimeout(r, 1));

/** The app's storage as on the phone: a folder removed while writing makes the write fail. */
function phone({ old = {}, next = {}, failWrites = 0, offlineAfter = Infinity } = {}) {
  const disk = new Map(); // path -> text
  const store = new Map();
  const log = { writes: [], fetched: [], active: 0, most: 0 };
  const fs = {
    async writeFile({ path, data }) {
      log.active++; log.most = Math.max(log.most, log.active);
      await tick();
      log.active--;
      if (failWrites-- > 0) throw new Error("Missing parent directory");
      log.writes.push(path);
      disk.set(path, Buffer.from(data, "base64").toString());
    },
    async readdir({ path }) {
      const names = new Map();
      for (const [k, v] of disk) if (k.startsWith(`${path}/`)) { const [n, more] = k.slice(path.length + 1).split("/"); names.set(n, more ? 4096 : v.length); }
      if (!names.size) throw new Error("no such folder");
      return { files: [...names].map(([name, size]) => ({ name, size })) };
    },
    async rmdir({ path }) { await tick(); for (const k of [...disk.keys()]) if (k.startsWith(`${path}/`)) disk.delete(k); },
    async getUri({ path }) { return { uri: `file:///data/${path}` }; },
  };
  const oldM = manifest("v1", old), newM = manifest("v2", next);
  const state = { old: { ...old }, offlineAfter };
  const reply = (t) => (t === undefined ? { ok: false, status: 404 } : { ok: true, json: async () => JSON.parse(t), arrayBuffer: async () => new TextEncoder().encode(t).buffer });
  const fetch = async (url) => {
    await tick();
    const remote = url.startsWith("https://site/");
    const path = url.replace("https://site/", "").split("?")[0];
    if (path === "app-files.json") return reply(JSON.stringify(remote ? newM : oldM));
    log.fetched.push((remote ? "net:" : "app:") + path);
    if (remote && log.fetched.filter((x) => x.startsWith("net:")).length > state.offlineAfter) throw new Error("offline");
    return reply((remote ? next : state.old)[path]);
  };
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  return { disk, store, log, state, screens: createScreens({ fs, site: "https://site/", storage, fetch, pause: 1 }) };
}
const many = (n, tag) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`js/${i % 7}/f${i}.js`, `${i} ${i % 3 ? "same" : tag}`]));
const complete = (p, files) => Object.entries(files).every(([k, v]) => p.disk.get(`web/v2/${k}`) === v);

test("two checks at once (start-up and the button) share one download", async () => {
  const next = many(40, "new");
  const p = phone({ old: many(40, "old"), next });
  const seen = [];
  const [a, b] = await Promise.all([p.screens.download(), p.screens.download((d) => seen.push(d))]);
  assert.equal(a, b);
  assert.equal(p.log.most, 1); // never two writes at the same time
  assert.equal(p.log.writes.length, 41);
  assert.equal(seen.at(-1), 40);
  assert.ok(complete(p, next));
});

test("clearing old versions never touches the one being downloaded", async () => {
  const next = many(40, "new");
  const p = phone({ old: many(40, "old"), next });
  for (let i = 0; i < 30; i++) p.disk.set(`web/v0/f${i}`, "x");
  const clean = p.screens.cleanUp("v1");
  const got = p.screens.download();
  await tick(); await tick(); await tick();
  p.screens.cleanUp("v1"); // another page was opened meanwhile
  await Promise.all([clean, got]);
  assert.ok(complete(p, next));
  assert.ok(![...p.disk.keys()].some((k) => k.startsWith("web/v0/")));
});

test("a write that fails once is tried again", async () => {
  const next = many(12, "new");
  const p = phone({ old: many(12, "old"), next, failWrites: 2 });
  assert.equal((await p.screens.download()).version, "v2");
  assert.ok(complete(p, next));
});

test("cut off half-way: nothing is switched to, and the next try goes on from there", async () => {
  const next = many(60, "new");
  const p = phone({ old: many(60, "old"), next, offlineAfter: 12 });
  await assert.rejects(p.screens.download());
  assert.equal(p.store.has(STAGED), false);
  const had = JSON.parse(p.store.get(PARTIAL)).done;
  assert.ok(had >= 30, `${had}`);
  p.state.offlineAfter = Infinity;
  p.log.writes.length = 0;
  await p.screens.cleanUp("v1"); // the app was opened again
  await p.screens.download();
  assert.ok(p.log.writes.length <= 61 - had);
  assert.ok(complete(p, next));
  assert.equal(p.store.has(PARTIAL), false);
});

test("a file missing or damaged in the running version comes from the internet", async () => {
  const next = many(20, "new");
  const p = phone({ old: many(20, "old"), next });
  delete p.state.old["js/1/f1.js"];
  p.state.old["js/2/f2.js"] = "damaged";
  await p.screens.download();
  assert.ok(complete(p, next));
  assert.ok(p.log.fetched.includes("net:js/1/f1.js") && p.log.fetched.includes("net:js/2/f2.js"));
});
