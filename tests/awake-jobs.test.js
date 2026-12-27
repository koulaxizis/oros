// P5 (Soffitta tool 6): Keep awake in the background and while a long
// job runs (qsettings.js orosQS.job, data-oros-awake-job).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const M = require("../qsettings.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const t = (k) => ({ "qs.awake.job": "For a long job", "qs.awake.untiloff": "Until you turn it off" })[k] || k;

test("a job lives until its time or until its window closes", () => {
  const now = 1000;
  const open = { closed: false }, shut = { closed: true }, gone = {};
  Object.defineProperty(gone, "closed", { get() { throw new Error("dead"); } });
  const live = M.jobsLive([
    { until: 2000 }, { until: 900 }, { until: 2000, win: open }, { until: 2000, win: shut }, { until: 2000, win: gone }, null
  ], now);
  assert.strictEqual(live.length, 2);
  assert.deepStrictEqual(M.jobsLive(undefined, now), []);
});

test("the Keep awake button says a long job holds it", () => {
  const off = { on: false, until: 0 };
  assert.strictEqual(M.awakeSub(off, 0, String, t, true), "For a long job");
  assert.strictEqual(M.awakeSub(off, 0, String, t, false), "");
  assert.strictEqual(M.awakeSub({ on: true, until: 0 }, 0, String, t, true), "Until you turn it off");
});

test("the shell offers jobs, the switch and the attribute", () => {
  const s = read("qsettings.js");
  assert.match(s, /job: job,/);
  assert.match(s, /"oros-awake-jobs"/);
  assert.match(s, /data-oros-awake-job/);
  assert.match(s, /setAttribute\("role", "switch"\)/);
  // the screen lock for a job only where no extension holds the computer
  assert.match(s, /jobOn\(\) && doc\.documentElement\.getAttribute\("data-oros-qs-sys"\) !== "1"/);
});

test("Studio renders, Photo Lab batches and long syncs hold a job and let go", () => {
  const st = read("studio/studio.js");
  assert.match(st, /Q\.job\("studio", window\)/);
  assert.match(st, /renderMixRun\(r, rate, only, dry\)\.then\(function \(x\) \{ done\(\); return x; \}, function \(e\) \{ done\(\); throw e; \}\)/);
  const pl = read("photolab/batch.js");
  assert.match(pl, /Q\.job\("photolab", window\)/);
  assert.match(pl, /awake\(\);\n\s+prog\.close\("ok"\)/);
  const v = read("vault.js");
  assert.match(v, /Q\.job\("files-sync"\)/);
  assert.match(v, /release = function \(\) \{ awakeEnd\(\); idleRelease\(\); \}/);
});

test("EN, EL and DE strings", () => {
  for (const k of ["qs.awake.jobs", "qs.awake.job"]) {
    assert.strictEqual((read("translations.js").match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 2, k);
  }
});

// AWAKE-AC (Soffitta round 2): "Only on the charger" pauses on battery.
test("awakeHeld: pauses on battery only when asked", function () {
  var on = { on: true, until: 0 };
  assert.equal(M.awakeHeld(on, false, { charging: false, level: 0.5 }), true);
  assert.equal(M.awakeHeld(on, true, { charging: false, level: 0.5 }), false);
  assert.equal(M.awakeHeld(on, true, { charging: true, level: 0.5 }), true);
  assert.equal(M.awakeHeld(on, true, null), true, "no battery known: holds");
  assert.equal(M.awakeHeld({ on: false, until: 0 }, false, null), false);
  assert.equal(M.awakeHeld(null, true, null), false);
});
