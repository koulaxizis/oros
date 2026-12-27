// CR-1 (Chris 2026-12-27): Claude's routines in Automations. Routines
// write runs/<project>/<slug>.json, orOS writes only control.json.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const CR = require(path.join(ROOT, "automations/claude.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const RUN = { v: 1, name: "Weekly backup", project: "ignored", sched: "Sun 03:17", trig: "trig_01K6HTSGfMQRBx9bAiTNW8X7",
  next: "2027-01-03T01:17:00Z", last: { at: "2026-12-27T01:20:00Z", out: "clean", line: "Nothing changed\nsince last week",
  report: "Claude/orOS/backup/2026-12-27.md", url: "https://claude.ai/code/session_x" },
  hist: [{ at: "2026-12-20T01:20:00Z", out: "findings" }, { at: "bad", out: "clean" }, { at: "2026-12-27T01:20:00Z", out: "clean" }] };

test("CR-1 parseRun: place names the routine, text is cleaned", () => {
  const r = CR.parseRun(JSON.stringify(RUN), "orOS", "weekly-backup");
  assert.equal(r.key, "orOS/weekly-backup");
  assert.equal(r.project, "orOS");
  assert.equal(r.name, "Weekly backup");
  assert.equal(r.trig, "trig_01K6HTSGfMQRBx9bAiTNW8X7");
  assert.equal(r.next, Date.parse("2027-01-03T01:17:00Z"));
  assert.equal(r.last.line, "Nothing changed since last week");
  assert.equal(r.last.report, "Claude/orOS/backup/2026-12-27.md");
  assert.deepEqual(r.hist.map((h) => h.out), ["clean", "findings"]);
  assert.equal(CR.parseRun("{", "orOS", "x"), null);
  assert.equal(CR.parseRun({ v: 2 }, "orOS", "x"), null);
  assert.equal(CR.parseRun(RUN, "orOS", "../x"), null);
  assert.equal(CR.parseRun(RUN, "..", "x"), null);
  assert.equal(CR.parseRun(RUN, "a/b", "x"), null);
});

test("CR-1 parseRun: only safe links and paths", () => {
  const bad = JSON.parse(JSON.stringify(RUN));
  bad.last.report = "Claude/../Passwords/x"; bad.last.url = "javascript:alert(1)"; bad.trig = "x";
  let r = CR.parseRun(bad, "orOS", "b");
  assert.equal(r.last.report, "");
  assert.equal(r.last.url, "");
  assert.equal(r.trig, "");
  assert.equal(CR.reportOk("/internal/Claude/orOS/a.md"), "Claude/orOS/a.md");
  assert.equal(CR.reportOk("Drive/pc/secret.txt"), "");
  assert.equal(CR.urlOk("https://claude.ai.evil.test/x"), "");
  assert.equal(CR.urlOk("http://claude.ai/x"), "");
  bad.last.out = "great";
  r = CR.parseRun(bad, "orOS", "b");
  assert.equal(r.last, null, "an unknown outcome is no run");
  bad.name = "x".repeat(500);
  assert.equal(CR.parseRun(bad, "orOS", "b").name.length, 80);
});

test("CR-1 control: pause and ask, merged without a loss in any order", () => {
  let a = CR.setPause({}, "orOS/backup", true, 1000);
  let b = CR.askRun({}, "orOS/backup", 2000);
  const m1 = CR.mergeControl(a, b), m2 = CR.mergeControl(b, a);
  assert.deepEqual(m1, m2);
  assert.deepEqual(m1.r["orOS/backup"], { p: 1, pm: 1000, o: 2000, om: 2000 });
  // a later resume wins over the earlier pause
  const c = CR.setPause(a, "orOS/backup", false, 3000);
  assert.equal(CR.mergeControl(a, c).r["orOS/backup"].p, 0);
  // the stamp always moves on, even with a clock behind
  const d = CR.setPause(c, "orOS/backup", true, 10);
  assert.ok(d.r["orOS/backup"].pm > 3000);
  // taking an ask back
  const e = CR.askRun(b, "orOS/backup", 2500, true);
  assert.equal(CR.mergeControl(b, e).r["orOS/backup"].o, 0);
  // bad keys and junk are dropped
  const j = CR.cleanControl({ v: 1, r: { "../x": { p: 1 }, "orOS/ok": { p: 1, pm: -5, o: "x" }, "orOS/Bad Slug": { p: 1 } } });
  assert.deepEqual(j, { v: 1, r: { "orOS/ok": { p: 1, pm: 0, o: 0, om: 0 } } });
  assert.deepEqual(CR.cleanControl("not json"), { v: 1, r: {} });
  assert.equal(CR.setPause({}, "bad", true, 1).r.bad, undefined);
});

test("CR-1 status: paused, asked until a later run, failed, late, ok", () => {
  const r = CR.parseRun(RUN, "orOS", "weekly-backup"), last = r.last.at;
  assert.equal(CR.status(r, {}, last + 1000), "ok");
  assert.equal(CR.status(r, CR.setPause({}, r.key, true, 1), last), "paused");
  assert.equal(CR.status(r, CR.askRun({}, r.key, last + 5), last + 10), "asked");
  assert.equal(CR.status(r, CR.askRun({}, r.key, last - 5), last + 10), "ok", "a run after the ask answers it");
  assert.equal(CR.status(r, {}, r.next + CR.LATE_MS + 1), "late");
  const f = CR.parseRun(Object.assign({}, RUN, { last: { at: RUN.last.at, out: "failed" } }), "orOS", "f");
  assert.equal(CR.status(f, {}, last), "failed");
  const n = CR.parseRun(Object.assign({}, RUN, { last: null }), "orOS", "n");
  assert.equal(CR.status(n, {}, last), "new");
  const sorted = CR.sortRuns([r, f, n], {}, last + 1000).map((x) => x.s);
  assert.deepEqual(sorted, ["failed", "new", "ok"]);
});

test("CR-1 app: data only through textContent, files only control.json is written", () => {
  const app = read("automations/app.js");
  const sec = /\/\/ ---------- 5b\. Claude's routines[\s\S]*?\/\/ FIRST-STEPS/.exec(app)[0];
  assert.doesNotMatch(sec, /innerHTML/);
  // the write is the shared CR.saveControl (Automations and the Dashboard)
  assert.equal((sec.match(/writeText\(/g) || []).length, 0);
  assert.match(sec, /CR\.saveControl\(F, crCtl, change\)/);
  const cj = read("automations/claude.js");
  assert.equal((cj.match(/writeText\(/g) || []).length, 1);
  assert.match(cj, /F\.writeText\(disk\(CONTROL\)/);
  assert.match(sec, /rel = "noopener noreferrer"/);
  const html = read("automations/index.html");
  assert.match(html, /<script src="claude\.js\?v=[^"]+"><\/script>\n\s*<script src="app\.js/);
  assert.match(html, /id="cr-sec" hidden/);
  ["cr.title", "cr.hint", "cr.none", "cr.pause", "cr.resume", "cr.ask", "cr.unask", "cr.saved", "cr.err",
   "cr.s.ok", "cr.s.failed", "cr.s.late", "cr.s.paused", "cr.s.asked", "cr.s.new",
   "cr.o.clean", "cr.o.findings", "cr.o.failed", "cr.o.stopped", "cr.o.paused", "cr.o.skipped"].forEach((k) => {
    assert.equal(app.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  });
});
