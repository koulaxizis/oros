// Newsletter N8 (preference centre, Γλαρόλυκοι inbox
// glarolykoi-20261221-newsletter-gaps, Chris 2026-12-22 «Ναι, μετά τα
// κύματα 1–4»): a subscriber's "at most one a month" and "pause 3 months"
// from the relay's page. Paused people get no issues and no series mails
// until then; monthly people get only the first issue of the list in
// each calendar month.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../newsletter/core.js");

const DAY = 864e5, NOW = Date.UTC(2026, 11, 25, 12);
const LIST = { id: "lst1", m: 1, name: "News", from: "me@example.org", addr: "Οδός 1", salt: "abcdefghijk" };
const sub = (id, extra) => Object.assign({ id, m: 1, list: "lst1", email: id + "@example.org", tags: [], at: 1, conf: 2 }, extra || {});

test("applyPref: month and pause, kept through normalize, nothing twice", () => {
  const s = C.normSub(sub("sa1"));
  const m = C.applyPref(s, "month", NOW);
  assert.equal(m.pf, "m");
  assert.ok(m.m > s.m);
  assert.equal(C.applyPref(m, "month", NOW + 1), null);
  const p = C.applyPref(s, "pause", NOW);
  assert.equal(p.ps, NOW + C.PREF_PAUSE);
  assert.equal(C.applyPref(p, "pause", NOW + 1000), null, "the same pause again changes nothing");
  assert.equal(C.applyPref(s, "x", NOW), null);
  assert.equal(C.normalize({ lists: [LIST], subs: [p] }).subs[0].ps, NOW + C.PREF_PAUSE);
  assert.equal("pf" in C.normSub(sub("sa2")), false, "left out while unset");
});

test("audience: paused people out until the pause ends; monthly people get the month's first issue only", () => {
  const S = Date.UTC(2026, 11, 3, 9), L = Date.UTC(2026, 11, 20, 9), J = Date.UTC(2027, 0, 5, 9);
  const d = C.normalize({ lists: [LIST],
    subs: [sub("sa1"), sub("sa2", { ps: L + 10 * DAY }), sub("sa3", { pf: "m" })],
    issues: [{ id: "iss1", m: 1, list: "lst1", subj: "Α", fmt: "md", md: "x", st: "sent", start: S, done: S },
             { id: "iss2", m: 1, list: "lst1", subj: "Β", fmt: "md", md: "x", st: "sending", start: L },
             { id: "iss3", m: 1, list: "lst1", subj: "Γ", fmt: "md", md: "x", st: "sched", when: J, start: J }] });
  const ids = (id) => C.audience(d, C.issue(d, id)).map((s) => s.id).sort();
  assert.deepEqual(ids("iss1"), ["sa1", "sa3"], "the month's first issue (sa2 paused)");
  assert.deepEqual(ids("iss2"), ["sa1"], "sa2 paused, sa3 had December's first issue");
  assert.deepEqual(ids("iss3"), ["sa1", "sa2", "sa3"], "January: the pause is over, a new month");
});

test("series: a paused person's next mail waits", () => {
  const d = C.normalize({ lists: [LIST], tpls: [{ id: "tpl1", m: 1, name: "W", subj: "W", fmt: "md", md: "x" }],
    sers: [{ id: "ser1", m: 1, list: "lst1", name: "W", on: NOW - 5 * DAY, trig: "join", steps: [{ tpl: "tpl1", d: 0 }] }],
    subs: [sub("sa1", { sq: { ser1: [0, 0, NOW - DAY] } }), sub("sa2", { ps: NOW + DAY, sq: { ser1: [0, 0, NOW - DAY] } })] });
  assert.deepEqual(C.serDue(d, "lst1", NOW).map((x) => x.sub.id), ["sa1"]);
  assert.deepEqual(C.serDue(d, "lst1", NOW + 2 * DAY).map((x) => x.sub.id).sort(), ["sa1", "sa2"]);
});

test("the unsubscribe link offers the preferences (?p=1)", () => {
  const l = Object.assign({}, LIST, { form: { k: "abcdefgh12345678" } });
  assert.match(C.unsubPath(l, { id: "sa1" }), /^\/nl\/u\/abcdefgh12345678\/[a-z0-9]{8,16}\?p=1$/);
});
