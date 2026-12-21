// Πίνακας item 17 (BR-TODAY-51): possible amounts beside the cash forecast.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const C = require("../today/cash.js");
const T = require("../timesheet/core.js");
globalThis.orosTimesheetCore = T;
const TS = require("../timesheet/today.js");
const SHOP = require("../shop/today.js");

test("forecast: possible amounts are never put on a day", () => {
  const f = C.forecast({ cur: "EUR", start: 100000, moves: [{ d: "2026-12-22", a: -20000, t: "rent" }], maybe: { in: 10000, out: 163531 } }, "2026-12-20", 30);
  assert.equal(f.end, 80000);
  assert.deepEqual(f.maybe, { in: 10000, out: 163531, end: 80000 + 10000 - 163531 });
  assert.ok(f.series.every((p) => p.a === 100000 || p.a === 80000));
  assert.deepEqual(C.forecast({ start: 0, maybe: { in: -5, out: "x" } }, "2026-12-20", 7).maybe, { in: 0, out: 0, end: 0 });
});

test("Shop: creators' dues per currency; Timesheet: what is still to invoice", () => {
  const shop = JSON.stringify({ shops: { "a.net": { m: 1, cur: "EUR", x: { splits: { rows: [{ rem: 1000 }, { rem: 500.4 }, { rem: -3 }] } } } } });
  const sctx = { readJSON: (k) => (k === "oros-shop-data" ? JSON.parse(shop) : null) };
  assert.deepEqual(SHOP.cash(sctx), { maybeOut: { EUR: 1500 } });
  const at = (d, h) => new Date(2026, 9, d, h).getTime();
  const raw = JSON.stringify(T.normalize({ ver: 1, clients: [{ id: "cccccc1", name: "A", rate: 5000, m: 1 }],
    projects: [{ id: "pppppp1", name: "S", client: "cccccc1", m: 1 }],
    entries: [{ id: "eeeeee1", p: "pppppp1", desc: "", s: at(5, 9), e: at(5, 11), billed: 0, m: 1 }],
    prefs: { cur: "EUR", rate: 0, goal: 0, round: 0, rup: 1 } }));
  const tctx = { today: "2026-10-11", now: at(11, 9), readRaw: (k) => (k === T.STORAGE_KEY ? raw : null) };
  assert.deepEqual(TS.cash(tctx), { maybeIn: { EUR: 10000 } });
});

test("the card says it, amounts through cashMoney; strings EN/EL/DE", () => {
  const js = read("today/today.js"), de = read("i18n/de/today.js");
  assert.match(js, /t\("cs\.mIn", \{ a: cashMoney\(f\.maybe\.in, cur\) \}\)/);
  assert.match(js, /t\("cs\.mOut", \{ a: cashMoney\(f\.maybe\.out, cur\) \}\)/);
  ["cs.maybe", "cs.mIn", "cs.mOut", "cs.mEnd"].forEach((k) => {
    assert.equal(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '": "') >= 0, k + " DE");
  });
  assert.match(read("today/host.js"), /maybe = \{ in: ts && ts\.maybeIn && ts\.maybeIn\[cur\] > 0/);
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("Revenue Splitter") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("Revenue Splitter") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("Revenue Splitter") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-51") >= 0);
});
