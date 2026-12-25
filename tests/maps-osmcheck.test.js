// Maps wave E4: checks before upload (maps/osmcheck-core.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const K = require("../maps/osmcheck-core.js");
const C = require("../maps/changes-core.js");
const G = require("../.github/scripts/deprecated-tags.js");

const table = K.normTable(JSON.parse(fs.readFileSync(path.join(__dirname, "../maps/deprecated-tags.json"), "utf8")));
const codes = (w) => w.map((x) => x.code).sort();

test("deprecated-tags.json: the iD schema's list, kept whole and valid", () => {
  assert.ok(table.length > 300, "entries: " + table.length);
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, "../maps/deprecated-tags.json"), "utf8"));
  assert.match(j.license, /ISC/);
  assert.deepEqual(G.build([{ old: { a: "b", n: 1 }, replace: { c: "d" } }, { old: {} }, null]).list, [{ old: { a: "b" }, replace: { c: "d" } }]);
  assert.ok(table.some((d) => d.old.amenity === "public_building"));
});

test("deprecated: only what the change brings in, with the replacement", () => {
  const set = { shop: "fish" };
  const w = K.deprecated({ shop: "fish", name: "Ψαράδικο" }, set, table);
  assert.equal(w.length, 1);
  assert.equal(w[0].from, "shop=fish");
  assert.equal(w[0].to, "shop=seafood");
  // an old tag the user did not touch is not theirs to fix
  assert.equal(K.deprecated({ shop: "fish", name: "Χ" }, { name: "Χ" }, table).length, 0);
  // wildcard with $1
  const c = K.deprecated({ color: "red" }, { color: "red" }, table);
  assert.equal(c[0].to, "colour=red");
  // multi-key: bench + capacity → seats
  const b = K.deprecated({ amenity: "bench", capacity: "4" }, { capacity: "4" }, table);
  assert.ok(b.some((x) => /seats=4/.test(x.to)), JSON.stringify(b));
});

test("values: spaces only, spaces at the ends, stray ;, too long", () => {
  const row = (set) => ({ kind: "places", id: "x", op: "modify", t: "n", oid: 1, lat: 1, lon: 1, set });
  assert.deepEqual(codes(K.checkRow(row({ name: "   " }))), ["empty"]);
  assert.deepEqual(codes(K.checkRow(row({ name: " Φούρνος" }))), ["space"]);
  assert.deepEqual(codes(K.checkRow(row({ cuisine: "pizza;;greek" }))), ["space"]);
  assert.deepEqual(codes(K.checkRow(row({ cuisine: "pizza;" }))), ["space"]);
  assert.deepEqual(codes(K.checkRow(row({ description: "x".repeat(300) }))), ["long"]);
  assert.deepEqual(K.checkRow(row({ name: "", opening_hours: "Mo-Fr 09:00-17:00" })), [], "a removed key and a good value are fine");
  assert.deepEqual(K.checkRow({ kind: "notes", id: "n", op: "new", set: { a: " " } }), []);
  assert.deepEqual(K.checkRow({ kind: "places", id: "d", op: "delete", set: { a: " " } }), []);
});

test("missing name: new shops, cafés, schools; not benches, not noname=yes or brands", () => {
  const nw = (set) => K.checkRow({ kind: "places", id: "c1", op: "create", lat: 37.98, lon: 23.72, set }, { table });
  assert.deepEqual(codes(nw({ amenity: "cafe" })), ["noname"]);
  assert.equal(nw({ shop: "bakery" })[0].what, "shop=bakery");
  assert.deepEqual(nw({ amenity: "bench" }), []);
  assert.deepEqual(nw({ amenity: "cafe", noname: "yes" }), []);
  assert.deepEqual(nw({ shop: "supermarket", brand: "Lidl" }), []);
  assert.deepEqual(nw({ shop: "vacant" }).filter((x) => x.code === "noname"), []);
  // a name already there makes a modify fine
  assert.deepEqual(K.checkRow({ kind: "places", id: "m", op: "modify", t: "n", oid: 5, set: { opening_hours: "24/7" } }, { base: { n5: { amenity: "cafe" } } }), []);
});

test("duplicate within 30 m: same type or same name; farther or other type is fine", () => {
  const near = [
    { key: "n1", lat: 37.98400, lon: 23.72770, tags: { amenity: "pharmacy", name: "Φαρμακείο Παπαδόπουλου" } },
    { key: "n2", lat: 37.98500, lon: 23.72770, tags: { amenity: "cafe", name: "Μακριά" } }
  ];
  const nw = (set, lat, lon) => K.checkRow({ kind: "places", id: "c9", op: "create", lat: lat || 37.98410, lon: lon || 23.72775, set }, { near, table });
  const d = nw({ amenity: "pharmacy", name: "Άλλο" }).find((x) => x.code === "dup");
  assert.ok(d && d.m >= 10 && d.m <= 15 && d.name === "Φαρμακείο Παπαδόπουλου", JSON.stringify(d));
  assert.ok(nw({ shop: "chemist", name: "φαρμακείο  παπαδόπουλου" }).some((x) => x.code === "dup"), "same name, other case/spaces");
  assert.ok(!nw({ amenity: "cafe", name: "Κοντά" }).some((x) => x.code === "dup"), "a café 100 m away is not a duplicate");
  assert.ok(!nw({ amenity: "bank", name: "Τράπεζα" }).some((x) => x.code === "dup"));
  // itself (the waiting create shown on the map) never counts
  assert.ok(!K.checkRow({ kind: "places", id: "c9", op: "create", lat: 37.984, lon: 23.7277, set: { amenity: "pharmacy" } },
    { near: [{ key: "cc9", lat: 37.984, lon: 23.7277, tags: { amenity: "pharmacy" } }] }).some((x) => x.code === "dup"));
});

test("checkAll over collect() rows: only rows with warnings, and the count", () => {
  const rows = C.collect({
    places: { edits: {
      a: { id: "a", m: 1, dev: "me", srv: "live", op: "create", t: "n", oid: 0, lat: 37.98, lon: 23.72, set: { amenity: "restaurant" }, was: {} },
      b: { id: "b", m: 2, dev: "me", srv: "live", op: "modify", t: "n", oid: 4, lat: 37.98, lon: 23.72, set: { shop: "fish" }, was: { shop: "seafood" } }
    } },
    quests: { answers: { q: { id: "q", m: 3, dev: "me", srv: "live", q: "x", t: "n", oid: 3, lat: 1, lon: 2, set: { backrest: "yes" }, was: {}, name: "" } } }
  }, "me", "live");
  assert.equal(rows[0].set.amenity, "restaurant");
  const r = K.checkAll(rows, { table, base: { n4: { shop: "seafood", name: "Θάλασσα" } } });
  assert.deepEqual(Object.keys(r.by).sort(), ["a", "b"]);
  assert.equal(r.n, 2);
  assert.deepEqual(codes(r.by.a), ["noname"]);
  assert.deepEqual(codes(r.by.b), ["deprecated"]);
});
