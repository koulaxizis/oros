// Πίνακας P4 (BR-TODAY-58, Chris 2026-12-21): the charts open in detail.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Budget's months carry their main categories, unknown ids as none", () => {
  globalThis.OrosBudgetFeed = require("../budget/feed.js");
  delete require.cache[require.resolve("../budget/today.js")];
  const P = require("../budget/today.js");
  const raw = {
    set: { cur: "EUR" }, acc: [],
    cats: [{ id: "c1", name: "Σπίτι" }, { id: "c2", name: "Ρεύμα", p: "c1" }],
    tx: [{ id: "t1", d: "2026-12-01", k: "o", a: 1000, c: "c2" }, { id: "t2", d: "2026-12-02", k: "o", a: 500, c: "c1" },
         { id: "t3", d: "2026-12-03", k: "o", a: 300, c: "zz" }, { id: "t4", d: "2026-12-04", k: "o", a: 200 },
         { id: "t5", d: "2026-12-05", k: "i", a: 9000, c: "c1" }]
  };
  const o = P.stats({ today: "2026-12-20", lang: "el", addDays: A.addDays, diff: A.diff, readJSON: () => raw });
  const dec = o.months[11];
  assert.deepEqual(dec.oc, [{ n: "Σπίτι", a: 1500 }, { n: "", a: 500 }], "a subcategory under its main one; unknown and none together");
  assert.deepEqual(dec.ic, [{ n: "Σπίτι", a: 9000 }]);
});

test("Billing's list: the documents behind each part, late first, no names under strict", () => {
  const saved = globalThis.OrosInvoicesCore;
  globalThis.OrosInvoicesCore = {
    STORAGE_KEY: "k", parse: () => ({ bills: [] }),
    dueRows: () => [{ id: "d1", num: "Α1", who: "Acme", due: "2026-12-24", bal: 12000, cur: "EUR" },
                    { id: "d2", num: "Α2", who: "Old", due: "2026-12-01", bal: 3000, cur: "EUR" },
                    { id: "d3", num: "Α3", who: "Older", due: "2026-10-01", bal: 500, cur: "EUR" }],
    live: () => [], billBalance: () => 0
  };
  delete require.cache[require.resolve("../invoices/today.js")];
  const P = require("../invoices/today.js");
  const ctx = { today: "2026-12-20", cur: "EUR", addDays: A.addDays, diff: A.diff, readRaw: () => "{}" };
  const o = P.stats(ctx);
  assert.deepEqual(o.list.map((x) => [x.id, x.g, x.late]), [["d3", "c", 80], ["d2", "a", 19], ["d1", "due", 0]]);
  assert.equal(o.list[0].who, "Older");
  assert.ok(P.stats({ ...ctx, strict: true }).list.every((x) => x.who === ""));
  globalThis.OrosInvoicesCore = saved;
});

test("the charts are buttons: month → its parts and Budget's list, part → documents, title → Shop", () => {
  const tj = read("today/today.js");
  assert.match(tj, /class: "bar-hit" \+ \(ui\.flowSel === m\.mk \? " sel" : ""\),\n\s+tabindex: 0, role: "button"/);
  assert.match(tj, /ddGo\(t\(c\[3\]\), "budget", \{ list: c\[2\], mk: m\.mk \}\)/);
  assert.match(tj, /H\.open\("invoices", \{ invoice: x\.id \}\)/);
  assert.match(tj, /H\.open\("shop", \{ shop: x\.a, view: "products", q: r0\.n \}\)/);
  assert.ok(read("budget/budget.js").includes('if (typeof x.mk === "string" && /^\\d{4}-(0[1-9]|1[0-2])$/.test(x.mk)) viewMk = x.mk;'), "Budget takes { list, mk }");
  assert.ok(read("OROS_BIBLE.md").includes("BR-TODAY-58"));
  assert.ok(read("today/help.el.txt").includes("Πάτα έναν μήνα"));
  assert.ok(read("today/help.en.txt").includes("Tap a month"));
  assert.ok(read("i18n/de/help/today.txt").includes("Tippe auf einen Monat"));
});
