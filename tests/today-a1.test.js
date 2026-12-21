// Πίνακας A1 (BR-TODAY-55, Chris 2026-12-21): orders to send, orders
// waiting for payment and Revenue Splitter payments per creator stand
// in «Χρειάζονται εσένα» as tasks of the day.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../shop/core.js");
const T = require("../shop/today.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function ctx(d, today) {
  return { readJSON: () => d, lang: "el", today, horizon: 7,
    addDays: (day, n) => { const x = new Date(day + "T12:00:00"); x.setDate(x.getDate() + n); return C.dayOf(x); } };
}
function shop(m, sales, splits) {
  return { v: 1, shops: { w1: { a: "w1", m, cur: "EUR", x: { on: ["sales", "splits"], err: {}, sales, splits } } } };
}

test("orders to send, waiting for payment and creators to pay become tasks", () => {
  const m = new Date(2026, 11, 21, 9).getTime();
  const d = C.normalize(shop(m, { month: { o: 4, g: 1000, sh: 3, pe: 2 } },
    { rows: [{ n: "Άννα", rem: 1250 }, { n: "Bob", rem: 0 }, { n: "Γιώργος", rem: 4000 }] }));
  const rows = T.collect(ctx(d, "2026-12-21"));
  const ids = rows.map((r) => r.id);
  assert.deepEqual(ids, ["ship-w1", "wait-w1", "pay-w1-Γιώργος", "pay-w1-Άννα"]);
  rows.forEach((r) => { assert.equal(r.kind, "task"); assert.equal(r.due, null); });
  assert.equal(rows[0].title, "Παραγγελίες για αποστολή: 3");
  assert.equal(rows[1].title, "Παραγγελίες που περιμένουν πληρωμή: 2");
  assert.equal(rows[2].title, "Πλήρωσε Γιώργος: 40.00 EUR");
  assert.deepEqual(rows[2].target, { shop: "w1", view: "partners", q: "Γιώργος" });
});

test("an old read (over 2 days) adds no task lines", () => {
  const m = new Date(2026, 11, 10, 9).getTime();
  const d = C.normalize(shop(m, { month: { sh: 3, pe: 2 } }, { rows: [{ n: "Άννα", rem: 1250 }] }));
  assert.deepEqual(T.collect(ctx(d, "2026-12-21")).filter((r) => r.kind === "task"), []);
});

test("the digest's processing count is kept as sh", () => {
  const src = read("shop/core.js");
  assert.match(src, /if \(isObj\(x\.processing\)\) out\.sh = int\(x\.processing\.count\);/);
  assert.match(src, /if \(s\.sh !== undefined\) o\.sh = int\(s\.sh\);/);
  assert.match(read("i18n/de/shop.js"), /"ship": "Bestellungen zu versenden: \{n\}"/);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-55") >= 0);
});
