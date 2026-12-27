// Timesheet: the shared core (timesheet/core.js) — normalize, the
// sync merge (slice "timesheet"), day pieces across midnight and DST,
// rounding, the week grid, reports, parsing, CSV, backup — plus a
// two-device round trip through the real sync engine (tests/harness.js).
// Run: node --test tests/
//
// Every date here is built in LOCAL time (new Date(y, m, d, h, min)):
// the app derives an entry's day(s) from its timestamps the same way.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../timesheet/core.js");
const { FakeDropbox, createDevice, readKey, writeKey } = require("./harness");

const at = (d, h, m) => new Date(2026, 9, d, h, m || 0).getTime();   // October 2026
const key = (d) => "2026-10-" + String(d).padStart(2, "0");
const ent = (id, s, e, extra) => Object.assign({ id, p: "", desc: "", s, e, billed: 0, m: s }, extra || {});
const json = (x) => JSON.stringify(x);
function model(o) {
  return C.normalize(Object.assign({ ver: 1, clients: [], projects: [], entries: [] }, o || {}));
}
const H = C.HOUR;

// ---------------------------------------------------------------
// Normalize
// ---------------------------------------------------------------

test("normalize: bad rows dropped, rows sorted by id, text cleaned, defaults filled", () => {
  const d = C.normalize({
    clients: [{ id: "cccccc1", name: "  Acme \n SA ", rate: 5000, m: 1 }, { id: "cccccc2", name: "", m: 1 }],
    projects: [
      { id: "pppppp2", name: "Site", client: "cccccc1", color: 9, rate: -1, m: 1 },
      { id: "pppppp1", name: "App", client: "bad id!", bill: 0, arch: 1, m: 1 }
    ],
    entries: [
      ent("zzzzzz1", at(1, 9), at(1, 10)),
      ent("aaaaaa1", at(1, 8), 0),                           // running
      ent("bbbbbb1", at(1, 9), at(1, 9)),                    // zero length
      ent("bbbbbb2", at(1, 9), at(1, 8)),                    // ends before start
      ent("bbbbbb3", 5, at(1, 8)),                           // start out of range
      ent("bbbbbb4", at(1, 9), at(1, 9) + 400 * C.DAY),      // beyond the sanity span
      { id: "dddddd1", m: 7, del: 1, s: 1, e: 5 }            // tombstone keeps id + m only
    ],
    prefs: { cur: "XXX", rate: 4000.5, goal: 480, round: 7, rup: 0 }
  });
  assert.deepEqual(d.clients, [{ id: "cccccc1", name: "Acme SA", rate: 5000, m: 1 }]);
  assert.deepEqual(d.projects.map((p) => p.id), ["pppppp1", "pppppp2"]);
  assert.deepEqual(d.projects[0], { id: "pppppp1", name: "App", client: "", color: 0, rate: 0, bill: 0, arch: 1, m: 1 });
  assert.equal(d.projects[1].color, 0);
  assert.equal(d.projects[1].rate, 0);
  assert.equal(d.projects[1].bill, 1);
  assert.deepEqual(d.entries.map((x) => x.id), ["aaaaaa1", "dddddd1", "zzzzzz1"]);
  assert.deepEqual(d.entries[1], { id: "dddddd1", m: 7, del: 1 });
  assert.deepEqual(d.prefs, { cur: "EUR", rate: 0, goal: 480, round: 0, rup: 0 });
});

test("normalize is idempotent and canonical (R26)", () => {
  const raw = {
    clients: [{ id: "cccccc1", name: "B", m: 3 }],
    projects: [{ id: "pppppp1", name: "X", client: "cccccc1", m: 2 }],
    entries: [ent("bbbbbb1", at(2, 9), at(2, 11)), ent("aaaaaa1", at(2, 7), at(2, 8))],
    prefs: { round: 15 }, pm: 5
  };
  const once = C.normalize(raw);
  assert.equal(json(C.normalize(once)), json(once));
  assert.equal(json(C.mergeTimesheet(once, once)), json(once));
});

test("parse: empty → empty model, garbage → null (rescue), valid → normalized", () => {
  assert.equal(json(C.parse(null)), json(C.empty()));
  assert.equal(C.parse("{oops"), null);
  assert.equal(C.parse(JSON.stringify({ entries: [] })), null, "a model without its lists is not ours");
  const d = C.parse(JSON.stringify(model({ entries: [ent("aaaaaa1", at(1, 9), at(1, 10))] })));
  assert.equal(d.entries.length, 1);
});

// ---------------------------------------------------------------
// Merge
// ---------------------------------------------------------------

test("merge: symmetric, newer edit wins, tombstone wins ties, newer edit resurrects", () => {
  const a = model({ entries: [
    ent("aaaaaa1", at(3, 9), at(3, 10), { desc: "old", m: 10 }),
    ent("bbbbbb1", at(3, 9), at(3, 10), { m: 10 }),
    { id: "cccccc1", m: 20, del: 1 }
  ] });
  const b = model({ entries: [
    ent("aaaaaa1", at(3, 9), at(3, 11), { desc: "new", m: 11 }),
    { id: "bbbbbb1", m: 10, del: 1 },
    ent("cccccc1", at(3, 12), at(3, 13), { m: 21 })
  ] });
  const ab = C.mergeTimesheet(a, b), ba = C.mergeTimesheet(b, a);
  assert.equal(json(ab), json(ba));
  assert.equal(ab.entries[0].desc, "new");
  assert.equal(ab.entries[1].del, 1, "delete wins a tie");
  assert.equal(ab.entries[2].del, undefined, "a newer edit resurrects");
  assert.equal(json(C.mergeTimesheet(ab, ab)), json(ab));
});

test("merge: prefs travel as one record, newer pm wins, equal pm is symmetric", () => {
  const a = model({ prefs: { round: 15, cur: "EUR" }, pm: 5 });
  const b = model({ prefs: { round: 30, cur: "USD" }, pm: 9 });
  assert.equal(C.mergeTimesheet(a, b).prefs.cur, "USD");
  assert.equal(C.mergeTimesheet(b, a).prefs.round, 30);
  const c = model({ prefs: { round: 6 }, pm: 9 });
  assert.equal(json(C.mergeTimesheet(b, c)), json(C.mergeTimesheet(c, b)));
});

test("merge: two devices each start a timer offline, both survive; a stop is an edit", () => {
  const a = model({ entries: [ent("aaaaaa1", at(4, 9), 0)] });
  const b = model({ entries: [ent("bbbbbb1", at(4, 9, 5), 0)] });
  const m = C.mergeTimesheet(a, b);
  assert.equal(C.running(m).length, 2);
  const stopped = model({ entries: [ent("aaaaaa1", at(4, 9), at(4, 12), { m: at(4, 12) })] });
  const m2 = C.mergeTimesheet(m, stopped);
  assert.deepEqual(C.running(m2).map((x) => x.id), ["bbbbbb1"]);
});

// ---------------------------------------------------------------
// Rates + lookups
// ---------------------------------------------------------------

test("rates: project → client → default; deleted project falls to default", () => {
  const d = model({
    clients: [{ id: "cccccc1", name: "C", rate: 3000, m: 1 }],
    projects: [
      { id: "pppppp1", name: "Own", client: "cccccc1", rate: 5000, m: 1 },
      { id: "pppppp2", name: "Inherit", client: "cccccc1", m: 1 },
      { id: "pppppp3", name: "Free", m: 1 },
      { id: "pppppp4", m: 2, del: 1 }
    ],
    prefs: { rate: 1000 }
  });
  assert.equal(C.rateOf(d, "pppppp1"), 5000);
  assert.equal(C.rateOf(d, "pppppp2"), 3000);
  assert.equal(C.rateOf(d, "pppppp3"), 1000);
  assert.equal(C.rateOf(d, "pppppp4"), 1000);
  assert.equal(C.rateOf(d, ""), 1000);
});

// ---------------------------------------------------------------
// Time maths
// ---------------------------------------------------------------

test("pieces: an entry across midnight counts on both days", () => {
  const p = C.pieces(at(5, 22), at(6, 2, 30));
  assert.deepEqual(p.map((x) => x.k), [key(5), key(6)]);
  assert.equal(p[0].e - p[0].s, 2 * H);
  assert.equal(p[1].e - p[1].s, 2.5 * H);
  const d = model({ entries: [ent("aaaaaa1", at(5, 22), at(6, 2, 30))] });
  const t = C.dayTotals(d, key(5), key(6), at(9, 0));
  assert.equal(t[key(5)], 2 * H);
  assert.equal(t[key(6)], 2.5 * H);
  assert.equal(C.dayEntries(d, key(6), at(9, 0)).length, 1);
});

test("pieces: a day with a DST change still splits at local midnight", () => {
  // 25 October 2026: Europe leaves summer time (the day has 25 hours
  // there); in any zone the pieces must end on local midnights.
  const s = new Date(2026, 9, 24, 20).getTime(), e = new Date(2026, 9, 26, 4).getTime();
  const p = C.pieces(s, e);
  assert.deepEqual(p.map((x) => x.k), ["2026-10-24", "2026-10-25", "2026-10-26"]);
  assert.equal(p[1].s, new Date(2026, 9, 25).getTime());
  assert.equal(p[1].e, new Date(2026, 9, 26).getTime());
  assert.equal(p.reduce((n, x) => n + x.e - x.s, 0), e - s);
});

test("running entries count up to now", () => {
  const d = model({ entries: [ent("aaaaaa1", at(7, 9), 0)] });
  assert.equal(C.dayTotals(d, key(7), key(7), at(7, 10, 30))[key(7)], 1.5 * H);
});

test("rounding: off, up and nearest, per piece; stored data untouched", () => {
  assert.equal(C.roundMs(7 * 60000, 0, 1), 7 * 60000);
  assert.equal(C.roundMs(7 * 60000, 15, 1), 15 * 60000);
  assert.equal(C.roundMs(7 * 60000, 15, 0), 0);
  assert.equal(C.roundMs(8 * 60000, 15, 0), 15 * 60000);
  assert.equal(C.roundMs(61 * 60000, 6, 1), 66 * 60000);
});

test("week grid: rows per project, a no-project row, column totals", () => {
  const d = model({
    projects: [{ id: "pppppp1", name: "A", m: 1 }],
    entries: [
      ent("aaaaaa1", at(5, 9), at(5, 11), { p: "pppppp1" }),   // Monday 5 Oct
      ent("aaaaaa2", at(11, 9), at(11, 10)),                  // Sunday 11 Oct, no project
      ent("aaaaaa3", at(12, 9), at(12, 10), { p: "pppppp1" }) // next week
    ]
  });
  assert.equal(C.weekStart(key(8)), key(5));
  const g = C.weekGrid(d, key(5), at(20, 0));
  assert.equal(g.total, 3 * H);
  assert.deepEqual(g.rows.map((r) => r.p), ["pppppp1", ""]);
  assert.equal(g.rows[0].days[0], 2 * H);
  assert.equal(g.cols[6], H);
});

test("report: groups add up alike, filters, rates and amounts", () => {
  const d = model({
    clients: [{ id: "cccccc1", name: "Acme", rate: 6000, m: 1 }],
    projects: [
      { id: "pppppp1", name: "Web", client: "cccccc1", m: 1 },
      { id: "pppppp2", name: "Admin", client: "cccccc1", bill: 0, m: 1 }
    ],
    entries: [
      ent("aaaaaa1", at(5, 9), at(5, 10, 7), { p: "pppppp1" }),
      ent("aaaaaa2", at(5, 23), at(6, 1), { p: "pppppp1", billed: 1 }),
      ent("aaaaaa3", at(6, 9), at(6, 10), { p: "pppppp2" }),
      ent("aaaaaa4", at(9, 9), at(9, 10), { p: "pppppp1" })    // outside the range
    ],
    prefs: { round: 15, rup: 1 }
  });
  const now = at(20, 0);
  const byP = C.report(d, key(5), key(6), { group: "project" }, now);
  const byC = C.report(d, key(5), key(6), { group: "client" }, now);
  const byD = C.report(d, key(5), key(6), { group: "day" }, now);
  // 1:07 → 1:15, 1:00 + 1:00 (two pieces), 1:00
  assert.equal(byP.total.ms, (75 + 60 + 60 + 60) * 60000);
  assert.equal(byC.total.ms, byP.total.ms);
  assert.equal(byD.total.ms, byP.total.ms);
  assert.deepEqual(byD.rows.map((r) => r.key), [key(5), key(6)]);
  assert.equal(byP.total.billMs, (75 + 120) * 60000);
  assert.equal(byP.total.amount, Math.round(195 * 60000 * 6000 / H));   // 195,00 €
  assert.deepEqual(byP.ids, ["aaaaaa1", "aaaaaa2", "aaaaaa3"]);
  assert.equal(C.report(d, key(5), key(6), { bill: "non" }, now).total.ms, 60 * 60000);
  assert.deepEqual(C.report(d, key(5), key(6), { billed: "open", bill: "bill" }, now).ids, ["aaaaaa1"]);
  assert.equal(C.report(d, key(5), key(6), { project: "-" }, now).total.n, 0);
});

// ---------------------------------------------------------------
// Parsing + formatting
// ---------------------------------------------------------------

test("parseDuration: the forms people type", () => {
  const cases = { "2:30": 150, "1,5": 90, "1.5": 90, "90m": 90, "90 λ": 90, "2h 30m": 150,
    "2h30": 150, "2ω 30λ": 150, "8": 480, "45": 45, "0:45": 45, "30 λεπτά": 30, "2 ώρες": 120 };
  Object.keys(cases).forEach((k) => assert.equal(C.parseDuration(k), cases[k], k));
  ["", "abc", "2:75", "-1"].forEach((k) => assert.ok(isNaN(C.parseDuration(k)), k));
});

test("parseMoney: comma or dot decimals, thousands separators", () => {
  assert.equal(C.parseMoney("45"), 4500);
  assert.equal(C.parseMoney("45,5"), 4550);
  assert.equal(C.parseMoney("1.250,00"), 125000);
  assert.equal(C.parseMoney("1,250.00"), 125000);
  assert.equal(C.parseMoney("€ 30"), 3000);
  assert.equal(C.parseMoney(""), 0);
  assert.ok(isNaN(C.parseMoney("abc")));
  assert.equal(C.moneyInput(4550, "el"), "45,50");
  assert.equal(C.moneyInput(4500, "en"), "45");
});

test("fmtDur", () => {
  assert.equal(C.fmtDur(0), "0:00");
  assert.equal(C.fmtDur(3725000), "1:02");
  assert.equal(C.fmtDur(3725000, true), "1:02:05");
});

// ---------------------------------------------------------------
// Export
// ---------------------------------------------------------------

test("CSV: BOM, ; separated, formula cells defused, quotes escaped", () => {
  const d = model({
    projects: [{ id: "pppppp1", name: "=HYPERLINK(\"x\")", m: 1 }],
    entries: [ent("aaaaaa1", at(5, 9), at(5, 10, 30), { p: "pppppp1", desc: "a;b \"c\"" })],
    prefs: { rate: 4000 }
  });
  const csv = C.toCsv(d, key(5), key(5), {}, at(9, 0), "en");
  assert.ok(csv.startsWith("﻿Date;Start;End;"));
  const row = csv.split("\r\n")[1];
  assert.ok(row.includes("'=HYPERLINK"), "formula defused");
  assert.ok(row.includes("\"a;b \"\"c\"\"\""), "quoted + escaped");
  assert.ok(row.includes(";1.50;"), "hours");
  assert.ok(row.endsWith(";60.00;No"), "amount + billed");
  const el = C.toCsv(d, key(5), key(5), {}, at(9, 0), "el");
  assert.ok(el.includes("05/10/2026;09:00;10:30;1:30;1,50;"), "Greek date + decimal comma");
  assert.equal(C.csvCell("-5"), "'-5");
});

test("backup: round trip keeps tombstones; foreign files refused", () => {
  const d = model({ entries: [ent("aaaaaa1", at(5, 9), at(5, 10)), { id: "bbbbbb1", m: 3, del: 1 }] });
  const back = C.fromBackup(C.toBackup(d));
  assert.equal(json(back), json(d));
  assert.equal(C.fromBackup("{}"), null);
  assert.equal(C.fromBackup(JSON.stringify({ app: "water", data: d })), null);
  assert.equal(C.fromBackup("not json"), null);
});

// ---------------------------------------------------------------
// Sync: two devices through the real engine
// ---------------------------------------------------------------

test("sync: offline edits on two devices converge, then nothing re-uploads", async () => {
  const db = new FakeDropbox();
  const A = await createDevice(db, "A");
  const B = await createDevice(db, "B");
  const reg = (dev) => dev.sync.registerSlice("timesheet",
    () => C.normalize(readKey(dev, C.STORAGE_KEY)),
    (data) => writeKey(dev, C.STORAGE_KEY, C.mergeTimesheet(readKey(dev, C.STORAGE_KEY), data)),
    C.STORAGE_KEY, C.mergeTimesheet);
  reg(A); reg(B);

  writeKey(A, C.STORAGE_KEY, model({
    projects: [{ id: "pppppp1", name: "Web", m: 1 }],
    entries: [ent("base001", at(3, 8), 0, { p: "pppppp1" })]
  }));
  A.sync.markDirty();
  await A.sync.push();
  await B.sync.pull();

  const edit = (dev, fn) => {
    const cur = readKey(dev, C.STORAGE_KEY);
    fn(cur);
    writeKey(dev, C.STORAGE_KEY, C.normalize(cur));
    dev.sync.markDirty();
  };
  edit(A, (d) => d.entries.push(ent("aaaaaa1", at(3, 10), at(3, 11))));
  edit(B, (d) => {                       // B stops the running timer
    const x = d.entries.find((e) => e.id === "base001");
    x.e = at(3, 9, 30); x.m = at(3, 9, 30);
  });
  await A.sync.push();
  await B.sync.push();          // stale: refused, merged, retried
  await A.sync.pull();

  const a = readKey(A, C.STORAGE_KEY), b = readKey(B, C.STORAGE_KEY);
  assert.equal(json(a), json(b));
  assert.equal(C.running(a).length, 0);
  assert.equal(C.dayTotals(a, key(3), key(3), at(9, 0))[key(3)], 2.5 * H);

  assert.equal(A.sync.isDirty(), false, "A: nothing left to push once converged");
  assert.equal(B.sync.isDirty(), false, "B: nothing left to push once converged");
  await B.sync.pull();
  assert.equal(B.sync.isDirty(), false, "a pull of the same state marks nothing dirty");
});

test("quoteLines: one line per billable project, hours and hourly price, client when unique", () => {
  const d = model({
    clients: [{ id: "cccccc1", name: "Acme", rate: 0, m: 1 }, { id: "cccccc2", name: "Beta", rate: 0, m: 1 }],
    projects: [
      { id: "pppppp1", name: "Site", client: "cccccc1", rate: 5000, bill: 1, m: 1 },
      { id: "pppppp2", name: "Docs", client: "cccccc1", rate: 4000, bill: 1, m: 1 },
      { id: "pppppp3", name: "Free", client: "cccccc1", rate: 0, bill: 0, m: 1 },
      { id: "pppppp4", name: "Other", client: "cccccc2", rate: 3000, bill: 1, m: 1 }
    ],
    entries: [
      ent("eeeee1", at(5, 9), at(5, 10, 30), { p: "pppppp1" }),
      ent("eeeee2", at(6, 9), at(6, 9, 20), { p: "pppppp2" }),
      ent("eeeee3", at(6, 10), at(6, 12), { p: "pppppp3" }),
      ent("eeeee4", at(7, 9), at(7, 10), { p: "pppppp1", billed: 1 })
    ]
  });
  const q = C.quoteLines(d, key(5), key(11), { billed: "open" }, at(12, 0), "en");
  assert.equal(q.items.length, 2, "non-billable project left out, invoiced entry left out");
  const site = q.items.find((x) => x.d.startsWith("Site"));
  assert.equal(site.q, 1.5);
  assert.equal(site.p, 50);
  assert.equal(site.d, "Site · 5 Oct – 11 Oct 2026");
  const docs = q.items.find((x) => x.d.startsWith("Docs"));
  assert.equal(docs.q, 0.33);
  assert.equal(docs.p, 40);
  assert.equal(q.client, "Acme", "single client is passed on");
  assert.deepEqual(q.ids.sort(), ["eeeee1", "eeeee2"]);

  d.entries.push(ent("eeeee5", at(8, 9), at(8, 10), { p: "pppppp4" }));
  const q2 = C.quoteLines(d, key(5), key(11), { billed: "all" }, at(12, 0), "el");
  assert.equal(q2.client, "", "two clients: no client is guessed");
  assert.ok(q2.items.every((x) => / · 05\/10 – 11\/10\/2026$/.test(x.d)));
  assert.equal(q2.items.find((x) => x.d.startsWith("Site")).q, 2.5, "all includes invoiced");
});

test("fmtRange: year once when shared, both years across New Year, single day", () => {
  assert.equal(C.fmtRange("2026-10-05", "2026-10-11", "el"), "05/10 – 11/10/2026");
  assert.equal(C.fmtRange("2025-12-29", "2026-01-04", "el"), "29/12/2025 – 04/01/2026");
  assert.equal(C.fmtRange("2026-10-05", "2026-10-05", "en"), "5 Oct 2026");
});

test("dayFeed: one row per project in start order, running counted to now, midnight split, notes", () => {
  const d = model({
    projects: [
      { id: "pppppp1", name: "Site", client: "", rate: 0, bill: 1, m: 1 },
      { id: "pppppp2", name: "Docs", client: "", rate: 0, bill: 1, m: 1 }
    ],
    entries: [
      ent("eeeee1", at(5, 9), at(5, 10), { p: "pppppp2", desc: "draft" }),
      ent("eeeee2", at(5, 8), at(5, 8, 30), { p: "pppppp1", desc: "fix" }),
      ent("eeeee3", at(5, 11), at(5, 11, 15), { p: "pppppp1", desc: "fix" }),
      ent("eeeee4", at(5, 23), at(6, 1), { p: "" }),
      ent("eeeee5", at(6, 9), 0, { p: "pppppp2" })
    ]
  });
  const r5 = C.dayFeed(d, key(5), at(6, 10));
  assert.deepEqual(r5.map((r) => [r.pid, r.ms / 60000, r.running]), [["pppppp1", 45, false], ["pppppp2", 60, false], ["", 60, false]]);
  assert.deepEqual(r5[0].notes, ["fix"], "a repeated description is listed once");
  assert.equal(r5[1].name, "Docs");
  const r6 = C.dayFeed(d, key(6), at(6, 10));
  assert.deepEqual(r6.map((r) => [r.pid, r.ms / 60000, r.running]), [["", 60, false], ["pppppp2", 60, true]]);
});

// ---------- Wave 5: CSV import ----------
const TOGGL = "﻿User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags,Amount (EUR)\r\n" +
  "Chris,c@x.gr,Acme,Website,,\"Header, footer\",Yes,2026-10-05,09:00:00,2026-10-05,10:30:00,01:30:00,,\r\n" +
  "Chris,c@x.gr,,Internal,,Inbox,No,2026-10-05,23:30:00,2026-10-06,00:30:00,01:00:00,,\r\n" +
  "Chris,c@x.gr,Acme,Website,,broken,Yes,2026-10-05,bad,2026-10-05,10:00:00,,,\r\n";
const CLOCKIFY = "Project,Client,Description,Task,User,Group,Email,Tags,Billable,Start Date,Start Time,End Date,End Time,Duration (h),Duration (decimal),Billable Rate (EUR),Billable Amount (EUR)\n" +
  "Docs,Beta,Manual,Writing,Chris,,c@x.gr,,Yes,10/06/2026,02:00:00 PM,10/06/2026,03:15:00 PM,01:15:00,1.25,40.00,50.00\n" +
  "Docs,Beta,Review,,Chris,,c@x.gr,\"qa, #Docs, QA\",Yes,10/13/2026,09:00:00 AM,10/13/2026,09:30:00 AM,00:30:00,0.50,40.00,20.00\n";
const HARVEST = "Date,Client,Project,Project Code,Task,Notes,Hours,Hours Rounded,Billable?,Invoiced?,Approved?,First Name,Last Name\n" +
  "05/10/2026,Acme,Website,,Design,Logo,2.5,2.5,Yes,Yes,No,Chris,K\n" +
  "05/10/2026,Acme,Website,,Design,Logo,2.5,2.5,Yes,No,No,Chris,K\n" +
  "06/10/2026,Acme,Support,,,Calls,1,1,No,No,No,Chris,K\n";

test("readCsv: quotes, escaped quotes, CRLF, BOM, ; delimiter", () => {
  assert.deepEqual(C.readCsv('﻿a;b\r\n"x;1";"say ""hi"""\r\n'), [["a", "b"], ["x;1", 'say "hi"']]);
  assert.deepEqual(C.readCsv('a,b\n"multi\nline",2\n'), [["a", "b"], ["multi\nline", "2"]]);
});

test("importPlan: Toggl rows, new client + projects, midnight entry, bad rows, re-import adds nothing", () => {
  const d = model({ clients: [{ id: "cccccc1", name: "ACME", rate: 0, m: 5 }] });
  const plan = C.importPlan(TOGGL, d, "dmy");
  assert.equal(plan.source, "toggl");
  assert.equal(plan.fresh, 2);
  assert.equal(plan.bad, 1);
  assert.equal(plan.add.clients.length, 0, "Acme matches the existing ACME client");
  assert.deepEqual(plan.add.projects.map((p) => [p.name, p.client, p.bill]).sort(), [["Internal", "", 0], ["Website", "cccccc1", 1]]);
  const web = plan.add.entries.find((x) => x.desc === "Header, footer");
  assert.equal(web.s, at(5, 9));
  assert.equal(web.e, at(5, 10, 30));
  const inbox = plan.add.entries.find((x) => x.desc === "Inbox");
  assert.equal(inbox.e - inbox.s, H, "an entry across midnight keeps its real end");
  assert.equal(plan.from, key(5));
  assert.equal(plan.to, key(6));
  const merged = C.mergeTimesheet(d, plan.add);
  assert.equal(C.live(merged.entries).length, 2);
  const again = C.importPlan(TOGGL, merged, "dmy");
  assert.equal(again.fresh, 0);
  assert.equal(again.dup, 2);
  assert.equal(again.add.projects.length, 0);
  // a deleted imported entry stays deleted on re-import
  const gone = C.mergeTimesheet(merged, { entries: [{ id: web.id, m: 50, del: 1 }] });
  const third = C.importPlan(TOGGL, gone, "dmy");
  assert.equal(third.fresh, 0);
  const after = C.mergeTimesheet(gone, third.add);
  assert.equal(C.live(after.entries).length, 1);
});

test("importPlan: Clockify US dates + 12-hour times, task + tags, rate from the file", () => {
  const plan = C.importPlan(CLOCKIFY, model(), "dmy");
  assert.equal(plan.source, "clockify");
  assert.equal(plan.order, "mdy", "10/13 decides month/day order for the whole file");
  assert.equal(plan.ambiguous, false);
  const x = plan.add.entries.find((e) => e.desc === "Manual");
  assert.equal(x.task, "Writing", "the Task column becomes the entry's task");
  assert.deepEqual(plan.add.entries.find((e) => e.desc === "Review").tags, ["qa", "Docs"].sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1));
  assert.equal(x.s, at(6, 14));
  assert.equal(x.e, at(6, 15, 15));
  assert.equal(plan.add.clients[0].name, "Beta");
  assert.equal(plan.add.projects[0].rate, 4000);
});

test("importPlan: Harvest hours laid from 09:00, invoiced flag, ambiguous dates follow the choice", () => {
  const plan = C.importPlan(HARVEST, model(), "dmy");
  assert.equal(plan.source, "harvest");
  assert.equal(plan.ambiguous, true);
  const day5 = plan.add.entries.filter((e) => e.s >= at(5, 0) && e.s < at(6, 0)).sort((a, b) => a.s - b.s);
  assert.equal(day5.length, 2, "two identical rows on one day are two entries");
  assert.equal(day5[0].s, at(5, 9));
  assert.equal(day5[1].s, at(5, 11, 30));
  assert.deepEqual(day5.map((e) => e.billed).sort(), [0, 1]);
  const support = plan.add.projects.find((p) => p.name === "Support");
  assert.equal(support.bill, 0);
  const us = C.importPlan(HARVEST, model(), "mdy");
  assert.ok(us.add.entries.every((e) => new Date(e.s).getMonth() !== 9), "mdy reads 05/10 as 10 May");
  const merged = C.mergeTimesheet(model(), plan.add);
  assert.equal(C.importPlan(HARVEST, merged, "dmy").fresh, 0, "Harvest re-import matches by day, hours and text");
});

test("importPlan: not an export → null", () => {
  assert.equal(C.importPlan("a,b\n1,2\n", model(), "dmy"), null);
  assert.equal(C.importPlan("", model(), "dmy"), null);
});

// ---------------------------------------------------------------
// Wave 6: tasks, tags, budgets, forward compatibility
// ---------------------------------------------------------------

test("tags: cleaned, '#' dropped, unique regardless of case, sorted, capped", () => {
  assert.deepEqual(C.parseTags(" design, #Client A; design ,, DESIGN, urgent"), ["Client A", "design", "urgent"]);
  assert.deepEqual(C.normTags("x"), []);
  assert.equal(C.normTags(Array.from({ length: 20 }, (_, i) => "t" + i)).length, C.LIM.tags);
  assert.equal(C.parseTags("x".repeat(99))[0].length, C.LIM.tag);
});

test("normalize: task/tags/budget only written when set, so old records stay byte-identical", () => {
  const plain = { id: "eeeee1", p: "", desc: "a", s: at(5, 9), e: at(5, 10), billed: 0, m: 3 };
  assert.equal(JSON.stringify(model({ entries: [plain] }).entries[0]), JSON.stringify(plain));
  const d = model({
    projects: [{ id: "pppppp1", name: "A", client: "", color: 0, rate: 0, bill: 1, arch: 0, budget: 600, m: 1 },
               { id: "pppppp2", name: "B", client: "", color: 0, rate: 0, bill: 1, arch: 0, budget: -5, m: 1 }],
    entries: [Object.assign({}, plain, { task: "  Logo \n", tags: ["b", "A"] })]
  });
  assert.equal(d.projects[0].budget, 600);
  assert.equal("budget" in d.projects[1], false);
  assert.equal(d.entries[0].task, "Logo");
  assert.deepEqual(d.entries[0].tags, ["A", "b"]);
  assert.deepEqual(Object.keys(d.entries[0]), ["id", "p", "desc", "s", "e", "billed", "task", "tags", "m"]);
});

test("forward compatibility: unknown flat fields ride along, sorted; junk and objects dropped", () => {
  const x = { id: "eeeee1", p: "", desc: "", s: at(5, 9), e: at(5, 10), billed: 0, m: 3,
              zeta: 1, alpha: "x", obj: { a: 1 }, Bad: 1, long: "y".repeat(501), flag: true };
  const d = model({ entries: [x], clients: [{ id: "cccccc1", name: "C", rate: 0, m: 1, vat: "EL1" }] });
  assert.deepEqual(Object.keys(d.entries[0]).slice(-3), ["alpha", "flag", "zeta"]);
  assert.equal(d.clients[0].vat, "EL1");
  const again = C.mergeTimesheet(d, d);
  assert.equal(JSON.stringify(again), JSON.stringify(d), "canonical (R26)");
});

test("merge: a tagged edit wins by stamp; equal stamps converge on both sides", () => {
  const base = { id: "eeeee1", p: "", desc: "", s: at(5, 9), e: at(5, 10), billed: 0, m: 3 };
  const a = model({ entries: [Object.assign({}, base, { tags: ["x"], m: 4 })] });
  const b = model({ entries: [base] });
  assert.deepEqual(C.mergeTimesheet(a, b).entries[0].tags, ["x"]);
  const c = model({ entries: [Object.assign({}, base, { task: "T" })] });
  assert.equal(JSON.stringify(C.mergeTimesheet(b, c)), JSON.stringify(C.mergeTimesheet(c, b)));
});

function wave6() {
  return model({
    projects: [{ id: "pppppp1", name: "Site", client: "", color: 0, rate: 6000, bill: 1, arch: 0, budget: 240, m: 1 }],
    entries: [
      { id: "eeeee1", p: "pppppp1", desc: "", task: "Design", tags: ["web", "urgent"], s: at(5, 9), e: at(5, 11), billed: 0, m: 1 },
      { id: "eeeee2", p: "pppppp1", desc: "", task: "Code", tags: ["web"], s: at(6, 9), e: at(6, 10), billed: 0, m: 1 },
      { id: "eeeee3", p: "pppppp1", desc: "", task: "design", s: at(7, 9), e: at(7, 9, 30), billed: 0, m: 1 },
      { id: "eeeee4", p: "", desc: "", s: at(7, 12), e: at(7, 13), billed: 0, m: 1 }
    ]
  });
}

test("report: tag filter, untagged filter, group by task and by tag", () => {
  const d = wave6(), now = at(20, 0);
  assert.equal(C.report(d, key(1), key(31), { tag: "WEB" }, now).total.ms, 3 * H);
  assert.equal(C.report(d, key(1), key(31), { tag: "-" }, now).total.ms, 1.5 * H);
  const byTask = C.report(d, key(1), key(31), { group: "task" }, now);
  const label = byTask.rows.map((r) => [C.splitTaskKey(r.key).p, r.label, r.ms / H]);
  assert.deepEqual(label, [["pppppp1", "Design", 2.5], ["", "", 1], ["pppppp1", "Code", 1]], "Design and design are one task");
  const byTag = C.report(d, key(1), key(31), { group: "tag" }, now);
  assert.deepEqual(byTag.rows.map((r) => [r.label, r.ms / H]), [["web", 3], ["urgent", 2], ["", 1.5]]);
  assert.equal(byTag.total.ms, 4.5 * H, "an entry with two tags counts once in the total");
  const one = C.report(d, key(1), key(31), { group: "tag", tag: "urgent" }, now);
  assert.deepEqual(one.rows.map((r) => r.key), ["urgent"]);
});

test("budgetUse: exact time against the budget, near at 90 %, over above it", () => {
  const d = wave6();
  const u = C.budgetUse(d, "pppppp1", at(20, 0));
  assert.deepEqual([u.ms / H, u.budgetMs / H, u.pct, u.state], [3.5, 4, 87, "ok"]);
  d.entries.push({ id: "eeeee5", p: "pppppp1", desc: "", s: at(8, 9), e: at(8, 9, 15), billed: 0, m: 1 });
  assert.equal(C.budgetUse(d, "pppppp1", at(20, 0)).state, "near");
  d.entries.push({ id: "eeeee6", p: "pppppp1", desc: "", s: at(9, 9), e: 0, billed: 0, m: 1 });
  assert.equal(C.budgetUse(d, "pppppp1", at(9, 10)).state, "over", "a running timer counts up to now");
  assert.equal(C.budgetUse(d, "", at(9, 10)), null);
});

test("taskList / tagList: per project, most recent first; tags A–Z, one spelling", () => {
  const d = wave6();
  assert.deepEqual(C.taskList(d, "pppppp1"), ["design", "Code"]);
  assert.deepEqual(C.taskList(d, ""), []);
  assert.deepEqual(C.tagList(d), ["urgent", "web"]);
});

test("CSV export: task and tags columns; quote lines follow the tag filter", () => {
  const d = wave6();
  const csv = C.toCsv(d, key(5), key(5), {}, at(20, 0), "en").split("\r\n");
  assert.match(csv[0], /;Description;Task;Tags;Billable;/);
  assert.match(csv[1], /;Design;urgent, web;Yes;/);
  const q = C.quoteLines(d, key(1), key(31), { tag: "urgent" }, at(20, 0), "en");
  assert.equal(q.items.length, 1);
  assert.equal(q.items[0].q, 2);
});

test("parseHours: a budget is always hours", () => {
  assert.deepEqual(["40", "40,5", "40.25", "40:30", "", " 120 h", "1.250", "-3", "abc", "3:75"].map(C.parseHours),
    [2400, 2430, 2415, 2430, 0, 7200, NaN, NaN, NaN, NaN]);
});

// ---------------------------------------------------------------
// Wave 7: Pomodoro inbox (BR-TS-POMO)
// ---------------------------------------------------------------

test("inboxRead: junk dropped, too long / reversed legs dropped, one per start, sorted", () => {
  const raw = JSON.stringify([
    { s: at(5, 10), e: at(5, 10, 25), p: "pppppp1" }, null, "x", { s: at(5, 9), e: at(5, 9, 25), p: "bad id!" },
    { s: at(5, 10), e: at(5, 11) }, { s: at(5, 12), e: at(5, 11) }, { s: at(5, 13), e: at(5, 17) }
  ]);
  assert.deepEqual(C.inboxRead(raw), [{ s: at(5, 9), e: at(5, 9, 25), p: "" }, { s: at(5, 10), e: at(5, 10, 25), p: "pppppp1" }]);
  assert.deepEqual(C.inboxRead("not json"), []);
  assert.deepEqual(C.inboxRead("x".repeat(70000)), []);
});

test("inboxPut / inboxEnd: a stop moves the end back, under a minute drops the leg", () => {
  let l = C.inboxPut([], { s: at(5, 9), e: at(5, 9, 25), p: "pppppp1" });
  l = C.inboxPut(l, { s: at(5, 10), e: at(5, 10, 25), p: "" });
  assert.equal(l.length, 2);
  assert.deepEqual(C.inboxEnd(l, at(5, 10), at(5, 10, 12))[1], { s: at(5, 10), e: at(5, 10, 12), p: "" });
  assert.equal(C.inboxEnd(l, at(5, 10), at(5, 10) + 30000).length, 1);
  assert.deepEqual(C.inboxEnd(l, at(5, 9), at(5, 9, 40)), l, "a stop after the planned end changes nothing");
});

test("inboxDrain: finished legs become Pomodoro entries once; running legs wait", () => {
  const d = model({ projects: [{ id: "pppppp1", name: "Site", client: "", color: 0, rate: 0, bill: 1, arch: 0, m: 1 }] });
  const list = [{ s: at(5, 9), e: at(5, 9, 25), p: "pppppp1" }, { s: at(5, 10), e: at(5, 10, 25), p: "gonepid1" },
                { s: at(5, 11), e: at(5, 11, 25), p: "" }];
  const r = C.inboxDrain(d, list, at(5, 11, 5));
  assert.equal(r.n, 2);
  assert.deepEqual(r.done, [at(5, 9), at(5, 10)]);
  assert.deepEqual(r.add.entries.map((x) => [x.p, x.task, x.e - x.s]), [["pppppp1", "Pomodoro", 25 * 60000], ["", "Pomodoro", 25 * 60000]]);
  const merged = C.mergeTimesheet(d, r.add);
  assert.equal(merged.entries.length, 2);
  const again = C.inboxDrain(merged, list, at(5, 12));
  assert.equal(again.n, 1, "only the new leg; logged legs are not doubled");
  assert.deepEqual(again.done, [at(5, 9), at(5, 10), at(5, 11)]);
});

// POMO-TASK (Soffitta round 2): a leg's task from Time's "What I am working on".
test("inbox: a leg's task travels to its entry, cleaned; none = Pomodoro", () => {
  let l = C.inboxPut([], { s: at(6, 9), e: at(6, 9, 25), p: "", t: "  Chapter 3\u0007 " });
  l = C.inboxPut(l, { s: at(6, 10), e: at(6, 10, 25), p: "", t: "x".repeat(200) });
  l = C.inboxPut(l, { s: at(6, 11), e: at(6, 11, 25), p: "" });
  assert.equal(l[0].t, "Chapter 3");
  assert.equal(l[1].t.length, 80);
  assert.ok(!("t" in l[2]));
  assert.deepEqual(C.inboxRead(JSON.stringify(l)), l);
  assert.equal(C.inboxEnd(l, at(6, 9), at(6, 9, 10))[0].t, "Chapter 3", "a stop keeps the task");
  const r = C.inboxDrain(model({}), l, at(6, 12));
  assert.deepEqual(r.add.entries.map((x) => x.task), ["Chapter 3", "x".repeat(80), "Pomodoro"]);
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "time/time.js"), "utf8");
  assert.match(src, /TS\.inboxPut\(list, \{ s: pmStart, e: pmEnd, p: p, t: pmTask\(\) \}\)/);
  assert.match(src, /function pmWeek\(\)/);
});
