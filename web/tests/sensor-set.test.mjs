import test from "node:test";
import assert from "node:assert/strict";
import { dropLast, freezeSet, repsOf, undoDrop } from "../js/sensor-set.js";
import { SensorLink } from "../js/sensor-link.js";

const wrist = (v, shallow = false) => ({ meanVelocity: v, travelCm: 40, shallow, at: v });
const counter = (reps, attempts) => ({ reps, attempts, finish() {} });
const deep = (at, full = true) => ({ at, depth: 90, upSpeed: 100, full });

test("taking off the last rep keeps shallow reps out of the slowdown, as the counter does", () => {
  const set = freezeSet(counter([wrist(0.5), wrist(0.48), wrist(0.1, true), wrist(0.45), wrist(0.2)]), counter([], []));
  dropLast(set, "wrist");
  assert.deepEqual([set.proc.summary().reps, set.proc.summary().shallow, set.proc.summary().velocityLoss], [4, 1, 10]); // 0.5 -> 0.45
  undoDrop(set);
  assert.equal(repsOf(set, "wrist").length, 5);
});

test("undo after changing where it is worn puts the rep back into its own list", () => {
  const set = freezeSet(counter([wrist(0.5), wrist(0.4)]), counter([deep(1), deep(3)], [deep(1), deep(2, false), deep(3)]));
  dropLast(set, "thigh");
  assert.deepEqual(set.thigh.attempts.map((a) => a.at), [1, 2]);
  assert.equal(set.thigh.summary().halfReps, 1);
  undoDrop(set); // the page may show the wrist by now
  assert.deepEqual([set.proc.reps.length, set.thigh.reps.length, set.thigh.attempts.length], [2, 2, 3]);
});

const fakeDoc = () => ({ hidden: false, on: null, addEventListener(_t, f) { this.on = f; }, show(v) { this.hidden = !v; this.on(); } });
const storage = { getItem: () => null, setItem() {} };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("연결 끊기 stays off when the page is hidden and shown again", async () => {
  const doc = fakeDoc(); let tries = 0;
  const link = new SensorLink({ page: "측정", reconnect: async () => tries++, storage, doc });
  const device = { gatt: { connected: true } };
  link.connected(device, null);
  link.want(); device.gatt.connected = false; link.disconnected();
  doc.show(false); doc.show(true);
  await wait(500);
  assert.equal(tries, 0);
});

test("a reconnect that fails after the radio connected is tried again", async () => {
  const doc = fakeDoc(); let tries = 0;
  const device = { gatt: { connected: true } };
  const link = new SensorLink({ page: "측정", storage, doc, reconnect: async () => { tries++; device.gatt.connected = true; if (tries < 2) throw new Error("no services"); } });
  link.connected(device, null);
  device.gatt.connected = false; link.disconnected();
  await wait(2300);
  assert.equal(tries, 2);
});
