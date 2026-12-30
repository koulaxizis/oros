// Smart top bar (smartbar.js, SB1): the pure model, the shell wiring,
// the Settings card and the strings in every language.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require("../smartbar.js");
const A = require("../smartbar-apps.js");
const L = require("../smartbar-live.js");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("prefs: unknown and repeated kinds are dropped, absent means no chip", () => {
  assert.deepStrictEqual(M.parse('{"v":1,"list":["event","bogus","event","sales"]}'), { v: 1, list: ["event", "sales"] });
  assert.strictEqual(M.parse("not json"), null);
  assert.strictEqual(M.parse('{"v":1}'), null);
  assert.deepStrictEqual(M.listOf(null), []);
});

test("toggle adds at the end, removes, and refuses unknown kinds", () => {
  assert.deepStrictEqual(M.toggle(["event"], "water", true), ["event", "water"]);
  assert.deepStrictEqual(M.toggle(["event", "water"], "event", false), ["water"]);
  assert.deepStrictEqual(M.toggle(["event"], "event", true), ["event"]);
  assert.deepStrictEqual(M.toggle(["event"], "nope", true), ["event"]);
});

test("step moves one place and stops at the ends", () => {
  assert.deepStrictEqual(M.step(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepStrictEqual(M.step(["a", "b", "c"], "b", 1), ["a", "c", "b"]);
  assert.deepStrictEqual(M.step(["a", "b"], "a", -1), ["a", "b"]);
  assert.deepStrictEqual(M.step(["a", "b"], "b", 1), ["a", "b"]);
  assert.deepStrictEqual(M.step(["a"], "x", 1), ["a"]);
});

test("nextEvent: a running row wins, then the first ahead; past, untimed, info and hidden apps skip", () => {
  const rows = [
    { app: "calendar", time: "09:00", end: "10:00", title: "Past", kind: "event" },
    { app: "todo", time: null, title: "Untimed", kind: "task" },
    { app: "health", time: "11:00", title: "Doctor", kind: "event" },
    { app: "calendar", time: "12:30", end: null, title: "Lunch", kind: "event" },
    { app: "today", time: "11:05", title: "Info", kind: "info" },
    { app: "calendar", time: "13:00", end: "14:00", title: "Review", kind: "event" }
  ];
  const hidden = { health: true };
  let ev = M.nextEvent(rows, 11 * 60, hidden);
  assert.strictEqual(ev.row.title, "Lunch");
  assert.strictEqual(ev.left, 90);
  assert.strictEqual(ev.now, false);
  ev = M.nextEvent(rows, 13 * 60 + 20, hidden);
  assert.strictEqual(ev.row.title, "Review");
  assert.strictEqual(ev.now, true);
  assert.strictEqual(M.nextEvent(rows, 14 * 60, hidden), null);
  // without the hidden map the Health row would show: the shell always passes it
  assert.strictEqual(M.nextEvent(rows, 10 * 60 + 30, {}).row.title, "Doctor");
  assert.strictEqual(M.nextEvent(null, 0), null);
});

test("taskCount: tasks only, plus the late rows folded away", () => {
  const g = {
    overdue: [{ kind: "task" }, { kind: "task" }],
    today: [{ kind: "task" }, { kind: "event" }],
    overdueMore: { todo: 3 }
  };
  assert.strictEqual(M.taskCount(g), 6);
  assert.strictEqual(M.taskCount(null), 0);
});

test("FOCUS-GOAL: focusDay reads today's sessions and the goal from Time's data", () => {
  const d = JSON.stringify({ pmGoal: 4, pmDays: { "2026-12-13": 2, "2026-12-12": 5 } });
  assert.deepStrictEqual(M.focusDay(d, null, "2026-12-13"), { n: 2, goal: 4 });
  assert.deepStrictEqual(M.focusDay(d, null, "2026-12-14"), { n: 0, goal: 4 });
  assert.deepStrictEqual(M.focusDay(d, JSON.stringify({ phase: "break", idle: 1, done: 1 }), "2026-12-13"), { n: 3, goal: 4 });
  assert.strictEqual(M.focusDay(JSON.stringify({ pmDays: { "2026-12-13": 2 } }), null, "2026-12-13"), null);
  assert.strictEqual(M.focusDay("{bad", null, "2026-12-13"), null);
  assert.strictEqual(M.focusDay(null, null, "2026-12-13"), null);
});

test("focusOf reads the Time app's Pomodoro leg", () => {
  const now = 1700000000000;
  assert.deepStrictEqual(M.focusOf(JSON.stringify({ phase: "work", end: now + 60000 }), now), { phase: "work", left: 60000 });
  assert.strictEqual(M.focusOf(JSON.stringify({ phase: "break", end: now + 1000 }), now).phase, "break");
  assert.strictEqual(M.focusOf(JSON.stringify({ phase: "work", end: now - 1 }), now), null);
  assert.strictEqual(M.focusOf(JSON.stringify({ phase: "work", end: now + 7 * 3600000 }), now), null);
  assert.strictEqual(M.focusOf("{bad", now), null);
  assert.strictEqual(M.clock(65000), "1:05");
  assert.strictEqual(M.clock(1500), "0:02");
  assert.strictEqual(M.clock(3600000 + 61000), "1:01:01");
});

test("monthSpent: this month's expenses, deleted rows and income left out", () => {
  const data = {
    set: { cur: "EUR" },
    tx: [
      { id: "a", m: 5, d: "2026-11-02", a: 1250, k: "o" },
      { id: "b", m: 5, d: "2026-11-03", a: 9999, k: "i" },
      { id: "c", m: 5, d: "2026-10-30", a: 500, k: "o" },
      { id: "d", m: 5, d: "2026-11-10", a: 750, k: "o" },
      { id: "e", m: 5, d: "2026-11-11", a: 100, k: "o" }
    ],
    tombs: { "tx:e": 6 }
  };
  assert.deepStrictEqual(M.monthSpent(data, "2026-11"), { cents: 2000, cur: "EUR", n: 2 });
  assert.strictEqual(M.monthSpent({ tx: [] }, "2026-11"), null);
  assert.strictEqual(M.monthSpent(null, "2026-11"), null);
  assert.strictEqual(M.monthSpent({ tx: [{ id: "x", m: 1, d: "2026-11-01", a: 100, k: "o" }], set: { cur: "bad" } }, "2026-11").cur, "EUR");
});

test("money drops the cents from 1,000 up", () => {
  assert.strictEqual(M.money(3150, "EUR", "en-GB"), "€31.50");
  assert.strictEqual(M.money(124000, "EUR", "en-GB"), "€1,240");
});

test("shell wiring: loaded after widgets.js, attached outside a single app, fit hook, settings bridge", () => {
  const html = read("index.html");
  const iw = html.indexOf('<script src="widgets.js'), is = html.indexOf('<script src="smartbar.js'), ish = html.indexOf('<script src="shell.js');
  assert.ok(iw > 0 && is > iw && ish > is, "smartbar.js loads after widgets.js and before shell.js");
  const sh = read("shell.js");
  assert.match(sh, /window\.orosSmartBar && !SOLO\) \{\s*window\.orosSmartBar\.attach\(/);
  assert.match(sh, /strict: function \(\) \{ return !!strictLevelNow\(\); \}/);
  assert.match(sh, /SB\.fitReset\(\)/);
  assert.match(sh, /lvl === 2 && SB\) \{ while \(SB\.fitDrop\(1\)\)/);
  assert.match(sh, /lvl >= max\) \{ if \(SB\) \{ while \(SB\.fitDrop\(0\)\)/);
  assert.match(sh, /\/\^smartbar:\/\.test\(name\)/);
  assert.match(sh, /\/\^smartbar-move:\/\.test\(name\)/);
  assert.match(sh, /smartbar: !SOLO && window\.orosSmartBar/);
  assert.match(sh, /tickSafe\("smartbarTick"/);
  const src = read("smartbar.js");
  // chip text goes in through textContent only; innerHTML is for the fixed icons
  // PEEK-1: the peek panels add the shell's own weather icons (wxIconFor / wxDayIcon, static SVG)
  assert.deepStrictEqual(src.match(/innerHTML = [^;]+;/g), ["innerHTML = icon(kind);", "innerHTML = IC.more;", "innerHTML = icon(k);",
    'innerHTML = w.icon || "";', 'innerHTML = x.icon || "";', 'innerHTML = d.icon || "";', "innerHTML = ic;"]);
  assert.match(sh, /hours: wxHourlyRows\(c && c\.hourly\)\.map\(function \(r\) \{ return \{ t: r\.t\.slice\(11, 16\), icon: wxDayIcon\(r\.code\)/, "RAIN-1: the hours' icons are the shell's own");
  assert.match(src, /function cb\(cls, ic, label, fn\)/);           // NOWPLAY-1: ic is one of IC_PREV / IC_PLAY / IC_PAUSE / IC_NEXT
  assert.match(sh, /icon: wxDayIcon\(r\.code\)/);
  assert.match(src, /if \(strict\(\)\) return null;/);                  // till sales; the Budget card hides in smartbar-apps.js (BUD-CARD)
  assert.match(read("smartbar-apps.js"), /if \(strict\(\) \|\| appLocked\("budget"\)\) return null;/);
});

test("Settings: card, search row, scope, and strings in EN, EL and DE", () => {
  const set = read("settings/settings.js");
  assert.match(set, /if \(s\.smartbar\) \{/);
  // GALLERY-1 + structure review 8: cards are added and ordered only in the widget gallery
  assert.match(set, /act\("widgets\.gallery"\)/);
  assert.match(set, /set\("smartbar-look", v\)/);
  const C = require("../settings/core.js");
  assert.strictEqual(C.scopeOf("smartbar"), "computers");   // LOOK-1: shared between computers
  const core = read("settings/core.js");
  assert.match(core, /\["smartbar", "appearance", "sb\.title", null, null, "smartbar"\]/);
  ["sb.title", "sb.hint", "sb.money", "sb.left", "sb.right", "w.smartbar"].forEach((k) => {
    assert.strictEqual(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  });
});

test("shell strings for every chip in EN, EL and DE", () => {
  const tr = read("translations.js");
  const keys = M.KINDS.map((k) => "sb.k." + k).concat(["sb.event.now", "sb.event.in", "sb.event.short", "sb.event.hidden", "sb.event.tip",
    "sb.focus.work", "sb.focus.break", "sb.focus.tip", "sb.tasks.one", "sb.tasks.n", "sb.tasks.tip", "sb.water.tip",
    "sb.budget.label", "sb.budget.tip", "sb.sales.label", "sb.sales.tip", "sb.savefail", "sb.more.tip", "sb.more.title",
    "sb.habits.label", "sb.plants.label", "sb.chores.label", "sb.kanban.label", "sb.invoices.label", "sb.list.tip", "sb.list.more",
    "sb.invoices.tip", "sb.trip.today", "sb.trip.tomorrow", "sb.trip.in", "sb.trip.tip", "sb.timer.tip",
    "sb.habits.one", "sb.plants.one", "sb.chores.one", "sb.kanban.one", "sb.invoices.one",
    "sb.tmr.name", "sb.tmr.tip", "sb.tmr.stop", "sb.sw.label", "sb.sw.tip", "sb.sw.stop", "sb.rec.paused", "sb.rec.tip", "sb.rec.tip.p", "sb.rec.stop",
    "sb.ai.label", "sb.ai.searches", "sb.ai.near", "sb.ai.tip", "sb.ai.web", "sb.ai.srch",
    "sb.bat.label", "sb.bat.charging", "sb.bat.low", "sb.bat.tip", "sb.play.tip",
    "sb.menu.title", "sb.menu.hide", "sb.menu.hidden", "sb.menu.zl", "sb.menu.zc", "sb.menu.zr", "sb.menu.earlier", "sb.menu.later", "sb.menu.remove", "sb.menu.settings",
    "sb.note.aiNear", "sb.note.aiOver", "sb.note.budNeg", "sb.note.budNegB", "sb.week.out", "sb.week.screen",
    "sb.alarm.inM", "sb.alarm.inH", "sb.alarm.tip", "sb.alarm.next", "sb.alarm.skip", "sb.alarm.off", "sb.alarm.skipL", "sb.alarm.offL", "sb.alarm.skipped", "sb.alarm.undo", "sb.k.recent", "sb.recent.tip", "sb.recent.all", "sb.baby.since", "sb.baby.feed", "sb.baby.feeding", "sb.baby.ago", "sb.baby.asleep", "sb.baby.awake", "sb.baby.qFeed", "sb.baby.qBottle", "sb.baby.qSleep", "sb.baby.qWake", "sb.baby.qDiaper", "sb.join.next", "sb.join.join", "sb.join.joinL", "sb.join.route", "sb.join.routeL", "pk.rainHour", "pk.dryHour", "sb.room.title", "sb.room.most", "sb.room.pet", "sb.room.manage", "sb.mail.read", "sb.mail.readL", "sb.mail.archive", "sb.mail.archiveL", "sb.water.today", "sb.water.add", "sb.week.water", "sb.ag.late", "sb.ag.today", "sb.ag.done", "sb.ag.doneL", "sb.wish.send", "sb.wish.sendL", "sb.wish.bday", "sb.wish.anniv", "sb.wish.bdayS", "sb.wish.annivS", "sb.bill.unnamed", "sb.bill.tip", "sb.bill.more",
    "sb.cloud.held", "sb.cloud.fail", "sb.cloud.dirty", "sb.cloud.full", "sb.cloud.tip.held", "sb.cloud.tip.fail", "sb.cloud.tip.dirty", "sb.cloud.tip.full", "sb.cloud.mins", "sb.cloud.hrs", "sb.ag.baby", "sb.ag.health", "sb.ag.cycle", "sb.feeds.label", "sb.feeds.one", "sb.feeds.tip", "sb.feeds.newest", "sb.focus.today", "sb.focus.goal", "sb.focus.met"]);
  keys.forEach((k) => {
    assert.strictEqual(tr.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  });
  const src = read("smartbar.js") + read("smartbar-live.js");
  (src.match(/t\("sb\.[a-z.]+"\)/g) || []).forEach((m) => {
    const k = m.slice(3, -2);
    assert.ok(keys.indexOf(k) !== -1 || k === "sb.k.", "string " + k + " is listed");
  });
});

test("SB3 looks: kept only when known, never under high contrast, wired to Settings", () => {
  assert.deepStrictEqual(M.parse('{"v":1,"list":["event"],"look":"glass"}'), { v: 1, list: ["event"], look: "glass" });
  assert.deepStrictEqual(M.parse('{"v":1,"list":[],"look":"neon"}'), { v: 1, list: [] });
  assert.deepStrictEqual(M.parse('{"v":1,"list":[],"look":""}'), { v: 1, list: [] });
  assert.strictEqual(M.lookOf(null), "");
  assert.strictEqual(M.lookOf({ v: 1, list: [], look: "midnight" }), "midnight");
  assert.deepStrictEqual(M.LOOKS, ["", "glass", "midnight", "solid", "islands"]);
  const src = read("smartbar.js");
  // every look rule is scoped away from high contrast
  src.split("\n").filter((l) => /html\[data-oros-bar/.test(l) && !/prefers-reduced-transparency/.test(l))
    .forEach((l) => assert.match(l, /:not\(\[data-oros-contrast=\\"high\\"\]\)/, l));
  assert.match(src, /if \(lookOf\(stored\(\)\)\) \{ injectCss\(\); applyLook\(\); \}/);
  assert.match(read("shell.js"), /name === "smartbar-look"\) \{[\s\S]{0,200}setLook\(String\(value \|\| ""\)\)/);
  const set = read("settings/settings.js"), core = read("settings/core.js");
  assert.match(set, /set\("smartbar-look", v\)/);
  ["sb.look", "sb.look.classic", "sb.look.glass", "sb.look.midnight", "sb.look.solid", "sb.look.hint"].forEach((k) => {
    assert.strictEqual(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  });
});

test("SB4 bar window: only the bar, its title kept, apps open in the main window", () => {
  const sh = read("shell.js"), css = read("style.css"), src = read("smartbar.js");
  assert.match(sh, /if \(h !== "#bar-win" \|\| window\.top !== window\) return;/);
  assert.match(sh, /document\.title = "orOS bar";/);
  assert.match(sh, /if \(BARWIN && barwinOpen\(id\)\) return;/);
  assert.match(sh, /if \(BARWIN\) return;\s+\/\/ SB4: the launcher finds the bar window by its title/);
  // the main window answers only well-formed asks, never in the bar or a single app
  assert.match(sh, /if \(BARWIN \|\| SOLO \|\| !d \|\| d\.t !== "open" \|\| typeof d\.at !== "number"\) return;/);
  assert.match(sh, /if \(d\.id && !BAR_APP_RE\.test\(String\(d\.id\)\)\) return;/);
  assert.match(sh, /fetch\("\/__oros-open"[^)]*\)[^;]*method: "POST", headers: \{ "X-Oros-Bar": "1" \}/);
  assert.match(css, /html\.barwin body > \*:not\(#oros-bar\) \{ display: none !important; \}/);
  // every open path hands over (chips go through __orosOpenAt and openApp), only on a tap,
  // with the chip's target; nothing renames the bar window
  assert.match(sh, /if \(BARWIN\) \{ if \(app && app\.id && barwinTapped\(\)\) barwinOpen\(app\.id\); return; \}/);
  assert.match(sh, /if \(BARWIN\) \{ if \(barwinTapped\(\)\) barwinOpen\(appId, t\); return; \}/);
  assert.match(sh, /document\.title = BARWIN \? "orOS bar" : "orOS";/);
  assert.match(sh, /window\.__orosOpenAt\(String\(d\.id\), d\.target\)/);
  // behind the screen lock the chips go (no lock screen over the bar window)
  assert.match(src, /var lk = locked\(\);\s+if \(box\.hidden !== lk\)/);
});

test("fold: chips that do not fit, and every chip on a phone, go behind one button that unfolds them", () => {
  const src = read("smartbar.js");
  assert.match(src, /var FOLD_W = 600;/);
  assert.match(src, /function folded\(\) \{ return \(root\.innerWidth \|\| 0\) <= FOLD_W; \}/);
  // fitDrop never folds the button itself, and the button stays last in the row
  assert.match(src, /!el\.hidden && !\(more && el === more\.el\)/);
  assert.match(src, /box\.appendChild\(more\.el\);\s+\/\/ always last/);
  // the panel draws chip text through textContent only and closes on Escape and outside taps
  const fill = src.slice(src.indexOf("function makeCard"), src.indexOf("function onPopKey"));
  assert.deepStrictEqual(fill.match(/innerHTML = [^;]+;/g), ["innerHTML = icon(k);"], "only fixed icons go through innerHTML");
  assert.match(fill, /v\.textContent = val;/);
  assert.match(src, /e\.key === "Escape" && pop/);
  assert.match(src, /addEventListener\("touchstart", onPopDown, true\)/);
  // behind the lock nothing unfolds; the desktop bar window has no room for a panel
  assert.match(src, /if \(lk\) \{ closePop\(\); closePeek\(\); paintHome\(\); return; \}/);
  assert.match(src, /html\.barwin \.sb-chip\.sb-more \{ display: none !important; \}/);
});

test("SB5 agendaCard: counts, the next trip, today's lines and the running timer", () => {
  const T = "2026-11-16";
  const rows = [
    { app: "x", id: "a", title: "Water the fern", kind: "task", due: "2026-11-15" },
    { app: "x", id: "b", title: "Feed", kind: "task", due: T },
    { app: "x", id: "c", title: "Later", kind: "task", due: "2026-11-18" },
    { app: "x", id: "d", title: "Note", kind: "info", due: T },
    { app: "x", id: "e", title: "Starts", kind: "event", due: T }
  ];
  assert.deepStrictEqual(A.agendaCard("plants", rows, T), { n: 2, first: rows[0] });
  assert.strictEqual(A.agendaCard("kanban", rows, T).n, 3);                 // + the card that starts today
  assert.deepStrictEqual(A.agendaCard("invoices", rows, T), { n: 1, first: rows[0] });   // late only
  assert.strictEqual(A.agendaCard("invoices", [{ title: "Rec", kind: "task", due: null }], T), null);
  assert.strictEqual(A.agendaCard("habits", [], T), null);
  const trips = [
    { title: "Lisbon day 2", kind: "event", due: "2026-11-20", target: { trip: "t1", tab: "plan" } },
    { title: "Lisbon", kind: "event", due: "2026-11-19", target: { trip: "t1", tab: "" } },
    { title: "Rome", kind: "event", due: "2026-12-01", target: { trip: "t2", tab: "" } }
  ];
  const tr = A.agendaCard("trip", trips, T);
  assert.strictEqual(tr.days, 3);
  assert.strictEqual(tr.row.title, "Lisbon");
  assert.strictEqual(A.agendaCard("meal", rows, T).row.title, "Note");
  assert.strictEqual(A.agendaCard("timer", rows, T), null);                 // only the "run" line
  assert.strictEqual(A.agendaCard("timer", [{ id: "run", title: "Since 09:00", kind: "info" }], T).row.id, "run");
  assert.strictEqual(A.agendaCard("plants", rows, "bad"), null);
  assert.strictEqual(A.dayGap("2026-03-28", "2026-03-30"), 2);              // DST-safe
  // every new card names a real app and is a known kind
  Object.keys(A.AGENDA).forEach((k) => {
    assert.ok(M.KINDS.includes(k), k);
    assert.ok(fs.existsSync(path.join(ROOT, A.AGENDA[k][0], "today.js")), A.AGENDA[k][0] + " has a Today provider");
  });
  assert.ok(M.MONEY.invoices, "invoices hide under Sensitive work");
  assert.deepStrictEqual(Object.keys(M.APPS).sort(), A.KINDS.slice().sort(), "smartbar.js knows which kinds load smartbar-apps.js");
});

// SB-LIVE (v1.3.0): live pills for Time timers, the stopwatch and a Screen Capture recording.
test("SB-LIVE prefs: live pills on when absent, off kept, row puts them first", () => {
  assert.strictEqual(M.liveOf(null), true);
  assert.strictEqual(M.liveOf(M.parse('{"v":1,"list":["event"]}')), true);
  const off = M.parse('{"v":1,"list":["event"],"live":false}');
  assert.deepStrictEqual(off, { v: 1, list: ["event"], live: false });
  assert.strictEqual(M.liveOf(off), false);
  assert.deepStrictEqual(M.parse('{"v":1,"list":[],"live":"no"}'), { v: 1, list: [] });
  assert.deepStrictEqual(M.rowOf(null), ["rec", "tmr", "sw"]);
  assert.deepStrictEqual(M.rowOf(M.parse('{"v":1,"list":["water"]}')), ["rec", "tmr", "sw", "water"]);
  assert.deepStrictEqual(M.rowOf(off), ["event"]);
  // live kinds are never kinds the person ticks
  M.LIVE.forEach((k) => assert.strictEqual(M.KINDS.indexOf(k), -1, k));
});

test("SB-LIVE model: the timer ending first, the stopwatch while it runs, the recording", () => {
  const CC = require("../time/clock-core.js");
  const now = 1e12;
  const list = CC.timerNorm([
    { id: "aaaa1", name: "Pasta", dur: 600000, end: now + 300000, st: "run" },
    { id: "aaaa2", name: "Tea", dur: 240000, end: now + 120000, st: "run" },
    { id: "aaaa3", name: "Bread", dur: 60000, left: 60000, st: "pause" },
    { id: "aaaa4", name: "Old", dur: 60000, end: now - 1000, st: "run" }
  ]);
  const lt = L.liveTimer(list, now);
  assert.strictEqual(lt.tm.name, "Tea");
  assert.strictEqual(lt.left, 120000);
  assert.strictEqual(lt.more, 1);
  assert.strictEqual(L.liveTimer(CC.timerNorm([{ id: "aaaa3", dur: 60000, st: "pause" }]), now), null);
  assert.strictEqual(L.liveTimer(null, now), null);
  assert.deepStrictEqual(L.liveSw(CC.swNorm({ run: true, start: now - 65000, base: 5000, laps: [] }), now), { ms: 70000 });
  assert.strictEqual(L.liveSw(CC.swNorm({ run: false, base: 5000 }), now), null);
  assert.strictEqual(L.liveSw(null, now), null);
  assert.deepStrictEqual(L.liveRec({ ms: 41000, paused: false }), { ms: 41000, paused: false });
  assert.deepStrictEqual(L.liveRec({ ms: 41000, paused: 1 }), { ms: 41000, paused: true });
  assert.strictEqual(L.liveRec(null), null);
  assert.strictEqual(L.liveRec({ ms: NaN }), null);
  assert.strictEqual(M.clock(70000), "1:10");
});

test("SB-LIVE loads only when something runs", () => {
  assert.strictEqual(M.liveWanted(null, null, null), false);
  assert.strictEqual(M.liveWanted('[{"id":"a","st":"pause"}]', '{"run":false,"start":0}', null), false);
  assert.strictEqual(M.liveWanted('[{"id":"a","st":"run"}]', null, null), true);
  assert.strictEqual(M.liveWanted(null, '{"run":true,"start":5}', null), true);
  assert.strictEqual(M.liveWanted(null, null, { state() {}, stop() {} }), true);
  const sb = read("smartbar.js");
  assert.match(sb, /if \(liveWanted\(tr, sr, recLive\)\) loadLive\(\);/);
  assert.match(sb, /script\("smartbar-live\.js", function/);
  assert.doesNotMatch(sb, /clock-core\.js/, "Time's rules load with smartbar-live.js, never at start-up");
});

test("SB-LIVE wiring: Time's own pause rules, the alarm taken off, Capture in memory, Settings switch", () => {
  const src = read("smartbar-live.js"), sb = read("smartbar.js");
  assert.deepStrictEqual(src.match(/innerHTML = [^;]+;/g), ["innerHTML = stopIcon(kind);"], "only fixed icons go through innerHTML");
  assert.match(src, /s\.src = "time\/clock-core\.js\?v="/);
  assert.match(src, /root\.orosAlarms\.remove\(aid\)[\s\S]{0,120}CC\.timerPause\(tm, now\)/);
  assert.match(src, /CC\.swToggle\(sw, Date\.now\(\)\)/);
  // a stop button is its own button beside the pill, never inside it, and never in the bar window
  assert.match(src, /g\.appendChild\(c\.btn\);[\s\S]{0,200}g\.appendChild\(c\.sb\);/);
  assert.match(src, /c\.stop = s && s\.halt && !call\(function \(\) \{ return host\(\)\.barwin\(\); \}\)/);
  // on a phone the first live pill stays in the bar
  assert.match(sb, /if \(f && k !== keep\)/);
  // the recording dot blinks only when motion is welcome
  assert.match(src, /prefers-reduced-motion: no-preference\) \{ \.sb-chip\.sb-rec/);
  assert.match(src, /data-oros-motion=\\"reduce\\"\] \.sb-chip\.sb-rec svg \{ animation: none/);
  const cap = read("capture/app.js");
  assert.match(cap, /B\.live\("rec", r \? \{/);
  assert.match(cap, /rec = null;\s+barLive\(null\);/);
  assert.match(cap, /addEventListener\("pagehide", function \(\) \{ barLive\(null\); \}\)/);
  assert.doesNotMatch(cap, /localStorage\.setItem\("oros-capture/);
  const sh = read("shell.js");
  assert.match(sh, /name === "smartbar-live"\) \{[\s\S]{0,200}setLive\(!!value\)/);
  assert.match(sh, /barwin: function \(\) \{ return BARWIN; \}/);
  assert.match(read("settings/settings.js"), /set\("smartbar-live", v\)/);
  const core = read("settings/core.js");
  ["sb.live", "sb.live.hint"].forEach((k) => {
    assert.strictEqual(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  });
  // the stopwatch and timer files Time keeps stay what the bar reads
  const tm = read("time/time.js");
  assert.match(tm, /var TMR_KEY = "oros-time-timers";/);
  assert.match(tm, /var SW_KEY = "oros-time-sw";/);
  assert.match(tm, /if \(ev\.key === TMR_KEY\) \{ tmrLoad\(\); tmrRender\(\); \}/);
});

// PEEK-1 (smartbar 1.4.0): peek panels from the weather chip and the event chip.
test("PEEK-1 peekRows: timed rows by time, untimed after, no sensitive app, no info rows, at most max", () => {
  const rows = [
    { app: "todo", title: "Buy milk", kind: "task" },
    { app: "calendar", title: "Dentist", time: "15:00", kind: "event" },
    { app: "calendar", title: "Standup", time: "09:30", kind: "event" },
    { app: "diary", title: "Secret", time: "08:00", kind: "event" },
    { app: "weather", title: "Sunny", kind: "info" },
    { app: "calendar", title: "", time: "10:00", kind: "event" },
    null
  ];
  const out = M.peekRows(rows, { diary: true }, 6).map((r) => r.title);
  assert.deepStrictEqual(out, ["Standup", "Dentist", "Buy milk"]);
  assert.strictEqual(M.peekRows(rows, {}, 2).length, 2);
  assert.deepStrictEqual(M.peekRows(null), []);
});

test("PEEK-1 hiLo: max / min, one side, nothing", () => {
  assert.strictEqual(M.hiLo(23.6, 14.2), "24° / 14°");
  assert.strictEqual(M.hiLo(23.6, null), "24°");
  assert.strictEqual(M.hiLo(null, -0.4), "0°");
  assert.strictEqual(M.hiLo(null, null), "");
});

test("PEEK-1 wiring: the weather chip peeks first, the shell keeps 7 days, panel safety", () => {
  const sh = read("shell.js"), src = read("smartbar.js");
  assert.match(sh, /SB\.peek\("weather", chip\)\) return;/);
  assert.match(sh, /daily: wxDailyOf\(d\.daily\)/);
  assert.match(sh, /daily: wxDailyRows\(p\.daily\)/);
  assert.match(sh, /weather: function \(\) \{ return wxPeekData\(\); \}/);
  assert.match(src, /go: function \(\) \{ peek\("event", chips\.event && chips\.event\.btn\); \}/);
  // Escape and outside taps close it; nothing behind the lock; titles hide under Sensitive work
  assert.match(src, /e\.key === "Escape" && peekEl/);
  assert.match(src, /addEventListener\("touchstart", onPeekDown, true\)/);
  assert.match(src, /locked\(\)\) return false;/);
  assert.match(src, /var what = st \? t\("sb\.event\.hidden"\) : r\.title/);
  ["pk.today", "pk.open", "pk.rain", "pk.none"].forEach((k) => {
    assert.ok(read("translations.js").split('"' + k + '"').length === 3, k + " EN + EL");
  });
});

// AI-USE (smartbar 1.5.0), AI-BAL (1.14.0, smartbar-apps.js): the Assistant's use this month on the person's own keys.
test("AI-USE aiSummary: own keys only, local models never, Tavily searches, nothing = null", () => {
  const prefs = { usage: {
    "2026-11": { anthropic: { i: 1200, o: 300, ws: 2 }, openai: { i: 50, o: 50 }, local: { i: 99999, o: 99999 }, webllm: { i: 5, o: 5 }, browser: { i: 1, o: 1 }, bad: null },
    "2026-10": { anthropic: { i: 7, o: 7 } } },
    srch: { "2026-11": { tavily: 812 } } };
  const a = A.aiSummary(prefs, "2026-11", 0);
  assert.deepStrictEqual([a.v, a.tok, a.ws, a.tav, a.usd, a.near, a.over], ["tok", 1600, 2, 812, 0, true, false]);
  assert.deepStrictEqual(a.provs.map((p) => p.pid), ["anthropic", "openai"]);
  assert.deepStrictEqual([A.aiSummary(prefs, "2026-10", 0).tok, A.aiSummary(prefs, "2026-10", 0).tav], [14, 0]);
  assert.strictEqual(A.aiSummary(prefs, "2026-09", 0), null);
  assert.strictEqual(A.aiSummary({ usage: { "2026-11": { local: { i: 9, o: 9 } } } }, "2026-11", 0), null);
  assert.strictEqual(A.aiSummary(null, "2026-11", 0), null);
  assert.strictEqual(A.aiSummary({ srch: { "2026-11": { tavily: 3 } } }, "2026-11", 0).v, "tav");
  assert.strictEqual(A.TAVILY_FREE, 1000);
});

test("AI-BAL aiSummary: the service's own balance first, then Claude's estimate against the budget", () => {
  const now = Date.UTC(2026, 11, 8, 18);
  const usage = { "2026-12": { anthropic: { i: 9e5, o: 1e5, usd: 4.1 }, openrouter: { i: 1000, o: 500 } } };
  // OpenRouter said used/limit: that wins, with its 80 % warning
  let a = A.aiSummary({ usage, bal: { openrouter: { used: 8.5, of: 10, per: "key", at: now - 60000 } } }, "2026-12", now);
  assert.deepStrictEqual([a.v, a.bal.pid, a.bal.used, a.bal.of, a.bal.per, a.near, a.over], ["bal", "openrouter", 8.5, 10, "key", true, false]);
  // an old figure (over a month) is not shown; the estimate is
  a = A.aiSummary({ usage, cap: 20, bal: { openrouter: { used: 1, of: 10, per: "key", at: now - 40 * 86400000 } } }, "2026-12", now);
  assert.deepStrictEqual([a.v, a.usd, a.cap, a.bal, a.near], ["usd", 4.1, 20, null, false]);
  // over the budget
  a = A.aiSummary({ usage, cap: 4 }, "2026-12", now);
  assert.deepStrictEqual([a.near, a.over], [true, true]);
  // junk balance rows are skipped; a local model's never counts
  a = A.aiSummary({ bal: { local: { used: 1, of: 2, at: now }, openrouter: { used: -1, at: now }, x: null } }, "2026-12", now);
  assert.strictEqual(a, null);
  // only this month's spend known
  a = A.aiSummary({ bal: { openrouter: { used: 2.25, of: 0, per: "?", at: now } } }, "2026-12", now);
  assert.deepStrictEqual([a.v, a.bal.of, a.bal.per], ["bal", 0, "month"]);
});

test("AI-USE compact numbers, dollars and wiring", () => {
  assert.deepStrictEqual([0, 950, 12400, 12000, 182345, 1234567, 2000000].map(A.compact), ["0", "950", "12.4k", "12k", "182k", "1.2M", "2M"]);
  assert.strictEqual(A.usdText(4.1, "en-US"), "$4.10");
  assert.strictEqual(A.usdText(20, "en-US", true), "$20");
  assert.strictEqual(A.usdText(20.5, "en-US", true), "$20.50");
  assert.strictEqual(A.aiName("anthropic"), "Claude");
  assert.ok(M.KINDS.includes("ai") && M.APPS.ai && A.KINDS.includes("ai"));
  const src = read("smartbar-apps.js"), sb = read("smartbar.js"), as = read("assistant/assistant.js");
  assert.match(src, /appLocked\("assistant"\)/);                       // hidden while the Assistant is locked
  assert.doesNotMatch(sb, /function aiUsage|oros-assistant-prefs/);       // the card's code is lazy (boot budget)
  assert.match(as, /addSearch\(src\);/);                               // one answered search counted
  assert.match(as, /if \(p\.srch && typeof p\.srch === "object"\) prefs\.srch = p\.srch;/);
  assert.doesNotMatch(as.slice(as.indexOf("function addSearch"), as.indexOf("function provName")), /\bq\b|query/);
  // money hides under Sensitive work
  assert.match(src, /money = !strict\(\)/);
});

// BAT-1 (smartbar 1.6.0): the battery card.
test("BAT-1 batteryCard: percent, charging, low under 20 %, none on mains or junk", () => {
  assert.deepStrictEqual(M.batteryCard({ level: 0.82, charging: false, chargingTime: Infinity }), { pct: 82, charging: false, low: false });
  assert.deepStrictEqual(M.batteryCard({ level: 0.2, charging: false }), { pct: 20, charging: false, low: true });
  assert.deepStrictEqual(M.batteryCard({ level: 0.15, charging: true, chargingTime: 3600 }), { pct: 15, charging: true, low: false });
  assert.deepStrictEqual(M.batteryCard({ level: 1, charging: true, chargingTime: 600 }), { pct: 100, charging: true, low: false });
  assert.strictEqual(M.batteryCard({ level: 1, charging: true, chargingTime: 0 }), null);     // a desktop on mains
  [null, {}, { level: NaN }, { level: 2 }, { level: -0.1 }].forEach((b) => assert.strictEqual(M.batteryCard(b), null));
  assert.ok(M.KINDS.includes("battery"));
  const src = read("smartbar.js");
  assert.match(src, /root\.orosQS\.open\(\)/);                 // a tap opens Quick settings
  assert.doesNotMatch(src, /setInterval/);                       // followed through the battery's own events
});

// NOWPLAY-1 (smartbar 1.7.0): the "Now playing" card and its peek.
test("NOWPLAY-1 playingOf: only a player that plays, title split from its artist", () => {
  const list = [
    { id: "radio", name: "Radio", playing: false, title: "ERT" },
    { id: "music", name: "Music", playing: true, title: "Song · Artist · Album" }
  ];
  const p = M.playingOf(list);
  assert.strictEqual(p.m.id, "music");
  assert.strictEqual(p.what, "Song");
  assert.strictEqual(p.sub, "Artist · Album");
  assert.strictEqual(M.playingOf([{ id: "radio", playing: false, title: "x" }]), null);
  assert.strictEqual(M.playingOf(null), null);
  assert.strictEqual(M.playingOf([{ id: "mixer", name: "Mixer", playing: true, title: "" }]).what, "Mixer");
  assert.ok(M.KINDS.includes("playing"));
  const src = read("smartbar.js"), sh = read("shell.js");
  assert.match(sh, /media: function \(\) \{ return qsMedia\(\)\.filter\(function \(m\) \{ return !appLockSet\(m\.id\); \}\); \}/);
  assert.match(src, /var app = p\.m\.name \|\| "", what = strict\(\) \? app : p\.what;/);   // the title hides under Sensitive work
});

test("SBZ-1 zones: left / centre kept only for listed cards, right by default, live pills stay right", () => {
  assert.deepStrictEqual(M.parse('{"v":1,"list":["event","tasks"],"zones":{"event":"l","tasks":"c","water":"l","x":"c"}}'),
    { v: 1, list: ["event", "tasks"], zones: { event: "l", tasks: "c" } });
  assert.deepStrictEqual(M.parse('{"v":1,"list":["event"],"zones":{"event":"r"}}'), { v: 1, list: ["event"] }, "right is the default, not stored");
  assert.deepStrictEqual(M.parse('{"v":1,"list":["event"],"zones":["l"]}'), { v: 1, list: ["event"] });
  const st = M.parse('{"v":1,"list":["event","tasks","water"],"zones":{"event":"l","water":"c"}}');
  assert.strictEqual(M.zoneOf(st, "event"), "l");
  assert.strictEqual(M.zoneOf(st, "tasks"), "r");
  assert.strictEqual(M.zoneOf(null, "tasks"), "r");
  const row = ["rec", "event", "tasks", "water"];
  assert.deepStrictEqual(JSON.parse(JSON.stringify(M.zonesOf(st, row, true))), { l: ["event"], c: ["water"], r: ["rec", "tasks"] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(M.zonesOf(st, row, false))), { l: [], c: [], r: row }, "narrow or in the Dock: all together");
  const src = read("smartbar.js");
  assert.match(src, /function zonesOn\(slot\) \{ return !slot && !folded\(\) && \(root\.innerWidth \|\| 0\) >= ZONE_W; \}/);
  assert.match(src, /var dz = slot \? zonesOf\(stored\(\), l, true\) : null;/, "in the Dock: left, centre, right in a row");
  assert.match(read("shell.js"), /window\.orosSmartBar\.setZone\(name\.slice\(14\), String\(value \|\| "r"\)\)/);
  const set = read("settings/settings.js"), core = read("settings/core.js");
  assert.match(set, /set\("smartbar-zone:" \+ k\.id, v\)/);
  ["sb.zones", "sb.zones.hint", "sb.zone.l", "sb.zone.c", "sb.zone.r", "sb.look.islands", "w.sb-zones"].forEach((k) => {
    assert.strictEqual(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  });
});

// CLAUDE-CARD (smartbar 1.14.0): what Claude did through orOS Gate today; no usage limits (no source).
test("CLAUDE-CARD claudeSummary: Gate on only, today only, approvals first, undone changes left out", () => {
  const from = Date.UTC(2026, 11, 8), on = { on: true };
  const log = [{ t: from - 1, n: "search_data", a: ["notes"], ok: 1 },
    { t: from + 10, n: "search_data", a: ["notes", "Bad App!"], ok: 1 }, { t: from + 50, n: "change_item", a: ["kanban"], ok: 0 },
    { t: from + 20, n: 5 }, null];
  const chg = [{ t: from + 5, app: "kanban", n: "move" }, { t: from + 6, app: "kanban", n: "move", done: from + 7 }, { t: from - 9, app: "budget" }];
  assert.deepStrictEqual(A.claudeSummary(on, log, chg, 2, from),
    { wait: 2, calls: 2, fail: 1, changes: 1, last: { t: from + 50, n: "change_item" }, apps: ["kanban", "notes"] });
  assert.strictEqual(A.claudeSummary({ on: false }, log, chg, 2, from), null);      // the Gate is off
  assert.strictEqual(A.claudeSummary(null, log, chg, 2, from), null);
  assert.strictEqual(A.claudeSummary(on, [], [], 0, from), null);                    // nothing to say
  assert.deepStrictEqual(A.claudeSummary(on, null, null, 1.7, from), { wait: 1, calls: 0, fail: 0, changes: 0, last: null, apps: [] });
  // CLAUDE-W: a pause on this device shows, even with nothing else today
  assert.deepStrictEqual(A.claudeSummary({ on: true, hold: from + 99 }, [], [], 0, from, from + 1), { wait: 0, calls: 0, fail: 0, changes: 0, last: null, apps: [], paused: true });
  assert.strictEqual(A.claudeSummary({ on: true, hold: from - 1 }, [], [], 0, from, from + 1), null, "an ended pause says nothing");
  assert.ok(M.KINDS.includes("claude") && M.APPS.claude && A.KINDS.includes("claude"));
  assert.strictEqual(A.CLAUDE_USAGE, "https://claude.ai/settings/usage");
  const src = read("smartbar-apps.js");
  assert.match(src, /"noopener,noreferrer"/);
  assert.match(src, /c\.apps\.length && !strict\(\)/);                               // app names hide under Sensitive work
});

// BUD-CARD (smartbar 1.14.0): income, expenses, net and the balance, not only the spending.
test("BUD-CARD budgetCard: this month in and out, last month, balances from Budget's own net worth", () => {
  const P = require("../budget/plan.js");
  const data = {
    set: { cur: "EUR" },
    acc: [{ id: "bank", n: "Bank", o: 100000 }, { id: "cash", n: "Cash", o: 5000 }, { id: "us", n: "US", o: 1000, cur: "USD" }, { id: "gone", n: "Old", o: 9, m: 1 }],
    tx: [{ id: "a", m: 1, d: "2026-12-01", a: 200000, k: "i", c: "", ac: "bank" },
         { id: "b", m: 1, d: "2026-12-03", a: 4550, k: "o", c: "", ac: "cash" },
         { id: "c", m: 1, d: "2026-11-20", a: 3000, k: "o", c: "", ac: "bank" },
         { id: "d", m: 1, d: "2026-12-04", a: 999, k: "o", c: "", ac: "bank" },         // deleted
         { id: "e", m: 1, d: "2026-12-05", a: "x", k: "o" }, null],
    tombs: { "tx:d": 5, "acc:gone": 5 }
  };
  const b = A.budgetCard(data, "2026-12", "2026-12-08", P);
  assert.strictEqual(b.cur, "EUR");
  assert.deepStrictEqual([b.inc, b.out, b.net, b.n], [200000, 4550, 195450, 2]);
  assert.deepStrictEqual(b.prev, { inc: 0, out: 3000 });
  assert.strictEqual(b.bal, 100000 + 200000 - 3000 + 5000 - 4550);
  assert.deepStrictEqual(b.acc, [{ n: "Bank", a: 297000 }, { n: "Cash", a: 450 }]);
  assert.strictEqual(b.other, 1);                                                    // the USD account: no rate here, said so
  const noPlan = A.budgetCard(data, "2026-12", "2026-12-08", null);                  // Budget's plan not loaded: no balance
  assert.strictEqual(noPlan.bal, null);
  assert.strictEqual(A.budgetCard({ tx: [] }, "2026-12", "2026-12-08", P), null);   // nothing to show
  assert.strictEqual(A.budgetCard(null, "2026-12", "2026-12-08", P), null);
  const jan = A.budgetCard({ tx: [{ id: "z", d: "2025-12-31", a: 100, k: "i" }, { id: "y", d: "2026-01-02", a: 50, k: "o" }] }, "2026-01", "2026-01-02", null);
  assert.deepStrictEqual(jan.prev, { inc: 100, out: 0 });                            // last month crosses the year
  assert.ok(M.APPS.budget && A.KINDS.includes("budget"));
  const src = read("smartbar-apps.js");
  assert.match(src, /__orosOpenAt\("budget", \{ list: k, mk: budYm\(\) \}\)/);       // straight to the entries
  assert.match(src, /if \(strict\(\) \|\| appLocked\("budget"\)\) return null;/);
});

// CARD-MENU (smartbar 1.15.0): right-click / long press on a card: hide for today, move, take off, settings.
test("CARD-MENU: hidden for one day only, kept through norm, menu wired to the chip", () => {
  const s = M.norm({ list: ["budget", "ai"], hide: { budget: "2026-12-08", ai: "bad", gone: "2026-12-08" } });
  assert.deepStrictEqual(s.hide, { budget: "2026-12-08" });
  assert.strictEqual(M.hiddenToday(s, "budget", "2026-12-08"), true);
  assert.strictEqual(M.hiddenToday(s, "budget", "2026-12-09"), false);     // back the next day
  assert.strictEqual(M.hiddenToday(null, "budget", "2026-12-08"), false);
  assert.strictEqual(M.norm({ list: ["ai"], hide: [] }).hide, undefined);
  const src = read("smartbar.js");
  assert.match(src, /var held = menuHook\(b, kind, function \(\) \{ cardMenu\(kind, b\); \}\);/);
  assert.match(src, /hiddenToday\(st, k, td\) \|\| fh\.indexOf\(k\) !== -1 \? null :/);
  assert.match(src, /if \(!host \|\| locked\(\) \|\| isLive\(kind\)\) return;/);
  for (const lang of ["en", "el"]) for (const k of ["title", "hide", "hidden", "zl", "zc", "zr", "earlier", "later", "remove", "settings"])
    assert.ok(new RegExp('"sb\\.menu\\.' + k + '": ').test(read("translations.js")), k);
});

// URGENT-1 + LIMIT-NOTE (smartbar 1.15.0): urgent cards first with one pulse; one notice per limit.
test("URGENT-1 and LIMIT-NOTE: urgent first after the live pills, pulse once, notices keyed once, none under Sensitive work", () => {
  const src = read("smartbar.js"), apps = read("smartbar-apps.js");
  assert.match(src, /z\[1\]\.filter\(isLive\)\.concat\(urgentFirst\(/);           // live pills keep their place
  assert.match(src, /var u = !!\(s && s\.u && !isLive\(k\)\);/);
  assert.match(src, /prefers-reduced-motion: reduce\) \{ \.sb-chip\.sb-pulse \{ animation: none; \}/);
  assert.match(src, /if \(!n \|\| typeof n\.key !== "string" \|\| noted\[n\.key\] \|\| strict\(\)\) return;/);
  assert.match(src, /N\.emit\(\{ ns: "system", key: "sb:" \+ n\.key,/);
  assert.match(apps, /key: "ai" \+ \(a\.over \? 100 : 80\) \+ "-" \+ mk/);              // once a month per level
  assert.match(apps, /key: "bud-neg-" \+ ymdOf\(new Date\(\)\)/);                       // once a day
  assert.match(apps, /cls: "sb-now", u: 1,/);                                            // Claude approvals waiting
  assert.match(read("notifications.js"), /id === 'o' \|\| id === 'i' \|\| id === 'all'\) && typeof window\.__orosOpenAt === 'function'\) \{ window\.__orosOpenAt\('budget', \{ list: id \}\)/);
});

// WEEK-1 (smartbar 1.15.0): 7 small bars in the Budget and Screen time peeks.
test("WEEK-1: the 7 days end today across a month, Budget counts expenses only", () => {
  assert.deepStrictEqual(A.weekDays("2026-03-02"), ["2026-02-24", "2026-02-25", "2026-02-26", "2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.deepStrictEqual(A.weekDays("bad"), []);
  const b = A.budgetCard({ tx: [{ id: "a", d: "2026-03-02", a: 500, k: "o" }, { id: "b", d: "2026-03-02", a: 900, k: "i" },
    { id: "c", d: "2026-02-24", a: 100, k: "o" }, { id: "d", d: "2026-02-23", a: 7, k: "o" }] }, "2026-03", "2026-03-02", null);
  assert.deepStrictEqual(b.wk, [100, 0, 0, 0, 0, 0, 500]);
  const src = read("smartbar-apps.js");
  assert.match(src, /week\(p, kit, t\("sb\.week\.out"\), b\.wk, b\.wkDays,/);
  assert.match(src, /week\(p, kit, t\("sb\.week\.screen"\),/);
  assert.match(src, /w\.setAttribute\("role", "img"\);/);
});

// NEWCARDS-1 (smartbar 1.15.0): next alarm, next bill, sync trouble.
test("NEWCARDS-1 alarmCard: next pending alarm within 24 h, never a timer's or the Pomodoro's", () => {
  const now = Date.UTC(2026, 11, 8, 20);
  const list = [{ id: "tmr-x-1", at: now + 60000, state: "pending" }, { id: "p", at: now + 120000, state: "pending", label: "Focus" },
    { id: "a", at: now + 9 * 3600000, state: "pending", label: "Wake", repeat: "daily" }, { id: "b", at: now + 30 * 3600000, state: "pending" },
    { id: "c", at: now + 3600000, state: "done" }, null, { id: "d", at: now - 5, state: "pending" }];
  assert.deepStrictEqual(A.alarmCard(list, now, now + 120000), { at: now + 9 * 3600000, label: "Wake", daily: true });
  assert.strictEqual(A.alarmCard(list, now, null).at, now + 120000);
  assert.strictEqual(A.alarmCard([{ id: "b", at: now + 30 * 3600000, state: "pending" }], now, null), null);
  assert.strictEqual(A.alarmCard(null, now, null), null);
});
// NEWCARDS-2 (8): the alarm panel lists the next 24 h and skips one ring.
test("NEWCARDS-2 alarmsAhead: soonest first, ids kept; skip/restore go through orosAlarms and sync", () => {
  const now = Date.UTC(2026, 11, 8, 20);
  const list = [{ id: "b", at: now + 5 * 3600000, state: "pending", repeat: "daily" }, { id: "a", at: now + 3600000, state: "pending", label: "Pills" },
    { id: "tmr-1", at: now + 60, state: "pending" }, { id: "z", at: now + 25 * 3600000, state: "pending" }];
  assert.deepStrictEqual(A.alarmsAhead(list, now, null).map((x) => [x.id, x.daily]), [["a", false], ["b", true]]);
  assert.deepStrictEqual(A.alarmsAhead("x", now, null), []);
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar-apps.js"), "utf8");
  assert.match(src, /var PEEKS = \{[^}]*alarm: 1/);
  assert.match(src, /A\.skip\(a\.id\)/);
  assert.match(src, /A\.restore\(x\.was\)/);
  const sh = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  const body = sh.slice(sh.indexOf("    skip: function (id) {"), sh.indexOf("  // ---------- 9e2."));
  assert.match(body, /d\.setDate\(d\.getDate\(\) \+ 1\)/, "a daily alarm moves by one whole day");
  assert.match(body, /mtime: Math\.max\(Date\.now\(\), was\.mtime \+ 1\)/, "the skip wins the merge");
  assert.match(body, /this\.remove\(id\); return was;/, "a once alarm goes, with its tombstone");
  assert.match(body, /tombs\[c\.id\]\.t \+ 1/, "restore beats the tombstone");
  assert.strictEqual((body.match(/markDirty\(\)/g) || []).length, 2);
});
test("NEWCARDS-1 billCard: Budget's next recurring expense in 14 days, deleted ones left out", () => {
  const P = require("../budget/plan.js");
  const data = { set: { cur: "EUR" }, rec: [
    { id: "dei", n: "ΔΕΗ", a: 6200, k: "o", f: "m", s: "2026-01-11" }, { id: "net", n: "Internet", a: 3000, k: "o", f: "m", s: "2026-01-14" },
    { id: "sal", n: "Salary", a: 180000, k: "i", f: "m", s: "2026-01-10" }, { id: "gone", n: "Old", a: 9, k: "o", f: "m", s: "2026-01-09" }],
    tombs: { "rec:gone": 5 } };
  assert.deepStrictEqual(A.billCard(data, "2026-12-08", P), { id: "dei", n: "ΔΕΗ", next: "2026-12-11", days: 3, a: 6200, cur: "EUR", more: 1 });
  assert.strictEqual(A.billCard({ rec: [{ id: "y", n: "Y", a: 1, k: "o", f: "y", s: "2026-06-01" }] }, "2026-12-08", P), null);   // months away
  assert.strictEqual(A.billCard(data, "2026-12-08", null), null);
});
test("NEWCARDS-1 cloudCard: only when sync needs you, held first", () => {
  const now = 10000000;
  assert.strictEqual(A.cloudCard({ on: false, held: 3 }), null);
  assert.strictEqual(A.cloudCard({ on: true, held: 0, now }), null);
  assert.deepStrictEqual(A.cloudCard({ on: true, held: 2, failAt: 5, now }), { why: "held", n: 2, pct: null });
  assert.strictEqual(A.cloudCard({ on: true, held: 0, failAt: 5, okAt: 9, now }), null);                 // a sync worked since
  assert.strictEqual(A.cloudCard({ on: true, held: 0, failAt: 9, okAt: 5, now }).why, "fail");
  assert.deepStrictEqual(A.cloudCard({ on: true, held: 0, dirtySince: now - 1800000, now }), { why: "dirty", n: 30, pct: null });
  assert.strictEqual(A.cloudCard({ on: true, held: 0, dirtySince: now - 60000, now }), null);
  assert.deepStrictEqual(A.cloudCard({ on: true, held: 0, space: { used: 93, allocated: 100 }, now }), { why: "full", n: 0, pct: 93 });
  ["alarm", "bill", "cloud"].forEach((k) => assert.ok(M.KINDS.includes(k) && M.APPS[k] && A.KINDS.includes(k), k));
  assert.ok(M.MONEY.bill);
  assert.match(read("smartbar-apps.js"), /bill: function \(\) \{\n\s+if \(strict\(\) \|\| appLocked\("budget"\)\) return null;/);
});

// STRIP-1 (smartbar 1.15.0): on a phone the folded cards are a swipeable strip; their menu works there too.
test("STRIP-1: strip class on a phone only, one menu per long press, folded cards keep the menu", () => {
  const src = read("smartbar.js");
  assert.match(src, /if \(folded\(\)\) pop\.className = "sb-strip";/);
  assert.match(src, /#sb-pop\.sb-strip \{ left: 0; right: 0; width: auto; display: flex;/);
  assert.match(src, /scroll-snap-type: x mandatory/);
  assert.match(src, /var once = function \(\) \{ if \(Date\.now\(\) - ran < 800\) return;/);   // long press + contextmenu = one menu
  assert.match(src, /var b = makeCard\(k, function \(\) \{ closePop\(\); cardMenu\(k, more && more\.el\); \}/);
  assert.match(src, /var held = menuHook\(b, k, onMenu\);/);
  assert.match(src, /if \(isLive\(kind\)\) return function \(\) \{ return false; \};/);
});

// CARDS-2 (smartbar 1.16.0): other apps' Today rows as cards, the next thing first; personal apps say only how many.
test("CARDS-2 agendaCard next: late tasks, then events ahead, then today's lines; personal cards never show words", () => {
  const today = "2026-12-08";
  const rows = [{ kind: "info", title: "Info", due: today }, { kind: "event", title: "Maria 40", due: "2026-12-10" },
    { kind: "event", title: "Old", due: "2026-12-01" }, { kind: "task", title: "Late", due: "2026-12-05" }, { kind: "task", title: "Later", due: "2026-12-20" }, null];
  assert.deepStrictEqual(A.agendaCard("crm", rows, today), { n: 3, first: rows[3], days: 0 });
  assert.deepStrictEqual(A.agendaCard("bday", [rows[1]], today), { n: 1, first: rows[1], days: 2 });
  assert.strictEqual(A.agendaCard("bday", [rows[2]], today), null);               // past events say nothing
  assert.strictEqual(A.agendaCard("bday", [], today), null);
  for (const k of ["bday", "crm", "shop", "forms", "pets", "garage", "letters", "publish", "baby", "health", "cycle"])
    assert.ok(M.KINDS.includes(k) && M.APPS[k] && A.KINDS.includes(k), k);
  assert.ok(M.MONEY.crm && M.MONEY.shop);
  const src = read("smartbar-apps.js");
  assert.match(src, /var PERSONAL = \{ baby: 1, health: 1, cycle: 1 \};/);
  assert.match(src, /if \(PERSONAL\[kind\] && strict\(\)\) return null;/);
  assert.match(src, /if \(PERSONAL\[kind\]\) \{\n\s+return \{ v: String\(c\.n\), l: t\("sb\.ag\." \+ kind\)/);   // a count, never a row's title
});

test("CARDS-2 feedsCard: unread of followed feeds, newest first, at most 5 shown; the store is never created", () => {
  const core = { isRead: (d, h) => !!d.read.ids[h.id] };
  const data = { feeds: [{ id: "f1" }], read: { ids: { b: 1 } } };
  const heads = [{ id: "a", feed: "f1", date: 1 }, { id: "b", feed: "f1", date: 5 }, { id: "c", feed: "gone", date: 9 }, { id: "d", feed: "f1", date: 3 }, null];
  assert.deepStrictEqual(A.feedsCard(data, heads, core), { n: 2, top: [heads[3], heads[0]] });
  assert.strictEqual(A.feedsCard({ feeds: [] }, heads, core), null);
  assert.strictEqual(A.feedsCard(data, null, core), null);
  const src = read("smartbar-apps.js");
  assert.match(src, /I\.databases\(\)\.then\(function \(list\) \{\n\s+if \(!\(list \|\| \[\]\)\.some\(function \(d\) \{ return d && d\.name === "oros-feeds"; \}\)\)/);
  assert.match(src, /req\.onupgradeneeded = function \(\) \{ try \{ req\.transaction\.abort\(\); \} catch \(e\) \{\} \};/);
});

// PEEK-AG + WISH-1 (wave 2): list panels for other apps' cards, birthday wishes.
test("PEEK-AG agendaRows: the rows a card stands for, in its order", () => {
  const T = "2026-12-08";
  const rows = [{ title: "Water", kind: "task", due: T }, { title: "Old", kind: "task", due: "2026-12-01" }, { title: "Info", kind: "info" },
    { title: "Ev", kind: "event", due: "2026-12-10" }, { title: "Past", kind: "event", due: "2026-12-07" }];
  assert.deepStrictEqual(A.agendaRows("plants", rows, T).map((r) => r.title), ["Water", "Old"]);
  assert.deepStrictEqual(A.agendaRows("crm", rows, T).map((r) => r.title), ["Old", "Water", "Ev", "Info"]);
  assert.deepStrictEqual(A.agendaRows("invoices", rows, T).map((r) => r.title), ["Old"]);
  assert.deepStrictEqual(A.agendaRows("meal", rows, T), []);
  assert.deepStrictEqual(A.agendaRows("plants", null, T), []);
  for (const k of ["baby", "health", "cycle", "trip", "meal", "timer"]) assert.ok(!A.AG_PEEK[k], k + " has no list panel");
  assert.strictEqual(A.agendaCard("crm", rows, T).n, 4);
});
test("WISH-1 wishOf/wishHref: today's birthday of a live contact, mobile first, SMS on touch, else e-mail", () => {
  const T = "2026-12-08";
  const data = { contacts: [{ id: "c1", given: "Maria", phones: [{ v: "210 123 4567", type: "home" }, { v: "+30 69 1234 5678", type: "mobile" }],
    emails: [{ v: "m@example.org" }], events: [{ type: "birthday", day: "12-08" }, { type: "custom", label: "x" }] },
    { id: "c2", given: "Nobody", events: [{ type: "birthday" }] }, { id: "c3", given: "Gone", phones: [{ v: "6912345678" }], events: [{ type: "birthday" }] }],
    deleted: [{ id: "c3", mtime: 1 }] };
  const row = (id, due) => ({ id: id + ":" + due, due, target: { contact: id.split(":")[0] } });
  const w = A.wishOf(data, row("c1:0", T), T);
  assert.deepStrictEqual(w, { name: "Maria", type: "birthday", phone: "+306912345678", email: "m@example.org" });
  assert.strictEqual(A.wishOf(data, row("c1:0", "2026-12-09"), T), null, "only on the day");
  assert.strictEqual(A.wishOf(data, row("c1:1", T), T), null, "not a custom date");
  assert.strictEqual(A.wishOf(data, row("c2:0", T), T), null, "no way to reach them");
  assert.strictEqual(A.wishOf(data, row("c3:0", T), T), null, "a deleted contact");
  assert.strictEqual(A.wishOf(data, { id: "c1:0:" + T, due: T, target: { contact: "c2" } }, T), null, "row and target agree");
  assert.strictEqual(A.wishHref(w, "Hi & bye", "S", true), "sms:+306912345678?body=Hi%20%26%20bye");
  assert.strictEqual(A.wishHref(w, "Hi", "S u", false), "mailto:m@example.org?subject=S%20u&body=Hi");
  assert.strictEqual(A.wishHref({ phone: "", email: "a@b.cd" }, "x", "y", true), "mailto:a@b.cd?subject=y&body=x");
  assert.strictEqual(A.wishHref(null, "x", "y", true), "");
  const sh = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  assert.match(sh, /window\.__orosExtOpen = function \(href\) \{\s*href = String\(href \|\| ""\);\s*if \(!EXT_SCHEME\.test\(href\)/, "only tel/sms/mailto/geo leave the shell");
});

test("DRINK-1 the Water card opens its panel; +1 glass goes through Water's own sip link", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar.js"), "utf8");
  const body = src.slice(src.indexOf("  function fillWater(p) {"), src.indexOf("  function fillMedia(p) {"));
  assert.match(body, /root\.__orosOpenAt\("water", \{ sip: "glass" \}\)/);
  assert.doesNotMatch(body, /localStorage\.setItem/, "the panel never writes Water's data");
  assert.match(src, /kind === "water" && \(!waterNow\(\) \|\| appLockedHere\("water"\)\)\) return false;/);
  assert.match(src, /go: function \(\) \{ if \(!peek\("water", chips\.water && chips\.water\.btn\)\) host\.open\("water"\); \}/);
});

test("TICK-1 the Tasks card's panel: late and today's tasks, Done through orosToday.done, never under Sensitive work", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar.js"), "utf8");
  const body = src.slice(src.indexOf("  function taskRows() {"), src.indexOf("  function fillMedia(p) {"));
  assert.match(body, /if \(!g \|\| strict\(\)\) return \[\];/);
  assert.match(body, /a\.sensitive\) hidden\[a\.id\] = 1/);
  assert.match(body, /H\.done\(r\.app, r\.done\)/);
  assert.doesNotMatch(body, /localStorage\.setItem/);
  assert.match(src, /if \(kind === "tasks" && !taskRows\(\)\.length\) return false;/);
});

test("FOCUS-SB the Focus card's panel uses the Focus timer card's own leg and actions", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar.js"), "utf8");
  const body = src.slice(src.indexOf("  function pmState() {"), src.indexOf("  function fillMedia(p) {"));
  assert.match(body, /W\.pm\.act\(what\)/);
  assert.doesNotMatch(body, /localStorage\.setItem|orosAlarms/, "only widgets.js writes the leg and its alarm");
  const wg = fs.readFileSync(path.join(__dirname, "..", "widgets.js"), "utf8");
  assert.match(wg, /act: function \(what\) \{ if \(what === "start" \|\| what === "pause" \|\| what === "skip" \|\| what === "plus" \|\| what === "minus"\) pmAct\(what\); \}/);
});

test("ROOM-SB roomRows: the apps taking most of the shared space, from Device Info's own owner rules", () => {
  const D = require("../device/core.js");
  const ents = [{ key: "oros-calendar-data", len: 100000 }, { key: "oros-notes-data", len: 300000 }, { key: "oros-sync-state", len: 20000 }, { key: "oros-tiny-x", len: 200 }, { key: "other", len: 900000 }];
  const rows = A.roomRows(ents, D, ["calendar", "notes"], {}, 1000000, 5);
  assert.deepStrictEqual(rows.map((r) => r.owner), ["notes", "calendar", "_shell"]);
  assert.strictEqual(rows[0].pct, Math.round(("oros-notes-data".length + 300000) / 1000000 * 1000) / 10);
  assert.deepStrictEqual(A.roomRows(ents, null, [], {}, 10000), []);
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar-apps.js"), "utf8");
  const body = src.slice(src.indexOf("    FILL.storage = function"), src.indexOf("    // PEEK-AG (wave 2): a card of other apps"));
  assert.doesNotMatch(body, /orosRoomCheck\(|freeCaches|localStorage\.setItem|removeItem/, "the panel only measures");
  assert.match(body, /root\.__orosOpenAt\("settings", \{ section: "device" \}\)/);
});

test("RAIN-1 wxHourlyOf / wxHourlyRows: the next 12 hours from this hour on", () => {
  const sh = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  const src = sh.slice(sh.indexOf("  function wxHourlyOf(hl, nowMs) {"), sh.indexOf("  // The weather peek panel (smartbar.js peek"));
  const fns = new Function(src + "; return { of: wxHourlyOf, rows: wxHourlyRows };")();
  const now = new Date(2026, 11, 8, 14, 35).getTime();
  const time = [], temp = [], pop = [], code = [];
  for (let h = 10; h < 40; h++) { const d = new Date(2026, 11, 8, h); time.push(d.getFullYear() + "-12-" + String(d.getDate()).padStart(2, "0") + "T" + String(d.getHours()).padStart(2, "0") + ":00"); temp.push(h); pop.push(h % 2 ? 60 : null); code.push(61); }
  const out = fns.of({ time, temperature_2m: temp, precipitation_probability: pop, weathercode: code }, now);
  assert.strictEqual(out.length, 12);
  assert.deepStrictEqual(out[0], { t: "2026-12-08T14:00", temp: 14, pop: null, code: 61 });
  assert.strictEqual(out[1].pop, 60);
  assert.deepStrictEqual(fns.of(null, now), []);
  assert.deepStrictEqual(fns.rows([{ t: "2026-12-08T13:00" }, { t: "2026-12-08T14:00" }, { t: "bad" }, null], now).map((r) => r.t), ["2026-12-08T14:00"]);
});

test("JOIN-1 joinLinkOf: an https place, or a known meeting service in the note; nothing else", () => {
  assert.strictEqual(M.joinLinkOf({ text: "https://meet.jit.si/OrosTeam", more: [] }), "https://meet.jit.si/OrosTeam");
  assert.strictEqual(M.joinLinkOf({ text: "Office 3", more: ["10:00–11:00", "Call: https://us02web.zoom.us/j/123?pwd=x."] }), "https://us02web.zoom.us/j/123?pwd=x");
  assert.strictEqual(M.joinLinkOf({ text: "Office", more: ["see https://example.org/agenda"] }), "", "a note's other links are not a meeting");
  assert.strictEqual(M.joinLinkOf({ text: "http://meet.jit.si/x" }), "", "https only");
  assert.strictEqual(M.joinLinkOf({ text: "javascript:alert(1)" }), "");
  assert.strictEqual(M.joinLinkOf(null), "");
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar.js"), "utf8");
  assert.match(src, /root\.open\(link, "_blank", "noopener,noreferrer"\)/);
  assert.match(src, /var nx = !strict\(\) && todayCache/);
});

test("BABY-SB babyNow: last feed, asleep or awake for, per child; Baby runs the quick buttons", () => {
  const C = require("../baby/core.js");
  const now = Date.UTC(2026, 11, 8, 20);
  const data = C.normalize({ kids: [{ id: "kid000001", n: "Anna", b: "2026-06-01", m: 1 }],
    ev: [{ id: "ev0000001", k: "kid000001", t: "feed", ts: now - 7200000, e: now - 6600000, m: 1 },
         { id: "ev0000002", k: "kid000001", t: "sleep", ts: now - 2400000, m: 1 }] });
  const out = A.babyNow(data, C, now);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0], { kid: "kid000001", name: "Anna", feeding: false, feedAgo: 7200000, asleep: true, sleepFor: 2400000, awakeFor: null });
  assert.deepStrictEqual(A.babyNow(null, C, now), []);
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar-apps.js"), "utf8");
  const body = src.slice(src.indexOf("    FILL.baby = function"), src.indexOf("    // ROOM-SB (wave 2, 28)"));
  assert.match(body, /if \(strict\(\) \|\| appLocked\("baby"\)\) return false;/);
  assert.doesNotMatch(body, /localStorage\.setItem/);
  const bb = fs.readFileSync(path.join(__dirname, "..", "baby", "baby.js"), "utf8");
  assert.match(bb, /if \(t\.quick === "feed" \|\| t\.quick === "sleep" \|\| t\.quick === "diaper" \|\| t\.quick === "bottle"\) \{ goTab\("today"\); quick\(t\.quick\); \}/);
});

test("RECENT-1 recentFiles: Files' journal as the overview reads it; hidden under Sensitive work and Files' lock", () => {
  const raw = JSON.stringify([{ p: "/internal/Docs/a.txt", at: 5 }, { p: "/internal/.trash/x", at: 4 }, { p: "/internal/../etc", at: 3 },
    { p: "/internal/Docs/a.txt", at: 2 }, { p: "/other/b", at: 1 }, { p: "/internal/Music/s.mp3/" }]);
  assert.deepStrictEqual(A.recentFiles(raw, 5), [{ path: "/internal/Docs/a.txt", name: "a.txt", at: 5 }, { path: "/internal/Music/s.mp3", name: "s.mp3", at: 0 }]);
  assert.deepStrictEqual(A.recentFiles("{bad", 5), []);
  const src = fs.readFileSync(path.join(__dirname, "..", "smartbar-apps.js"), "utf8");
  const st = src.slice(src.indexOf("      recent: function (now) {"), src.indexOf("      // BABY-SB: with nothing due today"));
  assert.match(st, /if \(strict\(\) \|\| appLocked\("files"\)\) return null;/);
  assert.match(src, /FILL\.recent = function \(p, kit\) \{\s*if \(strict\(\) \|\| appLocked\("files"\)\) return false;/);
});

test("CARDS-READ: cardsFor gives only cards of allowed apps and the device's own, never personal ones", () => {
  const shown = [
    { kind: "event", v: "14:00", l: "Dentist", tip: "Dentist at 14:00 · Calendar", urgent: true },
    { kind: "budget", v: "€1,200", l: "+3k −1.8k", tip: "Balance" },
    { kind: "battery", v: "18%", l: "low", tip: "Battery 18%" },
    { kind: "baby", v: "2", l: "", tip: "Baby" },
    { kind: "health", v: "1", tip: "Health" },
    { kind: "ai", v: "$3/$10", tip: "AI" },
    { kind: "claude", v: "2", tip: "Claude" },
    { kind: "playing", v: "Song", tip: "Song" },
    { kind: "tasks", v: "3", l: "tasks", tip: "3 tasks" }
  ];
  const out = M.cardsFor(shown, ["calendar", "todo", "baby", "health", "assistant"]);
  assert.deepStrictEqual(out.map((c) => c.kind), ["event", "battery", "tasks"]);
  assert.deepStrictEqual(out[0], { kind: "event", app: "calendar", value: "14:00", label: "Dentist", detail: "Dentist at 14:00 · Calendar", urgent: true });
  assert.strictEqual(out[1].app, "device");
  assert.deepStrictEqual(M.cardsFor(shown, []).map((c) => c.kind), ["battery"]);
  ["baby", "health", "cycle", "ai", "claude", "playing", "screen", "continue"].forEach((k) => assert.ok(!(k in M.CARD_APP), k));
  M.KINDS.forEach((k) => assert.ok(k in M.CARD_APP || ["baby", "health", "cycle", "ai", "claude", "playing", "screen", "continue"].includes(k), k + " decided"));
});

test("CARDS-READ: the Gate and the Assistant read the same cards through orosSmartBar.cards", () => {
  const G = read("gate/gate.js"), A = read("assistant/assistant.js"), C = read("assistant/core.js"), S = read("smartbar.js");
  assert.match(S, /cards: function \(allowed\) \{\n\s+if \(!host \|\| !box \|\| locked\(\)\) return null;/);
  assert.match(S, /return cardsFor\(shown, allowed\);/);
  assert.match(G, /args\.app === "mail" \|\| args\.app === "cards" \|\| args\.app === "dashboard"\);/);
  assert.match(G, /if \(name === "app_summary" && args\.app === "cards"\) return Promise\.resolve\(cardsRun\(okIds\)\);/);
  assert.match(G, /B\.cards\(okIds\)/);
  assert.match(A, /if \(args && args\.app === "cards"\) return cardsSummary\(apps\);/);
  assert.match(A, /B\.cards\(Object\.keys\(perm\)\)/);
  assert.match(A, /\(always \? Promise\.resolve\(true\) : askSummary\(name, lines\)\)/);
  assert.ok(C.includes("cards (when list_apps shows it)"));
  assert.equal(A.split('"cards.name":').length - 1, 2);
});

test("PAY-1 payCard: Budget's charges and Billing's received invoices of the next 7 days in one card, late first", () => {
  const P = require("../budget/plan.js");
  const data = { set: { cur: "EUR" }, rec: [
    { id: "dei", n: "ΔΕΗ", a: 6200, k: "o", f: "m", s: "2026-01-11" }, { id: "net", n: "Internet", a: 3000, k: "o", f: "m", s: "2026-01-14" },
    { id: "far", n: "Far", a: 100, k: "o", f: "m", s: "2026-01-25" }, { id: "sal", n: "Salary", a: 180000, k: "i", f: "m", s: "2026-01-10" }],
    tombs: {} };
  const rows = [
    { kind: "task", title: "B-12 · Supplier", due: "2026-12-06", text: "Pay €120.00", target: { bill: "b12" } },
    { kind: "task", title: "INV-3 · Client", due: "2026-12-09", text: "Owes €50.00", target: { invoice: "i3" } },   // money owed to you
    { kind: "task", title: "B-13 · Far away", due: "2026-12-30", target: { bill: "b13" } }
  ];
  const c = A.payCard(data, "2026-12-08", P, rows);
  assert.deepStrictEqual(c.items.map((i) => [i.src, i.title, i.days]), [["bill", "B-12 · Supplier", -2], ["sub", "ΔΕΗ", 3], ["sub", "Internet", 6]]);
  assert.strictEqual(c.n, 3);
  assert.strictEqual(c.late, 1);
  assert.deepStrictEqual(c.sum, { a: 9200, cur: "EUR" });
  assert.strictEqual(A.payCard(null, "2026-12-08", P, []), null);
  assert.strictEqual(A.payCard(data, "2026-12-08", null, null), null);   // no plan, no Billing rows
  assert.strictEqual(A.payCard({ rec: [] }, "2026-12-08", P, [rows[1]]), null);
  assert.strictEqual(A.AGENDA.pay[0], "invoices");
  assert.strictEqual(A.AGENDA.invoices[1], A.AGENDA.pay[1]);   // one Billing fetch serves both cards
  const S = read("smartbar.js"), SA = read("smartbar-apps.js");
  assert.match(S, /var MONEY = \{[^}]*pay: 1 \};/);
  assert.match(SA, /function payNow\(\) \{\n\s+if \(strict\(\)\) return null;/);
  ["sb.k.pay", "sb.pay.label", "sb.pay.late", "sb.pay.tip", "sb.pay.lateN", "sb.pay.subs", "sb.pay.title"].forEach((k) => {
    assert.strictEqual(read("translations.js").split('"' + k + '":').length - 1, 2, k);
  });
});

test("HOME-CARDS: homeOrder keeps the bar's row, only cards with something to say, urgent first, each once", () => {
  const row = ["events", "pay", "water", "focus", "pay", "battery"];
  assert.deepStrictEqual(M.homeOrder(row, ["water", "pay", "battery"], {}), ["pay", "water", "battery"]);
  assert.deepStrictEqual(M.homeOrder(row, ["water", "pay", "battery"], { battery: 1 }), ["battery", "pay", "water"]);
  assert.deepStrictEqual(M.homeOrder(row, ["mail"], {}), []);                 // not in the row: not on the home screen
  assert.deepStrictEqual(M.homeOrder(null, null, null), []);
});

test("HOME-CARDS wiring: launcher's holder, textContent cards, the lock and the event", () => {
  const S = read("smartbar.js"), Ln = read("launcher.js");
  assert.match(S, /function homeSlot\(\) \{ return call\(function \(\) \{ return root\.orosLauncher\.homeSlot\(\); \}\) \|\| null; \}/);
  assert.match(S, /var slot = host && box && !locked\(\) \? homeSlot\(\) : null;/);            // nothing behind the lock
  assert.match(S, /if \(lk\) \{ closePop\(\); closePeek\(\); paintHome\(\); return; \}/);
  assert.match(S, /paintHome\(\);\n  \}/);                                                    // every paint (paintMore)
  assert.match(S, /doc\.addEventListener\("oros-home-cards"/);
  assert.match(S, /v\.textContent = val;      \/\/ textContent: never HTML/);
  assert.match(S, /#sb-home \{ display: flex;/);
  assert.match(Ln, /homeSlot: function \(\) \{ return hcardsEl && hcardsEl\.isConnected \? hcardsEl : null; \}/);
  assert.match(Ln, /placeHomeCards\(home \? desk : null\);      \/\/ HOME-CARDS: above the icons/);
  assert.match(Ln, /new CustomEvent\("oros-home-cards"\)/);
  assert.match(Ln, /#ld-hcards:empty\{display:none\}/);
});

test("ISL-2: islands per group (menu and actions, open apps, cards, status, clock)", () => {
  assert.strictEqual(M.islGroup("btn-menu"), "menu");
  assert.strictEqual(M.islGroup("oros-web-btn"), "menu");
  assert.strictEqual(M.islGroup("oros-tor-btn"), "menu");
  assert.strictEqual(M.islGroup("mt-btn"), "apps");
  assert.strictEqual(M.islGroup("oros-win-bar"), "apps");
  assert.strictEqual(M.islGroup("sb-row"), "cards");
  assert.strictEqual(M.islGroup("sb-zone-l"), "cardsl");
  ["bar-time", "bar-date", "qs-btn", "oros-system-btn"].forEach((id) => assert.strictEqual(M.islGroup(id), "clock"));
  ["sync-dot-btn", "oros-taskbar-bell", "oros-tray-bar", "", "anything-new"].forEach((id) => assert.strictEqual(M.islGroup(id), "tray"));
  // the menu's actions and the USB's windows move after the menu button
  assert.deepStrictEqual(M.ISL_LEFT, ["oros-web-btn", "oros-tor-btn", "oros-win-bar"]);
  // right side: cards, then status, then the clock
  assert.ok(M.ISL_ORDER.cards < M.ISL_ORDER.tray && M.ISL_ORDER.tray < M.ISL_ORDER.clock);
  assert.ok(M.ISL_ORDER.menu < M.ISL_ORDER.apps && M.ISL_ORDER.apps < M.ISL_ORDER.cardsl);
});

test("ISL-2: runs skip hidden buttons; a gap only between shown groups", () => {
  const r = M.islRuns([
    { g: "cards", w: 0 }, { g: "tray", w: 30 }, { g: "tray", w: 0 }, { g: "tray", w: 20 },
    { g: "clock", w: 0 }, { g: "clock", w: 50 }
  ]);
  assert.deepStrictEqual(r.runs, [{ g: "tray", from: 1, to: 3 }, { g: "clock", from: 5, to: 5 }]);
  assert.deepStrictEqual(r.gaps, [5]);   // the first shown island needs no gap
  assert.deepStrictEqual(M.islRuns([{ g: "apps", w: 0 }]), { runs: [], gaps: [] });   // no open app: no island
});

test("ISL-2: the islands look paints one island per group, not two sides", () => {
  const src = read("smartbar.js");
  assert.ok(src.includes('layer.id = "sb-isl"'));
  assert.ok(!/islands[^\n]*:is\(\.bar-left, \.bar-right/.test(src), "the sides are no longer the islands");
  assert.ok(src.includes('islSet(lk === "islands")'));
});

test("ISL-3: less transparency makes the islands solid in the islands look only", () => {
  const src = read("smartbar.js");
  const rule = src.split("\n").filter((l) => /html\[data-oros-transparency\]/.test(l));
  assert.strictEqual(rule.length, 1);
  // scoped to the islands look, so the classic, glass, midnight and solid
  // looks never get a solid box behind the centre zone
  assert.match(rule[0], /html\[data-oros-transparency\]\[data-oros-bar=\\"islands\\"\]:not\(\[data-oros-contrast=\\"high\\"\]\)/);
  // it must outweigh the glass island rule of the centre zone: same ids,
  // one attribute more, so the centre island turns solid as well
  assert.ok(rule[0].includes("#oros-bar #sb-zone-c:not([hidden])"));
  assert.ok(rule[0].includes("#sb-isl > i"));
  assert.ok(src.indexOf(rule[0]) > src.indexOf('#oros-bar #sb-zone-c:not([hidden]) {'));
});

test("CENTRE-FIT: the island and the centre zone keep both sides clear of the centre", () => {
  // nothing at the centre: the old rule (both sides plus 4 px)
  assert.strictEqual(M.centreFits(1000, 600, 390, 0, 8), true);
  assert.strictEqual(M.centreFits(1000, 600, 400, 0, 8), false);
  // the island at the centre: the long left side may not run under it
  assert.strictEqual(M.centreFits(1896, 1100, 600, M.ISLAND_MIN, M.CENTRE_GAP), false);
  assert.strictEqual(M.centreFits(1896, 700, 600, M.ISLAND_MIN, M.CENTRE_GAP), true);
  assert.strictEqual(M.centreFits(1000, 392, 392, 200, 8), true);
  assert.strictEqual(M.centreFits(1000, 393, 100, 200, 8), false);
  // the room the island may take: twice the free side nearest the centre
  assert.strictEqual(M.centreRoom(1000, 392, 100, 8), 200);
  assert.strictEqual(M.centreRoom(1000, 100, 100, 8), 784);
  assert.strictEqual(M.centreRoom(100, 90, 90, 8), 0);
  // the shell measures through them and the island's width follows the room
  const shell = read("shell.js"), sb = read("smartbar.js");
  assert.match(shell, /M\.centreFits\(avail\(\), lw, rw, need, gap\)/);
  assert.match(shell, /SB\.centreRoom\(M\.centreRoom\(/);
  assert.match(sb, /max-width: min\(34vw, 420px, var\(--sbi-room, 420px\)\)/);
  assert.match(sb, /islEl\.hidden = !show; call\(function \(\) \{ host\.fit\(\); \}\)/);
});
