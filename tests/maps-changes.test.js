// Maps wave E3: "My OSM changes" (maps/changes-core.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../maps/changes-core.js");

const src = {
  places: { edits: {
    p1: { id: "p1", m: 5, dev: "me", srv: "live", op: "modify", t: "n", oid: 7, lat: 1, lon: 2, set: { opening_hours: "Mo-Fr 09:00-17:00", name: "Φούρνος" }, was: { opening_hours: "", name: "Φούρνος" } },
    p2: { id: "p2", m: 1, dev: "other", srv: "live", op: "create", t: "n", oid: 0, lat: 1, lon: 2, set: { amenity: "bench" }, was: {} },
    p3: { id: "p3", m: 2, dev: "me", srv: "dev", op: "modify", t: "n", oid: 8, set: { a: "b" }, was: {} },
    p4: { id: "p4", m: 3, dev: "me", srv: "live", op: "delete", t: "n", oid: 9, set: {}, was: {}, err: "410 gone" }
  } },
  entrances: { items: { e1: { id: "e1", m: 4, dev: "me", srv: "live", op: "create", lat: 1, lon: 2, set: { entrance: "staircase", ref: "Β" }, was: {}, name: "" } } },
  quests: { answers: { q1: { id: "q1", m: 6, dev: "me", srv: "live", q: "bench_backrest", t: "n", oid: 3, lat: 1, lon: 2, set: { backrest: "yes" }, was: { backrest: "no" }, name: "" } } },
  notes: { drafts: { d1: { id: "d1", m: 7, dev: "me", srv: "live", kind: "comment", note: 42, text: "Έκλεισε <b>" } } }
};

test("one list from the four slices, this server only, oldest first", () => {
  const rows = C.collect(src, "me", "live");
  assert.deepEqual(rows.map((r) => r.kind + ":" + r.id), ["places:p2", "places:p4", "entrances:e1", "places:p1", "quests:q1", "notes:d1"]);
  const p1 = rows.find((r) => r.id === "p1");
  assert.equal(p1.title, "Φούρνος");
  assert.deepEqual(p1.diff, [{ k: "opening_hours", from: "", to: "Mo-Fr 09:00-17:00" }], "unchanged keys are left out");
  assert.equal(rows.find((r) => r.id === "p2").mine, false);
  assert.equal(rows.find((r) => r.id === "p4").err, "410 gone");
  assert.deepEqual(rows.find((r) => r.id === "q1").diff, [{ k: "backrest", from: "no", to: "yes" }]);
  const n = rows.find((r) => r.id === "d1");
  assert.equal(n.note, 42); assert.equal(n.text, "Έκλεισε <b>", "text stays text (the page uses textContent)");
  assert.deepEqual(C.collect(null, "me", "live"), []);
});

test("counts and what Upload all sends: this device's, without errors", () => {
  const rows = C.collect(src, "me", "live");
  const c = C.counts(rows);
  assert.deepEqual([c.all, c.mine, c.err, c.places, c.entrances, c.quests, c.notes], [6, 4, 1, 3, 1, 1, 1]);
  assert.deepEqual(C.sendable(rows).map((r) => r.id), ["e1", "p1", "q1", "d1"]);
});

test("diff: added, removed, changed, capped", () => {
  assert.deepEqual(C.diff({ a: "1", b: "", c: "3" }, { a: "0", b: "x", c: "3" }), [{ k: "a", from: "0", to: "1" }, { k: "b", from: "x", to: "" }]);
  const big = {}; for (let i = 0; i < 30; i++) big["k" + String(i).padStart(2, "0")] = "v";
  assert.equal(C.diff(big, {}).length, 12);
});

test("changeset tags name the imagery used", () => {
  const base = { comment: "x", source: "survey" };
  assert.deepEqual(C.withImagery(base, "Esri World Imagery Wayback 2023-05-12"),
    { comment: "x", source: "survey;aerial imagery", imagery_used: "Esri World Imagery Wayback 2023-05-12" });
  assert.deepEqual(C.withImagery(base, ""), base);
  assert.equal(base.imagery_used, undefined, "the input is not changed");
  assert.equal(C.withImagery({}, "A").source, "aerial imagery");
  assert.equal(C.withImagery({ source: "survey;aerial imagery" }, "A").source, "survey;aerial imagery");
});

test("sent history: newest first, capped, clean; links to the right server", () => {
  let h = { list: [] };
  for (let i = 1; i <= 205; i++) h = C.addHist(h, { at: i, kind: "places", cs: 100 + i, n: 2, comment: "c", srv: "live" });
  assert.equal(h.list.length, 200);
  assert.equal(h.list[0].cs, 305);
  assert.deepEqual(C.normHist({ list: [{ at: 1, kind: "bad" }, { at: 0, kind: "places" }, { at: 2, kind: "quests", n: "3", cs: 1.5, q: "bench_backrest" }] }).list,
    [{ at: 2, kind: "quests", n: 3, srv: "live", q: "bench_backrest" }]);
  assert.equal(C.csUrl(123, "live"), "https://www.openstreetmap.org/changeset/123");
  assert.equal(C.csUrl(5, "dev"), "https://master.apis.dev.openstreetmap.org/changeset/5");
  assert.equal(C.csUrl(0, "live"), "");
});
