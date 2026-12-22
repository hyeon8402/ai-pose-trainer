// Calendar photos (눈바디): the log's days, merging backups, and the one-file-each GitHub upload.
import test from "node:test";
import assert from "node:assert/strict";
import { addDayPhoto, allPhotos, backupText, dayPhotos, emptyData, normalize, photoDays, removeDayPhoto, restoreBackup } from "../js/log/store.js";

test("three photos a day at most; removing the last one leaves no empty day", () => {
  const d = emptyData();
  for (const id of ["a", "b", "c"]) assert.equal(addDayPhoto(d, "2026-12-22", id, 1), true);
  assert.equal(addDayPhoto(d, "2026-12-22", "d", 1), false);
  for (const id of ["a", "b", "c"]) removeDayPhoto(d, "2026-12-22", id);
  assert.deepEqual(d.days, {});
});

test("days: bad entries dropped, unknown fields (later: plans, shifts) kept", () => {
  const d = normalize({ days: { "2026-12-22": { photos: [{ id: "a", at: 5 }, { id: "a" }, { id: "../x" }, null], shift: "night" }, nope: { photos: [{ id: "z" }] }, "2026-12-23": {} } });
  assert.deepEqual(d.days, { "2026-12-22": { shift: "night", photos: [{ id: "a", at: 5 }] } });
  removeDayPhoto(d, "2026-12-22", "a");
  assert.deepEqual(d.days, { "2026-12-22": { shift: "night" } });
  assert.deepEqual(normalize({}).days, {});
});

test("merging a backup keeps the photos of both, and of an old backup without days", () => {
  const mine = emptyData();
  const theirs = emptyData();
  addDayPhoto(mine, "2026-12-22", "a", 1);
  addDayPhoto(theirs, "2026-12-22", "a", 1);
  addDayPhoto(theirs, "2026-12-22", "b", 1);
  addDayPhoto(theirs, "2026-12-01", "c", 1);
  const m = restoreBackup(backupText(theirs), mine);
  assert.deepEqual(allPhotos(m), [{ day: "2026-12-01", id: "c" }, { day: "2026-12-22", id: "a" }, { day: "2026-12-22", id: "b" }]);
  const old = emptyData();
  delete old.days;
  assert.deepEqual(photoDays(restoreBackup(backupText(old), mine)), ["2026-12-22"]);
  assert.equal(dayPhotos(mine, "2020-01-01").length, 0);
});

test("GitHub: each photo is sent once, a cut-off goes on, a public repo gets none", async () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const { fetchPhoto, ghConfig, pushBackup, saveGhConfig } = await import("../js/log/ghbackup.js");
  const repo = new Map();
  let isPrivate = true;
  let failOn = null;
  let puts = [];
  globalThis.fetch = async (url, o = {}) => {
    const path = decodeURIComponent(url.split("/repos/me/box")[1]);
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, arrayBuffer: async () => body });
    if (path === "") return reply(200, { private: isPrivate, permissions: { push: true } });
    const f = path.replace("/contents/", "");
    if (o.method === "PUT") {
      if (failOn && f.includes(failOn)) return reply(500);
      puts.push(f);
      repo.set(f, JSON.parse(o.body).content);
      return reply(201, {});
    }
    if (!repo.has(f)) return reply(404);
    if (o.headers.Accept.includes("raw")) return reply(200, Buffer.from(repo.get(f), "base64"));
    return reply(200, { sha: "s" });
  };
  saveGhConfig({ token: "t", repo: "me/box" });
  const photos = [{ day: "2026-12-21", id: "a" }, { day: "2026-12-22", id: "b" }];
  const bytes = Uint8Array.from([255, 216, 0, 128, 7]);
  const push = (list = photos) => pushBackup({ dataText: "{}", mediaText: null, photos: list, getPhoto: async () => new Blob([bytes]) });
  const sent = () => puts.filter((p) => p.includes("photos/"));

  failOn = "_b";
  await assert.rejects(push());
  assert.deepEqual(sent(), ["backup/photos/2026-12-21_a.jpg"]);
  failOn = null;
  await push();
  await push();
  assert.deepEqual(sent(), ["backup/photos/2026-12-21_a.jpg", "backup/photos/2026-12-22_b.jpg"]);
  assert.deepEqual(new Uint8Array(await (await fetchPhoto(photos[1])).arrayBuffer()), bytes);
  assert.equal(await fetchPhoto({ day: "2026-01-01", id: "zz" }), null);

  isPrivate = false;
  puts = [];
  await assert.rejects(push([...photos, { day: "2026-12-23", id: "c" }]), /공개 저장소/);
  assert.deepEqual(sent(), []);
  assert.deepEqual(ghConfig().photosDone, ["a", "b"]);
});
