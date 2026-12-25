// Maps wave E7: scribbles (maps/scribbles-core.js) and Every Door extras (everydoor-core.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../maps/scribbles-core.js");
const E = require("../maps/everydoor-core.js");

const line = (id, m, extra) => Object.assign({ id, m, dev: "dev1", k: "line", pts: [[37.98, 23.72], [37.981, 23.721]], c: S.COLORS[1] }, extra || {});

test("scribbles: strict items, text kept as text, unknown colour → default", () => {
  assert.equal(S.normItem(line("aaaaaa1", 5)).k, "line");
  assert.equal(S.normItem(line("aaaaaa1", 5, { pts: [[1, 2]] })), null, "a line needs 2 points");
  assert.equal(S.normItem(line("../x", 5)), null);
  const tx = S.normItem({ id: "bbbbbb1", m: 3, dev: "dev1", k: "text", text: "  <b>3\u0007shops</b> ", pts: [[1, 2], [3, 4]], c: "red" });
  assert.equal(tx.text, "<b>3 shops</b>");
  assert.deepEqual(tx.pts, [[1, 2]]);
  assert.equal(tx.c, S.COLORS[0]);
  assert.equal(S.normItem({ id: "bbbbbb2", m: 3, dev: "dev1", k: "text", text: "   ", pts: [[1, 2]] }), null);
});

test("scribbles: merge is last writer wins, a tomb beats older copies, no resurrection", () => {
  const a = S.normalize({ items: { aaaaaa1: line("aaaaaa1", 5) } });
  const b = S.normalize({ items: { aaaaaa1: line("aaaaaa1", 9, { c: S.COLORS[2] }), cccccc1: line("cccccc1", 4) } });
  const m = S.merge(a, b);
  assert.equal(m.items.aaaaaa1.c, S.COLORS[2]);
  assert.deepEqual(S.merge(a, b), S.merge(b, a), "same both ways");
  const gone = S.drop(m, "cccccc1", 100);
  assert.ok(!gone.items.cccccc1 && gone.tombs.cccccc1 === 100);
  const back = S.merge(gone, b);
  assert.ok(!back.items.cccccc1, "the other device's older copy does not bring it back");
  assert.deepEqual(S.merge(back, back), back, "idempotent");
});

test("scribbles: thin keeps the ends, drops points under 2 m, at most 400", () => {
  const pts = Array.from({ length: 2000 }, (_, i) => [37.98 + i * 0.0001, 23.72]);
  const th = S.thin(pts, 2);
  assert.ok(th.length <= S.LIM.pts);
  assert.deepEqual(th[0], [37.98, 23.72]);
  assert.deepEqual(th[th.length - 1], [Math.round((37.98 + 1999 * 0.0001) * 1e6) / 1e6, 23.72]);
  const close = S.thin([[37.98, 23.72], [37.980001, 23.72], [37.980002, 23.72], [37.99, 23.72]], 2);
  assert.equal(close.length, 2);
});

test("Every Door extras: stale after 2 years, addresses, street names", () => {
  const now = Date.UTC(2026, 11, 21);
  assert.equal(E.stale({ check_date: "2023-01-01" }, 0, now), true);
  assert.equal(E.stale({ check_date: "2025-06-01" }, Date.UTC(2015, 0, 1), now), false, "check_date wins over an old edit");
  assert.equal(E.stale({}, Date.UTC(2024, 0, 1), now), true);
  assert.equal(E.stale({}, 0, now), false, "unknown age is not stale");
  assert.deepEqual(E.addrTags(" 12Α ", "Οδός  Ερμού"), { "addr:housenumber": "12Α", "addr:street": "Οδός Ερμού" });
  assert.deepEqual(E.addrTags("12-14", "Ερμού")["addr:housenumber"], "12-14");
  assert.equal(E.addrTags("12/3", "Ερμού")["addr:housenumber"], "12/3");
  ["", "abc", "12345678", "12x3"].forEach((n) => assert.equal(E.addrTags(n, "Ερμού"), null, n));
  assert.equal(E.addrTags("12", ""), null);
  assert.equal(E.addrTags("12", "<script>"), null);
  assert.equal(E.nextNumber("12Α"), "14");
  assert.deepEqual(E.parseStreets({ elements: [
    { type: "way", tags: { highway: "residential", name: "Ερμού" } },
    { type: "node", tags: { "addr:street": "Αθηνάς", "addr:housenumber": "3" } },
    { type: "way", tags: { building: "yes", name: "Not a street" } },
    { type: "way", tags: { highway: "footway", name: "Ερμού" } }] }), ["Αθηνάς", "Ερμού"]);
  assert.match(E.streetsQuery(37.98, 23.72, 9999), /around:400,37\.980000,23\.720000/);
});
