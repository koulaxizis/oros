// MERGE-NOTE (Σ4, improvement study wave A, 2026-12-26; Bible A69a).
// An app whose merge function throws stops syncing (SY-D6: its copy
// here and the cloud's are both kept). Until now only the console knew.
// Now orosSync.brokenMerges() lists it and onMergeBroken tells the
// shell once, which says it in a notice and in Settings › Sync. And a
// merge that throws when the app opens (the parked copy's replay) no
// longer sets the cloud's copy over this device's work.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  FakeDropbox, createDevice, registerLive, readKey, writeKey, edit, lwwRecordMerge, cloudPayload
} = require("./harness");

const item = (v, t) => ({ v, t });
const boom = () => { throw new Error("boom"); };

async function pair(seedB) {
  const db = new FakeDropbox();
  const key = "app-todo";
  const A = await createDevice(db, "A");
  const B = await createDevice(db, "B", seedB);
  registerLive(A, "todo", lwwRecordMerge);
  writeKey(A, key, { items: { x: item("base", 1) } });
  A.sync.markDirty();
  await A.sync.push();
  return { db, A, B, key };
}

test("a merge that throws is listed and told once; nobody's data is replaced", async () => {
  const { db, A, B, key } = await pair();
  B.sync.registerSlice("todo", () => readKey(B, key), (d) => writeKey(B, key, d), key, lwwRecordMerge);
  await B.sync.pull();
  B.sync.registerSlice("todo", () => readKey(B, key), (d) => writeKey(B, key, d), key, boom);
  const heard = [];
  B.sync.onMergeBroken((list) => heard.push(list.map((b) => b.name)));
  assert.deepEqual(B.sync.brokenMerges(), []);

  edit(A, "todo", (s) => { s.items.a = item("from A", 2); return s; });
  await A.sync.push();
  edit(B, "todo", (s) => { s.items.b = item("from B", 2); return s; });
  await B.sync.pull();
  await B.sync.pull();

  const list = B.sync.brokenMerges();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "todo");
  assert.equal(list[0].msg, "boom");
  assert.ok(list[0].at > 0);
  assert.deepEqual(heard, [["todo"]], "told once, not at every pull");
  assert.deepEqual(readKey(B, key).items.b, item("from B", 2), "B's work kept");
  await B.sync.push();
  assert.deepEqual((await cloudPayload(db, B)).apps.todo.items.a, item("from A", 2), "A's work kept in the cloud");

  // the app updated: a working merge joins both, and the list empties
  B.sync.registerSlice("todo", () => readKey(B, key), (d) => writeKey(B, key, d), key, lwwRecordMerge);
  await B.sync.pull();
  assert.deepEqual(B.sync.brokenMerges(), []);
  assert.deepEqual(Object.keys(readKey(B, key).items).sort(), ["a", "b", "x"]);
});

test("a merge that throws when the app opens keeps this device's work (parked copy stays)", async () => {
  // B knows the app closed (proxy) and that it can merge when open.
  const seed = { "oros-slices": { todo: "app-todo" }, "oros-slices-merge": { todo: 1 } };
  const { db, A, B, key } = await pair(seed);
  await B.sync.pull();
  edit(B, "todo", (s) => { s.items.b = item("from B", 2); return s; });
  edit(A, "todo", (s) => { s.items.a = item("from A", 2); return s; });
  await A.sync.push();
  await B.sync.pull();                                 // true conflict on a closed app: parked (SY-D3)
  assert.deepEqual(B.sync.getDeferred(), ["todo"]);

  B.sync.registerSlice("todo", () => readKey(B, key), (d) => writeKey(B, key, d), key, boom);
  assert.deepEqual(readKey(B, key).items.b, item("from B", 2), "B's work is not replaced by the parked copy");
  assert.equal(B.sync.brokenMerges().length, 1);
  await B.sync.push();
  assert.deepEqual((await cloudPayload(db, B)).apps.todo.items.a, item("from A", 2), "the cloud keeps A's work");

  B.sync.registerSlice("todo", () => readKey(B, key), (d) => writeKey(B, key, d), key, lwwRecordMerge);
  assert.deepEqual(Object.keys(readKey(B, key).items).sort(), ["a", "b", "x"], "the next good open joins both");
});

test("the shell says it in a notice and Settings › Sync lists it (EN + EL)", () => {
  const fs = require("node:fs"), path = require("node:path");
  const shell = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  assert.match(shell, /orosSync\.onMergeBroken\(function \(list\) \{ syncMergeNotice\(list\); settingsNotify\(\); \}\)/);
  assert.match(shell, /mergeBroken: \(S && typeof S\.brokenMerges === "function"\)/);
  const tr = fs.readFileSync(path.join(__dirname, "..", "translations.js"), "utf8");
  assert.equal((tr.match(/"sync\.err\.merge":/g) || []).length, 2, "EN and EL");
  const core = fs.readFileSync(path.join(__dirname, "..", "settings", "core.js"), "utf8");
  for (const k of ["y.mb.title", "y.mb.body", "y.mb.open"]) assert.equal((core.match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 2, k);
});
