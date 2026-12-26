// SY-ROOM (2026-12-07) — orOS Gate's refs (oros-gate-refs, 859 K on
// Chris's PC) and the closed copy's file state (oros-gate-fcopy) leave
// localStorage for IndexedDB "oros-room"; the Vault Drive manifest is in
// tests/vault-lm-idb.test.js.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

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
const tick = () => new Promise((r) => setImmediate(r));
async function ticks(n) { for (let i = 0; i < (n || 8); i++) await tick(); }

function memLS(init) {
  const m = new Map(Object.entries(init || {}));
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
function refsApi(localStorage, indexedDB) {
  const src = fs.readFileSync(path.join(__dirname, "../assistant/assistant.js"), "utf8");
  const a = src.indexOf("  var roomDbP = null;"), b = src.indexOf("  // The closed-orOS copy's search");
  assert.ok(a > 0 && b > a);
  const gateConv = { refN: 0, refs: {} }, gateKeys = {};
  const gateKey = (x) => x.app + "|" + x.id;
  const make = new Function("localStorage", "indexedDB", "gateConv", "gateKeys", "gateKey", "GATE_REFS_MAX", "GATE_REFS_KEY",
    src.slice(a, b) + "; return { load: gateRefsLoad, save: gateRefsSave };");
  return Object.assign(make(localStorage, indexedDB, gateConv, gateKeys, gateKey, 6000, "oros-gate-refs"), { gateConv, gateKeys });
}

test("Gate refs move from localStorage to IndexedDB and come back after a restart", async () => {
  const old = { n: 3, refs: { r1: { app: "notes", id: "a" }, r2: { app: "notes", id: "b" }, r3: { app: "todo", id: "c" } } };
  const ls = memLS({ "oros-gate-refs": JSON.stringify(old) });
  const idb = fakeIdb();
  const A = refsApi(ls, idb);
  await A.load();
  await ticks();
  assert.equal(A.gateConv.refN, 3);
  assert.equal(A.gateKeys["todo|c"], "r3");
  assert.equal(ls.getItem("oros-gate-refs"), null, "removed once IndexedDB took it");
  assert.equal(JSON.parse(idb.dbs.get("oros-room").get("kv").get("oros-gate-refs")).n, 3);
  A.gateConv.refs.r4 = { app: "kanban", id: "d" }; A.gateConv.refN = 4;
  assert.equal(A.save(), true);
  await ticks();
  const B = refsApi(memLS(), idb);                         // a restart: localStorage has nothing
  await B.load();
  assert.equal(B.gateConv.refN, 4);
  assert.equal(B.gateKeys["kanban|d"], "r4", "the same item keeps its ref");
});

test("without IndexedDB the refs stay in localStorage, as before", async () => {
  const ls = memLS({ "oros-gate-refs": JSON.stringify({ n: 1, refs: { r1: { app: "notes", id: "a" } } }) });
  const A = refsApi(ls, undefined);
  await A.load();
  assert.equal(A.gateConv.refN, 1);
  A.gateConv.refs.r2 = { app: "notes", id: "b" }; A.gateConv.refN = 2;
  assert.equal(A.save(), true);
  assert.equal(JSON.parse(ls.getItem("oros-gate-refs")).n, 2);
});

test("wiring: the gate copy's state, the vault manifest id and the reset list", () => {
  const gate = fs.readFileSync(path.join(__dirname, "../gate/gate.js"), "utf8");
  assert.match(gate, /function fileCopy\(\) \{\n    if \(!fcLoadP\) return fcLoad\(\)\.then\(fileCopy\);/, "a copy run reads its state first");
  assert.equal((gate.match(/writeJSON\(FC_KEY/g) || []).length, 1, "the state is written through fcSave only (its fallback)");
  const sync = fs.readFileSync(path.join(__dirname, "../sync.js"), "utf8");
  assert.match(sync, /"oros-vault-churn", "oros-vault-lm-id"\]/, "another cloud makes the IndexedDB manifest count for nothing");
  const shell = fs.readFileSync(path.join(__dirname, "../shell.js"), "utf8");
  assert.match(shell, /"oros-dav", "oros-vault-od", "oros-room", "oros-appstore", "oros-appstore-bak", "oros-fitness-ai"/, "a factory reset deletes the databases");
});
