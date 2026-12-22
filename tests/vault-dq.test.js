// DQ-1 (2026-12-21): what each computer's orOS Drive still has to send
// up rides in the manifest ("queue", written by Drive with its own
// commits; this device only reads it and carries it on), and "send
// this first" is vault/want.json, sealed like the manifest, written
// only by orOS. Asks older than an hour fall out; only Drive paths
// count; a rewrite here never drops the queue.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("crypto");
const { BinDropbox, vaultDevice, cloudDoc, rewriteCloud } = require("./vault-harness");

const PC = "/internal/Drive/PC/Documents";

async function vaultKey(dev) {
  const st = dev.ctx.orosSync.storage;
  const kdoc = JSON.parse(Buffer.from(await st.getObject("key.json")).toString("utf8"));
  const sealed = await dev.ctx.orosSync.vaultCrypto.decryptJson(kdoc.wraps[0]);
  const raw = Buffer.from(sealed.k, "base64");
  const enc = await webcrypto.subtle.digest("SHA-256", Buffer.concat([Buffer.from("orOS-vault-enc:"), raw]));
  return webcrypto.subtle.importKey("raw", enc, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function wantDoc(dev) {
  const buf = await dev.ctx.orosSync.storage.getObject("want.json");
  if (!buf) return null;
  const env = new Uint8Array(buf);
  assert.equal(env[0], 2, "sealed like the manifest (v2 envelope)");
  const plain = await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: env.slice(1, 13) }, await vaultKey(dev), env.slice(13));
  return JSON.parse(Buffer.from(plain).toString("utf8"));
}

test("a computer's queue in the manifest is read here and survives this device's rewrite", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.write("/internal/a.txt", "a");
  await A.sync();
  await rewriteCloud(A, (m) => Object.assign({}, m, { queue: {
    PC: { t: 1766300000000, n: 426, b: 3200000000, next: [{ p: PC + "/book.pdf", s: 5000 }, { p: "/etc/passwd", s: 1 }, { p: PC + "/../x", s: 1 }] },
    "bad/name": { t: 1, n: 1, b: 1, next: [] }
  } }));
  await A.write("/internal/b.txt", "b");
  await A.sync();
  const doc = await cloudDoc(A);
  assert.equal(doc.queue.PC.n, 426, "kept on the rewrite");
  const q = await A.vault.driveQueue();
  assert.equal(q.length, 1);
  assert.equal(q[0].device, "PC");
  assert.equal(q[0].files, 426);
  assert.equal(q[0].bytes, 3200000000);
  assert.deepEqual(JSON.parse(JSON.stringify(q[0].next)), [{ path: PC + "/book.pdf", size: 5000 }], "only Drive paths");
});

test("send first writes a sealed want.json, merges, drops old asks and refuses other paths", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write("/internal/a.txt", "a");
  await A.sync();
  assert.equal(await A.vault.wantFirst([PC + "/book.pdf"]), 1);
  let doc = await wantDoc(A);
  assert.equal(doc.ver, 1);
  assert.ok(Math.abs(doc.want[PC + "/book.pdf"] - Date.now()) < 5000);
  await B.sync();
  assert.equal(await B.vault.wantFirst(PC + "/cover.tif"), 2, "a second device adds to the list");
  doc = await wantDoc(A);
  assert.deepEqual(Object.keys(doc.want).sort(), [PC + "/book.pdf", PC + "/cover.tif"]);
  await assert.rejects(A.vault.wantFirst(["/internal/a.txt", "/internal/Drive/PC/../x"]), /want-path/);
  // An ask two hours old falls out on the next write.
  const realNow = Date.now;
  A.ctx.Date.now = () => realNow() + 2 * 3600000;
  try {
    assert.equal(await A.vault.wantFirst([PC + "/late.txt"]), 1);
  } finally { A.ctx.Date.now = realNow; }
  doc = await wantDoc(A);
  assert.deepEqual(Object.keys(doc.want), [PC + "/late.txt"]);
  assert.equal(await A.read("/internal/a.txt"), "a", "nothing else touched");
});
