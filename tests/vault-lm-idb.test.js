// SY-ROOM (2026-12-07) — the Vault Drive local manifest (the base of what
// this device applied) lives in memory and IndexedDB, not in
// localStorage: on Chris's PC it was 499 K of the 5.24 M characters all
// apps share, and with the store full its write was refused without a
// word, so the base went stale.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice, cloudPaths } = require("./vault-harness");

// A small IndexedDB: one database, object stores of key → value
// (structured clone = JSON round trip), callbacks on a later tick.
function fakeIdb() {
  const dbs = new Map();
  const later = (fn) => setImmediate(fn);
  return {
    dbs,
    open(name) {
      const req = {};
      later(() => {
        let fresh = false;
        if (!dbs.has(name)) { dbs.set(name, new Map()); fresh = true; }
        const stores = dbs.get(name);
        const db = {
          createObjectStore(s) { stores.set(s, new Map()); },
          transaction(s) {
            const tx = {};
            tx.objectStore = () => ({
              get(k) {
                const r = {};
                later(() => { const v = stores.get(s).get(k); r.result = v === undefined ? undefined : JSON.parse(v); r.onsuccess && r.onsuccess(); });
                return r;
              },
              put(v, k) { stores.get(s).set(k, JSON.stringify(v)); later(() => tx.oncomplete && tx.oncomplete()); }
            });
            return tx;
          }
        };
        req.result = db;
        if (fresh && req.onupgradeneeded) req.onupgradeneeded();
        req.onsuccess && req.onsuccess();
      });
      return req;
    }
  };
}
// localStorage that refuses any value over `max` characters (a full one).
function capStorage(dev, max) {
  const set = dev.localStorage.setItem.bind(dev.localStorage);
  dev.localStorage.setItem = (k, v) => { if (String(v).length > max) throw new Error("QuotaExceededError"); set(k, v); };
}
const tick = () => new Promise((r) => setImmediate(r));
async function flush(dev) {
  for (let i = 0; i < 5; i++) {
    const t = dev.timers.splice(0);
    t.forEach((x) => { try { x.fn(); } catch (e) {} });
    await tick(); await tick();
  }
  // a timer may have started a sync: let it end
  for (let i = 0; i < 500 && dev.vault.status().busy; i++) await new Promise((r) => setTimeout(r, 5));
}

const restartSeed = (dev) => { const s = {}; for (const [k, v] of dev.localStorage.map) s[k] = v; return s; };
// A restart of the same device: same localStorage, same disk.
async function restart(db, dev, opts, seedFn) {
  const seed = restartSeed(dev);
  if (seedFn) seedFn(seed);
  const d2 = await vaultDevice(db, dev.name, Object.assign({}, opts, { seed }));
  for (const [k, v] of dev.disk) d2.disk.set(k, v);
  if (dev.dirs && d2.dirs) for (const k of dev.dirs) d2.dirs.add ? d2.dirs.add(k) : null;
  return d2;
}
const lmRec = (idb) => { const v = idb.dbs.get("oros-vault-od").get("od").get("lm"); return v ? JSON.parse(v) : null; };

async function cloudWith(n) {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  for (let i = 0; i < n; i++) await A.write("/internal/Docs/file " + i + ".txt", "text " + i);
  await A.sync();
  return { db, A };
}

test("a manifest localStorage refuses is kept in IndexedDB, and deletions still travel both ways", async () => {
  const { db, A } = await cloudWith(30);
  const idb = fakeIdb();
  const B = await vaultDevice(db, "B", { idb });
  capStorage(B, 1500);                                  // the manifest is several thousand characters
  const r = await B.sync();
  assert.equal(r.stats.failed, 0);
  await flush(B);
  assert.equal(B.localStorage.getItem("oros-vault-manifest"), null, "nothing in localStorage");
  const rec = lmRec(idb);
  assert.ok(rec && rec.id && rec.id === B.localStorage.getItem("oros-vault-lm-id"));
  assert.equal(Object.keys(JSON.parse(rec.t).files).length, 30);
  assert.equal(rec.rev, B.localStorage.getItem("oros-vault-rev"), "the record knows the revision it goes with");

  // B starts again: the base is there, so a file deleted on B is a deletion.
  const B2 = await restart(db, B, { idb });
  capStorage(B2, 1500);
  await flush(B2);
  assert.ok(B2.vault.manifestEntry("/internal/Docs/file 3.txt"), "the base is read after a restart");
  await B2.rm("/internal/Docs/file 3.txt");
  await flush(B2);
  await B2.sync();
  assert.ok(!(await cloudPaths(A)).includes("/internal/Docs/file 3.txt"), "B's deletion reached the cloud");

  // A deletes another one: B applies it and does not send it back.
  await A.sync();
  await A.rm("/internal/Docs/file 4.txt");
  await A.sync();
  await B2.sync();
  await flush(B2);
  assert.equal(await B2.read("/internal/Docs/file 4.txt"), null, "A's deletion applied on B");
  await B2.sync();
  assert.ok(!(await cloudPaths(A)).includes("/internal/Docs/file 4.txt"), "not resurrected");
});

test("an older version's manifest in localStorage moves to IndexedDB, then leaves localStorage", async () => {
  const { db } = await cloudWith(3);
  const B = await vaultDevice(db, "B");                 // no IndexedDB: the old place
  await B.sync();
  assert.ok(B.localStorage.getItem("oros-vault-manifest"));
  const idb = fakeIdb();
  const B2 = await restart(db, B, { idb });
  await flush(B2);
  assert.equal(B2.localStorage.getItem("oros-vault-manifest"), null, "taken out of localStorage");
  assert.equal(Object.keys(JSON.parse(lmRec(idb).t).files).length, 3);
  const r = await B2.sync();
  assert.equal(r.stats.downloaded + r.stats.uploaded + r.stats.deleted, 0, "nothing to do");
});

test("a record whose id localStorage no longer holds counts for nothing (another cloud, a reset)", async () => {
  const { db } = await cloudWith(3);
  const idb = fakeIdb();
  const B = await vaultDevice(db, "B", { idb });
  await B.sync();
  await flush(B);
  assert.ok(lmRec(idb));
  const B2 = await vaultDevice(db, "B", { idb, seed: (() => { const s = restartSeed(B); delete s["oros-vault-lm-id"]; delete s["oros-vault-rev"]; return s; })() });
  for (let i = 0; i < 6; i++) await tick();             // the database is read (no timers: no auto sync)
  assert.equal(B2.vault.localPaths().length, 0, "no base: a first sync");
  // The disk is empty here: a first sync downloads, it never deletes in the cloud.
  const r = await B2.sync();
  assert.equal(r.stats.deleted, 0);
  assert.equal(r.stats.downloaded, 3);
});

test("a record written for another revision makes the next sync read the manifest again", async () => {
  const { db } = await cloudWith(2);
  const idb = fakeIdb();
  const B = await vaultDevice(db, "B", { idb });
  await B.sync();
  await flush(B);
  const B2 = await restart(db, B, { idb }, (s) => { s["oros-vault-rev"] = "a-newer-revision"; });
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(B2.localStorage.getItem("oros-vault-rev"), null, "the revision is forgotten");
  const r = await B2.sync();
  assert.equal(r.stats.failed, 0);
  assert.equal(r.stats.deleted, 0);
});
