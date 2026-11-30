// SY-CA (2026-11-28): an app never opened on a device keeps the cloud's
// copy of its data in the sync mailbox, not under its own key. orOS
// Gate and the Assistant read the key, so Chris's PC orOS (the Gate
// host) answered 0 issued invoices while its mailbox held all 52.
// orosSync.carryAdopt(key) moves the copy to the key, keeps the slice
// as a clean closed-app proxy and never touches data already there.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { FakeDropbox, createDevice, readKey, writeKey, cloudPayload, reboot } = require("./harness");

const KEY = "oros-invoices-data";
const inv = (n) => ({ docs: Array.from({ length: n }, (_, i) => ({ id: "d" + i, kind: "ext", st: "issued", m: 1000 + i })), clients: [], pays: [] });

async function twoDevices() {
  const db = new FakeDropbox();
  const B = await createDevice(db, "B", { "oros-slices": { invoices: KEY } });   // Invoices used here
  const A = await createDevice(db, "A");                                          // never opened here (Gate host)
  writeKey(B, KEY, inv(52));
  B.sync.markDirty();
  await B.sync.push();
  await A.sync.pull();
  return { db, A, B };
}

test("the mailbox copy moves to the app's key, once, and the mailbox entry goes", async () => {
  const { A } = await twoDevices();
  assert.equal(readKey(A, KEY), null, "before: only in the mailbox");
  assert.deepEqual(A.sync.carryPeek("invoices"), inv(52));
  assert.equal(A.sync.carryAdopt(KEY), true);
  assert.deepEqual(readKey(A, KEY), inv(52), "every document is under the key now");
  assert.equal(A.sync.carryPeek("invoices"), null, "mailbox entry consumed");
  assert.equal(JSON.parse(A.localStorage.getItem("oros-slices")).invoices, KEY, "registered as a closed-app slice");
  assert.equal(A.sync.carryAdopt(KEY), false, "a second call does nothing");
});

test("after adoption the slice is clean: later cloud changes arrive, nothing stale is pushed", async () => {
  const { db, A, B } = await twoDevices();
  A.sync.carryAdopt(KEY);
  await A.sync.push();
  assert.deepEqual((await cloudPayload(db, B)).apps.invoices, inv(52), "the cloud keeps the same data");
  writeKey(B, KEY, inv(53));                   // a new document on the other device
  B.sync.markDirty();
  await B.sync.push();
  await A.sync.pull();
  assert.deepEqual(readKey(A, KEY), inv(53), "applied under the key, not parked");
  const A2 = await reboot(db, A);               // and it stays known after a restart
  await A2.sync.pull();
  assert.deepEqual(readKey(A2, KEY), inv(53));
  assert.equal(A2.sync.carryPeek("invoices"), null);
});

test("never overwrites local data, never takes a known slice's parked copy, unknown keys do nothing", async () => {
  const { A } = await twoDevices();
  writeKey(A, KEY, inv(1));                     // something already here (e.g. a Gate write)
  assert.equal(A.sync.carryAdopt(KEY), false);
  assert.deepEqual(readKey(A, KEY), inv(1), "local untouched");
  assert.deepEqual(A.sync.carryPeek("invoices"), inv(52), "mailbox kept for the app's own merge");

  const db = new FakeDropbox();
  const K = await createDevice(db, "K", { "oros-slices": { invoices: KEY }, "oros-remote-carry": JSON.stringify({ invoices: inv(3) }) });
  K.localStorage.removeItem(KEY);
  assert.equal(K.sync.carryAdopt(KEY), false, "a known slice's mailbox entry is a parked copy, not adopted");
  assert.equal(K.sync.carryAdopt("oros-nothing-data"), false);
  assert.equal(K.sync.carryAdopt("not-a-data-key"), false);
});

test("Gate and the Assistant adopt before they read", () => {
  const gate = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");
  assert.match(gate, /okIds = ok\.map\(function \(a\) \{ return a\.id; \}\);\n    args = isObj\(args\) \? args : \{\};\n    adoptCarried\(okIds\);/);
  assert.match(gate, /function readStore\(k\) \{\n    try \{\n      var v = localStorage\.getItem\(k\);\n      if \(v === null && carryAdopt\(k\)\)/);
  const as = fs.readFileSync(path.join(__dirname, "..", "assistant", "assistant.js"), "utf8");
  assert.match(as, /api\.carryAdopt\(key\)/);
  assert.doesNotMatch(as, /function raw\(key\) \{ try \{ return localStorage\.getItem\(key\); \}/, "the partner readers go through readStore");
});
