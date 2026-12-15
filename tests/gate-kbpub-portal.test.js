// KB-LINK2 + KB-PORTAL (Γλαρόλυκοι inbox gl-20261214-kbpub-linking and
// gl-20261214-kbpub-portal-gate, Chris 2026-12-14): typographic quotes fold
// to plain ones, a title links to a card by hand (Publishing's picker,
// publish_link_kanban), the portal finds the title by its link,
// kanban_change_card portal ticks a card for the Author Portal and says at
// which step and for whom, portal_push shows and sends the list, and
// app_summary kanban shows the step columns and ticked cards.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };

const K = require(path.join(__dirname, "..", "publish/kbflow.js"));
const M = require(path.join(__dirname, "..", "kanban/model.js"));
const C = require(path.join(__dirname, "..", "publish/core.js"));
const P = require(path.join(__dirname, "..", "crm/rs.js")).prod;
const G = require(path.join(__dirname, "..", "gate/gate.js"));
const S = require(path.join(__dirname, "..", "assistant/summary.js"));

const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);
function card(id, text, extra) { return Object.assign({ id, text, notes: "", due: null, labels: [], subtasks: [], info: [], mtime: T0, pos: 0 }, extra || {}); }
function col(id, name, cards, ap) { const c = { id, name, mtime: T0, om: T0, pos: 0, cards: cards || [] }; if (ap) c.ap = ap; return c; }
function kanban() {
  return M.canonState({ ver: 5, om: T0, boardDeleted: {}, boards: [{
    id: "books", name: "Βιβλία", archived: false, mtime: T0, om: T0, deleted: {}, labels: [],
    columns: [
      col("wait", "Αναμονή", [card("k0", "Πριν τα βήματα", { ap: 1 })]),
      col("ed", "Επιμέλεια", [card("k1", "Επ’ αυτού"), card("k4", "10 +1 Τραγούδια για το Φθινόπωρο (ψηφιακό βιβλίο)")], { on: 1, n: "Επιμέλεια" }),
      col("lay", "Σελιδοποίηση", [card("k2", "Μποράκια και Θελάκια", { ap: 1 })], { on: 1, n: "Σελίδες" }),
      col("rel", "Κυκλοφορία", [card("k3", "Άλλο", { ap: 1 })], { on: 1, e: 1 }),
      col("arch", "Αρχειοθέτηση", [])
    ] }] }, T0);
}
const crm = { cust: [{ id: "p1", name: "Μαρία" }], rsl: [{ id: "p1", n: ["Maria P."] }], ix: [], tombs: {} };
const shops = [{ id: "s1", name: "Γλαρόλυκοι", site: "glarolykoi.net" }];
function pub(titles) { let d = C.empty(); titles.forEach((t) => { d = C.put(d, "titles", t, T0); }); return d; }

test("fold: typographic apostrophes and quotes are the plain ones, so «Επ' αυτού» links to «Επ’ αυτού»", () => {
  assert.equal(P.fold("Επ’ αυτού"), P.fold("Επ' αυτού"));
  assert.equal(P.fold("«Α» “β” ‘γ’"), P.fold("\"Α\" \"β\" 'γ'"));
  assert.equal(K.fold("Επ‘ αυτού"), K.fold("ΕΠ' ΑΥΤΟΎ"));
  assert.deepEqual(K.autoLinks([{ id: "t1", t: "Επ' αυτού" }], kanban()), [{ id: "t1", kb: { b: "books", c: "k1" } }]);
});

test("near and candidates: near names first (brackets, subtitles, word order), a card held by another title says which", () => {
  assert.equal(K.near("10 +1 Τραγούδια για το Φθινόπωρο", "10 +1 Τραγούδια για το Φθινόπωρο (ψηφιακό βιβλίο)"), 1);
  assert.equal(K.near("Innovative Spacing", "Innovative Spacing: Connecting Education, Engineering and Design"), 1);
  assert.equal(K.near("Θελάκια και Μποράκια", "Μποράκια και Θελάκια"), 1);
  assert.equal(K.near("Κύκλοι στη θάλασσα και άλλες ιστορίες", "Κύκλοι στη θάλασσα"), 1);
  assert.equal(K.near("Μαριώ", "Άμμος"), 0);
  const titles = [{ id: "t1", t: "Θελάκια και Μποράκια" }, { id: "t2", t: "Άλλο", kb: { b: "books", c: "k3" } }];
  const list = K.candidates(titles, kanban(), "t1");
  assert.equal(list[0].c, "k2");
  assert.equal(list[0].near, 1);
  assert.equal(list.find((x) => x.c === "k3").taken, "Άλλο");
  assert.equal(list.length, 5);
});

test("pick: a card by id, key or name; unknown names list near ones", () => {
  const kd = kanban();
  assert.equal(K.pick(kd, "k2").c, "k2");
  assert.equal(K.pick(kd, "μποράκια και θελάκια").c, "k2");
  assert.match(K.pick(kd, "Θελάκια και Μποράκια").err, /Near names: "Μποράκια και Θελάκια"/);
  assert.match(K.pick(kd, "x", "Μουσική").err, /No board with Author Portal steps/);
});

test("publish_link_kanban: links by hand, refuses a card another title holds, unlinks, undo puts it back", () => {
  const kd = kanban();
  const raw = pub([{ id: "t1", t: "Θελάκια και Μποράκια", st: "prod" }, { id: "t2", t: "Άλλο", st: "prod", kb: { b: "books", c: "k3" } }]);
  const r = G.pubLink(C, K, raw, kd, { title: "Θελάκια και Μποράκια", card: "Μποράκια και Θελάκια" }, T0 + 1000);
  assert.ok(r.ok, r.err);
  assert.deepEqual(C.find(r.data, "titles", "t1").kb, { b: "books", c: "k2" });
  assert.equal(r.out.kanban.card, "Μποράκια και Θελάκια");
  assert.deepEqual(r.out.kanban.steps, [{ name: "Επιμέλεια", done: true }, { name: "Σελίδες", done: false }, { name: "Κυκλοφορία", done: false }]);
  const same = G.pubLink(C, K, r.data, kd, { title: "t1", card: "k2" }, T0 + 2000);
  assert.equal(same.data, null);
  assert.equal(same.out.unchanged, true);
  assert.match(G.pubLink(C, K, r.data, kd, { title: "t1", card: "k3" }, T0 + 2000).err, /linked to the title "Άλλο"/);
  const un = G.pubLink(C, K, r.data, kd, { title: "t1", unlink: true }, T0 + 3000);
  assert.deepEqual(C.find(un.data, "titles", "t1").kb, { x: 1 });
  assert.equal(un.out.unlinked, true);
  assert.match(G.pubLink(C, K, r.data, kd, { title: "t1", unlink: true, card: "k2" }, T0).err, /not both/);
  const back = G.pubLinkUndo(C, un.data, un.undo, T0 + 4000);
  assert.equal(back.n, 1);
  assert.deepEqual(C.find(back.data, "titles", "t1").kb, { b: "books", c: "k2" });
  const first = G.pubLinkUndo(C, back.data, r.undo, T0 + 5000);   // changed since: kept
  assert.equal(first.kept, 1);
  assert.match(G.pubLink(C, K, raw, kd, { title: "Nope", card: "k2" }, T0).err, /No Publishing title/);
});

test("the portal finds the Publishing title by its link even when the names differ (authors, release day, products)", () => {
  const kd = kanban();
  const raw = pub([{ id: "t1", t: "Θελάκια και Μποράκια", st: "prod", rel: "2027-01-20", kb: { b: "books", c: "k2" },
                     ppl: [{ n: "Μαρία", r: "a", crm: "p1" }], fmts: [{ id: "f1", k: "pb", wp: { a: "s1", id: 86690 } }] }]);
  const x = P.plan({ kanban: kd, crm, publish: raw, shopId: "s1", firstShopId: "s1", today: "2026-12-14" });
  const w = x.body.works.find((v) => v.id === "k2");
  assert.ok(w, JSON.stringify(x.left));
  assert.equal(w.ben, "Maria P.");
  assert.equal(w.release, "2027-01-20");
  assert.deepEqual(w.products, [86690]);
});

test("kanban_change_card portal: ticks the card (group r), says the step and creators, undo takes it back", () => {
  const kd = kanban();
  const raw = pub([{ id: "t1", t: "Θελάκια", kb: { b: "books", c: "k1" }, ppl: [{ n: "Μαρία", r: "a", crm: "p1" }] }]);
  const r = G.kanbanWrite(M, "change_card", kd, { board: "Βιβλία", card: "k1", portal: true }, T0 + 1000, () => "x");
  assert.ok(r.ok, r.err);
  const c1 = r.data.boards[0].columns[1].cards.find((c) => c.id === "k1");
  assert.equal(c1.ap, 1);
  const pc = G.portalCard(P, { kanban: r.data, crm, publish: raw, shops, today: "2026-12-14" }, "k1", true);
  assert.deepEqual(pc, { shown: true, step: "Επιμέλεια", at: "1/3", creators: ["Maria P."], shop: "Γλαρόλυκοι" });
  assert.match(G.kanbanWrite(M, "change_card", r.data, { board: "Βιβλία", card: "k1", portal: true }, T0 + 2000, () => "x").err, /Nothing to change/);
  assert.match(G.kanbanWrite(M, "change_card", r.data, { board: "Βιβλία", card: "k1", portal: "yes" }, T0 + 2000, () => "x").err, /true or false/);
  const u = G.kanbanUndo(M, r.data, r.undo, T0 + 3000);
  assert.equal(u.n, 1);
  assert.equal(u.data.boards[0].columns[1].cards.find((c) => c.id === "k1").ap, undefined);
});

test("portalCard says why a card does not show: not ticked, before the steps, no creator, at a finish, no shop", () => {
  const env = { kanban: kanban(), crm, publish: pub([]), shops, today: "2026-12-14" };
  assert.equal(G.portalCard(P, env, "k4", false).why, "off");
  assert.equal(G.portalCard(P, env, "k0", true).why, "nostep");
  const nb = G.portalCard(P, env, "k2", true);
  assert.equal(nb.why, "noben");
  assert.equal(nb.step, "Σελίδες");
  assert.match(nb.about, /CRM partner/);
  assert.equal(G.portalCard(P, env, "k3", true).why, "done");
  assert.equal(G.portalCard(P, Object.assign({}, env, { shops: [] }), "k2", true).why, "noshop");
  assert.equal(G.portalCard(P, Object.assign({}, env, { kanban: { boards: [] } }), "k2", true).why, "nosteps");
});

test("portal_push: the dry run lists works and cards left out; sending goes through orosLinks and records what was sent", async () => {
  const raw = pub([{ id: "t1", t: "Μποράκια και Θελάκια", ppl: [{ n: "Μαρία", r: "a", crm: "p1" }] }]);
  const env = { kanban: kanban(), crm, publish: raw, shops, today: "2026-12-14" };
  const calls = [];
  const L = { hasRsKey: () => Promise.resolve(true), statusCode: () => "", call: (id, reqs) => { calls.push([id, reqs]); return Promise.resolve([{ status: 200, data: { saved: 1, skipped: [] } }]); } };
  assert.equal(G.portalNone(P, env), "");
  const dry = await G.portalPush(P, env, L, true);
  assert.equal(calls.length, 0);
  assert.equal(dry.shops[0].status, "would send");
  assert.deepEqual(dry.shops[0].works, [{ title: "Μποράκια και Θελάκια", creator: "Maria P.", step: "Σελίδες" }]);
  assert.deepEqual(dry.shops[0].left.map((l) => [l.title, l.why]).sort(), [["Άλλο", "done"], ["Πριν τα βήματα", "nostep"]]);
  const sent = await G.portalPush(P, env, L, false);
  assert.equal(sent.shops[0].status, "sent");
  assert.equal(calls[0][1][0].path, "/rs/production");
  assert.equal(calls[0][1][0].body.v, 2);
  assert.equal(JSON.parse(store["oros-crm-prod-sent"]).s1, P.sentKey(calls[0][1][0].body));
  assert.equal((await G.portalPush(P, env, L, true)).shops[0].status, "already sent");
  const nokey = await G.portalPush(P, env, Object.assign({}, L, { hasRsKey: () => Promise.resolve(false) }), false);
  assert.equal(nokey.shops[0].status, "nokey");
  const old = await G.portalPush(P, env, Object.assign({}, L, { statusCode: () => "bad", call: () => Promise.resolve([{ status: 400 }]) }), false);
  assert.equal(old.shops[0].status, "failed");
  assert.match(old.shops[0].about, /1\.21\.0/);
  assert.match(G.portalNone(P, Object.assign({}, env, { shops: [] })), /No shop/);
});

test("app_summary kanban: step columns say portal_step, ticked cards say portal", () => {
  const kd = kanban();
  const one = S.kanbanBoards(kd, { board: "Βιβλία", today: "2026-12-14" });
  const cols = one.boards[0].columns;
  assert.equal(cols[0].portal_step, undefined);
  assert.deepEqual(cols[1].portal_step, { step: true });
  assert.deepEqual(cols[2].portal_step, { step: true, name: "Σελίδες" });
  assert.deepEqual(cols[3].portal_step, { step: true, finish: true });
  assert.equal(one.items.find((i) => i.title === "Μποράκια και Θελάκια").portal, true);
  assert.equal(one.items.find((i) => i.title === "Επ’ αυτού").portal, undefined);
  const list = S.kanbanBoards(kd, { boardsOnly: true });
  assert.deepEqual(list.boards[0].columns[3].portal_step, { step: true, finish: true });
});

test("a queued link or portal tick waits for an orOS that knows it (TOOL_MV)", async () => {
  const G = await import(path.join(__dirname, "..", "relay/gate.js"));
  assert.equal(G.minVer("publish_link_kanban", { title: "a", card: "b" }), 103900);
  assert.equal(G.minVer("portal_push", {}), 103900);
  assert.equal(G.minVer("kanban_change_card", { card: "k1", portal: true }), 103900);
  assert.equal(G.minVer("kanban_change_card", { card: "k1", portal: false }), 103900);
  assert.equal(G.minVer("kanban_change_card", { card: "k1", title: "x" }), 0);
});
