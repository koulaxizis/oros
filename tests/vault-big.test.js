// VD-BIG — a big manifest is not read again after every engine cycle.
// A computer's mirror in Drive makes the manifest tens of MB; read once a
// minute it pushed the orOS page past Chromium's memory limit (orOS USB
// live test, 2026-12-19). The promises: the engine's look waits only while
// this device has nothing to send; every other reason reads at once; a
// timer catches up; a small manifest never waits.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice, rewriteCloud } = require("./vault-harness");

function shiftClock(dev, ms) {
  const Real = Date;
  class Shifted extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + ms); }
    static now() { return Real.now() + ms; }
  }
  dev.ctx.Date = Shifted;
}

const H = "f".repeat(64);
function mirror(n) {
  return (m) => {
    for (let i = 0; i < n; i++) {
      m.files["/internal/Drive/PC/Documents/folder " + (i % 300) + "/a file with a long name " + i + ".pdf"] = { h: H, s: 123456, m: 1700000000000 + i };
    }
    return m;
  };
}
const engine = (dev) => dev.ctx.orosVault.sync("engine");

test("a big manifest: the engine's look waits, everything else reads at once", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.write("/internal/a.txt", "a");
  await A.sync();
  await rewriteCloud(A, mirror(20000));
  const B = await vaultDevice(db, "B");
  assert.ok(!(await B.sync()).skipped, "the first read happens");

  await A.write("/internal/b.txt", "from A");
  await A.sync();
  const r = await engine(B);
  assert.ok(r.skipped && r.later > 0, "the engine's look waits");
  assert.equal(await B.read("/internal/b.txt"), null);
  // the wait counts from the read, which can take seconds on a slow runner
  assert.ok(B.timers.some((t) => t.ms > B.vault.bigGapMs / 2 && t.ms <= B.vault.bigGapMs), "a later read is armed");

  assert.ok(!(await B.ctx.orosVault.sync("visible")).skipped, "coming back to the page reads at once");
  assert.equal(await B.read("/internal/b.txt"), "from A");

  // a local edit never waits
  await B.write("/internal/mine.txt", "mine");
  assert.ok(!(await engine(B)).skipped);
  const C = await vaultDevice(db, "C");
  await C.sync();
  assert.equal(await C.read("/internal/mine.txt"), "mine");

  // after the gap the engine reads again
  await A.write("/internal/c.txt", "later");
  await A.sync();
  assert.ok((await engine(B)).skipped);
  shiftClock(B, B.vault.bigGapMs + 1000);
  assert.ok(!(await engine(B)).skipped);
  assert.equal(await B.read("/internal/c.txt"), "later");
});

test("a small manifest: the engine reads every time, as before", async () => {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  const B = await vaultDevice(db, "B");
  await A.write("/internal/a.txt", "1");
  await A.sync();
  await B.sync();
  await A.write("/internal/a.txt", "2");
  await A.sync();
  assert.ok(!(await engine(B)).skipped);
  assert.equal(await B.read("/internal/a.txt"), "2");
});
