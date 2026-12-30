// BR-TODAY-95 (Chris 2026-12-27 16:20Z): the Village is a look of the
// Dashboard (today/vskin.js): the same cards (OrosTodayCards), the map,
// seasons and holidays, day and night, the square's clock, the
// headquarters by wing, and the business wing named for any user.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const V = require("../today/vskin.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Orthodox Easter and the Greek holidays", () => {
  assert.equal(V.easter(2025), "2025-04-20");
  assert.equal(V.easter(2026), "2026-04-12");
  assert.equal(V.easter(2027), "2027-05-02");
  const h = Object.fromEntries(V.holidays(2026).map(([d, k]) => [k, d]));
  assert.equal(h.cleanmon, "2026-02-23");
  assert.equal(h.goodfri, "2026-04-10");
  assert.equal(h.spirit, "2026-06-01");
  assert.equal(h.xmas, "2026-12-25");
});

test("season chips: Christmas, the holiday today, the next one within a week", () => {
  const P = (y, m, d) => V.parts(new Date(y, m - 1, d, 12, 0));
  let s = V.seasonOf(P(2026, 12, 20), true);
  assert.equal(s.season, "xmas");
  assert.ok(s.xmas);
  assert.deepEqual(s.chips[0], { k: "sn.toXmas", n: 5 });
  assert.deepEqual(s.chips[1], { k: "sn.next", h: "xmas", iso: "2026-12-25" });
  s = V.seasonOf(P(2026, 12, 25), true);
  assert.deepEqual(s.chips, [{ k: "sn.xmas" }, { k: "sn.off", h: "xmas" }]);
  s = V.seasonOf(P(2026, 12, 25), false);
  assert.equal(s.season, "");
  assert.equal(s.xmas, false);
  assert.deepEqual(s.chips, [{ k: "sn.off", h: "xmas" }], "the holiday sign stays without decorations");
  assert.equal(V.seasonOf(P(2026, 10, 2), true).season, "autumn");
  assert.equal(V.seasonOf(P(2026, 4, 9), true).season, "easter");
});

test("night: outside the working hours and at the weekend, only when on", () => {
  const c = V.clean({});
  const at = (d, h) => V.parts(new Date(2026, 11, d, h, 0));   // 28 Dec 2026 is a Monday
  assert.equal(V.nightOf(c, at(28, 10)), false);
  assert.equal(V.nightOf(c, at(28, 19)), true);
  assert.equal(V.nightOf(c, at(27, 11)), true, "Sunday");
  assert.equal(V.nightOf(V.clean({ night: false }), at(28, 19)), false);
  assert.equal(V.nightOf(V.clean({ from: "10:00", to: "08:00" }), at(28, 23)), false, "a backwards day is no night");
});

test("settings are cleaned; the business name is trimmed and has no control characters", () => {
  assert.deepEqual(V.clean(null), { decor: true, night: true, life: true, from: "09:00", to: "18:00", biz: "" });
  const c = V.clean({ decor: false, from: "25:00", to: "17:30", biz: "  Αρτοποιείο\n Νίκου " + "x".repeat(80) });
  assert.equal(c.decor, false);
  assert.equal(c.from, "09:00");
  assert.equal(c.to, "17:30");
  assert.equal(c.biz.length, 60);
  assert.ok(!/\n/.test(c.biz));
});

test("the business wing: setting, else the shop, else the office with roles, else the default", () => {
  const off = [{ p: "lexifly", name: "Lexifly", roles: [] }, { p: "glarolykoi", name: "Γλαρόλυκοι", roles: [{ id: "iris" }] }];
  assert.equal(V.bizName({ biz: "Mine" }, "shop.example", off), "Mine");
  assert.equal(V.bizName({ biz: "" }, "https://shop.example", off), "shop.example");
  assert.equal(V.bizName({ biz: "" }, "", off), "Γλαρόλυκοι");
  assert.equal(V.bizName({ biz: "" }, "", [{ p: "lexifly", name: "Lexifly" }]), "");
});

test("the square's clock: next 24 hours, an hour back, busy when three are close", () => {
  const now = Date.UTC(2026, 11, 27, 12);
  const R = (h, name) => ({ name, next: now + h * 36e5 });
  const off = [{ p: "a", name: "A", routines: [R(1, "x"), R(1.2, "y"), R(1.4, "z"), R(-2, "old"), R(25, "far"), R(5, "w")] }, { p: "b", routines: [{ name: "n" }] }];
  const L2 = V.clock(off, now);
  assert.deepEqual(L2.map((x) => x.name), ["x", "y", "z", "w"]);
  assert.deepEqual(L2.map((x) => x.busy), [true, true, true, false]);
  assert.equal(L2[0].p, "A");
});

test("badges and the headquarters by wing; the business wing counts its waiting roles", () => {
  const off = [
    { p: "oros", name: "orOS", wing: "software", waiting: [{}, {}], working: [{}], done: [] },
    { p: "noxpress", name: "Noxpress", wing: "software", waiting: [], working: [], done: [{}] },
    { p: "frigo", name: "Frigoplus", wing: "clients", waiting: [{}], working: [], done: [] },
    { p: "glarolykoi", name: "Γλαρόλυκοι", wing: "publishing", waiting: [{}], roles: [{ state: "wait" }, { state: "work" }] }
  ];
  assert.deepEqual(V.badges(off), { kx: 3, gl: 2 });
  const W = V.wings(off);
  assert.deepEqual(W.map((w) => w.wing), ["software", "clients"]);
  assert.deepEqual(W[0].rooms.map((r) => r.p), ["oros", "noxpress"]);
});

test("every room's cards are Dashboard cards; the map names every room", () => {
  Object.keys(V.ROOMS).forEach((r) => {
    assert.ok(V.PLACES.indexOf(r) >= 0, r);
    V.ROOMS[r].forEach((id) => assert.ok(L.WIDGETS[id] || id === "routines", r + ": " + id));
  });
});

test("vskin.js: text only, no network, words in both languages, lazy and wired", () => {
  const v = read("today/vskin.js");
  assert.doesNotMatch(v, /innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function|fetch\(|XMLHttpRequest|\.src\s*=/);
  const W = v.slice(v.indexOf("var W = {"), v.indexOf("var LANG"));
  const keys = (lang) => [...W.slice(W.indexOf(lang + ": {")).split(/\n    \}/)[0].matchAll(/"((?:vs|sn|h)\.[a-zA-Z.]*)":/g)].map((m) => m[1]).sort();
  assert.ok(keys("en").length > 60);
  assert.deepEqual(keys("en"), keys("el"));
  assert.doesNotMatch(read("today/index.html"), /vskin\./, "loaded only when wanted");
  const tj = read("today/today.js");
  assert.match(tj, /window\.OrosTodayCards = \{ cards: skinCards, day: skinDay/);
  assert.match(tj, /if \(window\.OrosTodaySkin && typeof window\.OrosTodaySkin\.redraw === "function"\) window\.OrosTodaySkin\.redraw\(\);/);
  assert.match(tj, /if \(info\.sensitive\) return;/, "sensitive apps stay out of the life strip");
});
