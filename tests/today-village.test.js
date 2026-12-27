// Πίνακας Λ5–Λ28 (BR-TODAY-88): the Village rows on the Dashboard.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const V = require("../today/village.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const NOW = Date.parse("2026-12-23T20:00:00Z");
function office(extra) {
  return JSON.stringify(Object.assign({ version: 1, project: "null-jsfx", name: "NULL JSFX", updated: "2026-12-23T19:15:00+02:00", chan: "chan_01URrAevEQETNmN5AgSDLaD2" }, extra));
}

test("parse keeps version 1 office files only, plain text, https links, known kinds", () => {
  assert.equal(V.parse("{}"), null);
  assert.equal(V.parse(JSON.stringify({ version: 2, project: "x" })), null);
  assert.equal(V.parse(JSON.stringify({ version: 1, project: "Bad Slug" })), null);
  assert.equal(V.parse("x".repeat(70000)), null);
  const o = V.parse(office({ waiting: [
    { title: "Mix\u0000 v2 to hear", kind: "listen", since: "2026-12-21", minutes: 6, link: "javascript:alert(1)", thread: "cmsg_01URrAevEQETNmN5AgSDLaD2SfGkqyimyKmdUjxm1hXVRA" },
    { title: "Odd", kind: "dance", link: "http://x.example/" },
    { kind: "listen" }
  ] }), "null-jsfx.json");
  assert.equal(o.p, "null-jsfx");
  assert.equal(o.name, "NULL JSFX");
  assert.equal(o.waiting.length, 2);
  assert.equal(o.waiting[0].title, "Mix v2 to hear");
  assert.equal(o.waiting[0].link, "https://claude.ai/code/project/chan_01URrAevEQETNmN5AgSDLaD2?thread=cmsg_01URrAevEQETNmN5AgSDLaD2SfGkqyimyKmdUjxm1hXVRA");
  assert.equal(o.waiting[1].kind, "");
  assert.equal(o.waiting[1].link, "", "http is not a link");
  assert.ok(o.updated > 0);
});

test("thread links follow Π68: thread_url, a thread link, chan + thread, session, the plain link", () => {
  assert.equal(V.threadLink({ thread_url: "https://claude.ai/a", link: "https://x.example/" }, "chan_aaaaaaaa"), "https://claude.ai/a");
  assert.equal(V.threadLink({ link: "https://claude.ai/code/project/chan_x?thread=cmsg_abcdefgh" }, ""), "https://claude.ai/code/project/chan_x?thread=cmsg_abcdefgh");
  assert.equal(V.threadLink({ thread: "cmsg_abcdefgh", link: "https://github.com/x" }, "chan_aaaaaaaa"), "https://claude.ai/code/project/chan_aaaaaaaa?thread=cmsg_abcdefgh");
  assert.equal(V.threadLink({ session: "session_abcdefgh" }, ""), "https://claude.ai/code/session_abcdefgh");
  assert.equal(V.threadLink({ link: "https://github.com/x" }, ""), "https://github.com/x");
});

test("listening corner and device bench: their kinds, deadline first, then the oldest", () => {
  const a = V.parse(office({ waiting: [
    { title: "Render", kind: "see", since: "2026-12-20" },
    { title: "Master", kind: "listen", since: "2026-12-22", deadline: "2026-12-24" },
    { title: "Phone test", kind: "device" },
    { title: "Decide", kind: "decide" }
  ] }));
  const b = V.parse(JSON.stringify({ version: 1, project: "audio-works", name: "Audio Works", waiting: [{ title: "Mix", kind: "listen", since: "2026-12-19" }] }));
  const l = V.waits([a, b], ["listen", "see"]);
  assert.deepEqual(l.map((x) => x.title), ["Master", "Mix", "Render"]);
  assert.deepEqual(V.waits([a, b], ["device", "test"]).map((x) => x.title), ["Phone test"]);
});

test("releases of 7 days with the site warning; roads; PRs red first; shop gate checks", () => {
  const o = V.parse(office({
    released: [{ name: "NULL JSFX", version: "4.7", date: "2026-12-22", site_version: "4.6" }, { name: "Old", version: "1.0", date: "2026-12-01" }, { name: "Hub", version: "2.0", date: "2026-12-23", site_version: "2.0" }],
    milestones: [{ title: "Beta", due: "2026-12-01", done: true }, { title: "Store", due: "2026-12-20", blocks: true }, { title: "Launch", due: "2027-01-10" }],
    prs: [{ title: "Queue one", state: "queue", link: "https://github.com/a/b/pull/1" }, { title: "Red", state: "ci-red" }, { title: "Bad", state: "x" }],
    shop: { write_window: "open", test_plugins: ["Store Pulse"], checked: "2026-12-20T10:00:00+02:00" }
  }));
  const r = V.releases([o], "2026-12-23");
  assert.deepEqual(r.map((x) => [x.version, x.warn]), [["2.0", false], ["4.7", true]]);
  const rd = V.roads([o], "2026-12-23");
  assert.equal(rd[0].done, 1);
  assert.equal(rd[0].all, 3);
  assert.equal(rd[0].next.title, "Store");
  assert.equal(rd[0].next.late, true);
  assert.equal(rd[0].hold.title, "Store");
  assert.deepEqual(V.prs([o]).map((x) => x.state), ["ci-red", "queue"]);
  const sh = V.shops([o], NOW);
  assert.equal(sh[0].win, "open");
  assert.deepEqual(sh[0].test, ["Store Pulse"]);
  assert.equal(sh[0].old, true, "a check older than 48 hours warns");
});

test("today's post puts Instagram first; press keeps 30 days, newest first", () => {
  const o = V.parse(office({
    announce: [{ date: "2026-12-23", title: "Newsletter", kind: "newsletter" }, { date: "2026-12-23", title: "Cover", kind: "instagram", time: "18:30", link: "https://instagram.com/p/x", done: true }, { date: "2026-12-23", title: "Bad", kind: "instagram", time: "25:00", link: "javascript:alert(1)" }, { date: "2027-01-10", title: "Later" }],
    press: [{ title: "Review", outlet: "Paper", date: "2026-12-10", kind: "review", quote: "q".repeat(300) }, { title: "Old", date: "2026-11-20" }, { title: "Mention", date: "2026-12-20" }]
  }));
  const ps = V.posts([o], "2026-12-23", 6);
  assert.deepEqual(ps.map((x) => x.title), ["Bad", "Cover", "Newsletter"]);
  assert.deepEqual([ps[1].time, ps[1].link, ps[1].done, ps[1].insta], ["18:30", "https://instagram.com/p/x", true, true]);
  assert.deepEqual([ps[0].time, ps[0].link, ps[0].done], ["", "", false]);
  const pr = V.press([o], "2026-12-23");
  assert.deepEqual(pr.map((x) => x.title), ["Mention", "Review"]);
  assert.equal(pr[1].kind, "review");
  assert.ok(pr[1].quote.length <= 200);
  assert.equal(V.press([o], "2027-01-12").length, 1);
});

test("Λ6: the inbox next to the office folder and an entry that approves nothing", () => {
  assert.equal(V.inboxPath("Claude/Κοινό/shared/office", "NULL JSFX"), "Claude/Κοινό/inbox/NULL JSFX.md");
  assert.equal(V.inboxPath("Claude/Κοινό/shared/office", "../x"), "");
  assert.equal(V.inboxPath("Elsewhere/office", "orOS"), "");
  const e = V.noteEntry(NOW, "ab12cd34", "orOS", "Mix v2", "Sounds\nfine", "Europe/Athens");
  assert.match(e.key, /^oros-\d{8}-pinakas-note-ab12cd34$/);
  assert.ok(e.text.indexOf(e.key) > 0);
  assert.match(e.text, /\nStatus: NEW\n/);
  assert.match(e.text, /Test note from the owner \(information only, not approval\): «Sounds fine»/);
  assert.match(e.text, /this note approves nothing/);
  assert.match(e.text, /Europe\/Athens · from orOS \/ Πίνακας · id /);
});

test("hourglass, next live job and ready material", () => {
  const h = V.hourglass({ today: "2026-12-23", from: "2026-12-21", days: { "2026-12-21": 3600000, "2026-12-23": 1800000 }, goal: 240 });
  assert.equal(h.days.length, 7);
  assert.equal(h.total, 5400000);
  assert.equal(h.days[2].today, true);
  assert.equal(h.days[3].future, true);
  assert.equal(h.goal, 240);
  const ev = [{ date: "2026-12-23", start: "09:00", label: "Δουλειά", title: "Past" }, { date: "2026-12-24", label: "Personal", title: "Home" }, { date: "2026-12-27", start: "18:00", label: "Δουλειές", title: "Conference" }];
  const g = V.gig(ev, "2026-12-23", "20:00");
  assert.equal(g.ev.title, "Conference");
  assert.equal(g.days, 4);
  assert.equal(V.gig([{ date: "2026-12-24", label: "Work", title: "Gig" }], "2026-12-23", "20:00").days, 1);
  assert.equal(V.gig([{ date: "2026-12-24", label: "Holiday" }], "2026-12-23", "20:00"), null);
  const m = V.material([{ name: "a/x.zip", path: "/p/a/x.zip", mtime: 1 }, { name: "b/readme.md", path: "/p" }, { name: "c/y.wav", path: "/p/c/y.wav", mtime: 5 }, { name: "c/.hidden.mp3", path: "/p" }]);
  assert.deepEqual(m.map((x) => [x.name, x.kind]), [["y.wav", "a"], ["x.zip", "z"]]);
});

test("layout: sixteen S/M/L tiles at the end of the all profile, tabs, joins once", () => {
  assert.deepEqual(L.VILLAGE, ["listen", "devices", "gateok", "gig", "posts", "press", "releases", "roads", "prs", "shopgate", "rest", "fridge", "hours", "boards", "material", "routines"]);
  L.VILLAGE.forEach((id) => {
    assert.ok(L.WIDGETS[id], id);
    assert.ok(L.WIDGETS[id].sizes.every((s) => ["S", "M", "L"].indexOf(s) >= 0), id);
    assert.ok(L.ORDER.indexOf(id) >= 0, id);
    assert.ok(L.PROFILES.all.indexOf(id) > L.PROFILES.all.indexOf("sync"), id);
  });
  assert.equal(L.PROFILES.all.indexOf("listen"), L.PROFILES.all.indexOf("sync") + 1);
  assert.ok(L.inTab("fridge", "life") && L.inTab("boards", "work") && !L.inTab("rest", "money"));
  const tj = read("today/today.js");
  assert.match(tj, /localStorage\.getItem\("oros-today-village"\)/);
  assert.match(tj, /L\.withNew\(layout, L\.VILLAGE, \["sync", "gatechg", "usage"\]\)/);
  assert.match(tj, /if \(L\.VILLAGE\.indexOf\(id\) >= 0\) return window\.OrosTodayVillage \? window\.OrosTodayVillage\.widget\(id, it, villageCtx\(\)\) : null;/);
  assert.match(tj, /window\.OrosTodayVillage\.load\(villageCtx\(\), L\.ids\(layout\), false\)/);
  assert.match(read("today/index.html"), /<script src="village\.js\?v=[^"]+"><\/script>\n  <script src="today\.js/);
});

test("the widgets read only, write text only, open https only; the note goes through orosGate.note", () => {
  const v = read("today/village.js");
  assert.doesNotMatch(v, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  assert.doesNotMatch(v, /\.writeText\(|\.write\(|\.rm\(|\.mv\(|fetch\(/, "no file writes or network of its own");
  assert.match(v, /root\.open\(u, "_blank", "noopener,noreferrer"\)/);
  assert.match(v, /function openUrl\(u\) \{ u = https\(u\);/);
  assert.match(v, /G\.note\(path, e\.text, e\.key\)/);
  const g = read("gate/gate.js");
  const i = g.indexOf("    note: function (path, text, key) {"), j = g.indexOf("\n    },\n", i);
  assert.ok(i > 0 && j > i);
  const n = g.slice(i, j);
  assert.match(n, /addEditFresh\(a, Date\.now\(\), LIVE_WAIT_MS\)/);
  assert.match(n, /if \(!fresh\) return \{ ok: false, why: "stale" \};/);
  assert.match(n, /mode: "append", key: key/);
  assert.match(n, /\^Claude\\\/\[\^\/\\\\\]\{1,60\}\\\/inbox\\\/\[\^\/\\\\\]\{1,60\}\\\.md\$/);
  assert.doesNotMatch(n, /remember\(/, "the owner's own note is not one of Claude's changes");
});

test("host and providers: read only, names hidden under Sensitive work", () => {
  const h = read("today/host.js");
  ["boards: boards,", "stickyNotes: stickyNotes,", "tsWeek: tsWeek,", "nextEvents: nextEvents,", "breakNext: breakNext,", "gateWaiting: gateWaiting,"].forEach((k) => assert.ok(h.indexOf(k) > 0, k));
  const i = h.indexOf("  function gateWaiting() {"), j = h.indexOf("  var STATS_APPS", i);
  const ctx = { readJSON: (k) => (k === "oros-gate" ? { on: true } : null), root: { orosGate: { waiting: () => [
    { id: "q1", kind: "delete", tool: "files_delete", app: "files", n: 3, asked: 5, exp: 9, paths: ["Claude/x"], why: "secret reason" },
    { id: "q2", kind: "folder", tool: "claude_folders_request", path: "Drive/x" }
  ] } } };
  vm.createContext(ctx);
  vm.runInContext(h.slice(i, j) + "\nthis.out = gateWaiting();", ctx);
  assert.equal(ctx.out.length, 2);
  assert.equal(JSON.stringify(ctx.out[0]), JSON.stringify({ id: "q1", kind: "delete", tool: "files_delete", app: "files", n: 3, asked: 5, exp: 9 }));
  assert.equal(ctx.out[1].path, undefined);
  const kb = require("../kanban/today.js");
  const today = "2026-12-23";
  const boards = kb.boards({ today, readJSON: () => ({ boards: [
    { id: "b1", name: "Γλαρόλυκοι", columns: [{ id: "c1", name: "To do", cards: [{ id: "x", due: "2026-12-20" }, { id: "y", due: "2026-12-23" }] }, { id: "c2", name: "Done", cards: [{ id: "z", due: "2026-12-01" }] }] },
    { id: "b2", name: "Old", archived: true, columns: [] }, { id: "tpl-1", name: "Template", columns: [] }
  ] }) });
  assert.equal(boards.length, 1);
  assert.deepEqual([boards[0].late, boards[0].today, boards[0].cols[1].k], [1, 1, 1]);
  assert.match(read("stickies/today.js"), /    notes: function \(ctx\) \{/);
  assert.match(read("timesheet/today.js"), /    days: function \(ctx, from, to\) \{/);
  assert.match(read("calendar/today.js"), /    next: function \(ctx, days\) \{/);
  assert.match(h, /return strictOn\(\) \? \{ strict: true, n: l\.length \} : \{ list: l \};/);
});

test("Λ13: consignments name the titles that run out within 30 days", () => {
  const tj = read("today/today.js");
  assert.match(tj, /L\.ids\(layout\)\.indexOf\("runout"\) < 0 && L\.ids\(layout\)\.indexOf\("consign"\) < 0/);
  assert.match(tj, /roRes\.v\.filter\(function \(x\) \{ return x\.out \|\| x\.days <= 30; \}\)/);
  assert.equal(tj.split('"cn.reprint":').length - 1, 2, "EN+EL");
});

test("words in EN and EL, help in both, Bible", () => {
  const v = read("today/village.js");
  const en = v.slice(v.indexOf("    en: {"), v.indexOf("    el: {")), el = v.slice(v.indexOf("    el: {"), v.indexOf("  var LANG ="));
  const keys = (s) => (s.match(/"[a-z]+\.[A-Za-z0-9-]+":/g) || []).sort();
  assert.deepEqual(keys(en), keys(el));
  L.VILLAGE.forEach((id) => { assert.ok(en.indexOf('"w.' + id + '":') > 0 && en.indexOf('"d.' + id + '":') > 0, id); });
  assert.match(read("today/help.en.txt"), /`Listening corner`/);
  assert.match(read("today/help.el.txt"), /`Γωνιά ακρόασης`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-88 · the Village rows/);
});

// AI-1 / CR-1 (Chris 2026-12-27 «να είναι πλήρως ισότιμα»): the Routines card.
test("Routines: Claude's run files first, office routines of other projects, problems first", () => {
  const CR = require("../automations/claude.js");
  const now = Date.parse("2026-12-27T12:00:00Z");
  const run = (slug, out, next, extra) => CR.parseRun(JSON.stringify(Object.assign({ v: 1, name: slug, next, last: { at: "2026-12-27T05:40:00Z", out, line: "line " + slug } }, extra || {})), "orOS", slug);
  const runs = [run("ai-morning", "findings", "2026-12-28T05:37:00Z"), run("backup-weekly", "clean", "2027-01-03T01:17:00Z"),
    run("ci-health", "failed", "2026-12-29T12:41:00Z"), run("deps-cve", "clean", "2026-12-26T07:46:00Z")];
  const ctl = CR.askRun(CR.setPause(CR.cleanControl(null), "orOS/backup-weekly", true, now), "orOS/ai-morning", now);
  const oros = V.parse(JSON.stringify({ version: 1, project: "oros", name: "orOS", updated: "2026-12-27T10:00:00Z",
    routines: [{ name: "Old orOS line", last: "2026-12-26T10:00:00Z", result: "ok" }] }), "oros.json");
  const nj = V.parse(office({ routines: [{ name: "Weekly CI", next: "2026-12-30T10:00:00+02:00", last: "2026-12-23T10:00:00+02:00", result: "issues", note: "two red\u0000 runs", thread: "cmsg_01URrAevEQETNmN5AgSDLaD2SfGkqyimyKmdUjxm1hXVRA" },
    { name: "Bad", result: "maybe" }, { result: "ok" }] }), "null-jsfx.json");
  assert.equal(nj.routines.length, 2);
  assert.equal(nj.routines[0].note, "two red runs");
  assert.match(nj.routines[0].link, /^https:\/\/claude\.ai\/code\/project\/chan_/);
  assert.equal(nj.routines[1].result, "");
  const rows = V.routines([oros, nj], runs, ctl, now, CR);
  // orOS has run files, so its office routines[] stays out (no double rows)
  assert.ok(!rows.some((x) => x.name === "Old orOS line"));
  assert.deepEqual(rows.map((x) => x.name + ":" + x.state), ["ci-health:failed", "deps-cve:late", "Weekly CI:issues", "ai-morning:asked", "backup-weekly:paused", "Bad:new"]);
  const am = rows.find((x) => x.name === "ai-morning");
  assert.equal(am.asked, true);
  assert.equal(rows.find((x) => x.name === "backup-weekly").paused, true);
  // findings with nothing asked = «found something»
  const rows2 = V.routines([], runs, CR.cleanControl(null), now, CR);
  assert.equal(rows2.find((x) => x.name === "ai-morning").state, "issues");
});

test("Routines: in the Village list, layout, words, Automations uses the same reading code", () => {
  assert.ok(L.VILLAGE.includes("routines"));
  assert.ok(L.spec("routines"));
  const src = read("today/village.js");
  const html = read("today/index.html");
  assert.ok(html.indexOf("../automations/claude.js") > 0 && html.indexOf("../automations/claude.js") < html.indexOf("village.js?"));
  assert.match(src, /CR\.saveControl\(F, crs\.ctl/);
  assert.match(read("automations/app.js"), /CR\.loadAll\(F\)/);
  assert.match(read("automations/app.js"), /CR\.saveControl\(F, crCtl/);
  assert.match(read("today/today.js"), /oros-today-routines/);
  for (const k of ["w.routines", "d.routines", "ru.need", "ru.pause", "ru.again", "ru.s.issues", "ru.manage"]) {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  }
});
