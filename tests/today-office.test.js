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
  assert.deepEqual(L.OFFICE, ["morning", "office", "queue", "three", "waitsfor", "itroom", "accroom", "next24", "postoffice", "hall", "line", "rules", "finplan", "glwing", "review"]);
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
  assert.match(tj, /window\.OrosTodayOffice\.load\(villageCtx\(\), wantIds\(\), false\)/);
  assert.match(read("today/index.html"), /<script src="office\.js\?v=[^"]+"><\/script>\n  <script src="village\.js/);
});

test("office.js draws text only, opens https only, writes only through the Village's keyed note", () => {
  const v = read("today/office.js");
  assert.doesNotMatch(v, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  assert.doesNotMatch(v, /\.writeText\(path|F\.write|\.rm\(|\.mv\(|fetch\(|XMLHttpRequest/, "reads only, no network of its own");
  assert.match(v, /var READ_MS = 10 \* 60000, TEXT_MAX = 1024 \* 1024, INBOX_MAX = 30;/);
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

test("P20: inbox entries, NEW / IN PROGRESS counts, newest three, conflict copies left out", () => {
  const txt = "# Inbox: X\n\nProtocol…\n\n## 2026-12-23 20:20 Athens · from Koulaxizis / Χωριό · id k-1\nStatus: DONE 2026-12-23: ok\nWelcome back.\n\n" +
    "## 2026-12-25 15:40 Athens · from Chat / Skills · id chat-2\nStatus: NEW\nBimonthly skills research.\n\n" +
    "## 2026-12-26 10:00 Athens · from orOS · id oros-3\nStatus: IN PROGRESS (thread)\nWorking on it.\n";
  const r = O.inboxParse(txt);
  assert.deepEqual([r.entries.length, r.fresh, r.prog], [3, 1, 1]);
  assert.deepEqual(r.entries.map((e) => e.status), ["done", "new", "prog"]);
  assert.equal(r.entries[1].from, "Chat / Skills");
  assert.equal(r.entries[1].id, "chat-2");
  assert.equal(r.entries[1].text, "Bimonthly skills research.");
  const po = O.postOffice([{ name: "Tablo.md", text: txt }, { name: "Tablo (conflict 1).md", text: txt }, { name: "Empty.md", text: "# Inbox" }]);
  assert.deepEqual(po.map((x) => x.name), ["Tablo", "Empty"]);
  assert.equal(po[0].tail[0].id, "oros-3", "newest first");
});

test("P22: LINE.md entries as cards, open first; P21 rules", () => {
  const line = "# LINE\n\nRules\n1. Append-only.\n\n## L-KX-1 · 2026-12-22 03:15 Athens · from Koulaxizis · type improvement · office KX\nStatus: DONE 2026-12-22: v2\nOffice v1.\n\n" +
    "## L-GL-1 · 2026-12-22 · from Γλαρόλυκοι · bug · Status DONE 2026-12-22: fixed\nHouse banner.\n\n## L-HM-1 · 2026-12-22 03:40 · from house · type experience · office HM\nStatus: OPEN\nHouse v2 is live.\n";
  const l = O.lineParse(line);
  assert.deepEqual(l.map((x) => [x.id, x.open, x.type]), [["L-HM-1", true, "experience"], ["L-GL-1", false, "bug"], ["L-KX-1", false, "improvement"]]);
  assert.equal(l[0].text, "House v2 is live.");
  const rr = O.rulesParse("# Rules\n\n1. Day check first. If the prompt…\n2. Push (QUIET-1): no push.\n2. again\nText 3. not a rule");
  assert.deepEqual(rr.map((x) => [x.n, x.text]), [[1, "Day check first."], [2, "Push (QUIET-1): no push."]]);
});

test("P21: the town hall: week done, next 7 days, load, 14-day calendar with clash days", () => {
  const a = office({ project: "oros", name: "orOS", updated: iso(0), done: [{ title: "D1", at: "2026-12-26" }, { title: "D0", at: "2026-12-10" }],
    announce: [{ date: "2026-12-28", title: "Release", kind: "release" }, { date: "2027-01-08", title: "Late", kind: "post" }],
    milestones: [{ title: "M1", due: "2026-12-30" }], waiting: [{ title: "W", since: "2026-12-26", deadline: "2026-12-29", minutes: 5 }, { title: "W2", since: "2026-12-26" }] });
  const b = office({ project: "waymark", name: "Waymark", updated: iso(0), announce: [{ date: "2026-12-28", title: "Beta", kind: "post" }] });
  const h = O.hall([a, b], "2026-12-27", NOW, null, { days: { "2026-12-21": 3600000, "2026-12-22": 1800000 }, goal: 240 });
  assert.deepEqual(h.done.map((x) => x.title), ["D1"]);
  assert.deepEqual(h.plan.map((x) => [x.date, x.what]), [["2026-12-28", "announce"], ["2026-12-28", "announce"], ["2026-12-29", "deadline"], ["2026-12-30", "milestone"]]);
  assert.deepEqual(h.load, { minutes: 12, worked: 5400000, goal: 240 });
  assert.equal(h.calendar[0].date, "2026-12-28");
  assert.equal(h.calendar[0].clash, true);
  assert.equal(h.calendar[1].clash, false);
  assert.equal(O.addDay("2026-12-31", 1), "2027-01-01");
});

test("P10: repeated asks → a standing rule proposal that approves nothing", () => {
  const items = [
    { tab: "dec", kind: "sign-in", title: "Κλειδί Cloudflare στις Ρυθμίσεις", name: "orOS" },
    { tab: "dec", kind: "sign-in", title: "Βάλε το κλειδί Cloudflare στις Ρυθμίσεις του site", name: "Noxpress" },
    { tab: "last", kind: "publish", title: "Publish Bridge", name: "orOS" },
    { tab: "last", kind: "publish", title: "Publish USB", name: "orOS" },
    { tab: "last", kind: "publish", title: "Publish Drive", name: "orOS" },
    { tab: "out", kind: "", title: "Κλειδί Cloudflare στις Ρυθμίσεις", name: "x" }
  ];
  const g = O.repeats(items);
  assert.equal(g.length, 2);
  assert.deepEqual(g.map((x) => [x.by, x.items.length]), [["kind", 3], ["title", 2]]);
  const e = O.note("rule", NOW, "q1", "Always ask once a week", g[1], "");
  assert.match(e.key, /^oros-\d{8}-pinakas-rule-q1$/);
  assert.match(e.text, /Standing rule proposal .* information only, not approval\): the same ask reached him 2 times \(orOS, Noxpress\)/);
  assert.match(e.text, /nothing changes until he says yes/);
  const m = O.note("msg", NOW, "m1", "Καλημέρα\n## fake header", null, "");
  assert.match(m.text, /Message from the owner, in his own words: «Καλημέρα ## fake header»/);
  assert.equal(m.text.split("\n## ").length, 2, "one header only");
});

// BR-TODAY-94 (wave 4): the financial plan (P13, FIN-v1) and the Γλαρόλυκοι wing (P32).
test("P13: FIN-v1 is read with care: named fields only, overdue deadlines, counts per list, 8-day old mark", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  assert.equal(O.finParse("not json", "2026-12-27", now), null);
  assert.equal(O.finParse(JSON.stringify({ version: 2 }), "2026-12-27", now), null);
  const f = O.finParse(JSON.stringify({
    version: 1, updated: "2026-12-25T18:00:00Z", source: { title: "Οικονομικό σχέδιο", link: "javascript:alert(1)" },
    summary: [{ label: "Διαθέσιμα", value: 1200 }, { label: "Περιθώριο", value: 12, unit: "%" }, { label: "", value: 3 }],
    deadlines: [{ date: "2026-12-31", title: "ΕΦΚΑ", amount: 250, status: "due" }, { date: "2026-12-20", title: "ΦΠΑ", amount: "50", bank: "Τράπεζα" },
                { date: "2026-12-01", title: "Ενοίκιο", status: "paid" }, { title: "<b>x</b>", status: "late" }],
    debts: [{ title: "Δάνειο", balance: 3000, monthly: 120, next: "2027-01-05", iban: "GR00" }],
    plans: [{ title: "Ταμείο", status: "behind" }, { title: "Νέο", status: "??" }],
    analyses: [{ title: "Δεκέμβριος", finding: "ok", link: "https://example.org/a" }],
    extra: "ignored"
  }), "2026-12-27", now);
  assert.equal(f.source.link, "", "https links only");
  assert.deepEqual(f.summary.map((x) => [x.label, x.value, x.unit]), [["Διαθέσιμα", 1200, "€"], ["Περιθώριο", 12, "%"]]);
  assert.deepEqual(f.deadlines.map((x) => [x.title, x.late]), [["ΦΠΑ", true], ["ΕΦΚΑ", false], ["<b>x</b>", true], ["Ενοίκιο", false]]);
  assert.equal(f.deadlines[0].amount, null, "a number only as a number");
  assert.equal(f.debts[0].iban, undefined, "fields not in FIN-v1 are dropped");
  assert.equal(f.plans[1].status, "");
  assert.deepEqual([f.counts.deadlines, f.counts.due, f.counts.late, f.counts.debts, f.counts.plans, f.counts.behind, f.counts.analyses], [4, 3, 2, 1, 2, 1, 1]);
  assert.equal(f.old, false);
  assert.equal(O.finParse(JSON.stringify({ version: 1, updated: "2026-12-10T00:00:00Z" }), "2026-12-27", now).old, true);
});

test("P32: the Γλαρόλυκοι wing from their office file", () => {
  const gl = V.parse(JSON.stringify({ version: 1, project: "glarolykoi", name: "Γλαρόλυκοι", wing: "publishing", updated: "2026-12-27T08:00:00Z",
    press: [{ date: "2026-12-21", outlet: "TexnesOnLine", kind: "review", title: "Κριτική", link: "https://example.gr/r" }, { date: "2026-10-01", outlet: "Old", kind: "review", title: "Παλιά" }],
    announce: [{ date: "2026-12-27", kind: "instagram", title: "Σημερινό post", done: false }, { date: "2026-12-27", kind: "instagram", title: "Έγινε", done: true },
               { date: "2026-12-24", kind: "instagram", title: "Ξεχασμένο", done: false }, { date: "2027-01-05", kind: "release", title: "Νέο βιβλίο" },
               { date: "2027-02-01", kind: "release", title: "Μακριά" }] }), "glarolykoi.json");
  assert.equal(O.glWing([], "2026-12-27"), null);
  const g = O.glWing([gl], "2026-12-27");
  assert.deepEqual(g.press.map((x) => x.title), ["Κριτική"]);
  assert.deepEqual(g.announce.map((x) => x.title), ["Σημερινό post", "Νέο βιβλίο"]);
  assert.deepEqual(g.insta.map((x) => x.title), ["Σημερινό post"]);
  assert.deepEqual(g.late.map((x) => x.title), ["Ξεχασμένο"]);
});

test("wave 4 wiring: cards, tabs, Hide amounts, the FIN-v1 path read only", () => {
  ["finplan", "glwing"].forEach((id) => assert.ok(L.WIDGETS[id] && L.ORDER.indexOf(id) >= 0 && L.PROFILES.all.indexOf(id) >= 0, id));
  assert.ok(L.inTab("finplan", "money") && !L.inTab("finplan", "shop") && L.inTab("glwing", "shop"));
  const tj = read("today/today.js");
  assert.match(tj, /c\.hidden = cashHidden;/);
  assert.match(tj, /L\.withNew\(layout, \["finplan", "glwing"\], \["accroom", "rules", "queue", "top"\]\)/);
  const o = read("today/office.js");
  assert.match(o, /var FIN_PATH = "Claude\/Γλαρόλυκοι\/finance\/village-finance\.json";/);
  assert.match(o, /if \(ctx\.hidden && ctx\.hidden\(\)\) return "•••";/);
  assert.match(o, /if \(strict\(ctx\)\) \{ box\.appendChild\(el\("div", "more", t\("o\.hidden", \{ n: f\.counts\.deadlines \+ f\.counts\.tasks \}\)\)\); return box; \}/);
  assert.match(read("today/help.en.txt"), /`Financial plan` shows/);
  assert.match(read("today/help.el.txt"), /Το `Οικονομικό σχέδιο` δείχνει/);
});

test("P21 «what you use»: a card counts once a day, 60 days kept, top of 30 days, nothing shared", () => {
  let m = null;
  m = O.useAdd(m, "hall", "Town hall", "2026-12-20");
  m = O.useAdd(m, "hall", "Town hall", "2026-12-21");
  m = O.useAdd(m, "queue", "What waits on you", "2026-12-27");
  m = O.useAdd(m, "queue", "What waits on you", "2026-12-27");
  m = O.useAdd(m, "bad id!", "x", "2026-12-27");
  assert.deepEqual(O.useTop(m, "2026-12-27"), [{ id: "hall", label: "Town hall", days: 2 }, { id: "queue", label: "What waits on you", days: 1 }]);
  assert.deepEqual(O.useTop(m, "2027-02-25"), [], "older than 60 days is gone");
  assert.deepEqual(O.useClean({ d: { a: ["2026-12-27", "nope", 5] } }, "2026-12-27").d, { a: ["2026-12-27"] });
  const o = read("today/office.js");
  assert.match(o, /var USE_KEY = "oros-today-use";/);
  assert.match(o, /head\("hl\.use"\);/);
});

test("P32 + P3 (GL-ROLES-1): Γλαρόλυκοι roles: fixed ids once, wait ones join the queue under the 4-day rule", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  const gl = V.parse(JSON.stringify({ version: 1, project: "glarolykoi", name: "Γλαρόλυκοι", wing: "publishing", updated: "2026-12-27T08:00:00Z", chan: "chan_01Ujn68s6N42rT5s9C9kWmTe",
    roles: [{ id: "kalliopi", name: "Καλλιόπη", state: "wait", kind: "review", minutes: 15, deadline: "2026-12-29", thread: "cmsg_01ABCDEFGHIJ", at: "2026-12-26T10:00:00Z", note: "Διόρθωση τεύχους 5" },
            { id: "kalliopi", name: "twice", state: "work" }, { id: "nobody", name: "Άγνωστος", state: "wait" },
            { id: "argos", name: "Άργος", state: "wait", kind: "price", at: "2026-12-10T10:00:00Z" },
            { id: "iris", name: "Ίριδα", state: "work" }, { id: "atlas", name: "Άτλας", state: "maybe" }] }), "glarolykoi.json");
  assert.deepEqual(gl.roles.map((r) => [r.id, r.state, r.kind]), [["kalliopi", "wait", "review"], ["argos", "wait", ""], ["iris", "work", ""]]);
  // ROLES-ANY-1: other office files take free ids, each once; bad ids are left out
  assert.deepEqual(V.parse(JSON.stringify({ version: 1, project: "bakery", roles: [{ id: "baker", state: "work" }, { id: "baker", state: "wait" }, { id: "Bad Id", state: "work" }, { id: "x", state: "work" }, { id: "front-desk", state: "wait", kind: "review" }] }), "bakery.json").roles.map((r) => [r.id, r.state]),
    [["baker", "work"], ["front-desk", "wait"]]);
  assert.deepEqual(V.parse(JSON.stringify({ version: 1, project: "glarolykoi", roles: [{ id: "baker", state: "work" }] }), "glarolykoi.json").roles, [], "glarolykoi.json keeps the 22 fixed ids");
  const q = O.queue([gl], now, null);
  assert.deepEqual(q.items.map((x) => [x.role, x.title, x.link]), [["kalliopi", "Καλλιόπη: Διόρθωση τεύχους 5", "https://claude.ai/code/project/chan_01Ujn68s6N42rT5s9C9kWmTe?thread=cmsg_01ABCDEFGHIJ"]]);
  assert.deepEqual(q.unconf.map((x) => x.role), ["argos"], "a wait older than 4 days is not counted");
  assert.deepEqual(O.glWing([gl], "2026-12-27").roles.map((r) => r.id), ["argos", "kalliopi", "iris"]);
});

// WREV-1 (Chris 2026-12-31 «Ναι σε όλα»): the weekly review card shows
// the newest «## YYYY-MM-DD review» block of shared/office/weekly-review.md.
test("WREV-1: the newest review block, its lines as plain text", () => {
  const P = O.reviewParse;
  assert.equal(P(""), null);
  assert.equal(P("# Reviews\n\nnothing yet\n"), null);
  const md = "# Weekly reviews\n\n## 2027-01-10 review\n- **orOS:** 3 PRs merged\n- Waymark beta\n\n## 2027-01-17 review\n### Done\n1. Studio APK\n- `Drive` 0.13 out\n\n## 2027-01-03 review\nold\n";
  const r = P(md);
  assert.equal(r.date, "2027-01-17");
  assert.deepEqual(r.lines.map((x) => x.text), ["Done", "Studio APK", "Drive 0.13 out"]);
  assert.equal(r.lines[0].head, true);
  assert.equal(P("## 2027-01-10 review\n" + "- x\n".repeat(60)).lines.length, 40);
  const tj = read("today/today.js");
  assert.match(tj, /oros-today-office-cards-5/);
  assert.ok(L.inTab("review", "work"));
  const of = read("today/office.js");
  ["d.review", "rv.of", "rv.open", "rv.more", "rv.none"].forEach((k) => assert.ok(of.split("\"" + k + "\"").length - 1 >= 2, k));
  assert.match(read("today/vskin.js"), /hall: \["hall", "review", "rules"\]/);
});
