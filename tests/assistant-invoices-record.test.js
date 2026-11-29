// INV-EXT-AS (Gate parity, Chris 2026-11-28 card «Ναι, με κάρτα
// Εφαρμογή»): the Assistant has the gate's invoices_record under the
// same name and arguments, run with gate/gate.js's own invoicesRecord
// after the user's yes on a card (one row per document, each can be left
// out), undone with invoicesUndo; never in routines.
// Run: node --test tests/assistant-invoices-record.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "assistant/core.js"));
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
const RT = fs.readFileSync(path.join(ROOT, "assistant/routines.js"), "utf8");

test("offered only with its switch, with the relay's arguments", async () => {
  assert.deepEqual(C.toolsFor({}).map((t) => t.name).filter((n) => n === "invoices_record"), []);
  assert.deepEqual(C.toolsFor({ invRecord: 1 }).map((t) => t.name), ["invoices_record"]);
  const R = await import("../relay/gate.js");
  const rel = R.TOOLS.find((t) => t.name === "invoices_record");
  assert.deepEqual(C.TOOL_INV_RECORD.params, rel.inputSchema, "the whole schema, nested too");
  assert.match(C.TOOL_INV_RECORD.description, /applies it there; they can undo it/);
});

test("the gate's own core does the work, after a card, with undo", () => {
  assert.match(SRC, /G\.invoicesRecord\(IC, readStore\(key\), bgRead \? readStore\("oros-budget-data"\) : null, a, Date\.now\(\)\)/);
  assert.match(SRC, /return askCreate\(app\.name, rows, false\)\.then\(function \(ok\) \{/);
  assert.match(SRC, /var res = run\(\{ documents: pick \}\);   \/\/ again on what is stored now/);
  assert.match(SRC, /remember\(uid, \{ app: "invoices", key: key, iv: res\.undo \}/);
  assert.match(SRC, /var ri = GI\.invoicesUndo\(IC, readStore\(mem\.key\), mem\.iv, now\);/);
  assert.match(SRC, /if \(why\[i\]\) \{ row\.same = 1;/, "a document Invoices has is shown greyed, not recorded");
});

test("a real record and its undo through gate.js", () => {
  const G = require(path.join(ROOT, "gate/gate.js"));
  const IC = require(path.join(ROOT, "invoices/core.js"));
  const doc = { number: "ΤΠΥ0148", date: "2026-11-02", client: "Example Ltd", net: "600.00", vat: "144.00", withholding: "120.00", total_payable: "624.00", paid: { method: "bank" } };
  const r = G.invoicesRecord(IC, null, null, { documents: [doc] }, Date.now());
  assert.ok(r.ok, r.err);
  assert.equal(r.ids.length, 1);
  const again = G.invoicesRecord(IC, r.data, null, { documents: [doc] }, Date.now() + 10);
  assert.ok(again.ok && again.data === null && again.skipped.length === 1, "the same number is skipped");
  const u = G.invoicesUndo(IC, r.data, r.undo, Date.now() + 20);
  assert.ok(u.ok && u.n >= 1, JSON.stringify(u).slice(0, 200));
  assert.equal(IC.live(u.data.docs).length, 0);
});

test("only where Invoices may change; never in a routine; Budget areas only when Budget may be read", () => {
  assert.match(SRC, /invRecord: ivOn\(chgApps\)/);
  assert.match(SRC, /bgRead = readableApps\(\)\.some\(function \(a\) \{ return a\.id === "budget"; \}\)/);
  assert.doesNotMatch(SRC.slice(SRC.indexOf("var RT_READ"), SRC.indexOf("var RT_READ") + 800), /invoices_record/);
  assert.doesNotMatch(RT, /invoices_record/);
});

test("strings in EN, EL and DE", () => {
  const DE = fs.readFileSync(path.join(ROOT, "i18n/de/assistant.js"), "utf8");
  for (const k of ["iv.have", "iv.paid", "hist.ivKept"]) {
    assert.equal(SRC.split('"' + k + '":').length - 1, 2, k);
    assert.ok(DE.includes('"' + k + '":'), k + " DE");
  }
});
