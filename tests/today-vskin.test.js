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

test("figures: a look from the id, the same every time; the six winds' states", () => {
  assert.deepEqual(V.lookOf("oros"), V.lookOf("oros"));
  const f = V.figure(V.lookOf("oros"));
  assert.equal(f.rows.length, 16);
  assert.ok(f.rows.every((r) => r.length === 12));
  assert.ok(f.rows.join("").split("").every((c) => c === "." || f.C[c]), "every letter has a colour");
  assert.equal(V.STAFF.length, 6);
  assert.deepEqual(V.staffState("maistros", 3, 2), { k: "wait", b: "!", n: 2 });
  assert.equal(V.staffState("ostria", 3, 0).k, "sleep");
  assert.equal(V.staffState("levantes", 10, 0).k, "desk");
  assert.equal(V.staffState("garbis", 10, 4).k, "off");
});

test("the business floor: the office with roles, Γλαρόλυκοι first; role links only to their own project", () => {
  const a = { p: "bakery", chan: "chan_AAAAAAAAAA", roles: [{ id: "baker", thread: "cmsg_BBBBBBBBBB" }] };
  const g = { p: "glarolykoi", chan: "", roles: [{ id: "iris", thread: "cmsg_CCCCCCCCCC" }] };
  assert.equal(V.bizOffice([a, g, { p: "x", roles: [] }]), g);
  assert.equal(V.bizOffice([a]), a);
  assert.equal(V.bizOffice([{ p: "x" }]), null);
  assert.equal(V.roleLink(a, a.roles[0]), "https://claude.ai/code/project/chan_AAAAAAAAAA?thread=cmsg_BBBBBBBBBB");
  assert.equal(V.roleLink(g, g.roles[0]), "", "no chat id, no link");
});

test("EXPORT-1: only a Village export of version 1; only known fields, cleaned", () => {
  assert.equal(V.parseExport("").why, "empty");
  assert.equal(V.parseExport("{oops").why, "json");
  assert.equal(V.parseExport(JSON.stringify({ kind: "other", v: 1 })).why, "kind");
  assert.equal(V.parseExport(JSON.stringify({ kind: "oros-village-export", v: 2 })).why, "version");
  const r = V.parseExport(JSON.stringify({ kind: "oros-village-export", v: 1, at: "2026-12-27T18:50:00Z",
    skin: { still: true, theme: "dark", cfg: { decor: false, workFrom: "08:30", workTo: "99:00", money: false, health: true } },
    house: { settings: { hideLabels: ["Γιατρός", "  x\n y ", 5, ""], ownDay: "13-40", sign: "Ο κάτοχος", quietFrom: "22:00", calm: true, leaveMin: 45, unknown: ["a"] }, decide: { h1: { k: "keep" } } },
    gl: { trust: { a: 1 }, me: { pause: true } }, hours: 12, run: { id: "r" }, capture: { b: 1 }, evil: "<script>" }));
  assert.ok(r.ok);
  assert.deepEqual(r.cfg, { decor: false, from: "08:30" });
  assert.equal(r.still, true);
  assert.deepEqual(r.house, { hideLabels: ["Γιατρός", "x y"], calm: true, leaveMin: 45, sign: "Ο κάτοχος", quietFrom: "22:00" });
  assert.deepEqual(r.local, { run: { id: "r" }, hours: 12, gl: { trust: { a: 1 } }, house: { decide: { h1: { k: "keep" } } } });
  const v = read("today/vskin.js");
  assert.match(v, /ta\.value = "";\s+\/\/ the text is not kept anywhere/);
  assert.doesNotMatch(v, /console\.(log|info|warn|error)\(/, "the pasted text is never logged");
});

// HM-FILT (BR-TODAY-99): the house applies the imported house settings
// (house.html classify order) to the lines its cards are drawn from.
test("HM-FILT: secret notes never show, hide beats keep, notes wait for notesAsk", () => {
  const R = V.houseRule;
  const S = { set: true, hideWords: ["Γλαρόλυκοι"], keepWords: ["γιατρός"], keepNotes: ["Συνταγή"], hideNotes: ["Έργο"] };
  assert.equal(R({ app: "notes", title: "Κωδικοί τράπεζας" }, {}), "hide");          // default secret words, no settings
  assert.equal(R({ app: "notes", title: "Wi-Fi password" }, S), "hide");
  assert.equal(R({ app: "notes", title: "Έργο: εξώφυλλο" }, S), "hide");
  assert.equal(R({ app: "calendar", title: "Γιατρός", text: "Γλαρόλυκοι παρουσίαση" }, S), "hide");
  assert.equal(R({ app: "calendar", title: "Ραντεβού", more: ["γιατρός"] }, S), "keep");
  assert.equal(R({ app: "notes", title: "Συνταγή για πίτα" }, S), "keep");
  assert.equal(R({ app: "notes", title: "Ιδέες" }, S), "rest");
  assert.equal(R({ app: "notes", title: "Ιδέες" }, Object.assign({}, S, { notesAsk: true })), "");
  assert.equal(R({ app: "notes", title: "Ιδέες" }, {}), "");                          // nothing imported: as before
  assert.equal(R({ app: "todo", title: "Γάλα" }, S), "");
  assert.equal(R({ app: "notes", title: "Κλειδί" }, { secretWords: ["κλειδί"] }), "hide");
  assert.equal(V.mmdd(new Date(2027, 0, 5)), "01-05");
});
test("HM-FILT: today.js draws the house cards from the kept lines only", () => {
  const js = read("today/today.js");
  assert.match(js, /function skinCards\(ids, keep\)/);
  assert.match(js, /groups: keepGroups\(res\.groups, keep\)/);
  const vs = read("today/vskin.js");
  assert.match(vs, /if \(at === "hm"\) house\(main\);/);
  ["vs.hmDay", "vs.hmOut", "vs.hmHide", "vs.hmSecret"].forEach((k) => assert.ok(vs.split("\"" + k + "\"").length - 1 >= 2, k));
});
test("HM-FILT: keepGroups leaves out only the rows keep refuses, and empty days", () => {
  const js = read("today/today.js");
  const src = js.slice(js.indexOf("  function keepGroups(g, keep) {"), js.indexOf("  function skinCards(ids, keep) {"));
  const keepGroups = new Function(src + "; return keepGroups;")();
  const g = { info: [], overdue: [{ app: "notes", title: "PIN κάρτας" }, { app: "todo", title: "Γάλα" }],
    today: [{ app: "calendar", title: "ΕΦΚΑ" }], soon: [{ day: "2027-01-02", rows: [{ app: "calendar", title: "ΕΦΚΑ" }] }, { day: "2027-01-03", rows: [{ app: "todo", title: "Ψωμί" }] }] };
  const S = { set: true, hideWords: ["ΕΦΚΑ"] };
  const o = keepGroups(g, (r) => !/hide|rest/.test(V.houseRule(r, S)));
  assert.deepEqual(o.overdue.map((r) => r.title), ["Γάλα"]);
  assert.deepEqual(o.today, []);
  assert.deepEqual(o.soon.map((d) => d.day), ["2027-01-03"]);
  assert.equal(g.overdue.length, 2);   // the board's own lines are not changed
  const boom = keepGroups(g, () => { throw new Error("x"); });
  assert.equal(boom.overdue.length, 2);  // a failing rule keeps the line
});

// VIL-SCROLL (Chris 2026-12-30, Android): the page itself never scrolls
// (body 100dvh, overflow hidden), so the Village box scrolls like #main,
// and nothing scrolls the page and hides the toolbar (📊 back, ⚙️).
test("VIL-SCROLL: the Village scrolls inside its box and keeps the toolbar", () => {
  const css = read("today/today.css");
  const rule = (css.match(/\.sk-vil \{[^}]*\}/) || [""])[0];
  assert.match(rule, /overflow-y:\s*auto/);
  assert.match(rule, /flex:\s*1/);
  assert.match(rule, /min-height:\s*0/);
  const js = read("today/vskin.js");
  assert.doesNotMatch(js, /root\.scroll(Y|To)/);
  assert.doesNotMatch(js, /block:\s*"(start|center)"/);
  assert.match(js, /box\.scrollTop = 0/);
  assert.match(read("today/skin.js"), /se\.scrollTop = 0/);
});

// HM-TAGS (BR-TODAY-101, Chris 2026-12-31 «Ναι σε όλα»): Calendar labels,
// To-Do lists and Budget areas reach the house as the lines' tags.
test("HM-TAGS: labels, lists and areas hide or keep a line in the house", () => {
  const R = V.houseRule;
  const S = { set: true, hideLabels: ["Γλαρόλυκοι"], keepLabels: ["Οικογένεια"], soundLabels: ["Ηχοληψία"], hideLists: ["Έργα"], keepLists: ["Σπίτι"],
    hideAreas: ["Εκδόσεις"], soundAreas: ["Ήχος"], keepAreas: ["Προσωπικά"], hideWords: ["ΕΦΚΑ"] };
  assert.equal(R({ app: "calendar", title: "Παρουσίαση", tags: ["Γλαρόλυκοι"] }, S), "hide");
  assert.equal(R({ app: "calendar", title: "Γενέθλια", tags: ["Οικογένεια"] }, S), "keep");
  assert.equal(R({ app: "calendar", title: "ΕΦΚΑ", tags: ["Οικογένεια"] }, S), "keep");     // a kept label beats a hidden word, as in house.html
  assert.equal(R({ app: "calendar", title: "Συναυλία", tags: ["Ηχοληψία"] }, S), "keep");
  assert.equal(R({ app: "todo", title: "Εξώφυλλο", tags: ["Έργα"] }, S), "hide");
  assert.equal(R({ app: "todo", title: "Γάλα", tags: ["Σπίτι"] }, S), "keep");
  assert.equal(R({ app: "todo", title: "ΕΦΚΑ", tags: ["Σπίτι"] }, S), "hide");               // a hidden word beats a kept list
  assert.equal(R({ app: "budget", title: "Τυπογραφείο", tags: ["Εκδόσεις"] }, S), "hide");
  assert.equal(R({ app: "budget", title: "Κονσόλα", tags: ["Ήχος"] }, S), "hide");
  assert.equal(R({ app: "budget", title: "Ενοίκιο", tags: ["Προσωπικά"] }, S), "keep");
  assert.equal(R({ app: "todo", title: "Γάλα", tags: ["Γλαρόλυκοι"] }, S), "");               // a label name on another app's line does nothing
  assert.equal(R({ app: "calendar", title: "x", tags: ["γλαρόλυκοι"] }, S), "");             // exact names
});
test("HM-TAGS: the apps and agg carry tags only when there is one", () => {
  const A = require("../today/agg.js");
  const F = require("../budget/feed.js");
  const d = { cats: [{ id: "c1", name: "Rent", dm: "a1" }, { id: "c2", name: "Food" }], area: [{ id: "a1", n: "Προσωπικά" }] };
  assert.equal(F.areaNameOf(d, "c1"), "Προσωπικά");
  assert.equal(F.areaNameOf(d, "c2"), "");
  assert.equal(F.areaNameOf(d, "zz"), "");
  assert.match(read("calendar/today.js"), /tags: labelOf\(ev\) \? \[labelOf\(ev\)\] : \[\]/);
  assert.match(read("todo/today.js"), /tags: typeof x\.list\.name === "string" && x\.list\.name \? \[x\.list\.name\] : \[\]/);
  assert.match(read("budget/today.js"), /tags: r\.area \? \[r\.area\] : \[\]/);
  const ag = read("today/agg.js");
  assert.match(ag, /if \(tags\.length\) row\.tags = tags;/);
  const ct = new Function(ag.slice(ag.indexOf("  function str(v, n) {"), ag.indexOf("  // A small JSON value only")) + ag.slice(ag.indexOf("  function cleanTags(list) {"), ag.indexOf("  // APPLOCK-1")) + "; return cleanTags;")();
  assert.deepEqual(ct(["a", "a", " b ", 5, "", "c", "d", "e"]), ["a", "b", "c", "d"]);
  assert.deepEqual(ct("x"), []);
  void A;
});
