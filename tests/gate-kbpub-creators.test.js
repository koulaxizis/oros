// KB-CREATORS (Γλαρόλυκοι inbox gl-20261215-portal-creators, Chris
// 2026-12-15): portal_push left all 11 ticked cards out with «noben»
// although their authors are CRM partners with a Revenue Splitter name.
// The portal now also finds a title's author through the partner's link
// to that name (CRM's own rule, crm/links.js pubTitles), a link to a shop
// no longer in Connected services counts for the first shop, and a card
// left out says which creator check failed and which partners it found.
// app_summary crm partner lists the partner's Revenue Splitter names.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };

const M = require(path.join(__dirname, "..", "kanban/model.js"));
const C = require(path.join(__dirname, "..", "publish/core.js"));
const P = require(path.join(__dirname, "..", "crm/rs.js")).prod;
const CC = require(path.join(__dirname, "..", "crm/core.js"));
const G = require(path.join(__dirname, "..", "gate/gate.js"));
const S = require(path.join(__dirname, "..", "assistant/summary.js"));

const T0 = Date.UTC(2026, 11, 15, 10, 0, 0);
function card(id, text, extra) { return Object.assign({ id, text, notes: "", due: null, labels: [], subtasks: [], info: [], mtime: T0, pos: 0 }, extra || {}); }
function col(id, name, cards, ap) { const c = { id, name, mtime: T0, om: T0, pos: 0, cards: cards || [] }; if (ap) c.ap = ap; return c; }
function kanban() {
  return M.canonState({ ver: 5, om: T0, boardDeleted: {}, boards: [{
    id: "books", name: "Βιβλία", archived: false, mtime: T0, om: T0, deleted: {}, labels: [],
    columns: [
      col("ed", "Επιμέλεια", [card("k1", "Μαριώ", { ap: 1 }), card("k2", "Μη με ξεχάσεις", { ap: 1 }), card("k3", "Νύμφες", { ap: 1 })], { on: 1, n: "Επιμέλεια" }),
      col("rel", "Κυκλοφορία", [], { on: 1, e: 1 })
    ] }] }, T0);
}
function pub() {
  let d = C.empty();
  [{ id: "t1", t: "Μαριώ", st: "idea", ppl: [{ n: "Σακελλάρης Καμπούρης", r: "a" }] },
   { id: "t2", t: "Μη με ξεχάσεις", st: "idea", ppl: [{ n: "Μαρία Διακάκη", r: "a" }] },
   { id: "t3", t: "Νύμφες", st: "idea", ppl: [{ n: "Κάποιος Άλλος", r: "a" }] }].forEach((t) => { d = C.put(d, "titles", t, T0); });
  return d;
}
// Καμπούρης: linked to the Publishing name (pt.ln "pub:"), RS name for a shop id that is gone.
// Διακάκη: linked by name, no RS name. Nobody for «Νύμφες».
const crm = {
  cust: [{ id: "p1", name: "Σακελλάρης Καμπούρης", alias: "Lykavgi" }, { id: "p2", name: "Μαρία Διακάκη" }],
  pt: [{ id: "p1", m: T0, ln: [CC.pubKey("Σακελλάρης Καμπούρης")] }, { id: "p2", m: T0, ln: [CC.pubKey("Μαρία Διακάκη")] }],
  rsl: [{ id: "p1", m: T0, a: "old-shop", n: ["Σακελλάρης Καμπούρης"] }], ix: [], tombs: {}
};
const shops = [{ id: "s1", name: "Γλαρόλυκοι", site: "glarolykoi.net" }];

test("pubKeyOf is CRM's own key for a Publishing name", () => {
  ["Σακελλάρης Καμπούρης", "  Μαρία   Διακάκη ", "ΕΛΈΝΗ"].forEach((n) => assert.equal(P.pubKeyOf(n), CC.pubKey(n)));
});

test("rsShopOf: a shop still there stays, a shop gone (or none) counts for the first", () => {
  assert.equal(P.rsShopOf({ a: "s2" }, ["s1", "s2"], "s1"), "s2");
  assert.equal(P.rsShopOf({ a: "old" }, ["s1", "s2"], "s1"), "s1");
  assert.equal(P.rsShopOf({}, ["s1"], "s1"), "s1");
  assert.equal(P.rsShopOf({ a: "old" }, undefined, "s1"), "old");   // no list given: as before
});

test("the portal finds the author through the partner's name link, the old shop id counts for the first, and says why the others stay out", () => {
  const x = P.plan({ kanban: kanban(), crm, publish: pub(), shopId: "s1", firstShopId: "s1", shopIds: ["s1"], today: "2026-12-15" });
  const w = x.body.works.find((v) => v.id === "k1");
  assert.ok(w, JSON.stringify(x.left));
  assert.equal(w.ben, "Σακελλάρης Καμπούρης");
  const k2 = x.left.find((l) => l.card === "k2"), k3 = x.left.find((l) => l.card === "k3");
  assert.deepEqual([k2.why, k2.miss, k2.partners], ["noben", "noname", ["Μαρία Διακάκη"]]);
  assert.deepEqual([k3.why, k3.miss, k3.partners], ["noben", "nopartner", []]);
  // without the list of shops the old id stays another shop's: said so
  const y = P.plan({ kanban: kanban(), crm, publish: pub(), shopId: "s1", firstShopId: "s1", today: "2026-12-15" });
  const k1 = y.left.find((l) => l.card === "k1");
  assert.deepEqual([k1.why, k1.miss, k1.partners], ["noben", "othershop", ["Σακελλάρης Καμπούρης (Lykavgi)"]]);
});

test("portal_push dry run and the card echo carry the failed check and the partners", async () => {
  const env = { kanban: kanban(), crm, publish: pub(), shops, today: "2026-12-15" };
  assert.deepEqual(G.portalShops(crm, shops).map((s) => s.id), ["s1"]);   // the old shop id counts for the first
  const d = await G.portalPush(P, env, null, true);
  const sh = d.shops[0];
  assert.deepEqual(sh.works.map((w) => w.creator), ["Σακελλάρης Καμπούρης"]);
  const l2 = sh.left.find((l) => l.title === "Μη με ξεχάσεις");
  assert.equal(l2.check, "noname");
  assert.deepEqual(l2.partners, ["Μαρία Διακάκη"]);
  assert.match(l2.about, /rs_beneficiary/);
  assert.equal(sh.left.find((l) => l.title === "Νύμφες").check, "nopartner");
  const pc = G.portalCard(P, env, "k2", true);
  assert.equal(pc.shown, false);
  assert.equal(pc.check, "noname");
});

test("app_summary crm partner lists the Revenue Splitter names (shop \"\" = the first)", () => {
  const data = CC.norm({ cust: [{ id: "cust001", name: "Σακελλάρης Καμπούρης", m: 1 }, { id: "cust002", name: "Μαρία Διακάκη", m: 1 }],
                         rsl: [{ id: "cust001", m: 1, a: "s1", n: ["Σακελλάρης Καμπούρης"] }] });
  assert.deepEqual(S.crmPartner(CC, data, "Καμπούρης", "2026-12-15", null).rs_names, [{ name: "Σακελλάρης Καμπούρης", shop: "s1" }]);
  assert.deepEqual(S.crmPartner(CC, data, "Διακάκη", "2026-12-15", null).rs_names, []);
});
