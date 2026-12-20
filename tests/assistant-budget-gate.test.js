// AH-3 (Chris 2026-11-28, Gate parity): the Assistant has the gate's
// Budget tools (areas, categories, transfer, balances, bank update) under
// the same names and arguments, run with gate/gate.js's own cores after
// the user's yes on a card, undone with budgetUndo; never in routines.
// Run: node --test tests/assistant-budget-gate.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "assistant/core.js"));
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
const RT = fs.readFileSync(path.join(ROOT, "assistant/routines.js"), "utf8");

test("the tools are offered only with their switches", () => {
  assert.deepEqual(C.toolsFor({}).map((t) => t.name).filter((n) => /^budget_/.test(n)), []);
  assert.deepEqual(C.toolsFor({ budget: 1 }).map((t) => t.name), ["budget_add", "budget_change", "budget_delete", "budget_areas", "budget_categories", "budget_transfer", "budget_balances", "budget_rules", "budget_month", "budget_plan"]);
  assert.deepEqual(C.toolsFor({ bankNow: 1 }).map((t) => t.name), ["budget_refresh"]);
  assert.deepEqual(Object.values(C.BUDGET_OPS).sort(), ["add", "areas", "bal", "cats", "change", "delete", "month", "plan", "rules", "xfer"]);
  for (const t of Object.values(C.TOOL_BUDGET)) assert.ok(t.name === "budget_refresh" || /applies it there; they can undo it/.test(t.description), t.name);
});

test("the gate's own cores do the work, after a card, with undo", () => {
  assert.match(SRC, /G\.budgetWrite\(op, readStore\(key\), args, Date\.now\(\), txId,/);
  assert.match(SRC, /return askCreate\(app\.name, base\.rows, false\)\.then\(function \(ok\) \{/);
  assert.match(SRC, /var res = run\(\);   \/\/ again on what is stored now/);
  assert.match(SRC, /remember\(uid, \{ app: "budget", key: key, bu: res\.undo \}/);
  assert.match(SRC, /var rb = GB\.budgetUndo\(readStore\(mem\.key\), mem\.bu, now\);/);
  assert.match(SRC, /G\.bankNowText\(/);
  assert.match(SRC, /now - last < G\.BANK_GAP/);
});

test("a real change and its undo through gate.js", () => {
  const G = require(path.join(ROOT, "gate/gate.js"));
  assert.ok(G && typeof G.budgetWrite === "function" && typeof G.budgetUndo === "function" && G.BANK_GAP === 600000);
  let n = 0;
  const id = () => "t" + (++n).toString(36) + "abc";
  const r = G.budgetWrite("areas", null, { areas: [{ name: "Books", words: "kiosk, press" }] }, Date.now(), id, null, null);
  assert.ok(r.ok, r.err);
  const u = G.budgetUndo(r.data, r.undo, Date.now());
  assert.ok(u.ok && u.n >= 1, JSON.stringify(u).slice(0, 200));
});

test("only where Budget may change; never in a routine", () => {
  assert.match(SRC, /budget: bgOn\(chgApps\), bankNow: bnOn\(chgApps\)/);
  assert.match(SRC, /var chgApps = builtin \|\| ro \? \[\] : changeApps\(apps\);/);
  assert.doesNotMatch(SRC.slice(SRC.indexOf("var RT_READ"), SRC.indexOf("var RT_READ") + 800), /budget_(areas|categories|transfer|balances|refresh)/);
  assert.doesNotMatch(RT, /budget_(areas|categories|transfer|balances|refresh)/);
});

test("strings in EN, EL and DE", () => {
  const DE = fs.readFileSync(path.join(ROOT, "i18n/de/assistant.js"), "utf8");
  for (const k of ["bg.areas", "bg.cats", "bg.xfer", "bg.bal", "tool.bank", "hist.bgKept"]) {
    assert.equal(SRC.split('"' + k + '":').length - 1, 2, k);
    assert.ok(DE.includes('"' + k + '":'), k + " DE");
  }
});
