// BR-TODAY-93: Dashboard ⇄ Village parity wave 3 (today/skin.js and the
// morning news card of today/office.js): quiet hours and stillness
// (P30), the visit clock, the morning news and the «new» glow (P26),
// the Village view (P35) and the Village's split protocol (P36).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const S = require("../today/skin.js");
const O = require("../today/office.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const at = (h, m) => new Date(2026, 11, 27, h, m || 0);

test("settings are cleaned: bad times, views and addresses fall back", () => {
  assert.deepEqual(S.clean(null), { quiet: false, from: "22:00", to: "08:00", still: false, view: "dashboard", village: "", seen: 0, prev: 0, morning: "" });
  const c = S.clean({ quiet: "yes", from: "25:00", to: "07:30", still: true, view: "house", village: "http://x.example/", seen: 5, prev: 9, morning: "27/12" });
  assert.equal(c.quiet, false);
  assert.equal(c.from, "22:00");
  assert.equal(c.to, "07:30");
  assert.equal(c.still, true);
  assert.equal(c.view, "dashboard");
  assert.equal(c.village, "", "https only");
  assert.equal(c.prev, 0, "prev never after seen");
  assert.equal(c.morning, "");
  assert.equal(S.clean({ view: "village", village: "https://village.example/x" }).village, "https://village.example/x");
  assert.equal(S.https("https://user:pw@village.example/"), "", "no credentials in an address");
});

test("P30: quiet hours, also across midnight; from = to means none", () => {
  const s = { quiet: true, from: "22:00", to: "08:00" };
  assert.equal(S.quietNow(s, at(23, 10)), true);
  assert.equal(S.quietNow(s, at(3)), true);
  assert.equal(S.quietNow(s, at(8)), false);
  assert.equal(S.quietNow(s, at(12)), false);
  assert.equal(S.quietNow({ quiet: true, from: "13:00", to: "15:00" }, at(14)), true);
  assert.equal(S.quietNow({ quiet: true, from: "13:00", to: "15:00" }, at(15)), false);
  assert.equal(S.quietNow({ quiet: true, from: "09:00", to: "09:00" }, at(9)), false);
  assert.equal(S.quietNow({ quiet: false, from: "00:00", to: "23:59" }, at(12)), false);
});

test("P26: a visit starts after 30 minutes away; what came after the visit before is new", () => {
  const t0 = at(9).getTime();
  let s = S.visit(null, t0);
  assert.equal(s.prev, 0, "first visit: nothing is new yet");
  s = S.visit(s, t0 + 10 * 60000);
  assert.equal(s.prev, 0, "still the same visit");
  s = S.visit(s, t0 + 3 * 3600000);
  assert.equal(s.prev, t0 + 10 * 60000);
  assert.equal(S.isNew(s, t0 + 20 * 60000, ""), true);
  assert.equal(S.isNew(s, t0, ""), false);
  assert.equal(S.isNew(s, 0, "2026-12-28"), true, "a later day is new");
  assert.equal(S.isNew(s, 0, "2026-12-27"), false, "the same day is not");
  assert.equal(S.isNew(S.clean(null), Date.now(), ""), false);
});

test("P26: the morning news once a day, outside quiet hours, from the same queue", () => {
  const s = S.clean({ quiet: true, from: "22:00", to: "08:00" });
  assert.equal(S.morningDue(s, at(7)), false);
  assert.equal(S.morningDue(s, at(9)), true);
  s.morning = "2026-12-27";
  assert.equal(S.morningDue(s, at(9)), false);
  assert.equal(S.morningDue(s, new Date(2026, 11, 28, 9)), true);
  const prev = Date.parse("2026-12-26T18:00:00Z");
  const st = { prev: prev, seen: prev + 86400000 };
  const items = [
    { key: "a", tab: "dec", title: "new decision", since: "2026-12-27", checked: 0 },
    { key: "b", tab: "dec", title: "old decision", since: "2026-12-20", checked: prev - 1000 },
    { key: "c", tab: "out", title: "outside, rechecked", since: "2026-12-20", checked: prev + 1000 }
  ];
  const rows = [{ p: "oros", name: "orOS", file: true, updated: prev + 5000 }, { p: "tablo", name: "Tablo", file: true, updated: prev - 5000 }, { p: "pmail", name: "Pmail", file: false, updated: 0 }];
  const n = S.news(st, items, rows);
  assert.deepEqual(n.items.map((x) => x.key), ["a", "c"]);
  assert.deepEqual(n.wrote.map((r) => r.p), ["oros"]);
  assert.equal(n.waiting, 2);
});

test("P36: only claude.ai/code links open beside orOS, from the Village's own message", () => {
  assert.equal(S.splitUrl("https://claude.ai/code/project/chan_1?thread=cmsg_2"), "https://claude.ai/code/project/chan_1?thread=cmsg_2");
  assert.equal(S.splitUrl("https://claude.ai/code/session_01"), "https://claude.ai/code/session_01");
  ["https://claude.ai/new", "http://claude.ai/code/x", "https://evil.example/code/x", "https://claude.ai.evil.example/code/x",
   "https://claude.ai:8443/code/x", "https://a:b@claude.ai/code/x", "javascript:alert(1)", "", null].forEach((u) => assert.equal(S.splitUrl(u), "", String(u)));
  assert.deepEqual(S.hello(), { type: "oros:hello", split: true });
  assert.deepEqual(S.takeSplit({ type: "oros:open-split", url: "https://claude.ai/code/x", side: "left" }), { url: "https://claude.ai/code/x", side: "left" });
  assert.deepEqual(S.takeSplit({ type: "oros:open-split", url: "https://claude.ai/code/x", side: "top" }), { url: "https://claude.ai/code/x", side: "right" });
  assert.equal(S.takeSplit({ type: "oros:open-split", url: "https://example.com/" }), null);
  assert.equal(S.takeSplit({ type: "other", url: "https://claude.ai/code/x" }), null);
  assert.equal(S.takeSplit("oros:open-split"), null);
  assert.deepEqual(S.sideRect({ availWidth: 1920, availHeight: 1040, availLeft: 0, availTop: 0 }, "right"), { left: 960, top: 0, width: 960, height: 1040 });
  assert.deepEqual(S.sideRect({ availWidth: 1920, availHeight: 1040, availLeft: 0, availTop: 0 }, "left"), { left: 0, top: 0, width: 960, height: 1040 });
  assert.equal(S.originOf("https://village.example/a/b?c"), "https://village.example");
});

test("skin.js: text only, the Village's messages only from its frame and origin, hello only to its origin", () => {
  const v = read("today/skin.js");
  assert.doesNotMatch(v, /innerHTML|insertAdjacentHTML|eval\(|new Function|fetch\(|XMLHttpRequest/);
  assert.match(v, /if \(!frameEl \|\| !e \|\| e\.source !== frameEl\.contentWindow\) return;\n    if \(e\.origin !== originOf\(state\.village\)\) return;/);
  assert.match(v, /f\.contentWindow\.postMessage\(hello\(\), origin\)/);
  assert.doesNotMatch(v, /postMessage\([^)]*"\*"\)/, "never to any origin");
  assert.match(v, /f\.setAttribute\("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"\)/);
  assert.match(v, /f\.setAttribute\("referrerpolicy", "no-referrer"\)/);
  assert.match(v, /popup=yes,noopener,noreferrer/);
  const W = v.slice(v.indexOf("var W = {"), v.indexOf("var LANG"));
  const keys = (lang) => [...W.slice(W.indexOf(lang + ": {")).split(/\n    \}/)[0].matchAll(/"(sk\.[a-zA-Z]+)":/g)].map((m) => m[1]).sort();
  assert.ok(keys("en").length > 10);
  assert.deepEqual(keys("en"), keys("el"));
});

test("wiring: the morning card, settings, the header button and the help", () => {
  assert.equal(L.OFFICE[0], "morning");
  assert.ok(L.WIDGETS.morning && L.ORDER.indexOf("morning") >= 0 && L.PROFILES.all.indexOf("morning") >= 0);
  assert.ok(L.inTab("morning", "money") && L.inTab("morning", "work"));
  const tj = read("today/today.js");
  assert.match(tj, /if \(window\.OrosTodaySkin\) window\.OrosTodaySkin\.settings\(gen, check, refresh\);/);
  assert.match(tj, /localStorage\.getItem\("oros-today-office-cards-3"\)/);
  assert.match(tj, /L\.withNew\(layout, \["morning"\], \["top", "attn"\]\)/);
  assert.match(read("today/index.html"), /<script src="skin\.js\?v=[^"]+"><\/script>\n  <script src="office\.js/);
  const o = read("today/office.js");
  assert.match(o, /if \(id === "morning"\) return morningWidget\(ctx, it\);/);
  assert.match(o, /if \(S && S\.core\.splitUrl\(u\) && S\.beside\(u, "right"\)\) return;/);
  assert.match(o, /!\(skin\(\) && skin\(\)\.quiet\(\)\)/, "quiet hours keep the day's reminder away");
  assert.match(read("today/today.css"), /html\.td-still \*/);
  assert.match(read("today/help.en.txt"), /`Morning news` comes once a day/);
  assert.match(read("today/help.el.txt"), /Τα `Πρωινά νέα` έρχονται μία φορά τη μέρα/);
  assert.equal(O.VERSION, "1.2.0");
});
