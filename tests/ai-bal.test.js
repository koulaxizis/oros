// AI-BAL: what the Assistant's answers cost (Claude's list prices) and
// what a service itself says is left (OpenRouter), for the smart bar's
// AI card and the Assistant's "Used this month".
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "assistant/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("estCost: Claude's list prices, cache reads and writes, fast mode, web searches", () => {
  // Opus 5.5: $4 in, $20 out, $0.20 cache read per million
  assert.equal(C.estCost("claude-opus-5-5", { i: 1e6, o: 1e5 }), 6);
  assert.equal(C.estCost("claude-opus-5-5", { i: 1e6, o: 1e5, cr: 5e5, ws: 2 }), 4.12);
  // a cache write is 1.25 × input
  assert.equal(C.estCost("claude-sonnet-5-5", { i: 1e6, o: 0, cw: 1e6 }), 2.5);
  // fast mode twice the price
  assert.equal(C.estCost("claude-opus-5-5", { i: 1e6, o: 0, fast: 1 }), 8);
  // the right row for each family
  assert.equal(C.estCost("claude-fable-5-2", { i: 1e6, o: 0 }), 8);
  assert.equal(C.estCost("claude-fable-5-1", { i: 1e6, o: 0 }), 10);
  assert.equal(C.estCost("claude-opus-4-8", { i: 1e6, o: 0 }), 5);
  assert.equal(C.estCost("claude-opus-4-1", { i: 1e6, o: 0 }), 15);
  assert.equal(C.estCost("claude-sonnet-4-6", { i: 1e6, o: 0 }), 3);
  assert.equal(C.estCost("claude-haiku-5-5", { i: 1e6, o: 1e6 }), 0.6);
  // unknown models and junk: no price
  assert.equal(C.estCost("gpt-5", { i: 1, o: 1 }), null);
  assert.equal(C.estCost("", { i: 1 }), null);
  assert.equal(C.estCost("claude-opus-5-5", null), null);
  assert.equal(C.estCost("claude-opus-5-5", { i: -5, o: NaN }), 0);
});

test("orBalance: a key's limit, else the account's credits, else this month", () => {
  assert.deepEqual(C.orBalance({ limit: 10, limit_remaining: 6.8, usage_monthly: 1 }, { total_credits: 50, total_usage: 3 }), { used: 3.2, of: 10, per: "key" });
  assert.deepEqual(C.orBalance({ limit: null, limit_remaining: null, usage_monthly: 1.5 }, { total_credits: 50, total_usage: 12.25 }), { used: 12.25, of: 50, per: "credits" });
  assert.deepEqual(C.orBalance({ limit: null, usage_monthly: 1.5 }, null), { used: 1.5, of: 0, per: "month" });
  assert.equal(C.orBalance(null, null), null);
  assert.equal(C.orBalance({ limit: "10", limit_remaining: "2" }, {}), null);
  // more used than the limit (OpenRouter may run past it): never negative
  assert.deepEqual(C.orBalance({ limit: 5, limit_remaining: 0 }, null), { used: 5, of: 5, per: "key" });
  assert.ok(C.PROVIDERS.openrouter.bal && !C.PROVIDERS.anthropic.bal);
});

test("Claude's stream reducer keeps the cached parts apart for the estimate", () => {
  const red = C.makeReducer("anthropic");
  red.push({ type: "message_start", message: { usage: { input_tokens: 100, cache_read_input_tokens: 900, cache_creation_input_tokens: 50, output_tokens: 1 } } });
  red.push({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 40, speed: "fast" } });
  const u = red.result().usage;
  assert.deepEqual([u.i, u.o, u.cr, u.cw, u.fast], [1050, 40, 900, 50, 1]);
});

test("the Assistant records the estimate, asks OpenRouter only with the key, and says it in three languages", () => {
  const as = read("assistant/assistant.js"), de = read("i18n/de/assistant.js");
  assert.match(as, /addUsage\(pid, res\.usage, turnModel\(pid\) \|\| modelOf\(pid\)\);\s*refreshBal\(pid\);/);
  const rb = as.slice(as.indexOf("function refreshBal"), as.indexOf("function addSearch"));
  assert.match(rb, /Date\.now\(\) - \(balAt\[pid\] \|\| 0\) < 60000/);      // at most once a minute
  assert.match(rb, /credentials: "omit"/);
  assert.doesNotMatch(rb, /msgs|text|prompt/);                              // numbers only, nothing of the chat
  for (const k of ["set.usageEst", "set.balKey", "set.balCred", "set.balMonth", "set.cap", "set.capNone", "set.capHint"]) {
    assert.equal(as.split('"' + k + '": ').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '"'), k + " in DE");
  }
  const tr = read("translations.js"), dsh = read("i18n/de/shell.js");
  for (const k of ["sb.ai.title", "sb.ai.tok", "sb.ai.est", "sb.ai.estTip", "sb.ai.estNote", "sb.ai.balKey", "sb.ai.balCred", "sb.ai.balMonth", "sb.ai.asOf", "sb.ai.cap"]) {
    assert.equal(tr.split('"' + k + '"').length - 1, 2, k + " in EN and EL");
    assert.ok(dsh.includes('"' + k + '"'), k + " in DE");
  }
});
