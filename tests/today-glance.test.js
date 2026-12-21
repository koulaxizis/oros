// Πίνακας proposal 9 (BR-TODAY-65): the week at a glance, with drag.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function slice(src, start, end) {
  const i = src.indexOf(start), j = src.indexOf(end, i + 1);
  assert.ok(i > 0 && j > i, start);
  return src.slice(i, j);
}

test("the widget is on the board: sizes, profiles, tabs, joins once", () => {
  assert.deepEqual(L.WIDGETS.glance.sizes, ["M", "L", "F"]);
  assert.equal(L.WIDGETS.glance.def, "F");
  ["all", "freelancer", "creator", "student"].forEach((p) => {
    const l = L.PROFILES[p];
    assert.equal(l.indexOf("glance"), l.indexOf("agenda") + 1, p);
  });
  assert.ok(L.inTab("glance", "work") && L.inTab("glance", "life"));
  assert.ok(!L.inTab("glance", "money"));
  const tj = read("today/today.js");
  assert.match(tj, /localStorage\.getItem\("oros-today-glance"\)/);
  assert.match(tj, /L\.withNew\(layout, \["glance"\], \["agenda"/);
  assert.match(tj, /if \(id === "glance"\) return glanceWidget\(it, res\);/);
  assert.match(tj, /glanceLoad\(res\);/);
});

test("only to-dos and own non-repeating events move, and only through their apps", () => {
  const tj = read("today/today.js");
  const f = new Function(slice(tj, "  function glanceMove(r) {", "\n  function glanceLabel") + "\nreturn glanceMove;")();
  const td = f({ app: "todo", kind: "task", target: { list: "l1", item: "t9" } });
  assert.equal(td.k, "later");
  assert.equal(td.app, "todo");
  assert.deepEqual(td.to("2026-12-24"), { later: { list: "l1", item: "t9", to: "2026-12-24" } });
  const pp = { k: "postpone", target: { postpone: { ev: "e1", date: "2026-12-22" } } };
  const ev = f({ app: "calendar", kind: "event", acts: [{ k: "route", target: {} }, pp] });
  assert.equal(ev.k, "postpone");
  assert.deepEqual(ev.to("2026-12-26"), { postpone: { ev: "e1", date: "2026-12-22", to: "2026-12-26" } });
  assert.deepEqual(pp.target.postpone, { ev: "e1", date: "2026-12-22" });           // the row's own act stays as it is
  assert.equal(f({ app: "calendar", kind: "event", acts: [] }), null);                // repeating or shared: no postpone act
  assert.equal(f({ app: "kanban", kind: "task", target: { board: "b" } }), null);
  assert.equal(f({ app: "todo", kind: "task", target: null }), null);
});

test("the widget writes nothing: no storage, no innerHTML, no fetch, acts through the host", () => {
  const tj = read("today/today.js");
  const w = slice(tj, "  // ---------- Πίνακας proposal 9 (BR-TODAY-65)", "  // ---------- Πίνακας proposal 12 (BR-TODAY-66)");
  assert.doesNotMatch(w, /localStorage|sessionStorage|innerHTML|fetch\(/);
  assert.match(w, /H\.act\(\{ k: m\.k, app: m\.app, target: m\.to\(d\) \}\)/);
  assert.match(w, /if \(!m \|\| !H \|\| !d \|\| d === r\.due\) return;/);
  assert.match(w, /aria-keyshortcuts", "Alt\+ArrowLeft Alt\+ArrowRight"/);
  assert.match(w, /\{ passive: false \}/);
  assert.match(w, /H\.open\(r\.app, r\.target\)/);
});

test("host days(n): the summary's rows from today to n days on, late tasks under today", () => {
  const h = read("today/host.js");
  const d = slice(h, "  function days(n) {", "\n  // Πίνακας W9 (BR-TODAY-30)");
  assert.match(d, /Math\.max\(1, Math\.min\(14,/);
  assert.match(d, /r\.kind === "info" \|\| !r\.due \|\| r\.due > last/);
  assert.match(d, /r\.due >= today \|\| r\.kind === "task"/);
  assert.match(h, /days: days,/);
});

test("To-Do and Calendar take the new day, from today on", () => {
  const td = read("todo/todo.js");
  const lf = slice(td, "  function laterFromToday(d) {", "\n  window.__orosOpenAt = openSearchTarget;");
  assert.match(lf, /d\.to >= todayISO\(\)/);
  assert.match(lf, /dateToISO\(isoToDate\(d\.to\)\) === d\.to/);           // a real date only
  assert.match(lf, /if \(to\) next = to;/);
  assert.match(lf, /touchField\(item, "due"\)/);
  assert.match(lf, /undoFn = function/);
  assert.match(td, /"toast\.laterTo": "Moved to \{d\}: \{t\}"/);
  assert.match(td, /"toast\.laterTo": "Μεταφέρθηκε για \{d\}: \{t\}"/);
  assert.match(read("i18n/de/todo.js"), /"toast\.laterTo":/);
  const cal = read("calendar/calendar.js");
  assert.match(cal, /pp\.to >= todayYMD\(\) && dAdd\(pp\.to, 0\) === pp\.to/);
  assert.match(cal, /by = laterTo \? Math\.round\(\(dparse\(laterTo\) - dparse\(ev\.date\)\) \/ 86400000\) : 1/);
  assert.match(cal, /\$\("ev-date-end"\)\.value = span \? dAdd\(ev\.date, by \+ span\) : ""/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.glance", "d.glance", "wg.today", "wg.tomorrow", "wg.late", "wg.none", "wg.more", "wg.moreN", "wg.hint", "wg.moveKey", "wg.moved", "wg.wait"].forEach((k) => {
    const n = tj.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Week at a glance`/);
  assert.match(read("today/help.el.txt"), /`Η εβδομάδα με μια ματιά`/);
  assert.match(read("i18n/de/help/today.txt"), /`Die Woche auf einen Blick`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-65 · Πίνακας proposal 9/);
});
