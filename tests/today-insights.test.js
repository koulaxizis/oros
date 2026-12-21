// Πίνακας proposal 8 (BR-TODAY-60, Chris 2026-12-21): money insights
// with an action, from what the Dashboard already read. No AI.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const T = require("../today/tips.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const fmt = (c) => (c / 100).toFixed(2) + "€";

function months(last) {
  const out = [];
  for (let m = 6; m <= 11; m++) out.push({ mk: "2026-" + String(m).padStart(2, "0"), i: 200000, o: 80000, oc: [{ n: "Σπίτι", a: 50000 }, { n: "Φαγητό", a: 20000 }] });
  out.push(Object.assign({ mk: "2026-12" }, last));
  return out;
}
function make(money, today) {
  return T.make({ groups: {}, facts: {}, today: today || "2026-12-22", now: Date.UTC(2026, 11, 22, 9), lang: "el", apps: ["invoices", "budget"], money, fmt });
}

test("spending over the average names its biggest category and opens the month's expenses", () => {
  const l = make({ budget: { cur: "EUR", months: months({ i: 200000, o: 120000, oc: [{ n: "Φαγητό", a: 70000 }, { n: "Σπίτι", a: 50000 }] }) } });
  const sp = l.find((x) => x.rule === "spend");
  assert.ok(sp);
  assert.match(sp.text, /1200\.00€.*800\.00€.*Φαγητό/);
  assert.deepEqual(sp.acts, [{ k: "list", app: "budget", target: { list: "o", mk: "2026-12" } }]);
  const cat = l.find((x) => x.rule === "cat");
  assert.ok(cat && /Φαγητό/.test(cat.text) && /700\.00€/.test(cat.text) && /200\.00€/.test(cat.text));
});

test("nothing to say when the month is usual; low income only from the 20th", () => {
  const usual = make({ budget: { cur: "EUR", months: months({ i: 200000, o: 80000, oc: [{ n: "Σπίτι", a: 50000 }] }) } });
  assert.ok(!usual.some((x) => ["spend", "cat", "income"].includes(x.rule)));
  const low = { budget: { cur: "EUR", months: months({ i: 50000, o: 10000, oc: [] }) } };
  assert.ok(make(low, "2026-12-22").some((x) => x.rule === "income"));
  assert.ok(!make(low, "2026-12-10").some((x) => x.rule === "income"));
});

test("documents late over 30 days and cash under zero", () => {
  const l = make({ invoices: { cur: "EUR", list: [{ id: "d3", num: "Α3", who: "Old", bal: 5000, late: 80, g: "c" }, { id: "d2", num: "Α2", who: "X", bal: 3000, late: 40, g: "b" }, { id: "d1", bal: 100, late: 3, g: "a" }] },
                   cash: { known: true, cur: "EUR", low: { d: "2026-12-30", a: -12000 }, neg: "2026-12-28" } });
  const lt = l.find((x) => x.rule === "late30");
  assert.match(lt.text, /^2 /);
  assert.match(lt.text, /80\.00€.*Α3 · Old, 80/);
  assert.deepEqual(lt.acts, [{ k: "open", app: "invoices", target: { invoice: "d3" } }]);
  const cn = l.find((x) => x.rule === "cashneg");
  assert.match(cn.text, /28\/12.*-120\.00€/);
});

test("rules can be muted, strings in three languages, wiring, Bible", () => {
  ["spend", "cat", "late30", "cashneg", "income"].forEach((r) => assert.ok(T.RULES.includes(r)));
  const tj = read("today/today.js");
  assert.match(tj, /money: money, fmt: function \(c, cur\) \{ return cashMoney\(c, cur\); \}/);
  assert.match(tj, /if \(st && !st\.strict\) money = /);
  assert.ok(read("OROS_BIBLE.md").includes("BR-TODAY-60"));
  assert.ok(read("today/help.el.txt").includes("τα χρήματα"));
});
