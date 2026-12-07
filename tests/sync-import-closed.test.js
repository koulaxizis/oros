// SY-IMP (2026-12-07): a backup file imported while the app is closed
// must survive the sync that follows and must not replace what the app
// holds now. Chris imported his rescued calendar (262 events) with
// Calendar closed: the closed-app proxy took the file wholesale and the
// engine recorded it as the synced baseline, so the next reconcile
// (pull first) saw the older cloud copy as newer and put it back.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { FakeDropbox, createDevice, registerLive, readKey, writeKey, lwwRecordMerge, cloudPayload } = require("./harness");

const item = (v, t) => ({ v, t });

async function closedApp(mergeCapable) {
  const db = new FakeDropbox();
  const seed = { "oros-slices": { cal: "app-cal" } };
  if (mergeCapable) seed["oros-slices-merge"] = { cal: 1 };
  const A = await createDevice(db, "A", seed);
  const now = { items: { n1: item("new since the loss", 5) } };
  writeKey(A, "app-cal", now);
  A.sync.markDirty();
  await A.sync.push();
  return { db, A, now };
}
const file = JSON.stringify({ apps: { cal: { items: { o1: item("old", 1), o2: item("old 2", 1) } } } });

test("merge-capable app closed: the import waits, survives a sync, and is merged when the app opens", async () => {
  const { db, A, now } = await closedApp(true);
  const n = A.sync.importData(file);
  assert.equal(n, 1, "counted as applied");
  assert.deepEqual(readKey(A, "app-cal"), now, "nothing replaced while the app is closed");
  assert.deepEqual(A.sync.importWaiting(), ["cal"]);
  await A.sync.pull(); if (A.sync.isDirty()) await A.sync.push();
  assert.deepEqual(readKey(A, "app-cal"), now);
  assert.deepEqual(A.sync.importWaiting(), ["cal"], "a sync does not drop the waiting import");
  registerLive(A, "cal", lwwRecordMerge);
  const want = { items: { n1: item("new since the loss", 5), o1: item("old", 1), o2: item("old 2", 1) } };
  assert.deepEqual(readKey(A, "app-cal"), want, "merged with what the app held");
  assert.deepEqual(A.sync.importWaiting(), []);
  assert.equal(A.sync.isDirty(), true);
  await A.sync.pull(); if (A.sync.isDirty()) await A.sync.push();
  assert.deepEqual(readKey(A, "app-cal"), want, "the next sync keeps it");
  assert.deepEqual((await cloudPayload(db, A)).apps.cal, want, "and uploads it");
});

test("app without merge closed: the import is applied and the next sync uploads it instead of undoing it", async () => {
  const { db, A } = await closedApp(false);
  A.sync.importData(file);
  const imported = JSON.parse(file).apps.cal;
  assert.deepEqual(readKey(A, "app-cal"), imported);
  await A.sync.pull(); if (A.sync.isDirty()) await A.sync.push();
  assert.deepEqual(readKey(A, "app-cal"), imported, "the cloud copy does not come back over it");
  assert.deepEqual((await cloudPayload(db, A)).apps.cal, imported);
});

test("app open: the import merges and the next sync keeps it", async () => {
  const { db, A, now } = await closedApp(true);
  registerLive(A, "cal", lwwRecordMerge);
  A.sync.importData(file);
  await A.sync.pull(); if (A.sync.isDirty()) await A.sync.push();
  const want = { items: { n1: now.items.n1, o1: item("old", 1), o2: item("old 2", 1) } };
  assert.deepEqual(readKey(A, "app-cal"), want);
  assert.deepEqual((await cloudPayload(db, A)).apps.cal, want);
});
