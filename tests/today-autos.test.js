// BR-TODAY-90: the Dashboard's Automations and Notifications cards.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const L = require("../today/layout.js");
const A = require("../today/agg.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function hostPart(name, next) {
  const h = read("today/host.js");
  const i = h.indexOf("  var AUTO_FAIL"), j = h.indexOf("  // Πίνακας proposal 22 (BR-TODAY-80)", i);
  assert.ok(i > 0 && j > i, "host part");
  return h.slice(i, j);
}

function runAuto(log, data, strict) {
  const ctx = {
    A, Date, Math, Object, Array, String,
    readJSON: (k) => (k === "oros-automations-data" ? data : null),
    strictOn: () => !!strict,
    root: { orosAutomations: { log: () => log }, OrosAutoCore: { normalize: (d) => ({ rules: (d && d.rules) || [] }) } }
  };
  vm.createContext(ctx);
  vm.runInContext(hostPart() + "\nthis.out = autoRuns();", ctx);
  return ctx.out;
}

test("host.autoRuns: 7 days per day, the wrong ones with their rule, nothing else", () => {
  const now = Date.now(), day = 864e5;
  const data = { rules: [{ id: "ra1", name: "Morning list", on: true }, { id: "ra2", name: "Files", on: false }] };
  const log = [
    { r: "ra1", n: "Morning list", k: "ra1@1", at: now - 1000, t: now - 1000, w: "sent" },
    { r: "ra2", n: "Files", k: "ra2@1", at: now - 2000, t: now - 2000, w: "moveErr" },
    { r: "gone", n: "Old rule", k: "gone@1", at: now - day, t: now - day, w: "outErr" },
    { r: "ra1", n: "Morning list", k: "ra1@0", at: now - 9 * day, t: now - 9 * day, w: "skip" },
    { r: "ra1", k: "x", at: now, w: "sent" },
    null
  ];
  const r = runAuto(log, data, false);
  assert.equal(r.on, 1);
  assert.equal(r.total, 2);
  assert.equal(r.days.length, 7);
  assert.equal(r.days[6].d, A.ymdOf(new Date(now)));
  assert.equal(r.runs, 4, "the 9-day-old run and the null row do not count");
  assert.equal(r.fail, 2);
  assert.equal(JSON.stringify(r.fails[0]), JSON.stringify({ r: "ra2", n: "Files", w: "moveErr", t: now - 2000 }));
  assert.equal(r.fails[1].r, "", "a deleted rule opens nothing");
  assert.equal(r.fails[1].n, "Old rule");
  assert.equal(r.days[6].f, 1);
  const s = runAuto(log, data, true);
  assert.ok(s.fails.every((f) => f.n === ""), "no names during Sensitive work");
  const none = { root: {}, readJSON: () => null, strictOn: () => false, A, Date };
  vm.createContext(none);
  vm.runInContext(hostPart() + "\nthis.out = autoRuns();", none);
  assert.equal(none.out, null);
});

test("host.notifGroups: counts and names only, unread first; the inbox gives its groups", () => {
  const ctx = { root: { orosNotifs: { groups: () => [
    { key: "ns:todo", label: "To-Do", n: 3, unread: 0, last: 30 },
    { key: "prog:claude", label: "Claude", n: 9, unread: 4, last: 10, title: "secret" },
    { key: "ns:x", label: "X", n: 0, unread: 0, last: 50 }
  ] } }, Math, String, Array };
  vm.createContext(ctx);
  vm.runInContext(hostPart() + "\nthis.out = notifGroups();", ctx);
  assert.equal(JSON.stringify(ctx.out), JSON.stringify([
    { key: "prog:claude", label: "Claude", n: 9, unread: 4, last: 10 },
    { key: "ns:todo", label: "To-Do", n: 3, unread: 0, last: 30 }
  ]));
  const n = read("notifications.js");
  assert.match(n, /groups: function \(\) \{[\s\S]{0,300}panelGroups\(items\)\.map\(function \(g\) \{\n\s+return \{ key: g\.key, label: g\.label, n: g\.items\.length, unread: g\.unread, last: /);
  assert.match(n, /openPanel: function \(src\) \{\n\s+panelView\.src = /);
});

test("widgets, profiles, tabs, strings EN + EL, help and Bible", () => {
  assert.deepEqual(L.WIDGETS.autos.sizes, ["S", "M", "L"]);
  assert.deepEqual(L.WIDGETS.notifs.sizes, ["S", "M", "L"]);
  const all = L.PROFILES.all;
  assert.equal(all.indexOf("autos"), all.indexOf("gatechg") + 1);
  assert.equal(all.indexOf("notifs"), all.indexOf("autos") + 1);
  assert.ok(L.PROFILES.freelancer.indexOf("autos") > 0);
  assert.ok(L.inTab("autos", "work") && !L.inTab("autos", "money"));
  assert.ok(L.inTab("notifs", "life"));
  const tj = read("today/today.js");
  assert.match(tj, /if \(id === "autos"\) return autosWidget\(it\);/);
  assert.match(tj, /if \(id === "notifs"\) return notifsWidget\(it\);/);
  assert.match(tj, /L\.withNew\(layout, \["autos", "notifs"\], \["gatechg", "sync", "usage"\]\)/);
  const i = tj.indexOf("  // ---------- BR-TODAY-90: Automations"), j = tj.indexOf("  // ---------- Πίνακας proposal 27 (BR-TODAY-77)");
  const w = tj.slice(i, j);
  assert.ok(i > 0 && j > i);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|window\.oros|parent\.oros|markAsRead/);
  assert.match(w, /H\.open\("automations", \{ rule: f\.r \}\)/);
  assert.match(w, /H\.openNotifs\(x\.key\)/);
  ["w.autos", "d.autos", "au.runs", "au.runs1", "au.none", "au.ok", "au.fails", "au.fail1", "au.rules", "au.noRules", "au.more", "au.full", "au.open",
   "au.day", "au.rule", "au.openFor", "au.w.skip", "au.w.outErr", "au.w.moveErr", "au.w.sumBad", "au.w.oldBridge",
   "w.notifs", "d.notifs", "nf.unread", "nf.unread1", "nf.none", "nf.allRead", "nf.of", "nf.open", "nf.openFor", "nf.more"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
  });
  assert.match(read("today/help.en.txt"), /`Automations` shows what your automations did/);
  assert.match(read("today/help.el.txt"), /Οι `Αυτοματισμοί` δείχνουν/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-90 · Automations and Notifications/);
});
