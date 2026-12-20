// Πίνακας W22 (BR-TODAY-37): tabs over the Dashboard.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const S = require("../today/signal.js");
const area = (app) => (Object.prototype.hasOwnProperty.call(S.APP_AREA, app) ? S.APP_AREA[app] : "");

test("tabs and their order", () => {
  assert.deepStrictEqual(L.TAB_IDS, ["all", "money", "work", "shop", "life"]);
  assert.strictEqual(L.normTab("money"), "money");
  assert.strictEqual(L.normTab("nope"), "all");
  assert.strictEqual(L.normTab(null), "all");
});

test("which widgets a tab keeps", () => {
  ["cmd", "attn", "top", "overdue", "today", "soon", "ask"].forEach((id) => L.TAB_IDS.forEach((t) => assert.ok(L.inTab(id, t), id + " in " + t)));
  assert.ok(L.inTab("cash", "money"));
  assert.ok(!L.inTab("cash", "work"));
  assert.ok(L.inTab("todos", "work"));
  assert.ok(L.inTab("water", "life"));
  assert.ok(!L.inTab("tips", "money"));
  assert.ok(L.inTab("tips", "all"));
  assert.ok(!L.inTab("clock", "life"));
  assert.ok(L.inTab("x:glarolykoi.net:sales", "shop"));
  assert.ok(!L.inTab("x:glarolykoi.net:sales", "money"));
  assert.ok(!L.inTab("unknown", "work"));
});

test("areas per tab; no area counts as Work", () => {
  assert.ok(L.areaInTab("money", "money"));
  assert.ok(!L.areaInTab("money", "work"));
  assert.ok(L.areaInTab("", "work"));
  assert.ok(L.areaInTab(undefined, "work"));
  assert.ok(!L.areaInTab(undefined, "shop"));
  assert.ok(L.areaInTab("health", "life"));
  assert.ok(L.areaInTab("anything", "all"));
});

test("partsInTab keeps only the tab's rows and drops empty parts", () => {
  const parts = {
    overdue: [{ late: true, rows: [{ app: "budget" }, { app: "crm" }], more: 2 }],
    today: [{ today: true, rows: [{ app: "shop" }] }]
  };
  const m = L.partsInTab(parts, "money", area);
  assert.strictEqual(m.overdue.length, 1);
  assert.deepStrictEqual(m.overdue[0].rows, [{ app: "budget" }]);
  assert.strictEqual(m.overdue[0].more, 0);
  assert.strictEqual(m.overdue[0].late, true);
  assert.deepStrictEqual(m.today, []);
  assert.strictEqual(parts.overdue[0].rows.length, 2, "the original is untouched");
  assert.strictEqual(L.partsInTab(parts, "all", area), parts);
});

test("the Dashboard draws the bar and filters Attention", () => {
  const js = fs.readFileSync(path.join(__dirname, "..", "today", "today.js"), "utf8");
  const at = fs.readFileSync(path.join(__dirname, "..", "today", "attn.js"), "utf8");
  const de = fs.readFileSync(path.join(__dirname, "..", "i18n", "de", "today.js"), "utf8");
  assert.match(js, /var TAB_KEY = "oros-today-tab";/);
  assert.match(js, /bar\.setAttribute\("role", "tablist"\)/);
  assert.match(js, /L\.partsInTab\(L\.distribute\(res\.groups, on\), lens\(\), areaOf\)/);
  assert.match(js, /if \(!L\.inTab\(it\.id, lens\(\)\)\) return;/);
  assert.match(at, /S\.rank\(inTab\(ctx, \[own\]\.concat\(feedItems\(ctx\)\)\), state, today\)/);
  assert.match(at, /counts: counts/);
  ["tab.bar", "tab.all", "tab.money", "tab.work", "tab.shop", "tab.life", "tab.empty", "tab.n"].forEach((k) => {
    assert.ok(js.split('"' + k + '": "').length === 3, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '"') >= 0, k + " DE");
  });
});
