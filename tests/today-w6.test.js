// Πίνακας W6 (BR-TODAY-27): the work done from the Dashboard. Each
// action is the app's own: a dialog filled for Save, or a change with
// Undo; the Dashboard never writes another app's data.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the new actions are known, go to the app's own receiver, and nothing else gets through", () => {
  for (const k of ["paid", "next", "postpone", "sort"]) assert.equal(A.ACTS[k], "at", k);
  assert.deepEqual(A.cleanAct({ k: "paid", target: { invoice: "d1", pay: 1 } }, "invoices"),
    { k: "paid", app: "invoices", target: { invoice: "d1", pay: 1 }, via: "at" });
  assert.equal(A.cleanAct({ k: "payall", target: {} }, "invoices"), null);
});

test("Billing: «Paid» opens the payment dialog filled with what is owed (saved on Save)", () => {
  const p = read("invoices/today.js"), app = read("invoices/invoices.js");
  assert.match(p, /acts: \[\{ k: "paid", target: \{ invoice: r\.id, pay: 1 \} \}\]/);
  assert.match(p, /acts: \[\{ k: "paid", target: \{ bill: b\.id, pay: 1 \} \}\]/);
  assert.match(app, /if \(pd && pd\.st !== "draft" && C\.balance\(data, pd\) > 0\) paymentDialog\(pd, null\);/);
  assert.match(app, /if \(tg\.pay === 1 && C\.billBalance\(data, bb\) > 0\) billPayDialog\(bb, null\);/);
});

test("Kanban: «Next column» moves the card one column on, with Undo; the last column does nothing", () => {
  const p = read("kanban/today.js"), app = read("kanban/kanban.js");
  assert.match(p, /k: "next", target: \{ board: x\.board\.id, col: x\.col\.id, card: x\.card\.id, next: 1 \}/);
  const fn = app.slice(app.indexOf("function nextColumnOf"), app.indexOf("window.__orosOpenAt = openSearchTarget;"));
  assert.match(fn, /board\.columns\[i \+ 1\]/);
  assert.match(fn, /if \(dest\) moveCardWithUndo\(tg\.card, dest\.id\);/);
  assert.ok(app.indexOf("if (tg.next === 1") < app.indexOf("window.__orosKanbanOpen(tg);"), "before a plain open");
});

test("Calendar: «A day later» only for own events that do not repeat; the window opens a day on, saved on Save", () => {
  const p = read("calendar/today.js"), app = read("calendar/calendar.js");
  assert.match(p, /if \(own\[ev\.id\] && !OCC\.validRecur\(ev\.recur\)\) acts\.push\(\{ k: "postpone"/);
  assert.match(app, /postponeWant = pp\.date;/);
  assert.match(app, /\$\("ev-date"\)\.value = dAdd\(ev\.date, by\);/);   // by = 1, or the day the week at a glance gave (BR-TODAY-65)
  assert.match(app, /laterTo \? Math\.round/);
  assert.doesNotMatch(app.slice(app.indexOf("var later = postponeWant"), app.indexOf("window.__calDeepLink")), /saveState\(/, "nothing saved");
});

test("Budget: one row for bank entries without a category, «Sort» opens that list", () => {
  global.window = undefined;
  const P = require("../budget/today.js");
  const rows = P.collect({ today: "2026-12-20", horizon: 3, lang: "en", addDays: A.addDays,
    readJSON: () => ({ tx: [{ id: "a", src: "bank" }, { id: "b", src: "imp", c: "food" }, { id: "c", src: "bank" }, { id: "d" }, { id: "e", src: "bank" }],
                      tombs: { "tx:e": 1 } }) });
  const r = rows.find((x) => x.id === "inbox");
  assert.equal(r.title, "2 bank entries to sort");
  assert.match(read("i18n/de/budget.js"), /"inbox": "\{n\} Bankbuchungen/);
  assert.deepEqual(r.acts, [{ k: "sort", target: { list: "inbox" } }]);
  assert.match(read("budget/budget.js"), /x\.list === "inbox"\) \{[\s\S]{0,200}showFilter\("inbox"\)/);
});

test("«Προσοχή» shows the row's own actions: the first on the line, all in «⋯»; labels EN/EL/DE", () => {
  const attn = read("today/attn.js");
  assert.match(attn, /rowActs = actsFrom\(res\);/);
  assert.match(attn, /s\.producer === "oros" && rowActs\[s\.id\]/, "never for a producer's item");
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  for (const k of ["paid", "next", "postpone", "sort"]) {
    assert.equal((tj.match(new RegExp('"act\\.' + k + '":', "g")) || []).length, 2, k + " EN+EL");
    assert.ok(de.includes('"act.' + k + '":'), k + " DE");
  }
});
