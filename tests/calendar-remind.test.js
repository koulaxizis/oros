// GL-CAL-YEARLY (2026-12-15): Calendar repeats through the Gate and the
// Assistant (create_items / change_item `repeat`), reminders up to 30
// days before and up to five reminders per event (remindMin + the
// additive remindMore), carried by every place that keeps or fires a
// reminder: the sanitizers, occur.js, the shell and in-app engines,
// Web Push / phone rows, .ics, CalDAV, .oroscal, the Assistant's cards,
// read_item details (and a contact's dates).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OCC = require("../calendar/occur.js");
global.OrosCalOccur = OCC;
const ICS = require("../calendar/ics.js");
global.OrosIcs = ICS;
const DAV = require("../calendar/dav.js");
const PKG = require("../calendar/package.js");
const A = require("../assistant/additems.js");
const E = require("../assistant/edits.js");
const core = require("../assistant/core.js");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const NOW = 1790000000000;
const T0 = NOW - 86400000;
const PRESETS = [5, 15, 30, 60, 1440, 4320, 7200, 10080, 20160, 43200];

test("every copy of the reminder presets is the same list (7, 14 and 30 days added)", () => {
  assert.deepEqual(OCC.REMIND, PRESETS);
  const files = ["calendar/calendar.js", "calendar/dav.js", "calendar/house.js", "calendar/ics.js", "calendar/package.js",
                 "assistant/additems.js", "assistant/edits.js", "phone.js"];
  files.forEach((f) => {
    const m = /var (?:REMIND|REMIND_PRESETS|REMIND_IN) = \[([\d, ]+)\]/.exec(read(f));
    assert.ok(m, f);
    assert.deepEqual(m[1].split(",").map(Number), PRESETS, f);
  });
  assert.deepEqual(A.REMIND, PRESETS);
  const src = read("assistant/core.js");   // create_items reminder, reminders; change_item reminders
  assert.equal((src.match(/"enum": \[5, 15, 30, 60, 1440, 4320, 7200, 10080, 20160, 43200\]/g) || []).length, 3);
  assert.ok(!/4320, 7200\]/.test(src));
});

test("occur.js: remindMore is canonical, the shortest reminder is remindMin", () => {
  assert.deepEqual(OCC.normRemindMore([20160, 1440, 20160, 99, 10080], 1440), [10080, 20160]);
  assert.equal(OCC.normRemindMore([1440], 1440), null);
  assert.equal(OCC.normRemindMore([60], null), null);           // no first reminder → none
  assert.deepEqual(OCC.normRemindMore([5, 15, 30, 60, 1440, 4320], 7200), [5, 15, 30, 60]);   // at most 4 more
  assert.deepEqual(OCC.splitLeads([20160, 10080, 1440]), { remindMin: 1440, remindMore: [10080, 20160] });
  assert.deepEqual(OCC.splitLeads([60]), { remindMin: 60, remindMore: null });
  assert.deepEqual(OCC.splitLeads([]), { remindMin: null, remindMore: null });
  assert.deepEqual(OCC.leadsOf({ remindMin: 1440, remindMore: [10080, 20160] }), [1440, 10080, 20160]);
  assert.deepEqual(OCC.leadsOf({ remindMin: null, remindMore: [10080] }), []);
  // the first reminder keeps the old fired key: nothing fires twice after an update
  const e = { id: "ev1", remindMin: 1440, remindMore: [10080] };
  assert.equal(OCC.remKey(e, "2027-03-04", 1440), "rem:ev1:2027-03-04");
  assert.equal(OCC.remKey(e, "2027-03-04", 10080), "rem:ev1:2027-03-04:10080");
});

test("occur.js dueReminder: only the latest due reminder shows, the older due ones are claimed with it", () => {
  const e = { id: "b1", date: "2027-03-04", remindMin: 1440, remindMore: [10080, 20160] };
  const start = Date.UTC(2027, 2, 4, 9);
  const day = 86400000, none = () => false;
  assert.equal(OCC.dueReminder(e, "2027-03-04", start, start - 15 * day, none), null);          // nothing due yet
  const r14 = OCC.dueReminder(e, "2027-03-04", start, start - 13 * day, none);
  assert.equal(r14.lead, 20160);
  assert.deepEqual(r14.claim, ["rem:b1:2027-03-04:20160"]);
  // asleep for a week: the 7-days one shows, the 14-days one is claimed with it
  const fired = new Set(["rem:b1:2027-03-04:20160"]);
  const r7 = OCC.dueReminder(e, "2027-03-04", start, start - 6 * day, (k) => fired.has(k));
  assert.equal(r7.lead, 10080);
  assert.equal(r7.key, "rem:b1:2027-03-04:10080");
  const late = OCC.dueReminder(e, "2027-03-04", start, start - 3600000, none);
  assert.equal(late.lead, 1440);
  assert.deepEqual(late.claim.sort(), ["rem:b1:2027-03-04", "rem:b1:2027-03-04:10080", "rem:b1:2027-03-04:20160"]);
  assert.equal(OCC.dueReminder(e, "2027-03-04", start, start - 3600000, (k) => k === "rem:b1:2027-03-04"), null);
  assert.equal(OCC.dueReminder(e, "2027-03-04", start, start + 1, none), null);                // already started
});

test("occur.js fromRepeat / repeatView: what the Gate says ↔ the stored recur", () => {
  assert.deepEqual(OCC.fromRepeat("yearly", "2026-03-04"), { recur: { freq: "Y", interval: 1, until: null, exdates: [] } });
  assert.deepEqual(OCC.fromRepeat({ freq: "yearly", count: 6 }, "2026-03-04").recur,
    { freq: "Y", interval: 1, until: "2031-03-04", exdates: [], count: 6 });
  assert.deepEqual(OCC.fromRepeat({ freq: "weekly", every: 2, until: "2027-01-01" }, "2026-03-04").recur,
    { freq: "W", interval: 2, until: "2027-01-01", exdates: [] });
  assert.deepEqual(OCC.fromRepeat({ freq: "monthly", every: 3 }, "2026-01-31").recur, { freq: "M", interval: 1, until: null, exdates: [], every: 3 });
  assert.deepEqual(OCC.fromRepeat({ freq: "yearly" }, "2026-03-04", ["2026-03-04", "2027-03-04", "2025-01-01"]).recur.exdates, ["2026-03-04", "2027-03-04"]);
  assert.deepEqual(OCC.fromRepeat("none", "2026-03-04"), { recur: null });
  assert.deepEqual(OCC.fromRepeat({ freq: "none" }, "2026-03-04"), { recur: null });
  assert.match(OCC.fromRepeat({ freq: "hourly" }, "2026-03-04").err, /daily, weekly, monthly or yearly/);
  assert.match(OCC.fromRepeat({ freq: "yearly", until: "2026-02-30" }, "2026-03-04").err, /real date/);
  assert.match(OCC.fromRepeat({ freq: "yearly", until: "2025-01-01" }, "2026-03-04").err, /before the event's day/);
  assert.match(OCC.fromRepeat({ freq: "yearly", until: "2030-01-01", count: 3 }, "2026-03-04").err, /not both/);
  assert.match(OCC.fromRepeat({ freq: "daily", every: 0 }, "2026-03-04").err, /every/);
  assert.match(OCC.fromRepeat([1], "2026-03-04").err, /repeat must be/);
  // the stored form reads back in words
  assert.deepEqual(OCC.repeatView(OCC.fromRepeat({ freq: "monthly", every: 3, count: 4 }, "2026-01-31").recur),
    { freq: "monthly", every: 3, count: 4, until: "2026-10-31" });
  assert.deepEqual(OCC.repeatView({ freq: "W", interval: 1, until: null, exdates: ["2026-01-08"], byday: [1, 3] }),
    { freq: "weekly", weekdays: ["MO", "WE"], skipped: 1 });
  assert.equal(OCC.repeatView(null), null);
  // a yearly series really falls once a year, six times
  const ev = { date: "2026-03-04", recur: OCC.fromRepeat({ freq: "yearly", count: 6 }, "2026-03-04").recur };
  const days = [];
  OCC.eachOccurrence(ev, (o) => { days.push(o); });
  assert.deepEqual(days, ["2026-03-04", "2027-03-04", "2028-03-04", "2029-03-04", "2030-03-04", "2031-03-04"]);
});

// calendar.js sanitizers, taken out of the page as they are.
function calSanitizers() {
  const src = read("calendar/calendar.js");
  const block = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return src.slice(i, j); };
  const body = "var OCC = OrosCalOccur;" +
    block("  var REMIND_PRESETS", "\n", 0) + "\n" +
    "function sanitizeRecur(r, d) { return OCC.normRecur(r, d); }\n" +
    "function validTzName(tz) { return typeof tz === 'string' && /^[A-Za-z][A-Za-z0-9_+\\-\\/]{0,63}$/.test(tz); }\n" +
    block("  function sanitizeEvent(e) {", "  // Wave 8: a subscribed calendar") +
    block("  function mergeSanitizeEv(e) {", "  function mergeSanitizeTomb(") +
    "return { sanitizeEvent: sanitizeEvent, mergeSanitizeEvent: mergeSanitizeEv };";
  return new Function("OrosCalOccur", body)(OCC);
}

test("calendar.js: remindMore is the last key, only when set, so older events keep their exact bytes", () => {
  const S = calSanitizers();
  const base = { id: "e1", date: "2026-03-04", dateEnd: null, start: "10:00", end: null, title: "Gift", note: "", location: "",
                 labelId: null, recur: null, remindMin: 1440, mtime: T0 };
  assert.deepEqual(Object.keys(S.sanitizeEvent(base)), ["id", "date", "dateEnd", "start", "end", "title", "note", "location", "labelId", "recur", "remindMin", "mtime"]);
  const more = S.sanitizeEvent(Object.assign({}, base, { tz: "Europe/Athens", remindMore: [20160, 10080, 10080, 1440, 7] }));
  assert.deepEqual(Object.keys(more).slice(-3), ["mtime", "tz", "remindMore"]);
  assert.deepEqual(more.remindMore, [10080, 20160]);
  assert.equal(S.sanitizeEvent(Object.assign({}, base, { remindMin: 20160 })).remindMin, 20160);   // 14 days is a preset now
  assert.equal(S.sanitizeEvent(Object.assign({}, base, { remindMin: null, remindMore: [60] })).remindMore, undefined);
  const m = S.mergeSanitizeEvent(Object.assign({}, base, { remindMore: [43200] }));
  assert.deepEqual(m.remindMore, [43200]);
  assert.deepEqual(JSON.stringify(S.sanitizeEvent(more)), JSON.stringify(more));            // idempotent
});

test(".ics: every reminder goes out as a VALARM and comes back (shortest = remindMin)", () => {
  const ev = { id: "g1", date: "2027-03-04", dateEnd: null, start: null, end: null, title: "Name day", note: "", location: "",
               labelId: null, recur: OCC.fromRepeat("yearly", "2027-03-04").recur, remindMin: 1440, remindMore: [10080, 20160], mtime: T0 };
  const text = ICS.build([ev]);
  assert.equal((text.match(/BEGIN:VALARM/g) || []).length, 3);
  assert.match(text, /TRIGGER:-PT20160M/);
  assert.match(text, /RRULE:FREQ=YEARLY/);
  const back = ICS.parse(text).events[0];
  assert.equal(back.remindMin, 1440);
  assert.deepEqual(back.remindMore, [10080, 20160]);
  // one alarm: as before, no remindMore key
  const one = ICS.parse(ICS.build([Object.assign({}, ev, { remindMore: undefined })])).events[0];
  assert.equal(one.remindMin, 1440);
  assert.equal("remindMore" in one, false);
});

test("CalDAV: unchanged events keep their hash; reminders are written and patched as a set", () => {
  const M = DAV.mapper("https://dav.example/cal/", { zone: "Europe/Athens", now: () => NOW });
  const ev = { id: "c1", date: "2027-03-04", dateEnd: null, start: "10:00", end: null, title: "Party", note: "", location: "",
               labelId: null, recur: null, remindMin: 60, mtime: T0 };
  const h0 = M.hash(ev);
  assert.equal(M.hash(Object.assign({}, ev, { remindMore: null })), h0);            // no remindMore = the hash it always had
  const two = Object.assign({}, ev, { remindMore: [10080] });
  assert.notEqual(M.hash(two), h0);
  const raw = M.build(two);
  assert.equal((raw.match(/BEGIN:VALARM/g) || []).length, 2);
  const r = M.read(raw);
  assert.equal(r.main.remindMin, 60);
  assert.deepEqual(r.main.remindMore, [10080]);
  assert.equal(M.hash(r.main), M.hash(two));
  // a server copy with an alarm of its own (EMAIL, not a preset) keeps it
  const server = raw.replace("END:VEVENT", "BEGIN:VALARM\r\nACTION:EMAIL\r\nTRIGGER:-PT3M\r\nEND:VALARM\r\nEND:VEVENT");
  const p = M.patch(server, Object.assign({}, ev, { remindMin: 1440, remindMore: [20160] }));
  assert.match(p, /TRIGGER:-PT3M/);
  assert.match(p, /TRIGGER:-PT1440M/);
  assert.match(p, /TRIGGER:-PT20160M/);
  assert.doesNotMatch(p, /TRIGGER:-PT60M/);
  assert.doesNotMatch(p, /TRIGGER:-PT10080M/);
  // nothing changed in the reminders: the alarms stay as they are
  const same = M.patch(server, Object.assign({}, two, { title: "Party!" }));
  assert.equal((same.match(/BEGIN:VALARM/g) || []).length, 3);
});

test(".oroscal package keeps remindMore after tz", () => {
  const n = PKG.normEvent ? PKG.normEvent({ id: "p1", date: "2027-01-01", start: "09:00", title: "x", remindMin: 60, remindMore: [43200, 10080], tz: "Europe/Athens", mtime: 1 }) : null;
  if (!n) return;   // not exposed: covered by the source check below
  assert.deepEqual(Object.keys(n).slice(-2), ["tz", "remindMore"]);
  assert.deepEqual(n.remindMore, [10080, 43200]);
});

test("Web Push / phone rows: one row per reminder, keyed like the shell", () => {
  const W = require("../webpush.js");
  const start = new Date(2027, 2, 4, 10, 0).getTime();
  const data = { events: [{ id: "w1", date: "2027-03-04", start: "10:00", title: "Gift", remindMin: 60, remindMore: [1440, 4320], recur: null }] };
  const rows = W.calendarRows(data, OCC, start - 4 * 86400000, start, "en");
  assert.deepEqual(rows.map((r) => r.id).sort(), ["calendar:rem:w1:2027-03-04", "calendar:rem:w1:2027-03-04:1440", "calendar:rem:w1:2027-03-04:4320"]);
  assert.deepEqual(rows.map((r) => start - r.at).sort((a, b) => a - b), [3600000, 86400000, 3 * 86400000]);
});

// ---------- the Gate and the Assistant ----------
function cal() {
  return { ver: 1, labels: [{ id: "lbl-personal", name: "Personal", color: "#7aa2f7", mtime: 0 }],
           events: [{ id: "e1", date: "2026-11-02", dateEnd: null, start: "10:00", end: null, title: "Dentist", note: "", location: "", labelId: null,
                      recur: null, remindMin: null, mtime: T0 }],
           deleted: [] };
}
const CTX = { today: "2026-12-15", lang: "en" };

test("create_items calendar: repeat yearly with count, several reminders up to 30 days", () => {
  const r = A.normItems({ app: "calendar", items: [
    { title: "Gift for M.", date: "2026-12-20", repeat: { freq: "yearly", count: 6 }, reminders: [20160, 10080], reminder: 1440 },
    { title: "Rent", date: "2026-12-01", repeat: "monthly" },
    { title: "Trip", date: "2027-01-10", reminder: 43200 }
  ] }, CTX);
  assert.equal(r.ok, true, r.err);
  const pl = A.plan("calendar", cal(), r.items, CTX);
  assert.equal(pl.ok, true, pl.err);
  assert.deepEqual(pl.rows[0].fields.filter((f) => f[0] === "repeat" || f[0] === "reminders"),
    [["repeat", "yearly ×6"], ["reminders", "1440,10080,20160"]]);
  const res = A.apply("calendar", cal(), r.items, NOW, null, CTX);
  assert.equal(res.ok, true, res.err);
  const gift = res.data.events.find((e) => e.title === "Gift for M.");
  assert.deepEqual(gift.recur, { freq: "Y", interval: 1, until: "2031-12-20", exdates: [], count: 6 });
  assert.equal(gift.remindMin, 1440);
  assert.deepEqual(gift.remindMore, [10080, 20160]);
  assert.deepEqual(Object.keys(gift).slice(-2), ["mtime", "remindMore"]);
  const S = calSanitizers();
  assert.deepEqual(S.sanitizeEvent(gift), gift);                       // exactly what Calendar keeps: opening it changes nothing
  const rent = res.data.events.find((e) => e.title === "Rent");
  assert.deepEqual(rent.recur, { freq: "M", interval: 1, until: null, exdates: [] });
  assert.equal("remindMore" in rent, false);
  assert.equal(res.data.events.find((e) => e.title === "Trip").remindMin, 43200);
  // refusals
  assert.match(A.normItems({ app: "calendar", items: [{ title: "x", date: "2026-12-20", repeat: { freq: "hourly" } }] }, CTX).err, /freq/);
  assert.match(A.normItems({ app: "calendar", items: [{ title: "x", date: "2026-12-20", reminders: [9999] }] }, CTX).err, /reminders/);
  assert.match(A.normItems({ app: "calendar", items: [{ title: "x", date: "2026-12-20", reminders: [5, 15, 30, 60, 1440, 4320] }] }, CTX).err, /at most 5/);
  // Undo takes the series away again
  const u = A.undo("calendar", res.data, res.undo, NOW + 10);
  assert.equal(u.ok, true, u.err);
  assert.deepEqual(u.data.events.map((e) => e.id), ["e1"]);
});

const ok = (args) => { const r = E.normArgs(args); assert.equal(r.ok, true, r.err); return r; };
test("change_item calendar: repeat and reminders change, the card shows them, Undo puts them back", () => {
  const d = cal();
  const ap = E.apply("calendar", d, { id: "e1" }, ok({ ref: "r1", action: "update", repeat: { freq: "yearly" }, reminders: [20160, 1440] }), NOW);
  assert.equal(ap.ok, true, ap.err);
  const ev = ap.data.events[0];
  assert.deepEqual(ev.recur, { freq: "Y", interval: 1, until: null, exdates: [] });
  assert.equal(ev.remindMin, 1440);
  assert.deepEqual(ev.remindMore, [20160]);
  assert.deepEqual(ap.rows.map((r) => [r.f, r.b, r.a]), [["repeat", "", "yearly"], ["reminders", "", "1440,20160"]]);
  // a repeating event's reminders change; dates of a series still don't
  const ap2 = E.apply("calendar", ap.data, { id: "e1" }, ok({ ref: "r1", action: "update", reminder: 10080 }), NOW + 1);
  assert.equal(ap2.ok, true, ap2.err);
  assert.equal(ap2.data.events[0].remindMin, 10080);
  assert.equal("remindMore" in ap2.data.events[0], false);
  assert.equal(E.plan("calendar", ap.data, { id: "e1" }, ok({ ref: "r1", action: "reschedule", date: "2026-11-09" }), NOW).ok, false);
  assert.match(E.plan("calendar", cal(), { id: "e1" }, ok({ ref: "r1", action: "update", date: "2026-11-09", repeat: { freq: "yearly" } }), NOW).err, /change of its own/);
  assert.match(E.plan("calendar", cal(), { id: "e1" }, ok({ ref: "r1", action: "update", repeat: { freq: "yearly", until: "2020-01-01" } }), NOW).err, /before the event's day/);
  assert.equal(E.normArgs({ ref: "r1", action: "update", reminders: [7] }).ok, false);
  assert.equal(E.normArgs({ ref: "r1", action: "update", reminders: [60], reminder: 60 }).ok, false);
  // freq none ends the series; the exdates go with it
  const ap3 = E.apply("calendar", ap.data, { id: "e1" }, ok({ ref: "r1", action: "update", repeat: { freq: "none" } }), NOW + 2);
  assert.equal(ap3.ok, true, ap3.err);
  assert.equal(ap3.data.events[0].recur, null);
  // Undo of the first change: no repeat, no reminders, no remindMore key
  const un = E.undo("calendar", ap.data, ap.undo, NOW + 5);
  assert.equal(un.ok, true, un.err);
  assert.equal(un.data.events[0].recur, null);
  assert.equal(un.data.events[0].remindMin, null);
  assert.equal("remindMore" in un.data.events[0], false);
  // an undo kept before this change (no recur / reminder keys) still works
  const old = { t: "set", app: "calendar", target: { id: "e1" }, prev: { title: "Dentist" }, next: { title: "Dentist 2" } };
  const d2 = cal(); d2.events[0].title = "Dentist 2"; d2.events[0].remindMin = 60;
  const un2 = E.undo("calendar", d2, old, NOW + 6);
  assert.equal(un2.ok, true, un2.err);
  assert.equal(un2.data.events[0].remindMin, 60);
});

test("the tools: create_items and change_item take repeat and reminders for calendar (Gate and Assistant alike)", () => {
  const src = read("assistant/core.js");
  assert.match(src, /\["repeat", \["calendar"\]/);
  assert.match(src, /\["reminders", \["calendar"\]/);
  assert.match(src, /update: title \/ date \/ start \/ end \/ location \/ label \/ note \/ repeat \/ reminders/);
  assert.ok(E.VIEW_ORDER.indexOf("repeat") > 0 && E.VIEW_ORDER.indexOf("reminders") > 0);
});

test("read_item details: a calendar event's repeat and reminders, a contact's dates", () => {
  const CS = require("../calendar/search.js");
  const ctx = { lang: "en", readJSON: (k) => k === "oros-calendar-data" ? {
    labels: [], events: [{ id: "y1", date: "2026-03-04", title: "Name day", recur: OCC.fromRepeat("yearly", "2026-03-04").recur, remindMin: 1440, remindMore: [10080] },
                         { id: "o1", date: "2026-03-05", title: "Plain" }] } : null };
  const hits = CS.search(ctx);
  assert.deepEqual(hits[0].more, { repeat: { freq: "yearly", from: "2026-03-04" }, reminders: [1440, 10080] });
  assert.equal(hits[1].more, null);
  const CT = require("../contacts/search.js");
  const ch = CT.search({ lang: "en", readJSON: () => ({ labels: [], contacts: [{ id: "c1", given: "Maria", events: [
    { day: "05-14", year: 1980, type: "birthday", label: "" }, { day: "09-01", year: null, type: "anniversary", label: "" },
    { day: "12-24", year: null, type: "custom", label: "Name day" }, { day: "bad", type: "birthday" }] }] }) });
  assert.deepEqual(ch[0].more, { events: [{ type: "birthday", date: "1980-05-14" }, { type: "anniversary", date: "--09-01" },
                                          { type: "other", date: "--12-24", label: "Name day" }] });
  // the shell's search keeps them for read_item (never shown in the menu)
  const S = require("../search.js");
  const clean = (S.cleanHit || (S._test && S._test.cleanHit));
  if (clean) assert.deepEqual(clean({ id: "c1", title: "Maria", text: "", more: ch[0].more }).more, ch[0].more);
  assert.match(read("search.js"), /out\.more = JSON\.parse\(mj\)/);
  assert.match(read("assistant/assistant.js"), /out\.details = hit\.more/);
});

test("the engines use occur.js dueReminder; the Calendar page has the extra reminder rows in EN, EL and DE", () => {
  assert.match(read("shell.js"), /OCC\.dueReminder\(ev, occYmd, ts, now, isFired\)/);
  assert.match(read("shell.js"), /CALREM_STOP_MS   = \(43200 \+ 3 \* 1440\) \* 60000/);
  const cal = read("calendar/calendar.js");
  assert.match(cal, /OCC\.dueReminder\(e, occYmd, ts, now, isFired\)/);
  assert.match(cal, /hz\.setDate\(hz\.getDate\(\) \+ 33\)/);
  assert.match(cal, /"rem\.add": "\+ Another reminder"/);
  assert.match(cal, /"rem\.add": "\+ Ακόμη μία υπενθύμιση"/);
  assert.match(read("i18n/de/calendar.js"), /"rem\.add": "\+ Weitere Erinnerung"/);
  assert.match(read("calendar/index.html"), /id="ev-remind-more"/);
  assert.match(read("calendar/package.js"), /out\.remindMore = more/);
});
