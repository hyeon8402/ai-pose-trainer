import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { VERSION } from "../js/pose.js";
import { phoneCopy, phoneHeavy } from "../js/pose-files.js";
import { LandmarkFilter, ONE_EURO, OneEuro } from "../js/filter.js";

const app = (PoseFiles) => (globalThis.Capacitor = { isNativePlatform: () => true, convertFileSrc: (p) => `https://localhost/_capacitor_file_${p}`, Plugins: { PoseFiles } });

test("the app carries the same MediaPipe version as the web", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../../android-app/package.json", import.meta.url), "utf8"));
  assert.equal(pkg.devDependencies["@mediapipe/tasks-vision"], VERSION);
});

test("on the web, and in an app without the plugin, there is no phone copy", async () => {
  delete globalThis.Capacitor;
  assert.equal(await phoneCopy(VERSION), null);
  app(undefined);
  assert.equal(await phoneCopy(VERSION), null);
});

test("the phone copy is used only when its version fits and it could be prepared", async (t) => {
  t.mock.method(console, "warn", () => {});
  app({ prepare: async () => ({ version: VERSION, dir: "/d/pose/ab", heavy: "" }) });
  assert.deepEqual(await phoneCopy(VERSION), { base: "https://localhost/_capacitor_file_/d/pose/ab", full: "https://localhost/_capacitor_file_/d/pose/ab/pose_landmarker_full.task", heavy: "" });
  assert.equal(await phoneCopy("9.9.9"), null);
  app({ prepare: async () => { throw new Error("full disk"); } });
  assert.equal(await phoneCopy(VERSION), null);
});

test("heavy: progress while it downloads, '' when it can't, and no listener left behind", async (t) => {
  t.mock.method(console, "warn", () => {});
  let on = null;
  let removed = 0;
  const addListener = async (_n, f) => ((on = f), { remove: () => (removed += 1) });
  const parts = [];
  app({ addListener, heavy: async () => (on({ received: 1, total: 4 }), { path: "/d/h.task" }) });
  assert.equal(await phoneHeavy((x) => parts.push(x)), "https://localhost/_capacitor_file_/d/h.task");
  assert.deepEqual(parts, [0.25]);
  app({ addListener, heavy: async () => { throw new Error("offline"); } });
  assert.equal(await phoneHeavy(), "");
  assert.equal(removed, 2);
  delete globalThis.Capacitor;
});

test("the filter's numbers are the ones the recorded sets were checked with", () => {
  assert.deepEqual(ONE_EURO, { picture: { minCutoff: 1.5, beta: 0.01, dCutoff: 1 }, world: { minCutoff: 1.5, beta: 10, dCutoff: 1 } });
  const f = new OneEuro({ beta: 3 });
  assert.deepEqual([f.minCutoff, f.beta, f.dCutoff], [1.5, 3, 1]);
  const raw = new LandmarkFilter({ smooth: false });
  assert.deepEqual([0, 0.03, 0.06].map((t, i) => raw.apply([[i * 10, 0, 1]], t)[0][0]), [0, 10, 20]);
});
