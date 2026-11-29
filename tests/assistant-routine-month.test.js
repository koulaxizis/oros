// AH-10 (Chris 2026-11-28, "token/€ cap per run and per month"): a
// routine's tokens a month, all its runs together. A scheduled, file or
// Automations run over the month's tokens is skipped (once, no retry);
// a run stops at what is left; Run now still runs and counts.
// Run: node --test tests/assistant-routine-month.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const R = require(path.join(ROOT, "assistant/routines.js"));
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");

const DAY = 86400000;
const T = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h || 0, mi || 0, 0, 0).getTime();
const NOW = T(2026, 11, 28, 12, 0);
const rt = (x) => R.normRoutine(Object.assign({ id: "rabcdef1", m: NOW - DAY, at: NOW - 30 * DAY, name: "Shop check", sched: { k: "day", h: 9, mi: 30 } }, x || {}));

test("mtok: 0 (no limit) by default, out of range = default", () => {
  assert.equal(rt().mtok, 0);
  assert.equal(rt({ mtok: 500000 }).mtok, 500000);
  assert.equal(rt({ mtok: -3 }).mtok, 0);
  assert.equal(rt({ mtok: 1e15 }).mtok, 0, "out of range = the default, like tok");
  assert.equal(rt({ mtok: R.MTOK_MAX }).mtok, R.MTOK_MAX);
  assert.equal(R.monthLeft(rt(), null, NOW), -1);
});

test("finish adds a run's tokens to the month; a new month starts at 0", () => {
  let run = R.claim("rabcdef1@202611280930", "dAbCdEf1", NOW, null);
  run = R.finish(run, true, NOW + 1000, 120000, "");
  assert.equal(run.mo, "202611");
  assert.equal(run.mt, 120000);
  let next = R.finish(R.claim("rabcdef1@202611290930", "dAbCdEf1", NOW + DAY, run), true, NOW + DAY, 30000, "");
  assert.equal(next.mt, 150000, "claim keeps the month, finish adds");
  assert.equal(R.monthUsed(next, NOW + DAY), 150000);
  const dec = T(2026, 12, 1, 9, 30);
  assert.equal(R.monthUsed(next, dec), 0);
  const d1 = R.finish(R.claim("rabcdef1@202612010930", "dAbCdEf1", dec, next), false, dec, 7000, "x");
  assert.equal(d1.mo, "202612");
  assert.equal(d1.mt, 7000);
  assert.deepEqual(R.normRun(JSON.parse(JSON.stringify(d1))), d1, "survives sync");
});

test("monthLeft and skip", () => {
  const r = rt({ mtok: 100000 });
  const run = R.finish(R.claim("rabcdef1@202611280930", "dAbCdEf1", NOW, null), true, NOW, 100000, "");
  assert.equal(R.monthLeft(r, run, NOW), 0);
  assert.equal(R.monthLeft(r, run, T(2026, 12, 2, 9, 0)), 100000);
  assert.equal(R.monthLeft(rt({ mtok: 300000 }), run, NOW), 200000);
  const sk = R.skip(R.claim("rabcdef1@202611290930", "dAbCdEf1", NOW + DAY, run), NOW + DAY, "month");
  assert.equal(sk.st, "skip");
  assert.equal(sk.why, "month");
  assert.equal(sk.mt, 100000, "a skip keeps the month's count");
  assert.equal(R.due(r, sk, NOW + DAY + 60000, "dAbCdEf1", false), null, "the skipped occurrence is not run again");
  assert.equal(R.shouldStop(sk), false, "a skip is not a failure");
});

test("monthAdd for Run now: no state yet gets one that schedules nothing", () => {
  const m = R.monthAdd(null, NOW, 5000);
  assert.equal(m.mt, 5000);
  assert.equal(m.key, "");
  const r = rt();
  const d = R.due(r, R.normRun(m), T(2026, 11, 28, 9, 31), "dAbCdEf1", false);
  assert.ok(d && d.key === "rabcdef1@202611280930", "the day's occurrence still runs");
});

test("assistant.js: scheduled runs over the month are skipped once; runs stop at what is left; Run now counts", () => {
  assert.match(SRC, /if \(RT\.monthLeft\(r, prev, now\) === 0\) \{\s+data\.rr\[job\.id\] = RT\.skip\(run, now, "month"\);/);
  assert.match(SRC, /rtNotice\("rt:month:" \+ r\.id \+ ":" \+ RT\.monthOf\(now\)/);
  assert.match(SRC, /var mLeft = job\.manual \? -1 : RT\.monthLeft\(r, prev, now\);/);
  assert.match(SRC, /if \(ro && rtCtx\.tok >= rtCtx\.lim\) \{/);
  assert.match(SRC, /var mr = RT\.monthAdd\(data\.rr\[x\.r\.id\] \|\| null, now, x\.tok\);/);
  assert.match(SRC, /mtok: \+mtok\.value/);
  const DE = fs.readFileSync(path.join(ROOT, "i18n/de/assistant.js"), "utf8");
  for (const k of ["rt.f.mtok", "rt.monthStop", "rt.month", "rt.lastSkip", "rt.why.month", "rt.nMonth", "rt.nMonthBody"]) {
    assert.equal(SRC.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(DE.includes('"' + k + '":'), k + " DE");
  }
});
