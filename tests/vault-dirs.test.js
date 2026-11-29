// VD-DIR — folders sync too, even empty ones (2026-11-28).
// The manifest held files only, so a folder made on one device with
// nothing in it never reached the others (a folder made in the
// computer's orOS disk folder, the output folder an app makes). Each
// test is one promise: a new folder reaches the other device, a
// deletion removes only an empty folder, an older writer that drops
// `dirs` deletes nothing, unknown manifest fields survive a rewrite,
// folders that were already empty go up once, a folder whose last
// file was deleted stays a folder, tombstones expire, and a folder an
// app makes at every start costs no manifest write.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice, cloudDoc, rewriteCloud } = require("./vault-harness");

const has = (dev, p) => dev.dirs.has(p);
const uploads = (db, dev) => db.log.filter((e) => e.op === "upload" && e.device === dev && e.path.endsWith("manifest.json")).length;

test("an empty folder made on one device appears on the other, and its deletion follows", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write("/internal/keep.txt", "x");
  await A.mkdir("/internal/Τεστ από desktop/Sub");
  await A.sync();
  const doc = await cloudDoc(A);
  assert.ok(doc.dirs["/internal/Τεστ από desktop/Sub"], "listed in the manifest");
  assert.ok(!doc.dirs["/internal/Τεστ από desktop/Sub"].x);
  const r = await B.sync();
  assert.ok(has(B, "/internal/Τεστ από desktop/Sub"), "made on B");
  assert.ok(r.stats.dirs >= 1);
  assert.equal(await B.read("/internal/keep.txt"), "x");

  await A.rm("/internal/Τεστ από desktop");
  await A.sync();
  const after = await cloudDoc(A);
  assert.equal(after.dirs["/internal/Τεστ από desktop/Sub"].x, 1, "a tombstone, not a silent drop");
  assert.equal(after.dirs["/internal/Τεστ από desktop"].x, 1);
  await B.sync();
  assert.ok(!has(B, "/internal/Τεστ από desktop/Sub"), "removed on B");
  assert.ok(!has(B, "/internal/Τεστ από desktop"));
  assert.equal(await B.read("/internal/keep.txt"), "x", "files untouched");
});

test("a deleted folder that holds something on the other device stays there and comes back", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.mkdir("/internal/Shared");
  await A.sync();
  await B.sync();
  assert.ok(has(B, "/internal/Shared"));
  // B puts a file in it but has not synced yet; A deletes the folder.
  await B.write("/internal/Shared/new.txt", "mine");
  await A.rm("/internal/Shared");
  await A.sync();
  await B.sync();
  assert.equal(await B.read("/internal/Shared/new.txt"), "mine", "nothing of B's is lost");
  const doc = await cloudDoc(B);
  assert.ok(doc.files["/internal/Shared/new.txt"]);
  await A.sync();
  assert.equal(await A.read("/internal/Shared/new.txt"), "mine", "and A gets it back");
});

test("a folder this device already had goes up again when another device deleted that name", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.mkdir("/internal/Mine");
  await A.sync();
  await B.sync();
  await A.rm("/internal/Mine");
  await A.sync();
  // C has its own empty "Mine" from before it ever synced: it is offered
  // once, so it is local work and wins.
  const C = await vaultDevice(db, "C");
  C.dirs.add("/internal/Mine");
  await C.sync();
  assert.ok(has(C, "/internal/Mine"));
  assert.ok(!(await cloudDoc(C)).dirs["/internal/Mine"].x);
});

test("a folder removed with its files reaches the others as a deletion, not only its files", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write("/internal/Proj/a.txt", "a");
  await A.sync();
  await B.sync();
  B.dirs.add("/internal/Proj");                  // a real disk keeps the folder when files go
  await A.rm("/internal/Proj");
  await A.sync();
  assert.equal((await cloudDoc(A)).dirs["/internal/Proj"].x, 1);
  await B.sync();
  assert.equal(await B.read("/internal/Proj/a.txt"), null);
  assert.ok(!has(B, "/internal/Proj"), "the emptied folder goes too");
});

test("an older orOS that rewrites the manifest without dirs deletes nothing; the folders go up again", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.mkdir("/internal/Mockups/Claude");
  await A.write("/internal/a.txt", "a");
  await A.sync();
  await B.sync();
  assert.ok(has(B, "/internal/Mockups/Claude"));
  await rewriteCloud(A, (m) => ({ ver: 2, files: m.files }));   // what 9.x before VD-DIR writes
  await B.sync();
  assert.ok(has(B, "/internal/Mockups/Claude"), "absence is not a deletion");
  const doc = await cloudDoc(B);
  assert.ok(doc.dirs && doc.dirs["/internal/Mockups/Claude"], "B listed its folders again");
  await A.sync();
  assert.ok(has(A, "/internal/Mockups/Claude"));
});

test("manifest fields a newer version added are kept when this one rewrites it", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.write("/internal/a.txt", "a");
  await A.sync();
  await rewriteCloud(A, (m) => Object.assign({}, m, { future: { k: 1 } }));
  await A.sync();
  await A.write("/internal/b.txt", "b");
  await A.sync();
  const doc = await cloudDoc(A);
  assert.deepEqual(doc.future, { k: 1 });
  assert.ok(doc.files["/internal/b.txt"]);
  // And through an idle check (the manifest did not move) too.
  await A.write("/internal/c.txt", "c");
  await A.sync();
  assert.deepEqual((await cloudDoc(A)).future, { k: 1 });
});

test("folders that were already empty before this version go up once", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  A.dirs.add("/internal/Montage/Projects");     // made long ago, never reported
  A.dirs.add("/internal/Montage");
  await A.write("/internal/Full/x.txt", "x");
  await A.sync();
  const doc = await cloudDoc(A);
  assert.ok(doc.dirs["/internal/Montage/Projects"], "the empty leaf is listed");
  assert.ok(!doc.dirs["/internal/Full"], "a folder with a file needs no entry");
  const B = await vaultDevice(db, "B");
  await B.sync();
  assert.ok(has(B, "/internal/Montage/Projects"));
  assert.equal(A.localStorage.getItem("oros-vault-dirs-seeded"), "1");
});

test("a folder whose last file was deleted stays a folder on the other device", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write("/internal/Inv/2026/a.pdf", "pdf");
  await A.sync();
  await B.sync();
  B.dirs.add("/internal/Inv/2026");              // a real disk keeps the folder
  A.dirs.add("/internal/Inv/2026");
  A.dirs.add("/internal/Inv");
  await A.rm("/internal/Inv/2026/a.pdf");
  await A.sync();
  const doc = await cloudDoc(A);
  assert.ok(doc.dirs["/internal/Inv/2026"] && !doc.dirs["/internal/Inv/2026"].x);
  await B.sync();
  assert.equal(await B.read("/internal/Inv/2026/a.pdf"), null);
  assert.ok(has(B, "/internal/Inv/2026"));
});

test("tombstones are dropped after 30 days", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.mkdir("/internal/Old");
  await A.sync();
  await A.rm("/internal/Old");
  await A.sync();
  assert.equal((await cloudDoc(A)).dirs["/internal/Old"].x, 1);
  const old = new Date(Date.now() - 31 * 864e5).toISOString();
  await rewriteCloud(A, (m) => { m.dirs["/internal/Old"].m = old; return m; });
  const C = await vaultDevice(db, "C");
  await C.write("/internal/later.txt", "l");
  await C.sync();
  const doc = await cloudDoc(C);
  assert.ok(doc.files["/internal/later.txt"]);
  assert.equal(doc.dirs["/internal/Old"], undefined);
});

test("an app making its folder at every start costs no manifest write", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.mkdir("/internal/Studio/Podcasts");
  await A.sync();
  const before = uploads(db, "A");
  await A.mkdir("/internal/Studio/Podcasts");
  assert.equal(A.vault.queueLength(), 0, "nothing queued");
  await A.sync();
  assert.equal(uploads(db, "A"), before);
});

test("a remote folder never replaces a file of the same name", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await B.write("/internal/Clash", "file");
  B.localStorage.setItem("oros-vault-dirs-seeded", "1");
  await A.mkdir("/internal/Clash");
  await A.sync();
  await B.sync();
  assert.equal(await B.read("/internal/Clash"), "file");
});
