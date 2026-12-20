// GL-SYNC2 W4: the partner card's copies (Revenue Splitter 1.25 /rs/copies) and this month.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const RS = require("../crm/rs.js");

test("the requests carry no name; month and year ranges", () => {
  assert.equal(RS.reqCopies("2026-12-14").path, "/rs/copies?date_start=2026-01-01&date_end=2026-12-14");
  assert.equal(RS.reqMonth("2026-12-14").path, "/rs/report?date_start=2026-12-01&date_end=2026-12-14");
  assert.equal(RS.reqCopies("bad"), null);
});

test("copies per title for the linked names only; returns counted apart; bad rows dropped", () => {
  const cp = RS.parseCopies({ v: 1, rows: [
    { id: 1, date: "2026-12-10", product_id: 77133, title: "Τα χέρια μου", qty: 5, direction: -1, kind: "author_free", beneficiary: "Α. Συγγραφέας" },
    { id: 2, date: "2026-12-11", product_id: 77133, title: "Τα χέρια μου", qty: 2, direction: 1, kind: "return", beneficiary: "Α. Συγγραφέας" },
    { id: 3, date: "2026-12-11", product_id: 77133, title: "Τα χέρια μου", qty: 3, direction: -1, kind: "promo", beneficiary: "Άλλος" },
    { id: 4, product_id: 0, qty: 1, beneficiary: "Α. Συγγραφέας" },
    { id: 5, product_id: 9, qty: -3, beneficiary: "Α. Συγγραφέας" }
  ] });
  assert.equal(cp.rows.length, 3);
  assert.deepEqual(RS.copiesOf(cp, ["Α. Συγγραφέας"]), [{ pid: 77133, title: "Τα χέρια μου", out: 5, back: 2, kinds: { author_free: 5, return: 2 } }]);
  assert.equal(RS.parseCopies({ nope: 1 }), null);
});
