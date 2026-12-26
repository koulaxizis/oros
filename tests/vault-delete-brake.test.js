// DEL-BRAKE (Σ1) and PUSH-SYNCED (Σ2), improvement study wave A
// (Chris 2026-12-26).
//   Σ1: many deletions at once wait for the person, as orOS Drive's
//   MaxDeletes / heldSig do. A disk that lost its files reads exactly
//   like "the person deleted everything"; so does an older device's
//   manifest without them. Over 50 in a pass, or 20 % of a folder (at
//   least 20 files), wait in Settings › Sync, named by their set.
//   Σ2: a pass whose pull could not apply more than 10 files sends only
//   new files; and a file whose own pull failed is never sent.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice, cloudPaths, rewriteCloud } = require("./vault-harness");

const DIR = "/internal/Pictures/Trip";
const names = (n) => Array.from({ length: n }, (_, i) => DIR + "/photo-" + String(i).padStart(3, "0") + ".txt");

async function twoDevices(n) {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  for (const p of names(n)) await A.write(p, "content of " + p);
  await A.vault.sync("hide");
  await B.sync();
  return { db, A, B };
}
const manifestRev = (db) => (db.files.get("/vault/manifest.json") || {}).rev;

test("a disk that lost its files deletes nothing in the cloud: the set waits for the person", async () => {
  const { db, A, B } = await twoDevices(60);
  const heard = [];
  A.vault.onStatus((k, d) => { if (k === "deletes-held") heard.push(d && d.n); });
  A.disk.clear();                                     // the browser store came up empty
  await A.vault.touchTree("/internal");
  await A.vault.sync("hide");
  assert.equal((await cloudPaths(A)).length, 60, "the cloud keeps every file");
  const held = A.vault.heldDeletes();
  assert.equal(held.n, 60);
  assert.equal(held.list.length, 60);
  assert.ok(held.list.every((h) => h.in === "here"));
  assert.equal(A.vault.status().heldDeletes, 60);
  assert.deepEqual(heard, [60], "said once");

  const rev = manifestRev(db);
  await A.vault.sync("hide");
  await A.vault.sync("hide");
  assert.equal(manifestRev(db), rev, "a held set costs no manifest write per pass");
  assert.deepEqual(heard, [60], "and is not said again");
  await B.sync();
  assert.equal(await B.read(names(60)[0]), "content of " + names(60)[0], "the other device keeps them");
});

test("\"keep\" brings the files back to the disk that lost them", async () => {
  const { A } = await twoDevices(60);
  A.disk.clear();
  await A.vault.touchTree("/internal");
  await A.vault.sync("hide");
  const held = A.vault.heldDeletes();
  assert.equal(A.vault.answerDeletes(held.sig + "x", "keep"), false, "another set is not answered");
  assert.equal(A.vault.answerDeletes(held.sig, "keep"), true);
  await A.vault.sync("hide");                         // carries the answer out
  await A.vault.sync("hide");                         // the pull that brings them back
  assert.equal(A.vault.heldDeletes(), null);
  assert.equal(await A.read(names(60)[59]), "content of " + names(60)[59]);
  assert.equal(A.vault.queueLength(), 0);
  assert.equal((await cloudPaths(A)).length, 60);
});

test("\"delete\" carries the set out, and the other devices follow without asking again", async () => {
  const { A, B } = await twoDevices(60);
  for (const p of names(60)) A.disk.delete(p);
  await A.vault.touchTree(DIR);
  await A.vault.sync("hide");
  assert.equal((await cloudPaths(A)).length, 60);
  assert.equal(A.vault.answerDeletes(A.vault.heldDeletes().sig, "delete"), true);
  await A.vault.sync("hide");
  assert.equal((await cloudPaths(A)).length, 0, "deleted once the person said yes");
  assert.equal(A.vault.heldDeletes(), null);
  await B.sync();
  assert.equal(B.vault.heldDeletes(), null, "the yes travels with the manifest");
  assert.equal(await B.read(names(60)[0]), null, "B followed");
});

test("a set that changed after the page showed it waits again", async () => {
  const { A } = await twoDevices(70);
  for (const p of names(60)) A.disk.delete(p);
  await A.vault.touchTree(DIR);
  await A.vault.sync("hide");
  const sig = A.vault.heldDeletes().sig;
  assert.equal(A.vault.answerDeletes(sig, "delete"), true);
  A.disk.delete(names(70)[65]);                       // one more before the pass
  await A.vault.touchTree(names(70)[65]);
  await A.vault.sync("hide");
  assert.equal((await cloudPaths(A)).length, 70, "nothing went");
  assert.equal(A.vault.heldDeletes().n, 61);
  assert.notEqual(A.vault.heldDeletes().sig, sig);
});

test("a manifest from an older device that lost files deletes nothing here", async () => {
  const { A, B } = await twoDevices(60);
  await rewriteCloud(A, (m) => { m.files = {}; return m; });   // an old orOS without the brake
  await B.sync();
  assert.equal(await B.read(names(60)[3]), "content of " + names(60)[3], "B keeps its files");
  const held = B.vault.heldDeletes();
  assert.equal(held.n, 60);
  assert.ok(held.list.every((h) => h.in === "oros"));
  assert.equal((await cloudPaths(B)).length, 0, "and does not send them back unasked");
  assert.equal(B.vault.answerDeletes(held.sig, "keep"), true);
  await B.sync();
  assert.equal((await cloudPaths(B)).length, 60, "kept: they go up again from B");
  assert.equal(B.vault.heldDeletes(), null);
});

test("a fifth of a folder counts too; a few deletions and moves never wait", async () => {
  const { A } = await twoDevices(40);
  for (const p of names(40).slice(0, 5)) A.disk.delete(p);
  await A.vault.touchTree(DIR);
  await A.vault.sync("hide");
  assert.equal((await cloudPaths(A)).length, 35, "five deletions go at once");

  // a move of the whole folder: same content under new names
  for (const p of names(40).slice(5)) {
    const blob = A.disk.get(p);
    A.disk.delete(p);
    await A.ctx.orosFS.write(p.replace("/Trip/", "/Trip 2025/"), blob);
  }
  await A.vault.touchTree(DIR);
  await A.vault.sync("hide");
  assert.equal(A.vault.heldDeletes(), null, "a move is not a loss");
  const now = await cloudPaths(A);
  assert.equal(now.length, 35);
  assert.ok(now.every((p) => p.includes("/Trip 2025/")));

  // 20 of 35 (over a fifth, at least 20) wait
  const left = now.slice(0, 20);
  for (const p of left) A.disk.delete(p);
  await A.vault.touchTree("/internal/Pictures/Trip 2025");
  await A.vault.sync("hide");
  assert.equal(A.vault.heldDeletes().n, 20);
  assert.equal((await cloudPaths(A)).length, 35);
});

test("PUSH-SYNCED: a pull that fell short sends only new files", async () => {
  const { db, A, B } = await twoDevices(30);
  for (const p of names(30)) await A.write(p, "newer " + p);
  await A.vault.sync("hide");
  // B cannot download the new versions (objects missing for now)
  const objs = db.vaultKeys().filter((k) => k.startsWith("objects/"));
  const saved = new Map(objs.map((k) => [k, db.files.get("/vault/" + k)]));
  for (const k of objs) db.drop(k);
  await B.write(names(30)[0], "B's own edit");        // a listed file changed here
  await B.write(DIR + "/new-on-B.txt", "new");
  B.disk.delete(names(30)[1]);
  await B.vault.touchTree(names(30)[1]);
  await B.sync();
  assert.ok(B.vault.status().lastFailed > 10);
  assert.equal(B.vault.synced(), false);
  for (const [k, v] of saved) db.files.set("/vault/" + k, v);
  await A.sync();
  assert.equal(await A.read(DIR + "/new-on-B.txt"), "new", "the new file went up");
  assert.equal(await A.read(names(30)[1]), "newer " + names(30)[1], "no deletion went up");
  assert.equal(await A.read(names(30)[0]), "newer " + names(30)[0], "no change of a listed file went up");
  assert.ok(B.vault.isQueued(names(30)[0]) && B.vault.isQueued(names(30)[1]), "they wait in the queue");

  await B.sync();                                     // the cloud reads whole again
  assert.equal(B.vault.synced(), true);
  await A.sync();
  // deleted here while it was changed elsewhere: the edit wins, as always
  assert.equal(await B.read(names(30)[1]), "newer " + names(30)[1]);
  assert.equal(await B.read(names(30)[2]), "newer " + names(30)[2], "B caught up");
  const paths = await cloudPaths(A);
  assert.ok(paths.some((p) => p.includes("(conflict ")), "the edit meets the newer version with a copy (FILES-V)");
});
