// Πίνακας proposal 13 (BR-TODAY-68): your own tabs, with the cards you want.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("own tabs: add, rename, members, remove; ids p1..p8, first free", () => {
  let r = L.addOwnTab(null, "  Εκδόσεις ", "kpi");
  assert.deepEqual(r, { o: { tabs: [{ id: "p1", name: "Εκδόσεις", ids: ["kpi"] }] }, id: "p1" });
  assert.equal(L.addOwnTab(r.o, "   "), null, "a name is needed");
  let o = L.setOwnMember(r.o, "p1", "glance", true);
  o = L.setOwnMember(o, "p1", "nope", true);           // unknown cards never join
  o = L.setOwnMember(o, "p1", "u:3", true);            // own cards can
  assert.deepEqual(L.ownTab(o, "p1").ids, ["kpi", "glance", "u:3"]);
  assert.ok(L.ownHas(o, "p1", "glance") && !L.ownHas(o, "p2", "glance"));
  o = L.setOwnMember(o, "p1", "kpi", false);
  assert.deepEqual(L.ownTab(o, "p1").ids, ["glance", "u:3"]);
  o = L.renameOwnTab(o, "p1", "Ήχος");
  o = L.renameOwnTab(o, "p1", "");                     // an empty name keeps the old one
  assert.equal(L.ownTab(o, "p1").name, "Ήχος");
  o = L.addOwnTab(o, "Δεύτερη").o;
  o = L.removeOwnTab(o, "p1");
  assert.equal(L.addOwnTab(o, "Τρίτη").id, "p1");
  for (let i = 0; i < 7; i++) o = L.addOwnTab(o, "t" + i).o;
  assert.equal(L.normOwn(o).tabs.length, L.OWN_MAX);
  assert.equal(L.addOwnTab(o, "one more"), null);
});

test("normOwn drops what is not valid", () => {
  const n = L.normOwn({ tabs: [{ id: "p1", name: "A", ids: ["kpi", "kpi", 3, "<b>"] }, { id: "p1", name: "dup" }, { id: "p9", name: "B" },
    { id: "p2", name: "" }, { id: "p3", name: "x\u202eevil", ids: "kpi" }, null] });
  assert.deepEqual(n, { tabs: [{ id: "p1", name: "A", ids: ["kpi"] }, { id: "p3", name: "x evil", ids: [] }] });
  assert.deepEqual(L.normOwn("junk"), { tabs: [] });
  assert.ok(L.isOwnTab("p8") && !L.isOwnTab("p0") && !L.isOwnTab("money"));
});

test("the Dashboard: own tabs in the bar, cards by membership, lists unfiltered, device-local", () => {
  const tj = read("today/today.js");
  assert.match(tj, /var OWN_KEY = "oros-today-tabs";/);
  assert.match(tj, /function inLens\(id\) \{ var l = lens\(\); return L\.isOwnTab\(l\) \? L\.ownHas\(own, l, id\) : L\.inTab\(id, l\); \}/);
  assert.match(tj, /function rowLens\(\) \{ var l = lens\(\); return L\.isOwnTab\(l\) \? "all" : l; \}/);
  assert.match(tj, /if \(!inLens\(it\.id\)\) return;/);
  assert.match(tj, /L\.partsInTab\(L\.distribute\(res\.groups, on\), rowLens\(\), areaOf\)/);
  assert.match(tj, /var ids = L\.TAB_IDS\.concat\(own\.tabs\.map/);
  assert.match(tj, /el\("span", "tab-name", mine \? mine\.name : t\("tab\." \+ id\)\)/);   // textContent, never markup
  assert.match(tj, /smallCheck\(t\("ot\.in", \{ t: x\.name \}\), L\.ownHas\(own, x\.id, it\.id\)/);
  assert.match(tj, /if \(L\.isOwnTab\(tab\) && !L\.ownTab\(own, tab\)\) setTab\("all"\);/);
  assert.doesNotMatch(tj, /L\.inTab\([^)]*lens\(\)\)/, "every card check goes through inLens");
});

test("strings in EN, EL and DE; help; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["ot.title", "ot.hint", "ot.name", "ot.n", "ot.del", "ot.deleted", "ot.full", "ot.ph", "ot.new", "ot.add", "ot.added", "ot.in", "ot.empty"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Your tabs`/);
  assert.match(read("today/help.el.txt"), /`Οι καρτέλες σου`/);
  assert.match(read("i18n/de/help/today.txt"), /`Deine Tabs`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-68 · Πίνακας proposal 13/);
});

test("the settings dialog's pane is setPane, so the tab bar's setTab stays a function", () => {
  const tj = read("today/today.js");
  assert.doesNotMatch(tj, /\bsetTab\s*=/, "nothing overwrites setTab()");
  assert.match(tj, /var setPane = "gen";/);
  assert.equal((tj.match(/function setTab\(/g) || []).length, 1);
});
