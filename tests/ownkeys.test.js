// OWNKEY-1: the person's own API keys (Music's YouTube, Europeana and
// DPLA keys, shared with Television; Shelf's TMDB key) are entered on
// one device and reach the others through the synced slice "ownkeys",
// sealed with the sync passphrase (links/core.js okMerge/okDecide,
// links/host.js window.orosOwnKeys, music/lb.js secret/saveSecret).
// Never in clear in the slice; the newer key wins; a removal reaches
// every device; a locked device or another passphrase changes nothing;
// no upload loop.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const nodeCrypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const CORE = read("links/core.js");
const HOST = read("links/host.js");
const LB = read("music/lb.js");
const L = require("../links/core.js");

// A small IndexedDB: databases by name, object stores of plain Maps.
function fakeIDB() {
  const dbs = {};
  return {
    dbs,
    open(name) {
      const stores = dbs[name] || (dbs[name] = {});
      const dbo = {
        objectStoreNames: { contains: (n) => !!stores[n] },
        createObjectStore: (n) => { stores[n] = new Map(); },
        close() {},
        transaction(sname) {
          const t = {};
          const req = (fn) => { const r = {}; setTimeout(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); setTimeout(() => t.oncomplete && t.oncomplete(), 0); }, 0); return r; };
          t.objectStore = () => ({
            get: (k) => req(() => stores[sname].get(k)),
            put: (v, k) => req(() => { stores[sname].set(k, v); }),
            delete: (k) => req(() => { stores[sname].delete(k); })
          });
          return t;
        }
      };
      const r = { result: dbo };
      setTimeout(() => { if (r.onupgradeneeded) r.onupgradeneeded(); r.onsuccess(); }, 0);
      return r;
    }
  };
}

function vault(key) {
  return {
    encryptJson: (o) => {
      const iv = nodeCrypto.randomBytes(12), c = nodeCrypto.createCipheriv("aes-256-gcm", key, iv);
      const d = Buffer.concat([c.update(JSON.stringify(o)), c.final()]);
      return "v1." + Buffer.concat([iv, c.getAuthTag(), d]).toString("base64");
    },
    decryptJson: (s) => {
      const b = Buffer.from(String(s).slice(3), "base64");
      const dc = nodeCrypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      dc.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([dc.update(b.subarray(28)), dc.final()]).toString());
    }
  };
}
const PASS_KEY = nodeCrypto.randomBytes(32);

// One orOS device: the shell (links/host.js) and a Music page in it (lb.js).
function device(opts) {
  opts = opts || {};
  const ls = new Map();
  const localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  const sync = {
    slices: {}, dirty: 0, auto: [],
    registerSlice(name, get, set, key, merge) { this.slices[name] = { get, set, merge }; },
    markDirty() { this.dirty++; },
    hasPassphrase: () => opts.unlocked !== false,
    isConnected: () => true,
    vaultCrypto: vault(opts.passKey || PASS_KEY),
    onAutoSync(fn) { this.auto.push(fn); }
  };
  const idb = fakeIDB();
  const shell = { localStorage, orosSync: sync, setTimeout, crypto: globalThis.crypto };
  const timer = (fn, ms) => (ms >= 1000 ? 0 : setTimeout(fn, ms));
  new Function("window", "localStorage", "indexedDB", "crypto", "setTimeout", CORE + "\n" + HOST)
    .call(shell, shell, localStorage, idb, globalThis.crypto, timer);
  // the Music page: its own window, the shell as parent, the same origin's IndexedDB
  const page = { localStorage, indexedDB: idb, crypto: globalThis.crypto, parent: shell, fetch: () => Promise.reject(new Error("no network")) };
  if (opts.standalone) page.parent = page;
  new Function("window", "globalThis", LB).call(page, page, page);
  return {
    shell, page, sync, ls, idb, OK: shell.orosOwnKeys, LB: page.OrosMusicLB,
    unlock() { opts.unlocked = true; }, lock() { opts.unlocked = false; },
    slice() { return JSON.parse(ls.get("oros-ownkeys-data") || "null"); },
    pull(other) { sync.slices.ownkeys.set(sync.slices.ownkeys.merge(sync.slices.ownkeys.get(), other.sync.slices.ownkeys.get())); }
  };
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 20));
const YT = "AIzaSy" + "A".repeat(33), YT2 = "AIzaSy" + "B".repeat(33);

test("okMerge: symmetric, idempotent, associative; bad names and entries go", () => {
  const a = { keys: { youtube: { m: 5, d: 0, s: "v1.aaa" }, dpla: { m: 3, d: 1, s: "" }, "Bad Name": { m: 9, d: 0, s: "v1.x" } } };
  const b = { keys: { youtube: { m: 5, d: 1, s: "" }, dpla: { m: 4, d: 0, s: "v1.bbb" }, tmdb: { m: 1, d: 0, s: "\u0001" } } };
  const c = { keys: { europeana: { m: 2, d: 0, s: "v1.ccc" }, youtube: { m: 6, d: 0, s: "v1.ddd" } } };
  assert.deepEqual(L.okMerge(a, b), L.okMerge(b, a));
  assert.deepEqual(L.okMerge(L.okMerge(a, b), null), L.okMerge(a, b));
  assert.deepEqual(L.okMerge(L.okMerge(a, b), c), L.okMerge(a, L.okMerge(b, c)));
  const m = L.okMerge(a, b);
  assert.deepEqual(Object.keys(m.keys), ["dpla", "youtube"]);
  assert.deepEqual(m.keys.youtube, { m: 5, d: 1, s: "" }, "a removal wins a tie");
  assert.equal(m.keys.dpla.s, "v1.bbb", "the newer wins");
  assert.deepEqual(L.okMerge(null, "x"), { ver: 1, keys: {} });
  assert.deepEqual(L.okMerge({ keys: [] }, { keys: { a: 1 } }), { ver: 1, keys: {} });
});

test("okDecide: the newer key wins, a removal drops only an older key, nothing without a sealer", () => {
  const e = { m: 10, d: 0, s: "v1.x" }, tomb = { m: 10, d: 1, s: "" };
  assert.equal(L.okDecide(null, undefined, true), "keep");
  assert.equal(L.okDecide({ v: "k", m: 0 }, undefined, true), "put", "a key from before goes up");
  assert.equal(L.okDecide({ v: "k", m: 0 }, undefined, false), "keep");
  assert.equal(L.okDecide(null, e, true), "open");
  assert.equal(L.okDecide(null, e, false), "keep");
  assert.equal(L.okDecide({ v: "k", m: 0 }, e, true), "open", "a key from before takes the synced one");
  assert.equal(L.okDecide({ v: "k", m: 9 }, e, true), "open");
  assert.equal(L.okDecide({ v: "k", m: 10 }, e, true), "keep", "the same: no loop");
  assert.equal(L.okDecide({ v: "k", m: 11 }, e, true), "put");
  assert.equal(L.okDecide({ v: "k", m: 11 }, e, false), "keep");
  assert.equal(L.okDecide({ v: "k", m: 10 }, tomb, false), "drop", "a removal needs no passphrase");
  assert.equal(L.okDecide({ v: "k", m: 0 }, tomb, true), "drop");
  assert.equal(L.okDecide({ v: "k", m: 11 }, tomb, true), "put", "set again after the removal");
  assert.equal(L.okDecide(null, tomb, true), "keep");
});

test("OWNKEY-1: the YouTube key entered on one device reaches the other, never in clear", async () => {
  const A = device(), B = device();
  await tick();
  await A.LB.saveSecret("youtube", YT);
  const sl = A.slice();
  assert.ok(sl.keys.youtube.s.startsWith("v1."), "sealed in the slice");
  assert.ok(!A.ls.get("oros-ownkeys-data").includes(YT), "never in clear");
  assert.ok(A.sync.dirty > 0, "goes up with the next sync");
  assert.equal(typeof A.sync.slices.ownkeys.merge, "function", "registered with its merge");

  assert.equal(await B.LB.secret("youtube"), null);
  B.pull(A);
  assert.equal(await B.LB.secret("youtube"), YT, "the phone has the key");
  // the copy is now on the phone itself, sealed with its device key
  const rec = B.idb.dbs["oros-music-lb"].creds.get("s:youtube");
  assert.equal(rec.m, sl.keys.youtube.m);
  assert.ok(!Buffer.from(rec.data).toString("latin1").includes(YT));
  // stable: reading again writes nothing (no upload loop)
  const d = B.sync.dirty;
  for (let i = 0; i < 3; i++) await B.LB.secret("youtube");
  assert.equal(B.sync.dirty, d);
  assert.deepEqual(B.slice(), A.slice());
});

test("OWNKEY-1: a key saved before this version goes up once; a newer key wins everywhere", async () => {
  const A = device(), B = device();
  await tick();
  // the record an older lb.js wrote: no m
  await A.LB.saveSecret("europeana", "oldkeyAAAA");
  const rec = A.idb.dbs["oros-music-lb"].creds.get("s:europeana");
  delete rec.m;
  A.ls.delete("oros-ownkeys-data");
  const A2 = { LB: null };
  // a fresh page (no memory cache) on A
  const page = { localStorage: A.page.localStorage, indexedDB: A.idb, crypto: globalThis.crypto, parent: A.shell };
  new Function("window", "globalThis", LB).call(page, page, page);
  A2.LB = page.OrosMusicLB;
  assert.equal(await A2.LB.secret("europeana"), "oldkeyAAAA");
  assert.ok(A.slice().keys.europeana.s, "migrated into the slice");
  // B had another old key: the synced one is taken
  B.pull(A);
  assert.equal(await B.LB.secret("europeana"), "oldkeyAAAA");
  // later B sets a new key: A takes it on the next sync
  await tick(5);
  await B.LB.saveSecret("europeana", "newkeyBBBB");
  A.pull(B);
  assert.equal(await A2.LB.secret("europeana"), "newkeyBBBB");
});

test("OWNKEY-1: a removal reaches every device; a key set again afterwards comes back", async () => {
  const A = device(), B = device();
  await tick();
  await A.LB.saveSecret("youtube", YT);
  B.pull(A);
  assert.equal(await B.LB.secret("youtube"), YT);
  await tick(5);
  await A.LB.forgetSecret("youtube");
  assert.equal(A.slice().keys.youtube.d, 1);
  B.lock();                                       // a removal needs no passphrase
  B.pull(A);
  assert.equal(await B.LB.secret("youtube"), null);
  assert.equal(B.idb.dbs["oros-music-lb"].creds.get("s:youtube"), undefined, "gone from the phone too");
  B.unlock();
  await tick(5);
  await B.LB.saveSecret("youtube", YT2);
  A.pull(B);
  assert.equal(await A.LB.secret("youtube"), YT2);
});

test("OWNKEY-1: locked or another passphrase: the device keeps its own key, nothing changes", async () => {
  const A = device(), B = device({ unlocked: false }), C = device({ passKey: nodeCrypto.randomBytes(32) });
  await tick();
  await A.LB.saveSecret("dpla", "dplakey123");
  B.pull(A); C.pull(A);
  assert.equal(await B.LB.secret("dpla"), null, "locked: nothing to open");
  await C.LB.saveSecret("tmdb", "c".repeat(32));
  const before = JSON.stringify(C.slice().keys.dpla);
  assert.equal(await C.LB.secret("dpla"), null, "another passphrase cannot open it");
  assert.equal(JSON.stringify(C.slice().keys.dpla), before, "and does not overwrite it");
  // saved while locked: stays here, goes up once unlocked
  await B.LB.saveSecret("youtube", YT);
  assert.equal(B.slice().keys.youtube, undefined);
  B.unlock();
  const page = { localStorage: B.page.localStorage, indexedDB: B.idb, crypto: globalThis.crypto, parent: B.shell };
  new Function("window", "globalThis", LB).call(page, page, page);
  assert.equal(await page.OrosMusicLB.secret("youtube"), YT);
  assert.ok(B.slice().keys.youtube.s, "went up after the unlock");
  assert.equal(await page.OrosMusicLB.secret("dpla"), "dplakey123", "and the synced one comes in");
});

test("OWNKEY-1: outside orOS (standalone page) the key stays on the device as before", async () => {
  const S = device({ standalone: true });
  await tick();
  await S.LB.saveSecret("youtube", YT);
  assert.equal(await S.LB.secret("youtube"), YT);
  assert.equal(S.slice(), null);
});

test("OWNKEY-1: wiring in Music, Television and Shelf", () => {
  const music = read("music/music.js"), shelf = read("shelf/shelf.js"), films = read("television/films.js");
  assert.match(music, /L\.onSecrets\(loadEuKey\)/, "Music reads the keys again after a sync round");
  assert.match(films, /lb\.saveSecret\("europeana"/, "Television saves through lb.js");
  assert.match(shelf, /O\.sync\("tmdb"/, "Shelf syncs its TMDB key");
  assert.match(shelf, /syncTmdbKey\(\);/);
  assert.ok(!/never synced and never sent/.test(music), "the hint no longer says never synced");
  // the slice holds no key in clear: host only ever stores what encryptJson returned
  assert.match(HOST, /okSet\(name, \{ m: at, d: 0, s: sealed \}\)/);
});
