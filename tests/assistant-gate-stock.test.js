// AS-GATE-STOCK (GATE-PAR #17, Chris 2026-12-11 card «Ναι, με κάρτα
// Εφαρμογή»): the Assistant has the gate's stock_count and
// stock_shop_sync, same names and arguments as relay/gate.js, run with
// gate/gate.js's own cores after the user's Apply on a card, undone with
// the gate's stockUndo.
// Run: node --test tests/assistant-gate-stock.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "assistant/core.js"));
const GD = require(path.join(ROOT, "gate/gate.js"));
const S = require(path.join(ROOT, "stock/core.js"));
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
const DE = fs.readFileSync(path.join(ROOT, "i18n/de/assistant.js"), "utf8");
let R;
test.before(async () => { R = await import("../relay/gate.js"); R.GATE_LIMITS.liveMs = 0; });
const NOW = 1760000000000;

test("the two tools carry the relay's own arguments, behind one switch", () => {
  assert.deepEqual(C.TOOL_STOCK_COUNT.params, R.TOOLS.find((t) => t.name === "stock_count").inputSchema);
  assert.deepEqual(C.TOOL_STOCK_SYNC.params, R.TOOLS.find((t) => t.name === "stock_shop_sync").inputSchema);
  const names = (o) => C.toolsFor(o).map((t) => t.name);
  assert.ok(names({ stockGate: 1 }).includes("stock_count") && names({ stockGate: 1 }).includes("stock_shop_sync"));
  assert.ok(!names({}).includes("stock_count") && !names({}).includes("stock_shop_sync"));
  assert.match(C.TOOL_STOCK_COUNT.description, /The user applies it on a card/);
});

test("the switch needs the gate's cores and Stock at «may change»; the card is all or none", () => {
  assert.match(SRC, /stockGate: stOn\(chgApps\)/);
  assert.match(SRC, /if \(call\.name === "stock_count"\) return stockCountTool\(call\.args, apps\);/);
  assert.match(SRC, /if \(call\.name === "stock_shop_sync"\) return stockSyncTool\(call\.args, apps\);/);
  assert.match(SRC, /G\.stockCount\(S, readStore\(key\), args, Date\.now\(\), kbId\)/);
  assert.match(SRC, /G\.stockShopPlan\(S, W, readStore\(key\), products, vars,/);
  assert.match(SRC, /var res = run\(\), now = Date\.now\(\);   \/\/ again on what is stored now/);
  assert.match(SRC, /rows\.some\(function \(r, i\) \{ return ok\.skip\[i\]; \}\)/);
  assert.match(SRC, /remember\(uid, \{ app: "stock", key: key, su: ap\.undo \}/);
  assert.match(SRC, /GS\.stockUndo\(SC, readStore\(mem\.key\), mem\.su, now\)/);
});

test("a real count and its undo through gate.js", () => {
  let n = 0;
  const id = () => "t" + (++n).toString(36).padStart(7, "0");
  const r = GD.stockCount(S, null, { items: [{ name: "Notebook", sku: "NB1", quantity: 12 }, { name: "Pen", quantity: 40 }] }, NOW, id);
  assert.equal(r.ok, true, r.err);
  const ap = GD.stockApply(S, r.d, r.plan, NOW, "Assistant");
  const ids = r.plan.items.map((x) => x.id);
  const after = GD.stockAfter(S, ap.data, ids);
  assert.deepEqual(after.map((x) => [x.name, x.on_hand]).sort(), [["Notebook", "12"], ["Pen", "40"]]);
  const u = GD.stockUndo(S, ap.data, ap.undo, NOW + 1);
  assert.equal(u.ok, true);
  assert.ok(u.n >= 2);
  assert.equal(S.qtyMap(u.data)[ids[0]] || 0, 0);
});

test("a bad count is refused before any card", () => {
  const r = GD.stockCount(S, null, { items: [{ name: "X", quantity: -1 }] }, NOW, () => "q");
  assert.equal(r.ok, false);
});

test("strings in EN, EL and DE", () => {
  for (const k of ["st.new", "st.qty", "hist.stKept"]) {
    assert.equal(SRC.split('"' + k + '":').length - 1, 2, k);
    assert.ok(DE.includes('"' + k + '":'), k + " DE");
  }
});
