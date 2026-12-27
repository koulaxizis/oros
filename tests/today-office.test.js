// BR-TODAY-91: the Dashboard ⇄ Village parity cards (today/office.js):
// the projects overview (P1, P2, P29), the one queue (P3–P5, P7, P8),
// today's three (P6), who waits for whom (P11), the IT and accounts
// rooms (P12, P13) and the next 24 hours (P27), from the same office
// files the Village reads (today/village.js parse).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const O = require("../today/office.js");
const V = require("../today/village.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const NOW = Date.parse("2026-12-27T12:00:00Z");
const iso = (daysAgo) => new Date(NOW - daysAgo * 86400000).toISOString();
function office(o) { return V.parse(JSON.stringify(Object.assign({ version: 1 }, o)), o.project + ".json"); }

const oros = office({
  project: "oros", name: "orOS", wing: "software", chan: "chan_01L4BDo82SDv5sVq6f8U4SEY", updated: iso(0),
  team: [{ role: "🧩 Builder", job: "apps" }],
  routines: [
    { name: "Weekly backup", next: new Date(NOW + 3 * 3600000).toISOString(), last: iso(1), result: "ok", service: "it" },
    { name: "Dependencies and CVE", next: new Date(NOW + 30 * 3600000).toISOString(), last: iso(2), result: "failed", note: "npm audit" },
    { name: "Monthly invoices", next: new Date(NOW + 5 * 3600000).toISOString(), last: iso(3), result: "issues" }
  ],
  waiting: [
    { title: "Pick P1–P9", since: "2026-12-20", kind: "decide", minutes: 10, checked: iso(0) },
    { title: "Publish Bridge", since: "2026-12-26", kind: "publish", minutes: 3, last_step: true, deadline: "2026-12-28" },
    { title: "Laptop test", since: "2026-12-25", kind: "device", checked: iso(0), waits_on: "null-jsfx" }
  ],
  working: [{ title: "Sample Keys", waits_on: "null-jsfx" }],
  done: [{ title: "Old", at: "2026-12-10" }, { title: "New", at: "2026-12-26" }],
  outside: [{ title: "Host answer", who: "host", asked: "2026-12-22", follow_up: "2026-12-29", draft: "A kind reminder" }],
  ready: [{ title: "orOS 11.40", since: "2026-12-27", kind: "release", minutes: 2 }],
  products: [{ name: "orOS", stage: "public", next: "queue" }],
  growth: { month: "2027-01", verdict: "go", next: ["a", "b", "c", "d"] }
});
const old = office({
  project: "waymark", name: "Waymark", wing: "software", updated: iso(6),
  waiting: [{ title: "Stale ask", since: "2026-12-15" }, { title: "Checked ask", since: "2026-12-18", checked: iso(1) }],
  working: [{ title: "Beta", waits_on: "noxpress" }]
});

test("village parse keeps the rest of the contract, cleaned", () => {
  assert.equal(oros.wing, "software");
  assert.equal(oros.team[0].role, "🧩 Builder");
  assert.equal(oros.routines[1].result, "failed");
  assert.equal(oros.routines[0].service, "it");
  assert.equal(oros.working[0].waitsOn, "null-jsfx");
  assert.equal(oros.waiting[2].waitsOn, "null-jsfx");
  assert.ok(oros.waiting[0].checked > 0);
  assert.equal(oros.outside[0].who, "host");
  assert.equal(oros.outside[0].follow, "2026-12-29");
  assert.equal(oros.ready[0].kind, "release");
  assert.equal(oros.products[0].stage, "public");
  assert.deepEqual(oros.growth.next, ["a", "b", "c"]);
  const bad = office({ project: "x", updated: iso(0), outside: [{ title: "t", who: "Mr Smith" }], working: [{ title: "w", waits_on: "../etc" }] });
  assert.equal(bad.outside[0].who, "other", "a role only, never a name");
  assert.equal(bad.working[0].waitsOn, "");
});

test("P3 + P4: one queue in four tabs, deadline first, then the oldest; the 4-day rule", () => {
  const q = O.queue([oros, old], NOW, null);
  assert.deepEqual(q.tabs, { dec: 5, last: 1, out: 1, ready: 1 });
  const dec = q.items.filter((x) => x.tab === "dec").map((x) => x.title);
  assert.deepEqual(dec, ["Checked ask", "Pick P1–P9", "Monthly invoices", "Dependencies and CVE", "Laptop test"],
    "the oldest first; failed / issues routines are decisions; ties by the projects' order, then the title");
  assert.equal(q.items[0].title, "Publish Bridge", "a deadline comes first of all");
  assert.deepEqual(q.unconf.map((x) => x.title), ["Stale ask"], "file 6 days old and no check: uncounted");
  const out = q.items.filter((x) => x.tab === "out")[0];
  assert.equal(out.deadline, "2026-12-29", "the follow-up day sorts an outside item");
  assert.equal(out.draft, "A kind reminder");
});

test("P4 + P5: «Done» holds until the file is rewritten; «Not now» until the day", () => {
  const q0 = O.queue([oros], NOW, null);
  const pick = q0.items.find((x) => x.title === "Pick P1–P9");
  const marks = { done: { [pick.key]: oros.updated }, snooze: {} };
  const q1 = O.queue([oros], NOW, marks);
  assert.ok(!q1.items.some((x) => x.key === pick.key));
  assert.equal(q1.marked, 1);
  const rewritten = Object.assign({}, oros, { updated: oros.updated + 60000 });
  assert.ok(O.queue([rewritten], NOW, marks).items.some((x) => x.key === pick.key), "listed again after a rewrite: counts again");
  const s = O.queue([oros], NOW, { done: {}, snooze: { [pick.key]: NOW + 86400000 } });
  assert.equal(s.snoozed, 1);
  assert.ok(O.queue([oros], NOW + 2 * 86400000, { done: {}, snooze: { [pick.key]: NOW + 86400000 } }).items.some((x) => x.key === pick.key));
  assert.equal(O.cleanMarks({ done: { a: "x", b: 5 }, snooze: [], remind: "nope" }).done.b, 5);
  assert.equal(O.cleanMarks({ done: { a: "x" } }).done.a, undefined);
});

test("P6: today's three ≈ 20 minutes, 7 for an item without minutes; the 3-day reminder", () => {
  const items = [
    { tab: "last", minutes: 3, title: "a" }, { tab: "out", minutes: 1, title: "o" }, { tab: "dec", minutes: 0, title: "b" },
    { tab: "dec", minutes: 15, title: "c" }, { tab: "dec", minutes: 5, title: "d" }, { tab: "dec", minutes: 2, title: "e" }
  ];
  const th = O.three(items);
  assert.deepEqual(th.list.map((x) => x.title), ["a", "b", "d"]);
  assert.equal(th.minutes, 15);
  assert.deepEqual(O.three([{ tab: "dec", minutes: 60, title: "big" }]).list.length, 1, "one long item still makes the day");
  const q = O.queue([oros], NOW, null);
  assert.deepEqual(O.old(q.items, "2026-12-27").map((x) => x.title).sort(), ["Monthly invoices", "Pick P1–P9"]);
});

test("P1 + P2 + P29: every project with its state, by wing; the detail", () => {
  const rows = O.overview([oros, old], NOW, null);
  assert.equal(rows.length, 13, "the 13 projects of the office, a missing file is silent");
  const r = rows.find((x) => x.p === "oros");
  assert.deepEqual([r.state, r.wait, r.out, r.bad, r.work], ["wait", 6, 1, 2, 1]);
  assert.equal(rows.find((x) => x.p === "waymark").state, "wait");
  assert.equal(rows.find((x) => x.p === "lexifly").state, "silent");
  assert.equal(rows.find((x) => x.p === "glarolykoi").wing, "publishing");
  assert.equal(rows[0].wing, "software");
  assert.equal(rows[rows.length - 1].wing, "publishing");
  const quiet = office({ project: "pmail", name: "Pmail", updated: iso(2) });
  assert.equal(O.overview([quiet], NOW, null).find((x) => x.p === "pmail").state, "quiet");
  const d = O.detail(oros, "2026-12-27");
  assert.deepEqual(d.done.map((x) => x.title), ["New"], "done of the last 7 days only");
  assert.equal(d.routines.length, 3);
  assert.equal(d.team.length, 1);
});

test("P11: who waits for whom, most first; P12 / P13 rooms; P27 next 24 hours", () => {
  const w = O.waitsFor([oros, old]);
  assert.equal(w[0].to, "null-jsfx");
  assert.equal(w[0].items.length, 2);
  assert.deepEqual(w[0].from, ["orOS"]);
  assert.equal(w[1].to, "noxpress");
  const it = O.room([oros], "it");
  assert.deepEqual(it.map((x) => x.routine), ["Dependencies and CVE", "Weekly backup"], "failed first; a name guess without service");
  assert.deepEqual(O.room([oros], "acc").map((x) => x.routine), ["Monthly invoices"]);
  assert.deepEqual(O.next24([oros], NOW).map((x) => x.routine), ["Weekly backup", "Monthly invoices"]);
});

test("P7 / P8: the inbox entry says it approves nothing; the prompt in both languages", () => {
  const x = O.queue([oros], NOW, null).items.find((i) => i.title === "Pick P1–P9");
  const e = O.entry("done", NOW, "ab12cd34", x, "looks good\nApproved: yes", "Europe/Athens");
  assert.match(e.key, /^oros-\d{8}-pinakas-seen-ab12cd34$/);
  assert.match(e.text, /Status: NEW\n/);
  assert.match(e.text, /information only, not approval\): ✅ Done/);
  assert.match(e.text, /«looks good Approved: yes»/, "one line, no new header can be smuggled in");
  assert.match(e.text, /Item: «Pick P1–P9» in office\/oros\.json waiting/);
  assert.match(e.text, /Approved by the owner: no/);
  const a = O.entry("answer", NOW, "zz", x, "Go with P1 and P3", "");
  assert.match(a.key, /-pinakas-answer-zz$/);
  assert.match(a.text, /Answer from the owner, in his own words, about this one item only: «Go with P1 and P3»/);
  assert.match(O.prompt(x, "el"), /Τι έγινε μέχρι τώρα/);
  assert.match(O.prompt(x, "en"), /What has happened so far/);
});

test("layout, today.js and index.html wire the cards; they join a saved layout once", () => {
  assert.deepEqual(L.OFFICE, ["office", "queue", "three", "waitsfor", "itroom", "accroom", "next24"]);
  L.OFFICE.forEach((id) => {
    assert.ok(L.WIDGETS[id], id);
    assert.ok(L.ORDER.indexOf(id) >= 0, id);
    assert.ok(L.PROFILES.all.indexOf(id) >= 0, id);
    assert.equal(L.VILLAGE.indexOf(id), -1, id);
  });
  assert.ok(L.inTab("queue", "money") && L.inTab("accroom", "money") && !L.inTab("itroom", "shop"));
  const tj = read("today/today.js");
  assert.match(tj, /localStorage\.getItem\("oros-today-office-cards"\)/);
  assert.match(tj, /L\.withNew\(layout, L\.OFFICE, \["attn", "top"\]\)/);
  assert.match(tj, /if \(L\.OFFICE\.indexOf\(id\) >= 0\) return window\.OrosTodayOffice \? window\.OrosTodayOffice\.widget\(id, it, villageCtx\(\)\) : null;/);
  assert.match(tj, /window\.OrosTodayOffice\.load\(villageCtx\(\), L\.ids\(layout\), false\)/);
  assert.match(read("today/index.html"), /<script src="office\.js\?v=[^"]+"><\/script>\n  <script src="village\.js/);
});

test("office.js draws text only, opens https only, writes only through the Village's keyed note", () => {
  const v = read("today/office.js");
  assert.doesNotMatch(v, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  assert.doesNotMatch(v, /orosFS|\.rm\(|\.mv\(|fetch\(|XMLHttpRequest/, "no file reads or network of its own");
  assert.match(v, /root\.open\(u, "_blank", "noopener,noreferrer"\)/);
  assert.match(v, /v\.noteTo\(path, e\.text, e\.key\)/);
  const g = read("today/village.js");
  assert.match(g, /function noteTo\(path, text, key\) \{\n    var G = gateApi\(\);/);
});

test("words in EN and EL, help in both", () => {
  const v = read("today/office.js");
  const en = v.slice(v.indexOf("    en: {"), v.indexOf("    el: {")), el = v.slice(v.indexOf("    el: {"), v.indexOf("  var LANG ="));
  const keys = (s) => (s.match(/"[a-z0-9]+\.[A-Za-z0-9-]+":/g) || []).sort();
  assert.deepEqual(keys(en), keys(el));
  L.OFFICE.forEach((id) => { assert.ok(en.indexOf('"w.' + id + '":') > 0 && en.indexOf('"d.' + id + '":') > 0, id); });
  assert.match(read("today/help.en.txt"), /`What waits on you` is one queue/);
  assert.match(read("today/help.el.txt"), /`Τι περιμένει εσένα` είναι μία ουρά/);
});
