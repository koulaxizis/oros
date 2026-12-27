// STALE-7 (Σ5, improvement study wave A, Chris 2026-12-26): "two
// devices, one old". The reverts of 2026-12-08, 12-15 and 12-23 were
// all a device coming back with an old copy and sending it up over
// newer work (VD-NEWER, VD-STALEQ, SY-HOLD). Here device B sleeps for
// seven days while A works, then comes back the worst way it can (the
// tab restarts, its whole disk is queued again as after lost keys) and
// must revert nothing: every slice kind (mergeless open app, merge-
// capable open app, closed app) and every vault case (a change, a
// deletion, a new file) ends as A left it, and B's own offline work
// still joins in. Runs in CI with the rest of tests/.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  FakeDropbox, createDevice, reboot, registerLive, readKey, writeKey, edit, lwwRecordMerge, cloudPayload
} = require("./harness");
const { BinDropbox, vaultDevice, cloudPaths } = require("./vault-harness");

const DAY = 24 * 3600 * 1000;
const realNow = Date.now;
function laterBy(ms) { const at = realNow() + ms; Date.now = () => at; }
function backToNow() { Date.now = realNow; }
const item = (v, t, del) => (del ? { v, t, del: true } : { v, t });
const settle = () => new Promise((r) => setImmediate(r));

function openApps(dev) {
  // a mergeless app (whole copy), a merge-capable app, both open
  dev.sync.registerSlice("notes", () => readKey(dev, "app-notes"), (d) => writeKey(dev, "app-notes", d), "app-notes");
  registerLive(dev, "todo", lwwRecordMerge);
}

test("apps: a device back after 7 days reverts nothing and keeps its own offline work", async (t) => {
  t.after(backToNow);
  const db = new FakeDropbox();
  let A = await createDevice(db, "A");
  writeKey(A, "app-notes", { text: "v1" });
  writeKey(A, "app-todo", { items: { x: item("x", 1), y: item("y", 1) } });
  writeKey(A, "app-cal", { events: { e1: "dentist" } });
  openApps(A);
  A.sync.registerSlice("cal", () => readKey(A, "app-cal"), (d) => writeKey(A, "app-cal", d), "app-cal");
  A.sync.markDirty();
  await A.sync.push();

  let B = await createDevice(db, "B");
  openApps(B);
  B.sync.registerSlice("cal", () => readKey(B, "app-cal"), (d) => writeKey(B, "app-cal", d), "app-cal");
  await settle();
  await B.sync.pull();
  assert.deepEqual(readKey(B, "app-notes"), { text: "v1" });
  B = await reboot(db, B);                       // B goes to sleep with Calendar closed
  openApps(B);
  edit(B, "todo", (s) => { s.items.b = item("B offline", 2); return s; });   // work made offline, never sent

  // seven days of A's work
  for (let day = 1; day <= 7; day++) {
    laterBy(day * DAY);
    writeKey(A, "app-notes", { text: "v" + (day + 1) });
    edit(A, "todo", (s) => { s.items["a" + day] = item("A day " + day, 10 + day); return s; });
    if (day === 3) edit(A, "todo", (s) => { s.items.y = item("y", 20, true); return s; });   // a deletion
    writeKey(A, "app-cal", { events: { e1: "dentist", ["e" + (day + 1)]: "day " + day } });
    A.sync.markDirty();
    await A.sync.push();
  }
  const wanted = await cloudPayload(db, A);

  // B comes back: the tab restarts, then the usual pull and push
  laterBy(7 * DAY + 3600 * 1000);
  B = await reboot(db, B);
  openApps(B);
  await settle();
  await B.sync.pull();
  await B.sync.push();
  backToNow();

  const now = await cloudPayload(db, B);
  assert.deepEqual(now.apps.notes, wanted.apps.notes, "the mergeless app keeps A's newest copy");
  assert.deepEqual(now.apps.cal, wanted.apps.cal, "the closed app keeps A's newest copy");
  const todo = now.apps.todo.items;
  for (let day = 1; day <= 7; day++) assert.deepEqual(todo["a" + day], item("A day " + day, 10 + day));
  assert.deepEqual(todo.y, item("y", 20, true), "A's deletion stays a deletion");
  assert.deepEqual(todo.b, item("B offline", 2), "B's offline work joins in");
  assert.deepEqual(readKey(B, "app-notes"), wanted.apps.notes, "B now holds A's copy");
  assert.deepEqual(readKey(B, "app-cal"), wanted.apps.cal);

  A = await reboot(db, A);
  openApps(A);
  await settle();
  await A.sync.pull();
  assert.deepEqual(readKey(A, "app-notes"), wanted.apps.notes, "A lost nothing");
  assert.equal(readKey(A, "app-todo").items.b.v, "B offline");
});

test("files: a disk back after 7 days, queued whole again, reverts nothing", async (t) => {
  t.after(backToNow);
  const db = new BinDropbox();
  const year = { seed: { "oros-db-expiry": String(realNow() + 365 * DAY) } };   // the sign-in outlives the week
  const A = await vaultDevice(db, "A", year);
  const B = await vaultDevice(db, "B", year);
  const D = "/internal/Documents";
  for (let i = 0; i < 12; i++) await A.write(D + "/note-" + i + ".md", "v1 of " + i);
  await A.write(D + "/old.md", "to be deleted");
  await A.vault.sync("hide");
  await B.sync();
  assert.equal(await B.read(D + "/note-0.md"), "v1 of 0");

  for (let day = 1; day <= 7; day++) {
    laterBy(day * DAY);
    await A.write(D + "/note-" + day + ".md", "day " + day + " version of " + day);
    if (day === 2) await A.rm(D + "/old.md");
    if (day === 5) await A.write(D + "/new-on-A.md", "new");
    await A.vault.sync("hide");
  }

  laterBy(7 * DAY + 3600 * 1000);
  B.localStorage.removeItem("oros-vault-seeded");     // the worst way back: the whole disk is queued again
  await B.vault.touchTree("/internal");
  await B.vault.sync("hide");
  await A.sync();
  backToNow();

  for (let day = 1; day <= 7; day++) {
    assert.equal(await A.read(D + "/note-" + day + ".md"), "day " + day + " version of " + day, "note " + day + " stays newer");
    assert.equal(await B.read(D + "/note-" + day + ".md"), "day " + day + " version of " + day);
  }
  assert.equal(await A.read(D + "/note-9.md"), "v1 of 9");
  assert.equal(await A.read(D + "/old.md"), null, "the deletion is not undone");
  assert.equal(await B.read(D + "/old.md"), null);
  assert.equal(await B.read(D + "/new-on-A.md"), "new");
  const paths = await cloudPaths(A);
  assert.equal(paths.filter((p) => p.includes("(conflict ")).length, 0, "nothing to keep aside: B changed nothing");
  assert.equal(B.vault.heldDeletes(), null);
});
