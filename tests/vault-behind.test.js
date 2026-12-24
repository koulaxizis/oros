// VD-BEHIND (2026-12-24) — a device holding the content a newer cloud
// version was made from is behind, not changed.
// On 2026-12-24 at 01:29 Athens (23:29 UTC) a computer that had been
// asleep held its own 18:26 UTC copies of Claude/Κοινό/shared/office/*.json
// still queued, with a base that no longer matched them. Meanwhile the
// projects had rewritten those files from exactly that content (another
// device answered). FILES-V read the old copies as local work: they
// stayed at their paths, went up over the newer versions, and the newer
// versions became "(conflict …)" copies. Now every pushed version names
// the content it was made from (entry `b`, the pusher's base), and a
// local file equal to it is replaced like a clean one, queued or not.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice, cloudPaths, cloudDoc } = require("./vault-harness");

const P = "/internal/Claude/Κοινό/shared/office/oros.json";
const Q = "/internal/Claude/Κοινό/shared/office/noxpress.json";
const copies = (paths) => paths.filter((p) => p.includes("(conflict "));
function loseBase(dev) {
  dev.localStorage.removeItem("oros-vault-manifest");
  dev.localStorage.removeItem("oros-vault-rev");
}

test("a queued file with a lost base takes the newer version made from it, no copy", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await B.write(P, "{\"v\":1}");
  await B.write(Q, "{\"n\":1}");
  await B.vault.sync("hide");
  await A.sync();
  loseBase(B);                                          // B's books of what it sent are gone
  await B.vault.touchTree("/internal/Claude");          // and its files are queued again
  await A.write(P, "{\"v\":1,\"newer\":true}");         // rewritten from v1 elsewhere
  await A.vault.sync("hide");

  await B.vault.sync("hide");
  assert.equal(await B.read(P), "{\"v\":1,\"newer\":true}", "B takes the newer version");
  assert.equal(await B.read(Q), "{\"n\":1}");
  await A.sync();
  assert.equal(await A.read(P), "{\"v\":1,\"newer\":true}", "the cloud keeps the newer version");
  assert.equal(copies(await cloudPaths(A)).length, 0, "no copy was needed");
});

test("a pushed version names the content it was made from", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.write(P, "one");
  await A.vault.sync("hide");
  const first = (await cloudDoc(A)).files[P];
  assert.equal(first.b, undefined, "a new file was made from nothing");
  await A.write(P, "two");
  await A.vault.sync("hide");
  const second = (await cloudDoc(A)).files[P];
  assert.equal(second.b, first.h);
});

test("a real edit made from the old content still wins with a copy (FILES-V as before)", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  await B.write(P, "v1 + edit on B");
  loseBase(B);
  await A.write(P, "v1 + edit on A");
  await A.vault.sync("hide");
  await B.vault.sync("hide");
  assert.equal(await B.read(P), "v1 + edit on B");
  await A.sync();
  assert.equal(await A.read(P), "v1 + edit on B");
  const c = copies(await cloudPaths(A));
  assert.equal(c.length, 1);
  assert.equal(await A.read(c[0]), "v1 + edit on A");
});

test("a version without `b` (orOS Drive, older orOS) changes nothing: the queued file stays local work", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  loseBase(B);
  await B.vault.touchTree("/internal/Claude");
  await A.write(P, "v2");
  await A.vault.sync("hide");
  await rewriteNoBase(A);
  await B.vault.sync("hide");
  assert.equal(await B.read(P), "v1");
  assert.equal(copies([...B.disk.keys()]).length, 1, "the cloud's version is kept as the copy");
});

async function rewriteNoBase(dev) {
  const { rewriteCloud } = require("./vault-harness");
  await rewriteCloud(dev, (doc) => { Object.values(doc.files).forEach((e) => { delete e.b; }); return doc; });
}
