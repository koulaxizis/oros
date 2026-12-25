// Automations items approved in the 2026-12-24 survey: Γ1 kanban.enter,
// Β3 event.ahead + word on event.soon, Γ5/Β13 sync events, Β5 manual rules.
// Run: node --test tests/automations-survey.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../automations/core.js");

const NOW = new Date(2026, 11, 24, 12, 0).getTime();
const mk = (when, extra) => C.put(C.empty(), Object.assign({ name: "R", on: true, when, do: [{ a: "notify", text: "{text}" }] }, extra || {}), NOW - 1000).rule;

test("kanban.enter picks a column by its word", () => {
  const r = mk({ t: "event", ev: "kanban.enter", word: "Κυκλοφορία/eShop" });
  assert.ok(r, "kept");
  const hit = { kind: "event", name: "kanban.enter", key: "kanban:c1:col9:5:in", text: "Βιβλία › Κυκλοφορία/eShop · Νέο βιβλίο" };
  assert.ok(C.matches(r, hit, NOW));
  assert.equal(C.matches(r, Object.assign({}, hit, { text: "Βιβλία › Επιμέλεια · Νέο βιβλίο" }), NOW), null);
  assert.equal(C.matches(r, Object.assign({}, hit, { name: "kanban.done" }), NOW), null);
});

test("event.ahead keeps 1-60 days, matches inside the window and by title", () => {
  assert.equal(C.cleanWhen({ t: "event", ev: "event.ahead" }).days, C.AHEAD_DEF);
  assert.equal(C.cleanWhen({ t: "event", ev: "event.ahead", days: 99 }).days, C.AHEAD_DEF);
  const r = mk({ t: "event", ev: "event.ahead", days: 14, word: "ταξίδι" });
  assert.equal(r.when.days, 14);
  const sig = (n, text) => ({ kind: "event", name: "event.ahead", key: "ahead:cal:e1:2027-01-07", text, n });
  assert.ok(C.matches(r, sig(14, "Ταξίδι στη Ρώμη · 2027-01-07"), NOW));
  assert.ok(C.matches(r, sig(3, "ταξιδι · 2027-01-07"), NOW));            // accents folded
  assert.equal(C.matches(r, sig(15, "ταξίδι · 2027-01-07"), NOW), null);
  assert.equal(C.matches(r, sig(5, "Γενέθλια · 2027-01-07"), NOW), null);
  assert.match(C.whenText(r.when, "el"), /14 μέρες πριν/);
});

test("event.soon keeps a word and matches it in the title", () => {
  const r = mk({ t: "event", ev: "event.soon", min: 30, word: "live" });
  assert.equal(r.when.word, "live");
  const s = { kind: "event", name: "event.soon", key: "soon:x", text: "Live ήχος Gazarte · 21:00", n: 20 };
  assert.ok(C.matches(r, s, NOW));
  assert.equal(C.matches(r, Object.assign({}, s, { text: "Λογιστής · 21:00" }), NOW), null);
});

test("sync events are rules like any other", () => {
  ["sync.error", "sync.conflict"].forEach((ev) => {
    const r = mk({ t: "event", ev });
    assert.ok(r, ev);
    assert.ok(C.matches(r, { kind: "event", name: ev, key: ev + ":k", text: "a.txt", n: 0 }, NOW));
  });
});

test("a manual rule never runs by itself", () => {
  const r = mk({ t: "manual" });
  assert.deepEqual(r.when, { t: "manual" });
  assert.equal(C.due(r, NOW + 86400000, "", NOW), null);
  assert.equal(C.nextAt(r.when, NOW), 0);
  assert.equal(C.whenText(r.when, "el"), "Μόνο όταν πατώ Εκτέλεση");
});

test("Kanban, the host and the Assistant know the new events", () => {
  const kb = fs.readFileSync(path.join(__dirname, "..", "kanban", "kanban.js"), "utf8");
  assert.match(kb, /ev\.emit\("kanban\.enter", "kanban:" \+ cardId/);
  const host = fs.readFileSync(path.join(__dirname, "..", "automations", "host.js"), "utf8");
  assert.match(host, /signal\("event", "event\.ahead"/);
  assert.match(host, /signal\("event", "sync\.error"/);
  assert.match(host, /signal\("event", "sync\.conflict"/);
  const as = fs.readFileSync(path.join(__dirname, "..", "assistant", "core.js"), "utf8");
  ["kanban.enter", "event.ahead", "sync.error", "sync.conflict"].forEach((e) => assert.ok(as.indexOf('"' + e + '"') >= 0, e));
  assert.ok(as.indexOf('"manual"') >= 0);
});
