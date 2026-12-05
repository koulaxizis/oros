// G-S1 (STUDIO-DAW, 2026-12-05): apps that open a file Claude names
// (Gate studio_import, montage_import, photolab_import) read a file of
// an orOS Drive folder that is in the cloud only on this device through
// orosVault.cloudBlob: hash-checked, in memory, and it stays on demand.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { BinDropbox, vaultDevice } = require("./vault-harness");

const PC = "/internal/Drive/PC/Music/Projects/Song";

async function seeded() {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.write(PC + "/Song.orosstudio", "studio bundle bytes");
  await A.sync();
  const B = await vaultDevice(db, "B");
  await B.sync();
  return { db, A, B };
}

test("cloudBlob reads a cloud-only file in memory; it stays on demand", async () => {
  const { db, B } = await seeded();
  assert.equal(B.vault.isRemoteOnly(PC + "/Song.orosstudio"), true);
  const before = db.downloads("B", "/vault/objects/");
  const blob = await B.vault.cloudBlob(PC + "/Song.orosstudio");
  assert.ok(blob, "a blob came back");
  assert.equal(Buffer.from(await blob.arrayBuffer()).toString("utf8"), "studio bundle bytes");
  assert.equal(db.downloads("B", "/vault/objects/"), before + 1, "one object download");
  assert.equal(B.vault.isRemoteOnly(PC + "/Song.orosstudio"), true, "still on demand");
  assert.equal(B.disk.has(PC + "/Song.orosstudio"), false, "nothing written to the disk");
  assert.equal(B.vault.queueLength(), 0, "no local change");
});

test("cloudBlob answers null for a file that is not cloud only", async () => {
  const { B } = await seeded();
  assert.equal(await B.vault.cloudBlob("/internal/Studio/none.orosstudio"), null);
  await B.vault.fetch(PC + "/Song.orosstudio");
  assert.equal(await B.vault.cloudBlob(PC + "/Song.orosstudio"), null, "local now: the app reads the disk");
});

test("big files are downloaded to the device instead of held in memory", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "vault.js"), "utf8");
  assert.match(src, /var CLOUD_BLOB_MAX = 200 \* 1024 \* 1024;/);
  assert.match(src, /return fetchOnDemand\(path\)\.then\(function \(\) \{ return FS\(\)\.read\(path\); \}\);/);
});

test("Studio, Montage and Photo Lab fall back to cloudBlob; files_move fetches first", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  assert.match(read("studio/studio.js"), /V\.cloudBlob\(path\)/);
  assert.match(read("studio/assist.js"), /cloud: "the file is in the cloud only on this device/);
  assert.match(read("montage/montage.js"), /cloudBlob\(path\)\.catch/);
  assert.match(read("montage/assist.js"), /cloud: "the file is in the cloud only on this device/);
  assert.match(read("photolab/io.js"), /return b \|\| cloudBlob\(path\)/);
  assert.match(read("photolab/aiedit.js"), /PL\.io\.cloudBlob\(path\)/);
  const as = read("assistant/assistant.js");
  assert.match(as, /function cfFetchFor\(CF, path, st\)/);
  assert.match(as, /cfFetchFor\(CF, f, st0\)/);
});
