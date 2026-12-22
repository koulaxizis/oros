// BYHAND-1 (ΑΥΤ-4, Chris 2026-12-21): every shop job of the Assistant and
// orOS Gate has a form in Shop › Change (shop/change.js). It plans with
// the Assistant's own rules (assistant/shop.js), shows every change
// before → after and sends it only on Apply, after reading the shop again
// (nothing goes when it changed in between), never deletes, and puts the
// shop's answers in as text only. Strings in English, Greek and German.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const SRC = read("shop/change.js"), APP = read("shop/app.js");

function mod() {
  const w = {};
  new Function("window", "document", SRC)(w, {});
  return w.ShopChange;
}

test("a form for each shop job, the Assistant's rules, three languages", () => {
  const M = mod();
  assert.deepEqual(M.KINDS, ["product", "text", "draft", "orders", "sales", "coupons"]);
  const ks = Object.keys(M.STR.en).sort();
  assert.deepEqual(Object.keys(M.STR.el).sort(), ks);
  // German lives in the shop pack (i18n/de/shop.js), like the rest of the app.
  let de = null;
  new Function("orosPack", read("i18n/de/shop.js"))((c, a, tbl) => { de = tbl; });
  ks.forEach((k) => assert.ok(typeof de[k] === "string" && de[k].trim(), "de: " + k));
  ["normArgs", "plan", "putReq", "textArgs", "textPlan", "textPutReq", "draftPlan", "draftReq", "ordersArgs", "ordersReq",
   "orderPlan", "orderPutReq", "orderNoteReq", "salesArgs", "salesReqs", "salesView", "couponReq", "couponsPlan", "couponsReq"]
    .forEach((f) => assert.match(SRC, new RegExp("S\\." + f + "\\("), f));
  // every t("…") key exists
  [...SRC.matchAll(/\bt\("([a-z]+\.[a-zA-Z_.-]*[a-zA-Z_-])"/g)].forEach((m) => assert.ok(M.STR.en[m[1]], m[1]));
});

test("changes go on Apply only, after the shop is read again; never a delete", () => {
  assert.ok(!/m: "DELETE"|"DELETE"/.test(SRC));
  assert.match(SRC, /function applyProduct\(\)[\s\S]*?fresh\(r\.t\)[\s\S]*?JSON\.stringify\(p2\.rows\) !== JSON\.stringify\(r\.rows\)[\s\S]*?throw \{ msg: t\("ch\.moved"\) \}/);
  assert.match(SRC, /function applyText\(\)[\s\S]*?S\.productReq\(id\)[\s\S]*?ch\.moved/);
  assert.match(SRC, /function applyOrder\(\)[\s\S]*?now\.status !== o\.status[\s\S]*?ch\.moved/);
  // PUT/POST requests are only built inside Apply handlers
  const confirmCalls = (SRC.match(/confirm\(host,/g) || []).length;
  assert.equal(confirmCalls, 5 + 1);   // product, text, draft, order, coupon + the function itself
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(SRC));
});

test("Shop shows the Change tab and loads it on first open", () => {
  assert.match(APP, /var tabs = \(e \? C\.tabs\(e\) : \[\]\)\.concat\(\["change"\]\)/);
  assert.match(APP, /script\("\.\.\/assistant\/shop\.js"\)/);
  assert.match(APP, /script\("change\.js"\)/);
  assert.ok(!read("shop/index.html").includes("change.js"));
  assert.ok(APP.split('"tab.change":').length === 3 && read("i18n/de/shop.js").includes('"tab.change":'));
});
