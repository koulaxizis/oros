// Πίνακας W27 (BR-TODAY-41): charts.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const L = require("../today/layout.js");
const js = read("today/today.js"), de = read("i18n/de/today.js");

test("the chart widgets, their tabs, the default and the one-time join", () => {
  ["flow", "owed", "titles"].forEach((id) => assert.ok(L.WIDGETS[id], id));
  const d = L.ids(L.defaults());
  assert.ok(d.indexOf("flow") > d.indexOf("kpi") && d.indexOf("titles") > d.indexOf("owed"));
  assert.ok(L.inTab("flow", "money") && L.inTab("owed", "money") && L.inTab("titles", "shop"));
  assert.ok(!L.inTab("flow", "shop") && !L.inTab("titles", "money"));
  const j = L.withNew({ v: 3, items: [{ id: "attn", size: "F" }, { id: "kpi", size: "F" }, { id: "clock", size: "S" }] }, ["flow", "owed", "titles"], ["kpi", "attn"]);
  assert.deepEqual(L.ids(j), ["attn", "kpi", "flow", "owed", "titles", "clock"]);
  assert.deepEqual(L.ids(L.withNew(j, ["flow"], ["kpi"])), L.ids(j), "never twice");
  assert.deepEqual(L.ids(L.withNew({ v: 3, items: [{ id: "clock", size: "S" }] }, ["owed"], ["kpi"])), ["owed", "clock"]);
  assert.match(js, /if \(localStorage\.getItem\("oros-today-charts"\)\) return;/);
});

test("charts are built node by node and amounts go through Hide amounts", () => {
  assert.match(js, /function svgEl\(tag, attrs\) \{\n    var n = document\.createElementNS\(NS, tag\);/);
  const body = js.slice(js.indexOf("function flowWidget"), js.indexOf("var CASH_DAYS"));
  assert.ok(body.indexOf("innerHTML") < 0, "no markup in the charts");
  assert.ok(body.indexOf("cashMoney(") > 0);
  assert.ok(!/\$\{|\.toFixed\(2\) \+ " "/.test(body), "no own money format");
  assert.match(js, /if \(id === "flow"\) return flowWidget\(it, res\);/);
  assert.match(js, /\["kpi", "flow", "owed", "titles", "tips", "cats", "plan", "clients", "week", "goals", "daily", "returns", "coupons", "carts"\]\.some/);
  assert.match(js, /class", "cash-low"/);
});

test("strings in EN, EL and DE", () => {
  ["w.flow", "d.flow", "fl.in", "fl.out", "fl.net", "fl.avg", "fl.aria", "w.owed", "d.owed", "ow.total", "ow.due", "ow.a", "ow.b", "ow.c",
   "ow.nothing", "ow.iowe", "ow.bills", "ow.creators", "w.titles", "d.titles", "ti.month", "ti.q", "ti.aria"].forEach((k) => {
    assert.strictEqual(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '"') >= 0, k + " DE");
  });
});
