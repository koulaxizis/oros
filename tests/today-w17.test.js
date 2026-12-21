// Πίνακας W17 (BR-TODAY-44): summary lines that do what they say.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const T = require("../timesheet/core.js");
globalThis.orosTimesheetCore = T;
const TODAY = require("../timesheet/today.js");
const A = require("../today/agg.js");

const at = (d, h) => new Date(2026, 9, d, h, 0, 0).getTime();
function store(two) {
  const entries = [{ id: "eeeeee1", p: "pppppp1", desc: "", s: at(5, 9), e: at(5, 11), billed: 0, m: 1 }];
  if (two) entries.push({ id: "eeeeee2", p: "pppppp2", desc: "", s: at(6, 9), e: at(6, 10), billed: 0, m: 1 });
  return JSON.stringify(T.normalize({ ver: 1,
    clients: [{ id: "cccccc1", name: "Acme", rate: 5000, m: 1 }, { id: "cccccc2", name: "Beta", rate: 5000, m: 1 }],
    projects: [{ id: "pppppp1", name: "Site", client: "cccccc1", m: 1 }, { id: "pppppp2", name: "App", client: "cccccc2", m: 1 }],
    entries: entries, prefs: { cur: "EUR", rate: 0, goal: 0, round: 0, rup: 1 } }));
}
const ctx = (raw) => ({ today: "2026-10-11", horizon: 3, now: at(11, 9), lang: "en",
  readRaw: (k) => (k === T.STORAGE_KEY ? raw : null), readJSON: () => null, addDays: A.addDays, diff: A.diff });

test("new action kinds, straight to the app", () => {
  assert.equal(A.ACTS.invoice, "at");
  assert.equal(A.ACTS.list, "at");
});

test("To invoice: one client → Invoice for that client; several → See the list", () => {
  const one = A.cleanRow(TODAY.collect(ctx(store(false))).find((r) => r.id === "bill"), "timesheet");
  assert.deepEqual(one.acts, [{ k: "invoice", app: "timesheet", target: { tab: "bill", invoice: "cccccc1" }, via: "at" }]);
  const two = A.cleanRow(TODAY.collect(ctx(store(true))).find((r) => r.id === "bill"), "timesheet");
  assert.deepEqual(two.acts, [{ k: "list", app: "timesheet", target: { tab: "bill" }, via: "at" }]);
});

test("Timesheet opens Billing's new invoice only for a client that still has something to invoice", () => {
  const s = read("timesheet/timesheet.js");
  assert.match(s, /if \(typeof t\.invoice === "string" && invoicesOpener\(\)\) \{/);
  assert.match(s, /if \(un\.some\(function \(r\) \{ return String\(r\.cid \|\| ""\) === t\.invoice; \}\)\) createInvoiceFor\("2000-01-01", tk, \{ client: t\.invoice \|\| "-", billed: "open" \}\);/);
});

test("count lines offer See the list with the same target", () => {
  assert.match(read("stock/today.js"), /acts: \[\{ k: "list", target: \{ view: "reorder" \} \}\]/);
  assert.match(read("publish/today.js"), /acts: \[\{ k: "list", target: \{ view: "subs" \} \}\]/);
  assert.match(read("crm/today.js"), /acts: \[\{ k: "list", target: \{ ctrs: "needs" \} \}\]/);
  assert.match(read("shop/today.js"), /acts: \[\{ k: "list", target: \{ shop: a, view: "today" \} \}\]/);
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("See the list") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("Δες τη λίστα") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("Liste ansehen") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-44") >= 0);
});
