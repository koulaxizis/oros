// orOS Gate NL-TOOLS (Γλαρόλυκοι inbox glarolykoi-20261221-newsletter-gaps,
// N7): newsletter_series reads and makes or changes series of mails by
// name and never turns one on; newsletter_issues lists issues with their
// report counts, keeps an issue as a template and makes a template or a
// draft from HTML (cleaned). Undo puts each record back while unchanged
// since. The relay offers both, reads come from the copy with orOS closed,
// and the Assistant has the same tools (GATE-PAR).
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const G = require("../gate/gate.js");
const C = require("../newsletter/core.js");
const A = require("../assistant/core.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

const DAY = 864e5, NOW = Date.UTC(2026, 11, 22, 12);
let n = 0;
const newId = (pre) => pre + "x" + (++n).toString(36).padStart(6, "0");
const LIST = { id: "lst1", m: 1, name: "Γλαρόλυκοι", salt: "abcdefghijk" };
const TPLS = [
  { id: "tpl1", m: 1, name: "Καλώς ήρθες", subj: "Καλώς ήρθες", fmt: "md", md: "Ένα" },
  { id: "tpl2", m: 1, name: "Δεύτερο", subj: "Δεύτερο", fmt: "md", md: "Δύο" }
];
function data(more) {
  return C.normalize(Object.assign({ lists: [LIST], tpls: TPLS,
    subs: [{ id: "sa1", m: 1, list: "lst1", email: "a@example.org", tags: [], at: 1, conf: 2 }] }, more || {}));
}

test("series: made off, read back with steps and counts, never an address", () => {
  const r = G.nlSeries(C, data(), { series: [{ name: "Welcome", steps: [{ template: "Καλώς ήρθες", days: 0 }, { template: "tpl2", days: 3 }] }] }, NOW, newId);
  assert.equal(r.ok, true, r.err);
  assert.equal(r.rows[0].st, "made");
  const s = r.data.sers[0];
  assert.equal(s.on, 0, "a new series is off");
  assert.equal(s.trig, "join");
  assert.deepEqual(s.steps.map((p) => p.tpl), ["tpl1", "tpl2"]);
  const rd = G.nlSeriesRead(C, r.data, {}, NOW);
  assert.equal(rd.ok, true, rd.err);
  const o = rd.data.lists[0].series[0];
  assert.equal(o.trigger, "signup");
  assert.equal(o.on, false);
  assert.deepEqual(o.steps, [{ template: "Καλώς ήρθες", days: 0 }, { template: "Δεύτερο", days: 3 }]);
  assert.ok(o.people && typeof o.people.in_it === "number");
  assert.doesNotMatch(JSON.stringify(rd.data), /@example\.org/);
  // the same again writes nothing
  const r2 = G.nlSeries(C, r.data, { series: [{ name: "welcome", steps: [{ template: "Καλώς ήρθες", days: 0 }, { template: "tpl2", days: 3 }] }] }, NOW + 1000, newId);
  assert.equal(r2.ok, true, r2.err);
  assert.equal(r2.data, null);
  assert.equal(G.nlSeriesAnswer(C, r2, NOW).series[0].status, "same");
});

test("series: a new trigger or tag turns one off, never on; turn_off; order and win-back fields", () => {
  const on = data({ sers: [{ id: "ser1", m: 1, list: "lst1", name: "Welcome", on: NOW - DAY, trig: "join", steps: [{ tpl: "tpl1", d: 0 }] }] });
  const keep = G.nlSeries(C, on, { series: [{ name: "Welcome", steps: [{ template: "Δεύτερο", days: 1 }] }] }, NOW, newId);
  assert.equal(keep.ok, true, keep.err);
  assert.equal(keep.data.sers[0].on, NOW - DAY, "new steps keep it on");
  const tg = G.nlSeries(C, on, { series: [{ name: "Welcome", trigger: "tag", tag: "Πελάτες" }] }, NOW, newId);
  assert.equal(tg.ok, true, tg.err);
  assert.equal(tg.data.sers[0].on, 0);
  assert.equal(tg.data.sers[0].tag, "Πελάτες");
  const off = G.nlSeries(C, on, { series: [{ name: "Welcome", turn_off: true }] }, NOW, newId);
  assert.equal(off.data.sers[0].on, 0);
  const buy = G.nlSeries(C, data(), { series: [{ name: "Μετά την παραγγελία", trigger: "order", first_order_only: true, steps: [{ template: "tpl1", days: 7 }] },
                                             { name: "Σας θυμόμαστε", trigger: "no_order", months: 18, per_day: 30, steps: [{ template: "tpl2", days: 0 }] }] }, NOW, newId);
  assert.equal(buy.ok, true, buy.err);
  const [b, w] = buy.data.sers;
  assert.equal(b.trig, "buy"); assert.equal(b.first, 1);
  assert.equal(w.trig, "idle"); assert.equal(w.months, 18); assert.equal(w.day, 30);
  const ans = G.nlSeriesAnswer(C, buy, NOW);
  assert.equal(ans.series[0].trigger, "order");
  assert.equal(ans.series[1].per_day, 30);
});

test("series: refusals change nothing (all or none)", () => {
  const d = data();
  const bad = (args, re) => { const r = G.nlSeries(C, d, args, NOW, newId); assert.equal(r.ok, false); assert.match(r.err, re); };
  bad({}, /series must be a list/);
  bad({ series: [{ name: "A" }] }, /needs steps/);
  bad({ series: [{ name: "A", steps: [{ template: "Κανένα", days: 0 }] }] }, /no template "Κανένα"/);
  bad({ series: [{ name: "A", steps: [{ template: "tpl1", days: 400 }] }] }, /days must be 0 to 365/);
  bad({ series: [{ name: "A", trigger: "tag", steps: [{ template: "tpl1", days: 0 }] }] }, /needs tag/);
  bad({ series: [{ name: "A", trigger: "click", steps: [{ template: "tpl1", days: 0 }] }] }, /trigger must be/);
  bad({ series: [{ name: "A", steps: [{ template: "tpl1", days: 0 }] }, { name: "a", steps: [{ template: "tpl1", days: 0 }] }] }, /named twice/);
  bad({ series: [{ name: "A", new_name: "B" }] }, /renames an existing series/);
});

test("issues: list with report counts, save one as a template, a draft from HTML is cleaned, undo", () => {
  const d = data({ issues: [
    { id: "iss1", m: 3, list: "lst1", subj: "Νέα του Δεκεμβρίου", fmt: "md", md: "Γεια", st: "sent", start: NOW - 3 * DAY, done: NOW - 3 * DAY + 3600e3 },
    { id: "iss2", m: 2, list: "lst1", subj: "Πρόχειρο", fmt: "md", md: "x", st: "draft" }] });
  const rd = G.nlIssuesRead(C, d, {}, NOW);
  assert.equal(rd.ok, true, rd.err);
  const xs = rd.data.lists[0].issues;
  assert.equal(xs.length, 2);
  const sent = xs.find((x) => x.id === "iss1");
  assert.equal(sent.status, "sent");
  assert.ok(sent.after && typeof sent.after.unsubscribed === "number");
  assert.equal(G.nlIssuesRead(C, d, { status: "draft" }, NOW).data.lists[0].issues.length, 1);
  assert.equal(G.nlIssuesRead(C, d, { status: "opened" }, NOW).ok, false);
  assert.doesNotMatch(JSON.stringify(rd.data), /@example\.org/);

  const sv = G.nlIssues(C, d, { save_as_template: { issue: "Νέα του Δεκεμβρίου", name: "Μηνιαίο" } }, NOW, newId);
  assert.equal(sv.ok, true, sv.err);
  assert.equal(sv.out.status, "made");
  assert.ok(sv.data.tpls.some((t) => t.name === "Μηνιαίο" && t.md === "Γεια"));
  const again = G.nlIssues(C, sv.data, { save_as_template: { issue: "iss1", name: "Μηνιαίο" } }, NOW, newId);
  assert.equal(again.data, null);

  const html = '<p>Γεια <a href="https://example.org">εδώ</a></p><script>alert(1)</script><form><input></form>';
  const nw = G.nlIssues(C, d, { new: { as: "draft", subject: "Από HTML", html } }, NOW, newId);
  assert.equal(nw.ok, true, nw.err);
  const x = nw.data.issues.find((i) => i.subj === "Από HTML");
  assert.equal(x.st, "draft");
  assert.equal(x.fmt, "html");
  assert.doesNotMatch(x.html, /script|<form|<input/i);
  assert.ok(nw.out.cleaned);
  const tp = G.nlIssues(C, d, { new: { as: "template", name: "HTML πρότυπο", subject: "Θέμα", html: "<p>ok</p>", text: "ok" } }, NOW, newId);
  assert.equal(tp.ok, true, tp.err);
  assert.equal(tp.data.tpls.find((t) => t.name === "HTML πρότυπο").txt, "ok");
  assert.equal(G.nlIssues(C, d, { new: { as: "draft", subject: "x", html: "<script>1</script>" } }, NOW, newId).ok, false);
  assert.equal(G.nlIssues(C, d, { save_as_template: { issue: "iss1" }, new: { as: "draft", subject: "x", html: "<p>x</p>" } }, NOW, newId).ok, false);

  // undo through the groups' undo (one record kind for the whole app)
  const u = G.nlGroupsUndo(C, nw.data, nw.undo, NOW + 1000);
  assert.equal(u.ok, true, u.err);
  assert.equal(u.n, 1);
  assert.ok(!u.data.issues.some((i) => i.subj === "Από HTML"));
  const s = G.nlSeries(C, d, { series: [{ name: "W", steps: [{ template: "tpl1", days: 0 }] }] }, NOW, newId);
  const changed = JSON.parse(JSON.stringify(s.data)); changed.sers[0].m += 5; changed.sers[0].name = "Άλλο";
  const u2 = G.nlGroupsUndo(C, changed, s.undo, NOW + 1000);
  assert.equal(u2.n, 0); assert.equal(u2.kept, 1, "changed since: kept");
});

test("wiring: relay schemas = Assistant's, newsletter app, newest tools, copy reads, queued writes, verbs", () => {
  for (const name of ["newsletter_series", "newsletter_issues"]) {
    const rt = R.TOOLS.find((t) => t.name === name);
    assert.ok(rt, name + " in the relay");
    assert.equal(R.pendApp(name, {}), "newsletter");
    const at = A.toolsFor({ nlGroups: 1 }).find((t) => t.name === name);
    assert.ok(at, name + " in the Assistant");
    assert.deepEqual(at.params, rt.inputSchema);
    assert.ok(R.NEW_TOOLS.indexOf(name) >= 0);
  }
  assert.ok(R.NEW_TOOLS.length <= 8);
  assert.match(read("assistant/assistant.js"), /call\.name === "newsletter_series" \|\| call\.name === "newsletter_issues"\) return nlMoreTool/);
  const gs = read("gate/gate.js");
  assert.match(gs, /"newsletter_series", "newsletter_issues",\s+\/\/ NL-TOOLS/);
  assert.match(gs, /calls\.push\(\["newsletter_groups", \{\}\], \["newsletter_series", \{\}\], \["newsletter_issues", \{\}\]\)/);
  assert.match(read("relay/gate.js"), /name === "newsletter_series" \? !\(args && typeof args === "object" && args\.series !== undefined\)/);
  assert.equal(R.LIVE_ONLY.indexOf("newsletter_series"), -1);
});
