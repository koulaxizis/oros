// SY-IDB W1 (2026-12-07): app data out of localStorage into IndexedDB
// "oros-appstore" (i18n.js, first block). The block is run in fake
// windows: one browser (localStorage, IndexedDB, BroadcastChannel) with
// tabs (sessionStorage) and windows (top or frame of a tab).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "i18n.js"), "utf8");
const START = SRC.indexOf("// App data out of localStorage");
const END = SRC.indexOf("})(window);", START) + "})(window);".length;
const BLOCK = SRC.slice(START, END);
const KEY = "oros-bookmarks-data";
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n = 20) { for (let i = 0; i < n; i++) await tick(); }

function fakeIdb(opts = {}) {
  const dbs = new Map();
  const later = (fn) => setImmediate(fn);
  return {
    dbs,
    fail: !!opts.fail,
    open(name) {
      const req = {};
      const self = this;
      later(() => {
        if (self.fail) { req.error = new Error("no idb"); req.onerror && req.onerror(); return; }
        let fresh = false;
        if (!dbs.has(name)) { dbs.set(name, new Map()); fresh = true; }
        const stores = dbs.get(name);
        const db = {
          close() {},
          createObjectStore(s) { stores.set(s, new Map()); },
          transaction(s) {
            const tx = {}, store = stores.get(s);
            let open = 0;
            const done = () => { if (--open === 0) later(() => tx.oncomplete && tx.oncomplete()); };
            tx.objectStore = () => ({
              get(k) {
                const r = {}; open++;
                later(() => { const v = store.get(k); r.result = v === undefined ? undefined : JSON.parse(v); r.onsuccess && r.onsuccess(); done(); });
                return r;
              },
              put(v, k) { open++; const txt = JSON.stringify(v); later(() => { if (self.failPut) { tx.onerror && tx.onerror(); return; } store.set(k, txt); done(); }); },
              delete(k) { open++; later(() => { store.delete(k); done(); }); },
              getAllKeys() {
                const r = {}; open++;
                later(() => { r.result = [...store.keys()]; r.onsuccess && r.onsuccess(); done(); });
                return r;
              }
            });
            later(() => { if (open === 0) { open = 1; done(); } });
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
const rec = (br) => { const st = br.idb.dbs.get("oros-appstore"); const v = st && st.get("kv").get(KEY); return v ? JSON.parse(v) : null; };

function browser(opts) { return { ls: new Map(), idb: fakeIdb(opts), chans: [] }; }
function tab(br) { return { br, ss: new Map() }; }
function win(t, top) {
  const br = t.br;
  class Storage {
    constructor(m) { this._m = m; }
    getItem(k) { k = String(k); return this._m.has(k) ? this._m.get(k) : null; }
    setItem(k, v) { if (this._m.quota && String(v).length > this._m.quota) { const e = new Error("QuotaExceededError"); e.name = "QuotaExceededError"; throw e; } this._m.set(String(k), String(v)); }
    removeItem(k) { this._m.delete(String(k)); }
    key(i) { const a = [...this._m.keys()]; return i < a.length ? a[i] : null; }
    get length() { return this._m.size; }
  }
  class BroadcastChannel {
    constructor(name) { this.name = name; br.chans.push(this); }
    postMessage(data) {
      const others = br.chans.filter((c) => c !== this && c.name === this.name);
      setImmediate(() => others.forEach((c) => c.onmessage && c.onmessage({ data: JSON.parse(JSON.stringify(data)) })));
    }
  }
  const listeners = {};
  const w = {
    Storage, BroadcastChannel,
    localStorage: new Storage(br.ls), sessionStorage: new Storage(t.ss), indexedDB: br.idb,
    location: { origin: "https://useoros.online", href: "https://useoros.online/bookmarks/", reload() { w.reloads++; } },
    reloads: 0, stops: 0, events: [],
    stop() { w.stops++; },
    document: { documentElement: { style: {} } },
    closed: false,
    StorageEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent(ev) { if (ev.type === "storage") w.events.push(ev); (listeners[ev.type] || []).forEach((f) => f(ev)); },
    setTimeout, clearTimeout, console
  };
  w.window = w;
  w.top = top || w;
  vm.createContext(w);
  vm.runInContext(BLOCK, w);
  return w;
}

test("a first start keeps the moved key out of localStorage", async () => {
  const br = browser(), t = tab(br);
  const w = win(t);
  assert.ok(w.__orosAS, "the store is on");
  assert.strictEqual(w.stops, 0);
  assert.strictEqual(w.localStorage.getItem(KEY), null);
  w.localStorage.setItem(KEY, '{"items":[1]}');
  w.localStorage.setItem("oros-other", "x");
  assert.strictEqual(w.localStorage.getItem(KEY), '{"items":[1]}');
  assert.ok(!br.ls.has(KEY), "not in localStorage");
  assert.strictEqual(br.ls.get("oros-other"), "x", "other keys as before");
  assert.ok(t.ss.get("oros-as:" + KEY).startsWith("\u0001Z1"), "the tab keeps a packed copy");
  await w.__orosAS.flushed(); await settle();
  assert.strictEqual(rec(br).t, '{"items":[1]}');
  assert.strictEqual(rec(br).id, JSON.parse(br.ls.get("oros-appstore")).id);
  // a reload of the tab reads its copy at once
  const w2 = win(t);
  assert.strictEqual(w2.stops, 0);
  assert.strictEqual(w2.localStorage.getItem(KEY), '{"items":[1]}');
  w2.localStorage.removeItem(KEY);
  assert.strictEqual(w2.localStorage.getItem(KEY), null);
  await w2.__orosAS.flushed(); await settle();
  assert.strictEqual(rec(br).t, null);
});

test("data in localStorage moves to IndexedDB, then leaves localStorage", async () => {
  const br = browser(), t = tab(br);
  const big = JSON.stringify({ items: Array.from({ length: 2000 }, (_, i) => ({ id: "b" + i, url: "https://example.org/" + i, title: "Σελίδα " + i })) });
  br.ls.set(KEY, big);
  const w = win(t);
  assert.strictEqual(w.__orosAS, undefined, "stopped for the move");
  assert.strictEqual(w.stops, 1);
  await settle(40);
  assert.strictEqual(w.reloads, 1);
  assert.ok(!br.ls.has(KEY), "removed from localStorage after IndexedDB took it");
  assert.strictEqual(rec(br).t, big);
  assert.ok(t.ss.get("oros-as:" + KEY).length < big.length / 2, "packed copy");
  const w2 = win(t);
  assert.ok(w2.__orosAS);
  assert.strictEqual(w2.localStorage.getItem(KEY), big);
  // a new tab has no copy: it reads IndexedDB first
  const t2 = tab(br);
  const w3 = win(t2);
  assert.strictEqual(w3.stops, 1);
  await settle(40);
  assert.strictEqual(w3.reloads, 1);
  assert.strictEqual(win(t2).localStorage.getItem(KEY), big);
});

test("an older orOS's write never replaces the moved data: it waits for the app's merge", async () => {
  const br = browser(), t = tab(br);
  const w = win(t);
  w.localStorage.setItem(KEY, '{"items":["new"]}');
  await w.__orosAS.flushed(); await settle();
  br.ls.set(KEY, '{"items":["old"]}');                // an older version in another tab
  const t2 = tab(br);
  const w2 = win(t2);
  assert.strictEqual(w2.stops, 1);
  await settle(40);
  assert.strictEqual(rec(br).t, '{"items":["new"]}');
  assert.ok(!br.ls.has(KEY));
  assert.deepStrictEqual(JSON.parse(br.ls.get("oros-import-carry")), { bookmarks: [{ items: ["old"] }] });
  assert.strictEqual(win(t2).localStorage.getItem(KEY), '{"items":["new"]}');
});

test("a record of another id counts for nothing (after a reset swept localStorage)", async () => {
  const br = browser(), t = tab(br);
  const w = win(t);
  w.localStorage.setItem(KEY, '{"items":[1]}');
  await w.__orosAS.flushed(); await settle();
  br.ls.clear();                                       // the reset's sweep
  const t2 = tab(br);
  const w2 = win(t2);
  assert.ok(w2.__orosAS, "a fresh start");
  await settle();
  assert.strictEqual(w2.localStorage.getItem(KEY), null);
  assert.notStrictEqual(JSON.parse(br.ls.get("oros-appstore")).id, rec(br).id);
});

test("a factory reset in progress leaves localStorage as it is", () => {
  const br = browser(), t = tab(br);
  br.ls.set("oros-reset-db", "1");
  br.ls.set(KEY, "{}");
  const w = win(t);
  assert.strictEqual(w.__orosAS, undefined);
  assert.strictEqual(w.stops, 0);
  assert.strictEqual(w.localStorage.getItem(KEY), "{}");
});

test("without IndexedDB the move is tried once a minute, localStorage meanwhile", async () => {
  const br = browser({ fail: true }), t = tab(br);
  br.ls.set(KEY, '{"items":[1]}');
  const w = win(t);
  assert.strictEqual(w.stops, 1);
  await settle(20);
  assert.strictEqual(w.reloads, 1);
  const w2 = win(t);
  assert.strictEqual(w2.stops, 0, "no second stop in the same minute");
  assert.strictEqual(w2.__orosAS, undefined);
  assert.strictEqual(w2.localStorage.getItem(KEY), '{"items":[1]}', "nothing lost");
});

test("other tabs hear a write and fire a storage event", async () => {
  const br = browser();
  const a = win(tab(br));
  a.localStorage.setItem(KEY, '{"v":1}');
  await a.__orosAS.flushed(); await settle();
  const tb = tab(br);
  win(tb); await settle(40);
  const b = win(tb);
  await settle();
  assert.strictEqual(b.localStorage.getItem(KEY), '{"v":1}');
  a.localStorage.setItem(KEY, '{"v":2}');
  assert.strictEqual(a.events.length, 0, "not in the window that wrote");
  await a.__orosAS.flushed(); await settle(20);
  assert.strictEqual(b.localStorage.getItem(KEY), '{"v":2}');
  const ev = b.events.find((e) => e.key === KEY);
  assert.ok(ev, "storage event in the other tab");
  assert.strictEqual(ev.oldValue, '{"v":1}');
  assert.strictEqual(ev.newValue, '{"v":2}');
  assert.strictEqual(ev.storageArea, b.localStorage);
});

test("frames use the top's store; the tab's other windows get the storage event", async () => {
  const br = browser(), t = tab(br);
  const top = win(t);
  const f1 = win(t, top), f2 = win(t, top);
  assert.strictEqual(f1.__orosAS, top.__orosAS);
  f1.localStorage.setItem(KEY, '{"f":1}');
  assert.strictEqual(top.localStorage.getItem(KEY), '{"f":1}');
  assert.strictEqual(f2.localStorage.getItem(KEY), '{"f":1}');
  assert.strictEqual(f1.events.length, 0);
  assert.strictEqual(top.events.length, 1);
  assert.strictEqual(f2.events.length, 1);
  f2.closed = true;
  top.localStorage.setItem(KEY, '{"f":2}');
  assert.strictEqual(f1.events.length, 1);
  assert.strictEqual(f2.events.length, 1, "a closed frame is dropped");
  await top.__orosAS.flushed(); await settle();
  assert.strictEqual(rec(br).t, '{"f":2}');
});

test("a tab copy older than IndexedDB is brought up to date on load", async () => {
  const br = browser();
  const a = win(tab(br));
  a.localStorage.setItem(KEY, '{"v":1}');
  await a.__orosAS.flushed(); await settle();
  const tb = tab(br);
  win(tb); await settle(40);
  // tab b reloads while a writes: b misses the message
  a.__orosAS.set(KEY, '{"v":2}');
  await a.__orosAS.flushed();
  const b = win(tb);
  assert.strictEqual(b.localStorage.getItem(KEY), '{"v":1}', "its copy first");
  await settle(20);
  assert.strictEqual(b.localStorage.getItem(KEY), '{"v":2}');
  assert.ok(b.events.some((e) => e.key === KEY && e.newValue === '{"v":2}'));
});

test("a write made while IndexedDB is being read is not undone by the read", async () => {
  const br = browser(), t = tab(br);
  const a = win(t);
  a.localStorage.setItem(KEY, '{"v":1}');
  await a.__orosAS.flushed(); await settle();
  const b = win(t);                                    // starts a read of IndexedDB
  b.localStorage.setItem(KEY, '{"v":3}');
  await settle(30);
  assert.strictEqual(b.localStorage.getItem(KEY), '{"v":3}');
  assert.strictEqual(rec(br).t, '{"v":3}');
});

test("Settings › Device sizes and the factory reset list know the store", () => {
  const br = browser(), t = tab(br);
  const w = win(t);
  w.localStorage.setItem(KEY, "12345");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.__orosAS.sizes())), { [KEY]: 5 });
  const shell = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  assert.match(shell, /"oros-room", "oros-appstore"/);
  const view = fs.readFileSync(path.join(__dirname, "..", "device", "view.js"), "utf8");
  assert.match(view, /movedEntries\(\)/);
});

test("W2: Notes move the same way, next to Bookmarks", async () => {
  const br = browser(), t = tab(br);
  const w0 = win(t);                                   // a device already on W1
  w0.localStorage.setItem(KEY, '{"items":["kept"]}');
  await w0.__orosAS.flushed(); await settle();
  br.ls.set("oros-appstore", JSON.stringify({ id: JSON.parse(br.ls.get("oros-appstore")).id, keys: [KEY] }));
  br.ls.set("oros-notes-data", '{"pages":{"p1":{"title":"Σημείωση"}}}');
  const t2 = tab(br);
  const w = win(t2);
  assert.strictEqual(w.stops, 1, "a new key is read in first");
  await settle(40);
  assert.ok(!br.ls.has("oros-notes-data"));
  const w2 = win(t2);
  assert.strictEqual(w2.localStorage.getItem("oros-notes-data"), '{"pages":{"p1":{"title":"Σημείωση"}}}');
  assert.strictEqual(w2.localStorage.getItem(KEY), '{"items":["kept"]}', "W1 data stays");
  const keys = JSON.parse(br.ls.get("oros-appstore")).keys;
  assert.ok(keys.includes(KEY) && keys.includes("oros-notes-data"));
});

test("W3: Kanban joins the moved keys", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "i18n.js"), "utf8");
  assert.match(src, /"oros-kanban-data": "kanban"/);
});

test("W3: a Kanban board moves and its readers read it back", async () => {
  const br = browser(), t = tab(br);
  const board = JSON.stringify({ boards: { b1: { name: "Εργασίες" } }, cards: { c1: { title: "Κάρτα", due: "2026-12-09" } } });
  br.ls.set("oros-kanban-data", board);
  const w = win(t);
  assert.strictEqual(w.stops, 1);
  await settle(40);
  assert.ok(!br.ls.has("oros-kanban-data"));
  const top = win(t), frame = win(t, top);
  assert.strictEqual(frame.localStorage.getItem("oros-kanban-data"), board);
  frame.localStorage.setItem("oros-kanban-data", board.replace("Κάρτα", "Αλλαγή"));
  assert.ok(top.events.some((e) => e.key === "oros-kanban-data"));
  await top.__orosAS.flushed(); await settle();
  const st = br.idb.dbs.get("oros-appstore").get("kv").get("oros-kanban-data");
  assert.ok(JSON.parse(st).t.includes("Αλλαγή"));
});

test("W4: CRM joins the moved keys and its data moves", async () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "i18n.js"), "utf8");
  assert.match(src, /"oros-crm-data": "crm"/);
  const br = browser(), t = tab(br);
  const crm = JSON.stringify({ deals: { d1: { title: "Συμφωνία", value: 100 } } });
  br.ls.set("oros-crm-data", crm);
  win(t); await settle(40);
  assert.ok(!br.ls.has("oros-crm-data"));
  assert.strictEqual(win(t).localStorage.getItem("oros-crm-data"), crm);
});

test("W5: Contacts join the moved keys and their data moves", async () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "i18n.js"), "utf8");
  assert.match(src, /"oros-contacts-data": "contacts"/);
  const br = browser(), t = tab(br);
  const c = JSON.stringify({ contacts: { k1: { name: "Μαρία" } } });
  br.ls.set("oros-contacts-data", c);
  win(t); await settle(40);
  assert.ok(!br.ls.has("oros-contacts-data"));
  assert.strictEqual(win(t).localStorage.getItem("oros-contacts-data"), c);
});

test("W6: the Passwords vault and the sync mailbox move; a packed mailbox is kept as it is", async () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "i18n.js"), "utf8");
  assert.match(src, /"oros-passwords-vault": "passwords"/);
  assert.match(src, /"oros-remote-carry": ""/);
  const br = browser(), t = tab(br);
  const vault = JSON.stringify({ v: 2, hdr: { kid: "k1" }, blobs: { a: "Y2lwaGVy" } });
  const carry = "\u0001Z1" + "packed-mailbox-text";
  br.ls.set("oros-passwords-vault", vault);
  br.ls.set("oros-remote-carry", carry);
  win(t); await settle(40);
  assert.ok(!br.ls.has("oros-passwords-vault") && !br.ls.has("oros-remote-carry"));
  assert.strictEqual(t.ss.get("oros-as:oros-remote-carry"), "\u0001R1" + carry, "not packed twice");
  const w = win(t);
  assert.strictEqual(w.localStorage.getItem("oros-passwords-vault"), vault);
  assert.strictEqual(w.localStorage.getItem("oros-remote-carry"), carry);
  // an older orOS writes the mailbox again: the moved one stays, the old one is dropped (the cloud has it)
  br.ls.set("oros-remote-carry", '{"old":1}');
  const t2 = tab(br);
  win(t2); await settle(40);
  assert.strictEqual(win(t2).localStorage.getItem("oros-remote-carry"), carry);
  assert.ok(!br.ls.has("oros-remote-carry"));
  const imp = JSON.parse(br.ls.get("oros-import-carry") || "{}");
  assert.ok(!("" in imp), "the mailbox never goes to the import list");
});

test("W6: the add-on reads the vault from IndexedDB when the page's localStorage has none", () => {
  for (const f of ["extension/pmvault.js", "extension/background.js"]) {
    const s = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    assert.match(s, /indexedDB\.open\("oros-appstore"\)/, f);
    assert.match(s, /onupgradeneeded = .*abort\(\)/, f + " never creates the database");
    assert.match(s, /v\.id === mark\.id/, f + " only the record of the mark's id");
  }
  // 2.5.0 brought this; later versions keep it
  const v = require("../extension/manifest.json").version.split(".").map(Number);
  assert.ok(v[0] > 2 || (v[0] === 2 && v[1] >= 5), "add-on 2.5.0 or later");
});

// ---- Wave B (2026-12-26): every app's data, a copy first ----
const bak = (br) => { const st = br.idb.dbs.get("oros-appstore-bak"); return st ? [...st.get("kv").values()].map((v) => JSON.parse(v)) : []; };

test("Wave B: every oros-<app>-data key moves, a copy is kept first, other keys stay", async () => {
  const br = browser(), t = tab(br);
  const cal = JSON.stringify({ events: { e1: { title: "Γιορτή", day: "2026-12-26" } } });
  const maps = JSON.stringify({ tracks: [{ id: "t1" }] });
  br.ls.set("oros-calendar-data", cal);
  br.ls.set("oros-maps-tracks-data", maps);
  br.ls.set("oros-montage", '{"projects":{}}');
  br.ls.set("oros-lang", "el");
  br.ls.set("oros-a11y", '{"motion":true}');
  const w = win(t);
  assert.strictEqual(w.stops, 1);
  await settle(60);
  assert.strictEqual(w.reloads, 1);
  for (const k of ["oros-calendar-data", "oros-maps-tracks-data", "oros-montage"]) assert.ok(!br.ls.has(k), k + " left localStorage");
  assert.strictEqual(br.ls.get("oros-lang"), "el", "settings of this device stay");
  assert.strictEqual(br.ls.get("oros-a11y"), '{"motion":true}');
  const copies = bak(br);
  assert.deepStrictEqual(copies.map((c) => c.k).sort(), ["oros-calendar-data", "oros-maps-tracks-data", "oros-montage"]);
  assert.strictEqual(copies.find((c) => c.k === "oros-calendar-data").t, cal, "the copy is the text as it was");
  const w2 = win(t);
  assert.strictEqual(w2.stops, 0);
  assert.strictEqual(w2.localStorage.getItem("oros-calendar-data"), cal);
  assert.strictEqual(w2.localStorage.getItem("oros-maps-tracks-data"), maps);
  assert.deepStrictEqual([...w2.__orosAS.keys()].sort(), ["oros-calendar-data", "oros-maps-tracks-data", "oros-montage"]);
  const list = await w2.__orosAS.backups();
  assert.strictEqual(list.length, 3);
  const mark = JSON.parse(br.ls.get("oros-appstore"));
  assert.strictEqual(mark.pat, 1);
  assert.ok(mark.keys.includes("oros-calendar-data"));
});

test("Wave B: a device on W6 reads IndexedDB once and keeps what moved before", async () => {
  const br = browser(), t = tab(br);
  const w0 = win(t);
  w0.localStorage.setItem(KEY, '{"items":["kept"]}');
  await w0.__orosAS.flushed(); await settle();
  const id = JSON.parse(br.ls.get("oros-appstore")).id;
  br.ls.set("oros-appstore", JSON.stringify({ id, keys: [KEY, "oros-notes-data"] }));   // a W6 mark: no pat
  br.ls.set("oros-todo-data", '{"items":[{"t":"Ψωμί"}]}');
  const t2 = tab(br);
  const w = win(t2);
  assert.strictEqual(w.stops, 1);
  await settle(60);
  const w2 = win(t2);
  assert.strictEqual(w2.localStorage.getItem(KEY), '{"items":["kept"]}');
  assert.strictEqual(w2.localStorage.getItem("oros-todo-data"), '{"items":[{"t":"Ψωμί"}]}');
  assert.ok(!br.ls.has("oros-todo-data"));
  assert.strictEqual(JSON.parse(br.ls.get("oros-appstore")).id, id, "same id");
});

test("Wave B: an app's new key never reaches localStorage and other tabs find it", async () => {
  const br = browser();
  const a = win(tab(br));
  const frame = win(tab(br), a);
  frame.localStorage.setItem("oros-plants-data", '{"plants":["Βασιλικός"]}');
  assert.ok(!br.ls.has("oros-plants-data"));
  await a.__orosAS.flushed(); await settle();
  const tb = tab(br);
  win(tb); await settle(60);                          // a new tab: reads IndexedDB first
  const b = win(tb);
  assert.strictEqual(b.localStorage.getItem("oros-plants-data"), '{"plants":["Βασιλικός"]}');
});

test("Wave B: a later text no app merge takes is kept in the copies, never dropped, and does not stop every load", async () => {
  const br = browser(), t = tab(br);
  const w = win(t);
  w.localStorage.setItem("oros-continue", '{"new":1}');
  w.localStorage.setItem("oros-water-data", '{"cups":3}');
  await w.__orosAS.flushed(); await settle();
  br.ls.set("oros-continue", '{"old":1}');             // an older orOS
  br.ls.set("oros-water-data", "not json");
  const t2 = tab(br);
  win(t2); await settle(60);
  assert.ok(!br.ls.has("oros-continue") && !br.ls.has("oros-water-data"));
  const later = bak(br).filter((c) => c.later);
  assert.deepStrictEqual(later.map((c) => c.t).sort(), ['{"old":1}', "not json"].sort());
  const w2 = win(t2);
  assert.strictEqual(w2.stops, 0, "no stop on the next load");
  assert.strictEqual(w2.localStorage.getItem("oros-continue"), '{"new":1}');
  assert.strictEqual(w2.localStorage.getItem("oros-water-data"), '{"cups":3}');
});

test("Wave B: when the tab copy does not fit, nothing leaves localStorage", async () => {
  const br = browser(), t = tab(br);
  t.ss.quota = 50;                                     // a tiny sessionStorage
  const big = JSON.stringify({ rows: Array.from({ length: 400 }, (_, i) => "Γραμμή " + i * 7919) });
  br.ls.set("oros-spreadsheet-data", big);
  const w = win(t);
  assert.strictEqual(w.stops, 1);
  await settle(60);
  assert.strictEqual(br.ls.get("oros-spreadsheet-data"), big, "still in localStorage");
  const w2 = win(t);
  assert.strictEqual(w2.__orosAS, undefined, "localStorage as before for this minute");
  assert.strictEqual(w2.localStorage.getItem("oros-spreadsheet-data"), big);
});

test("Wave B: when the copy cannot be written, nothing moves", async () => {
  const br = browser(), t = tab(br);
  br.ls.set("oros-diary-data", '{"days":{"2026-12-26":"Σήμερα"}}');
  br.idb.failPut = true;
  const w = win(t);
  await settle(60);
  assert.strictEqual(w.reloads, 1);
  assert.strictEqual(br.ls.get("oros-diary-data"), '{"days":{"2026-12-26":"Σήμερα"}}');
  assert.deepStrictEqual(bak(br), []);
});

test("Wave B: copies older than 30 days go", async () => {
  const br = browser(), t = tab(br);
  win(t); await settle();
  const old = Date.now() - 31 * 86400000;
  const db = new Map([["kv", new Map([["oros-todo-data@" + old, JSON.stringify({ k: "oros-todo-data", at: old, t: "{}" })]])]]);
  br.idb.dbs.set("oros-appstore-bak", db);
  br.ls.set("oros-todo-data", "{}");
  const t2 = tab(br);
  win(t2); await settle(80);
  const left = bak(br);
  assert.strictEqual(left.length, 1);
  assert.ok(left[0].at > old);
});

test("Wave B: the readers that list localStorage list the moved data too", () => {
  const at = fs.readFileSync(path.join(__dirname, "..", "atelier", "panels.js"), "utf8");
  assert.match(at, /__orosAS[\s\S]{0,400}keys\(\)/, "Atelier's file check sees moved data (else it could free a file still in use)");
  const disc = fs.readFileSync(path.join(__dirname, "..", "discover", "host.js"), "utf8");
  assert.match(disc, /__orosAS/);
  const shell = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  assert.match(shell, /"oros-appstore", "oros-appstore-bak"/, "the factory reset deletes the copies");
});

test("Wave B: a script that writes the key before every load does not reload the tab again and again", async () => {
  const br = browser(), t = tab(br);
  const seed = '{"tracks":[1]}';
  br.ls.set("oros-studio-data", seed);
  const w = win(t);
  assert.strictEqual(w.stops, 1);
  await settle(60);
  br.ls.set("oros-studio-data", seed);                 // written again before the reloaded page runs
  const w2 = win(t);
  assert.strictEqual(w2.stops, 0, "no second stop within the minute");
  assert.strictEqual(w2.localStorage.getItem("oros-studio-data"), seed);
  t.ss.set("oros-as:boot", String(Date.now() - 61000));   // a minute later it moves again
  const w3 = win(t);
  assert.strictEqual(w3.stops, 1);
  await settle(60);
  assert.ok(!br.ls.has("oros-studio-data"));
});

test("Wave B: a reload before IndexedDB took a save keeps the save and sends it again", async () => {
  const br = browser(), t = tab(br);
  const w = win(t);
  w.localStorage.setItem("oros-budget-data", '{"tx":["a"]}');
  await w.__orosAS.flushed(); await settle();
  br.idb.failPut = true;                               // the page goes before the write lands
  w.localStorage.setItem("oros-budget-data", '{"tx":["a","b"]}');
  await settle(10);
  br.idb.failPut = false;
  const w2 = win(t);                                   // the reload
  assert.strictEqual(w2.localStorage.getItem("oros-budget-data"), '{"tx":["a","b"]}');
  await w2.__orosAS.flushed(); await settle(30);
  assert.strictEqual(w2.localStorage.getItem("oros-budget-data"), '{"tx":["a","b"]}', "not taken back by IndexedDB's older text");
  const st = JSON.parse(br.idb.dbs.get("oros-appstore").get("kv").get("oros-budget-data"));
  assert.strictEqual(st.t, '{"tx":["a","b"]}');
  assert.ok(!t.ss.has("oros-as:dirty"), "confirmed");
});
