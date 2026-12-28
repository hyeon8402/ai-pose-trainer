// Saving a video in the app: into the gallery (MediaSaver, app-7+), else the share sheet.
// native.js reads window.Capacitor when it loads, so a fake app is set up first.
import test from "node:test";
import assert from "node:assert/strict";

const calls = [];
const files = new Map();
const plugins = {
  Filesystem: {
    async writeFile({ path, data }) { calls.push(["write", path, data.length]); files.set(path, Buffer.from(data, "base64")); return { uri: `file:///cache/${path}` }; },
    async appendFile({ path, data }) { calls.push(["append", path, data.length]); files.set(path, Buffer.concat([files.get(path), Buffer.from(data, "base64")])); },
    async deleteFile({ path }) { calls.push(["delete", path]); files.delete(path); },
  },
  Share: { async share(o) { calls.push(["share", o.files[0]]); if (plugins.Share.cancel) throw new Error("Share canceled"); } },
  MediaSaver: { async saveVideo(o) { calls.push(["gallery", o.path, o.name, o.mime]); if (plugins.MediaSaver.fail) throw new Error("FAILED"); return { uri: "content://media/1" }; }, async saveFile(o) { calls.push(["file", o.name, o.mime]); if (plugins.MediaSaver.fail) throw new Error("UNIMPLEMENTED"); } },
};
const el = () => ({ style: {}, setAttribute() {}, append() {}, addEventListener() {}, remove() {} });
globalThis.document = { getElementById: () => null, createElement: el, body: { append: () => calls.push(["toast"]) }, head: { append() {} }, documentElement: { classList: { add() {} } }, addEventListener() {} };
globalThis.HTMLAnchorElement = class { click() {} };
globalThis.window = globalThis;
globalThis.addEventListener ??= () => {};
globalThis.Capacitor = { isNativePlatform: () => true, Plugins: plugins };
const { saveFile, saveVideo, writeCache } = await import("../js/native.js");

const video = (n) => new Blob([Uint8Array.from({ length: n }, (_, i) => i % 251)], { type: "video/mp4" });

test("big videos go to the cache in 3 MB pieces, byte for byte", async () => {
  calls.length = 0;
  const b = video(7 * 1024 * 1024 + 5);
  const uri = await writeCache(b, "big.mp4");
  assert.equal(uri, "file:///cache/big.mp4");
  assert.deepEqual(calls.map((c) => c[0]), ["write", "append", "append"]);
  assert.ok(files.get("big.mp4").equals(Buffer.from(await b.arrayBuffer())));
  assert.equal((await writeCache(new Blob([]), "empty.mp4")), "file:///cache/empty.mp4");
});

test("app-7: into the gallery with a 보내기 toast, no share sheet", async () => {
  calls.length = 0;
  assert.equal(await saveVideo(video(100), "a.mp4"), "gallery");
  assert.deepEqual(calls.map((c) => c[0]), ["write", "gallery", "toast"]);
  assert.deepEqual(calls[1].slice(1), ["file:///cache/a.mp4", "a.mp4", "video/mp4"]);
});

test("the previous cache copy is removed when the next video is saved", async () => {
  calls.length = 0;
  await saveVideo(video(10), "b.mp4");
  assert.deepEqual(calls[0], ["delete", "a.mp4"]);
});

test("gallery fails or an older app → the share sheet; closing it is not an error", async () => {
  calls.length = 0;
  plugins.MediaSaver.fail = true;
  assert.equal(await saveVideo(video(10), "c.mp4"), "shared");
  assert.ok(calls.some((c) => c[0] === "share"));
  plugins.MediaSaver.fail = false;
  const saver = plugins.MediaSaver;
  delete plugins.MediaSaver;
  plugins.Share.cancel = true;
  assert.equal(await saveVideo(video(10), "d.mp4"), "shared");
  plugins.Share.cancel = false;
  plugins.MediaSaver = saver;
});

test("a picture or a PDF: saved with a toast; an older app opens the share sheet", async () => {
  calls.length = 0;
  const pdf = new Blob(["%PDF-"], { type: "application/pdf" });
  assert.equal(await saveFile(pdf, "a.pdf"), "saved");
  assert.deepEqual(calls.map((c) => c[0]), ["write", "file", "toast"]);
  assert.deepEqual(calls[1], ["file", "a.pdf", "application/pdf"]);
  calls.length = 0;
  plugins.MediaSaver.fail = true;
  assert.equal(await saveFile(pdf, "a.pdf"), "shared");
  plugins.MediaSaver.fail = false;
  const { saveFile: method } = plugins.MediaSaver;
  delete plugins.MediaSaver.saveFile;
  plugins.Share.cancel = true;
  assert.equal(await saveFile(pdf, "a.pdf"), "shared", "closing the share sheet is not an error");
  plugins.Share.cancel = false;
  plugins.MediaSaver.saveFile = method;
});
