// Desktop widgets (widgets.js): prefs, moves, the month grid, and the
// wiring in the shell, Settings, the desktop menu, the page and strings.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const W = require(path.join(ROOT, "widgets.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("prefs: unknown kinds and doubles go, bad data reads as none stored", () => {
  assert.deepEqual(W.norm({ list: ["clock", "x", "clock", "sync"] }), { v: 1, list: ["clock", "sync"] });
  assert.equal(W.norm(null), null);
  assert.equal(W.norm({ list: "clock" }), null);
  assert.equal(W.parse("{oops"), null);
  assert.deepEqual(W.parse('{"v":1,"list":[]}'), { v: 1, list: [] });
});

test("default: four cards on a wide screen, none on a phone or narrow window; a stored list wins", () => {
  assert.deepEqual(W.listOf(null, true, false), ["clock", "calendar", "today", "weather"]);
  assert.deepEqual(W.listOf(null, true, true), []);
  assert.deepEqual(W.listOf(null, false, false), []);
  assert.deepEqual(W.listOf({ v: 1, list: [] }, true, false), []);
  assert.deepEqual(W.listOf({ v: 1, list: ["sync"] }, false, true), ["sync"]);
});

test("toggle and move", () => {
  assert.deepEqual(W.toggle(["clock", "weather"], "today", true), ["clock", "today", "weather"]);
  assert.deepEqual(W.toggle(["weather", "clock"], "sync", true), ["weather", "clock", "sync"]);
  assert.deepEqual(W.toggle(["clock", "today"], "clock", false), ["today"]);
  assert.deepEqual(W.toggle(["clock"], "nope", true), ["clock"]);
  assert.deepEqual(W.move(["a", "b", "c"], "c", 0), ["c", "a", "b"]);
  assert.deepEqual(W.move(["a", "b", "c"], "a", 9), ["b", "c", "a"]);
  assert.deepEqual(W.move(["a", "b"], "z", 0), ["a", "b"]);
});

test("month grid: Monday first, whole weeks, no week wholly in the next month", () => {
  const oct = W.monthGrid(2026, 9);                 // 1 Oct 2026 is a Thursday
  assert.equal(oct.length, 5);
  assert.equal(oct[0][0].ymd, "2026-09-28");
  assert.equal(oct[0][3].ymd, "2026-10-01");
  assert.equal(oct[4][6].ymd, "2026-11-01");
  assert.ok(oct.every((w) => w.length === 7));
  const feb = W.monthGrid(2027, 1);                 // 1 Feb 2027 is a Monday, 28 days
  assert.equal(feb.length, 4);
  assert.equal(feb[0][0].ymd, "2027-02-01");
  const mar = W.monthGrid(2026, 2);                 // 1 Mar 2026 is a Sunday: six weeks
  assert.equal(mar.length, 6);
  assert.equal(mar[0][6].ymd, "2026-03-01");
  assert.equal(mar[0][0].out, true);
});

test("wiring: page, precache, shell, Settings, desktop menu", () => {
  const html = read("index.html");
  const i = html.indexOf('src="widgets.js?v='), s = html.indexOf('src="shell.js?v=');
  assert.ok(i > 0 && i < s, "widgets.js loads before shell.js");
  assert.match(read("sw.js"), /"\.\/qsettings\.js",\n  "\.\/widgets\.js",/);
  const sh = read("shell.js");
  assert.match(sh, /if \(window\.orosWidgets && !SOLO\) \{\n    window\.orosWidgets\.attach\(\{/);
  assert.match(sh, /widgets: window\.orosWidgets && window\.orosWidgets\.snapshot \? window\.orosWidgets\.snapshot\(\) : null,/);
  assert.match(sh, /if \(\/\^widgets:\/\.test\(name\)\)/);
  assert.match(sh, /if \(\(!wxTrayOn\(\) && !wgWantsWeather\(\)\) \|\| !navigator\.onLine\) return;/);
  assert.match(read("settings/settings.js"), /act\("widgets\.gallery"\)/);   // GALLERY-1: the gallery is the one place
  assert.match(read("quickmenu.js"), /#wg-col, /);
  assert.match(read("widgets.js"), /root\.__orosDeskItems = root\.__orosDeskItems \|\| \[\]\)\.push/);
});

test("strings: every wg.* key exists in EN, EL and DE", () => {
  const src = read("widgets.js");
  const keys = new Set((src.match(/"wg\.[a-z.]+"/g) || []).map((k) => k.slice(1, -1)));
  W.KINDS.forEach((k) => keys.add("wg." + k));
  const tr = read("translations.js");
  const en = tr.slice(0, tr.indexOf("\n  el: {")), el = tr.slice(tr.indexOf("\n  el: {"));
  const de = read("i18n/de/shell.js");
  for (const k of keys) {
    if (k.endsWith(".")) continue;
    assert.ok(en.includes('"' + k + '":'), "EN " + k);
    assert.ok(el.includes('"' + k + '":'), "EL " + k);
    assert.ok(de.includes('"' + k + '":'), "DE " + k);
  }
});

test("GALLERY-1 search: case, accents and final sigma fold; place filter; every word must match", () => {
  const it = { name: "Καιρός", place: "desk" };
  assert.equal(W.fold("ΚΑΙΡΌΣ"), "καιροσ");
  assert.equal(W.galMatchOf(it, "καιρος", "all", "Επιφάνεια εργασίας"), true);
  assert.equal(W.galMatchOf(it, "  ", "all", ""), true);
  assert.equal(W.galMatchOf(it, "καιρος", "bar", ""), false, "the place filter comes first");
  assert.equal(W.galMatchOf(it, "καιρ επιφανεια", "desk", "Επιφάνεια εργασίας"), true);
  assert.equal(W.galMatchOf(it, "καιρ μπαρα", "all", "Επιφάνεια εργασίας"), false);
  assert.equal(W.galMatchOf({ name: "Battery", place: "bar" }, "BAT", "bar", "Top bar"), true);
});

test("GALLERY-1 wiring: previews are inert, never paint Playing or First steps, bar cards through smartbar.preview", () => {
  const src = read("widgets.js");
  assert.deepEqual(W.PREVIEW_PAINT.filter((k) => W.KINDS.indexOf(k) === -1), []);
  assert.equal(W.PREVIEW_PAINT.indexOf("media"), -1);
  assert.equal(W.PREVIEW_PAINT.indexOf("start"), -1);
  const dp = src.slice(src.indexOf("function deskPreview("), src.indexOf("function barPreview("));
  assert.match(dp, /box2\.inert = true;/);
  assert.match(dp, /aria-hidden", "true"/);
  const bp = src.slice(src.indexOf("function barPreview("), src.indexOf("function galSet("));
  assert.match(bp, /root\.orosSmartBar\.preview\(kind\)/);
  assert.match(bp, /el\("b", null, p\.v \|\| "—"\)/, "the card's text only through textContent");
  assert.match(src, /\.wg-prev \{[^}]*pointer-events: none/);
  const sb = read("smartbar.js");
  assert.match(sb, /preview: function \(kind\) \{\n      if \(!host \|\| KINDS\.indexOf\(kind\) === -1 \|\| locked\(\)\) return null;/);
  assert.match(read("shell.js"), /case "widgets\.gallery": if \(window\.orosWidgets && window\.orosWidgets\.edit\) window\.orosWidgets\.edit\(\); return;/);
  const st = read("settings/settings.js");
  assert.equal((st.match(/act\("widgets\.gallery"\)/g) || []).length, 1, "one button in Settings › Appearance");
  assert.doesNotMatch(st, /set\("(widgets|smartbar):" \+ w\.id/, "no second list of cards in Settings (structure review 8)");
  for (const [f, re] of [["settings/core.js", /"g\.gallery": /g], ["i18n/de/settings.js", /"g\.gallery": /g]]) {
    assert.equal((read(f).match(re) || []).length, f.endsWith("core.js") ? 2 : 1, f);
  }
  const tr = read("translations.js"), de = read("i18n/de/shell.js");
  for (const k of ["addDesk", "addBar", "startPv"]) {
    assert.equal((tr.match(new RegExp('"wg\\.gal\\.' + k + '":', "g")) || []).length, 2, "EN+EL " + k);
    assert.ok(de.includes('"wg.gal.' + k + '":'), "DE " + k);
  }
});

// CLAUDE-W (P18): Claude's activity through orOS Gate.
test("CLAUDE-W model (widgets-claude.js): approvals not set aside, at most 3; never Passwords; last 5 changes; armed deletions; the pause", () => {
  const W = Object.assign({}, require(path.join(ROOT, "widgets-claude.js")), { KINDS: require(path.join(ROOT, "widgets.js")).KINDS, PREVIEW_PAINT: require(path.join(ROOT, "widgets.js")).PREVIEW_PAINT });
  const wl = [{ id: "a1", kind: "folder" }, { id: "a2", kind: "delete", app: "kanban" }, { id: "a3", kind: "screen", app: "passwords" },
    { id: "a4", kind: "screen", app: "notes" }, { id: "a5", kind: "screen", app: "todo" }, { id: "bad id!", kind: "screen" }, null];
  const r = W.clWaitRows(wl, ["a1", "gone", 5], 3);
  assert.equal(r.n, 4, "passwords and broken rows left out");
  assert.deepEqual(r.rows.map((x) => x.id), ["a2", "a4", "a5"]);
  assert.equal(r.more, 0);
  assert.equal(r.aside, 1);
  assert.equal(W.clWaitRows(wl, [], 2).more, 2);
  assert.deepEqual(W.clLaterKeep(["a1", "gone", "a1", "a4"], wl), ["a1", "a4"], "answered elsewhere drops out; once each");
  const ch = [{ id: "c1", t: 5, app: "kanban" }, { id: "c2", t: 4, app: "assistant" }, { id: "c3", t: "x", app: "budget" },
    { id: "c4", t: 3, app: "budget" }, { id: "c5", t: 2, app: "todo" }, { id: "c6", t: 1, app: "notes" }, { id: "c7", t: 0, app: "notes" }, { id: "c8", t: 0, app: "notes" }];
  assert.deepEqual(W.clChgRows(ch, 5).map((e) => e.id), ["c1", "c4", "c5", "c6", "c7"]);
  assert.equal(W.clSure({ kind: "delete" }), true);
  assert.equal(W.clSure({ kind: "screen", rm: true }), true);
  assert.equal(W.clSure({ kind: "folder" }), false);
  assert.equal(W.clHold(0, 10), "");
  assert.equal(W.clHold(20, 10), "until");
  assert.equal(W.clHold(8.64e15, 10), "long");
  assert.ok(W.KINDS.includes("claude") && W.PREVIEW_PAINT.includes("claude"));
  assert.ok(W.CL_NEVER.includes("passwords") && W.CL_NEVER.includes("assistant"));
});

test("CLAUDE-W wiring: only while the Gate is on, the Gate's own calls, text only through textContent, the bar's panel", () => {
  const src = read("widgets.js");
  assert.match(src, /var l = list\(\)\.filter\(shownNow\);/);
  assert.match(src, /function shownNow\(kind\) \{ return kind !== "claude" \|\| gateOn\(\); \}/);
  const blk = read("widgets-claude.js");   // loaded when first needed (start-up budget)
  const tr = read("translations.js"), en = tr.slice(0, tr.indexOf("\n  el: {")), el = tr.slice(tr.indexOf("\n  el: {"));
  for (const k of new Set((blk.match(/"wg\.[a-z.]+"/g) || []).map((x) => x.slice(1, -1)))) {
    assert.ok(en.includes('"' + k + '":'), "EN " + k);
    assert.ok(el.includes('"' + k + '":'), "EL " + k);
  }
  assert.match(src, /sc\.src = "widgets-claude\.js\?v=" \+ VER;/);
  assert.match(src, /if \(!clKit\) \{ clLoad\(\); return null; \}/, "the bar's panel keeps its plain rows until it is loaded");
  assert.doesNotMatch(blk, /innerHTML/, "no markup from the Gate's lists");
  assert.match(blk, /G\.waitingAnswer\(\[it\.id\], true\)/, "Approve answers through the Gate's approvals list");
  assert.doesNotMatch(blk, /waitingAnswer\([^)]*false\)/, "Not now never refuses: the approval keeps waiting");
  assert.match(blk, /G\.setPause\(hold \? 0 : Infinity\)/, "the same per-device pause as Settings");
  assert.match(blk, /G\.undo\(e\.id\)/);
  assert.match(blk, /var d = strict \? "" : clDetail\(it\);/, "no names or paths under Sensitive work");
  assert.match(blk, /yes\.disabled = no\.disabled = b\.busy \|\| !!opts\.preview;/, "a gallery picture presses nothing");
  assert.match(read("shell.js"), /strict: function \(\) \{ return !!strictLevelNow\(\); \},   \/\/ CLAUDE-W/);
  const sb = read("smartbar-apps.js");
  assert.match(sb, /root\.orosWidgets\.claudeBlock\(\{ close: function \(\) \{ kit\.close\(\); \} \}\)/);
  assert.match(sb, /if \(blk\) p\.appendChild\(blk\);/);
});
