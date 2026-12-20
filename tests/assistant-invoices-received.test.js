// GATE-PAR #18 (Chris 2026-12-18 card «Ναι, με κάρτα Εφαρμογή»): the
// Assistant has the gate's invoices_received (LINK-5) under the same name
// and arguments, run with gate/gate.js's own invoicesBills after the
// user's yes on a card (one row per supplier invoice, each can be left
// out), undone with invoicesUndo; never in routines.
// Run: node --test tests/assistant-invoices-received.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
global.window = global.window || {};
const C = require(path.join(ROOT, "assistant/core.js"));
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
const RT = fs.readFileSync(path.join(ROOT, "assistant/routines.js"), "utf8");

test("offered only with its switch, with the relay's arguments", async () => {
  assert.deepEqual(C.toolsFor({}).map((t) => t.name).filter((n) => n === "invoices_received"), []);
  assert.deepEqual(C.toolsFor({ invReceived: 1 }).map((t) => t.name), ["invoices_received"]);
  const R = await import("../relay/gate.js");
  const rel = R.TOOLS.find((t) => t.name === "invoices_received");
  assert.deepEqual(C.TOOL_INV_RECEIVED.params, rel.inputSchema, "the whole schema, nested too");
  assert.match(C.TOOL_INV_RECEIVED.description, /applies it there; they can undo it/);
});

test("the gate's own core does the work, after a card, with undo", () => {
  assert.match(SRC, /invReceived: ivbOn\(chgApps\)/);
  assert.match(SRC, /if \(call\.name === "invoices_received"\) return invReceivedTool\(call\.args, apps\);/);
  assert.match(SRC, /G\.invoicesBills\(IC, readStore\(key\), bgRead \? readStore\("oros-budget-data"\) : null, a, Date\.now\(\)\)/);
  assert.match(SRC, /var res = run\(\{ invoices: pick \}\);   \/\/ again on what is stored now/);
  const fn = SRC.slice(SRC.indexOf("function invReceivedTool("), SRC.indexOf("// GATE-PAR #17 (Chris 2026-12-11"));
  assert.match(fn, /return askCreate\(app\.name, rows, false\)\.then\(function \(ok\) \{/);
  assert.match(fn, /remember\(uid, \{ app: "invoices", key: key, iv: res\.undo \}/);
  assert.match(fn, /if \(why\[i\]\) \{ row\.same = 1;/, "an invoice Invoices has is shown greyed, not recorded");
});

test("a real record and its undo through gate.js", () => {
  const G = require(path.join(ROOT, "gate/gate.js"));
  const IC = require(path.join(ROOT, "invoices/core.js"));
  const inv = { number: "Α-77", supplier: "Example Print", supplier_vat_id: "123456789", date: "2026-12-01", net: "433.67", vat: "26.02", total: "459.69", paid: { method: "bank" } };
  const r = G.invoicesBills(IC, null, null, { invoices: [inv] }, Date.now());
  assert.ok(r.ok, r.err);
  assert.equal(r.ids.length, 1);
  assert.equal(IC.live(r.data.bills).length, 1);
  assert.equal(IC.live(r.data.bpays).length, 1);
  const again = G.invoicesBills(IC, r.data, null, { invoices: [inv] }, Date.now() + 10);
  assert.ok(again.ok && again.data === null && again.skipped.length === 1, "the same supplier and number is skipped");
  const u = G.invoicesUndo(IC, r.data, r.undo, Date.now() + 20);
  assert.ok(u.ok && u.n === 1, JSON.stringify(u).slice(0, 200));
  assert.equal(IC.live(u.data.bills).length, 0);
  assert.equal(IC.live(u.data.bpays).length, 0);
});

test("only where Invoices may change; never in a routine", () => {
  assert.match(SRC, /chgApps\.some\(function \(a\) \{ return a\.id === "invoices"; \}\);\n  \}\n  function invReceivedTool/);
  assert.doesNotMatch(SRC.slice(SRC.indexOf("var RT_READ"), SRC.indexOf("var RT_READ") + 800), /invoices_received/);
  assert.doesNotMatch(RT, /invoices_received/);
});
