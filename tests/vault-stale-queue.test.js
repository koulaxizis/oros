// VD-STALEQ (2026-12-23) — a queued path that holds no local work.
// On 2026-12-23 at about 19:15 UTC one device sent its copies of the
// shared folder (Claude/Κοινό: inboxes, README, design-exchange, office)
// from about 18:00 back over the newer versions, with no conflict copy:
// its paths were in the upload queue (queued again with nothing changed:
// a seed, a tree touch, a rewrite of the same bytes), and a queued path
// counted as local work. Its file was exactly what the device had last
// synced (its base), so the pull dropped the cloud's newer version
// ("edited while downloading") and the push sent the base back up.
// Now a queued path whose file is its base takes the cloud's version,
// and a push never sends a base over a newer cloud version.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice, cloudPaths } = require("./vault-harness");

const P = "/internal/Claude/Κοινό/inbox/orOS.md";
const Q = "/internal/Claude/Κοινό/README.md";
const copies = (paths) => paths.filter((p) => p.includes("(conflict "));

test("a path queued with nothing changed takes the newer cloud version", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.write(Q, "r1");
  await A.vault.sync("hide");
  await B.sync();
  assert.equal(await B.read(P), "v1");
  await B.vault.touchTree("/internal/Claude");          // queued again, nothing changed
  await A.write(P, "v1\nv2 (newer, from A)");
  await A.vault.sync("hide");

  await B.vault.sync("hide");
  assert.equal(await B.read(P), "v1\nv2 (newer, from A)", "B takes the newer version");
  assert.equal(await B.read(Q), "r1");
  await A.sync();
  assert.equal(await A.read(P), "v1\nv2 (newer, from A)", "the cloud keeps the newer version");
  assert.equal(copies(await cloudPaths(A)).length, 0, "no copy was needed");
});

test("a real local edit that is queued still wins with a copy (FILES-V as before)", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  await B.write(P, "v1 + edit on B");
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

test("a seed after lost device keys never sends the old copies back", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.write(Q, "r1");
  await A.vault.sync("hide");
  await B.sync();
  B.localStorage.removeItem("oros-vault-seeded");      // the whole disk is queued again
  await A.write(P, "v2");
  await A.write(Q, "r2");
  await A.vault.sync("hide");
  await B.vault.sync("hide");
  await A.sync();
  assert.equal(await A.read(P), "v2");
  assert.equal(await A.read(Q), "r2");
  assert.equal(await B.read(P), "v2");
});

test("a path queued with nothing changed and deleted elsewhere is deleted here too, not sent back", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.write(Q, "r1");
  await A.vault.sync("hide");
  await B.sync();
  await B.vault.touchTree("/internal/Claude");          // queued again, nothing changed
  await A.rm(P);
  await A.vault.sync("hide");
  await B.vault.sync("hide");
  assert.equal(B.disk.has(P), false, "deleted on B too");
  await A.sync();
  assert.equal(A.disk.has(P), false, "not brought back on A");
  assert.ok(!(await cloudPaths(A)).includes(P));
  assert.equal(await A.read(Q), "r1");
});

test("a file edited here and deleted elsewhere still stays (VD-4 as before)", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  await B.sync();
  await B.write(P, "v1 + edit on B");
  await A.rm(P);
  await A.vault.sync("hide");
  await B.vault.sync("hide");
  assert.equal(await B.read(P), "v1 + edit on B");
  await A.sync();
  assert.equal(await A.read(P), "v1 + edit on B");
});

// VD-KEY1: callers that ask at once share one read of the key file.
test("the vault key file is read once for callers that ask at the same time", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.write(P, "v1");
  await A.vault.sync("hide");
  const B = await vaultDevice(db, "B");
  db.log.length = 0;
  await Promise.all([B.vault.sync("boot"), B.vault.pathFresh(P), B.vault.pathFresh(Q)]);
  const keyReads = db.log.filter((x) => x.device === "B" && x.op === "download" && /key\.json$/.test(x.path));
  assert.equal(keyReads.length, 1, JSON.stringify(keyReads));
  assert.equal(await B.read(P), "v1");
});
