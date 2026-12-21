// Πίνακας proposal 11 (BR-TODAY-61): per-card settings.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("only the listed keys and values stay on a card", () => {
  const l = L.norm({ v: 3, items: [
    { id: "kpi", size: "F", o: { per: "q", evil: "<b>" } },
    { id: "flow", size: "L", o: { per: "nope", ly: "off" } },
    { id: "cash", size: "L", o: { days: 60 } },
    { id: "titles", size: "M", o: "x" },
    { id: "agenda", size: "M", o: { per: "q" } }
  ] });
  const by = Object.fromEntries(l.items.map((x) => [x.id, x]));
  assert.deepEqual(by.kpi.o, { per: "q" });
  assert.deepEqual(by.flow.o, { ly: "off" });
  assert.equal(by.cash.o, undefined, "a number is not one of the strings");
  assert.equal(by.titles.o, undefined);
  assert.equal(by.agenda.o, undefined, "a card without settings keeps none");
});

test("setOpt sets, clears and survives norm", () => {
  let l = L.norm({ v: 3, items: [{ id: "flow", size: "L" }, { id: "cash", size: "L" }] });
  l = L.setOpt(l, "flow", "per", "ytd");
  l = L.setOpt(l, "flow", "ly", "off");
  l = L.setOpt(l, "cash", "days", "90");
  l = L.setOpt(l, "cash", "days", "1000");
  const f = l.items.find((x) => x.id === "flow"), c = l.items.find((x) => x.id === "cash");
  assert.equal(L.opt(f, "per"), "ytd");
  assert.equal(L.opt(f, "ly"), "off");
  assert.equal(L.opt(c, "days"), "", "a value not listed clears the key");
  l = L.setOpt(l, "flow", "per", "");
  l = L.setOpt(l, "flow", "ly", "");
  assert.equal(l.items.find((x) => x.id === "flow").o, undefined);
  const again = L.parse(JSON.stringify(L.setOpt(l, "flow", "per", "q")));
  assert.equal(L.opt(again.items.find((x) => x.id === "flow"), "per"), "q");
  assert.equal(L.opt(null, "per"), "");
});

test("the widgets read their own settings", () => {
  const tj = read("today/today.js");
  assert.match(tj, /function perOf\(it\) \{ return L\.opt\(it, "per"\) \|\| period; \}/);
  assert.match(tj, /kpiTiles\(r, perOf\(it\)\)/);
  assert.match(tj, /L\.opt\(it, "ly"\) !== "off"/);
  assert.match(tj, /H\.cash\(days\)/);
  assert.match(tj, /\+L\.opt\(it, "rows"\)/);
  assert.match(tj, /if \(own\) \{ if \(v !== cur\) \{ setLayout\(L\.setOpt\(layout, it\.id, "per", v\)\)/);
  // the strings in EN, EL and DE
  const de = read("i18n/de/today.js");
  ["w.cashN", "op.per", "op.ly", "op.days", "op.rows", "op.follow", "op.show", "op.hide", "op.auto", "e.opt"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
});
