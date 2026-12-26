// VD-NEWER (2026-12-08) — the newer version takes the path.
// A device whose base of what it applied was lost (its local manifest
// could not be saved: a full localStorage) saw every file it held from
// days before as "changed" by itself. FILES-V kept those old copies at
// their paths, sent them up over the newer ones and put the newer ones
// beside them as "(conflict …)" copies: the shared inbox looked two
// days old on every device. Now a file that is not local work in flight
// and was last written before the cloud's version went up is the copy:
// the cloud's version takes the path. Nothing is lost either way.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice, cloudPaths, rewriteCloud } = require("./vault-harness");
// VD-BEHIND (2026-12-24) settles a version that names the content it was
// made from; VD-NEWER is for versions that do not (orOS Drive, older orOS).
const noBase = (dev) => rewriteCloud(dev, (doc) => { Object.values(doc.files).forEach((e) => { delete e.b; }); return doc; });

const P = "/internal/Claude/Κοινό/inbox/orOS.md";
const copies = (paths) => paths.filter((p) => p.includes("(conflict "));
// The base this device kept of what it applied is gone (never saved).
function loseBase(dev) {
  dev.localStorage.removeItem("oros-vault-manifest");
  dev.localStorage.removeItem("oros-vault-rev");
}
async function textOf(dev, p) { return dev.read(p); }

test("an old copy on a device that lost its base never replaces the newer cloud version", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  assert.equal(await textOf(B, P), "v1");
  B.times.set(P, Date.now() - 2 * 864e5);               // B last wrote it two days ago
  loseBase(B);
  await A.write(P, "v1\nv2 (newer, from A)");
  await A.vault.sync("hide");
  await noBase(A);

  await B.vault.sync("hide");
  assert.equal(await textOf(B, P), "v1\nv2 (newer, from A)", "the newer version is at the path");
  const local = copies([...B.disk.keys()]);
  assert.equal(local.length, 1, "the old copy is kept beside it");
  assert.equal(await textOf(B, local[0]), "v1");

  const C = await vaultDevice(db, "C");
  await C.sync();
  assert.equal(await textOf(C, P), "v1\nv2 (newer, from A)", "the cloud still has the newer version at the path");
  assert.equal(copies(await cloudPaths(A)).length, 1, "the old copy went up as a copy");
  await A.sync();
  assert.equal(await textOf(A, P), "v1\nv2 (newer, from A)", "A keeps its version");
});

test("a second pass after the base is lost again makes no second copy and changes nothing", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  B.times.set(P, Date.now() - 864e5);
  loseBase(B);
  await A.write(P, "v2");
  await A.vault.sync("hide");
  await noBase(A);
  await B.vault.sync("hide");
  loseBase(B);
  await B.vault.sync("hide");
  assert.equal(await textOf(B, P), "v2");
  assert.equal(copies(await cloudPaths(A)).length, 1);
});

test("a local file written after the cloud's version still stays at its path (FILES-V as before)", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  await A.write(P, "v2 from A");
  await A.vault.sync("hide");
  // B changed the file behind the vault's back (no queue), later than A's upload
  B.disk.set(P, new Blob(["v1 + edit on B"]));
  B.times.set(P, Date.now() + 60000);
  loseBase(B);
  await B.vault.sync("hide");
  assert.equal(await textOf(B, P), "v1 + edit on B", "the newer local file keeps the path");
  const local = copies([...B.disk.keys()]);
  assert.equal(local.length, 1);
  assert.equal(await textOf(B, local[0]), "v2 from A", "the cloud's version is the copy");
});

test("local work in flight is never replaced, however old its write time", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  await B.write(P, "v1 + queued edit on B");            // queued, not sent yet
  B.times.set(P, Date.now() - 864e5);
  await A.write(P, "v2 from A");
  await A.vault.sync("hide");
  await B.vault.sync("hide");
  assert.equal(await textOf(B, P), "v1 + queued edit on B");
  const all = [];
  for (const [, b] of B.disk) all.push(Buffer.from(await b.arrayBuffer()).toString("utf8"));
  assert.ok(all.includes("v2 from A"), "A's version is kept as the copy");
});

test("without a known write time the local file stays at its path (as before)", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  B.times.delete(P);
  loseBase(B);
  await A.write(P, "v2");
  await A.vault.sync("hide");
  await noBase(A);
  await B.vault.sync("hide");
  assert.equal(await textOf(B, P), "v1");
});

test("GATE-FRESH: status names when the last good pass started", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  assert.equal(A.vault.status().lastOkStartAt, 0);
  const t = Date.now();
  await A.write(P, "v1");
  await A.vault.sync("hide");
  const st = A.vault.status();
  assert.ok(st.lastOkStartAt >= t && st.lastOkStartAt <= st.lastOkAt);
});

// GATE-PATH (2026-12-19): one file's freshness without a whole pass. A
// whole pass on a computer's big Drive did not fit in a live Gate call,
// so every live append was refused.
test("GATE-PATH: a file is fresh when the cloud did not move or holds the same version; stale when the cloud has a newer one", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  const Q = "/internal/Claude/Κοινό/inbox/NULL JSFX.md";
  await A.write(P, "v1");
  await A.write(Q, "q1");
  await A.vault.sync("hide");
  await B.sync();
  assert.equal(await B.vault.pathFresh(P), "fresh", "the cloud did not move since B applied it");
  await A.write(Q, "q1\nq2");                           // another file moves the cloud
  await A.vault.sync("hide");
  assert.equal(await B.vault.pathFresh(P), "fresh", "the cloud moved, but not this file");
  assert.equal(await B.vault.pathFresh(Q), "stale", "the cloud has a version of this file B has not taken");
  assert.equal(await B.vault.pathFresh("/internal/Claude/Κοινό/inbox/New.md"), "fresh", "a new file on neither side");
  await B.sync();
  assert.equal(await B.vault.pathFresh(Q), "fresh", "after the pass B holds it");
  assert.equal(await B.read(Q), "q1\nq2");
});

test("GATE-PATH: a device that lost its books of a file never counts its old copy as fresh", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  loseBase(B);
  await A.write(P, "v1\nv2");
  await A.vault.sync("hide");
  assert.equal(await B.vault.pathFresh(P), "stale");
  assert.equal(await B.vault.pathFresh("/elsewhere/x.md"), "stale", "outside the orOS disk: no answer, the pass decides");
});
