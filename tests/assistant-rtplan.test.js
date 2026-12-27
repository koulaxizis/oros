// RT-PLAN (AI-1, Chris 2026-12-27): Claude proposes, the person applies.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const P = require(path.join(ROOT, "assistant/rtplan.js"));
const R = require(path.join(ROOT, "assistant/routines.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function seeded() {
  const sd = R.seedTemplates({}, null, "en", 1000);
  return sd.rt;
}
const PLAN = JSON.stringify({ v: 1, id: "ai1-2026-12-27", at: "2026-12-27T12:30:00Z", note: "AI routines now run in Claude",
  set: { morning: { on: 0 }, sound: { on: 1, nm: 1, word: "Work" }, renewals: { on: 1, nm: 1 }, week: { on: 1, nm: 1 },
    gone: { on: 1 }, "Bad Key": { on: 1 }, news: { on: 2 } } });

test("RT-PLAN parse: version 1, known shape only", () => {
  assert.equal(P.parse("{}"), null);
  assert.equal(P.parse(JSON.stringify({ v: 1, id: "x", set: { a: { on: 1 } } })), null, "id too short");
  assert.equal(P.parse("x".repeat(40000)), null);
  const p = P.parse(PLAN);
  assert.equal(p.id, "ai1-2026-12-27");
  assert.deepEqual(Object.keys(p.set).sort(), ["gone", "morning", "renewals", "sound", "week"]);
  assert.deepEqual(p.set.sound, { on: 1, nm: 1, word: "Work" });
  assert.equal(P.tplId("sound"), "rtplsound");
});

test("RT-PLAN diff and apply: only on, nm and the check word; a routine without a check keeps its AI", () => {
  const rt = seeded();
  rt.rtplmorning.on = 1;                          // the person had it on
  const p = P.parse(PLAN);
  // an Assistant without «no AI» leaves those routines as they are (they would run with a model)
  const old = (x, id) => { const r = R.normRoutine(x, id); if (r) delete r.nm; return r; };
  const d0 = P.diff(rt, p, old);
  assert.ok(!d0.change.some((c) => c.key === "sound"));
  assert.ok(d0.skip.some((x) => x.key === "sound" && x.why === "later"));
  if (!R.normRoutine(Object.assign({}, rt.rtplsound, { nm: 1 }), "rtplsound").nm) {
    // this checkout is before RT-NOAI (#1721): stand in for it
    const nmNorm = (x, id) => { const r = R.normRoutine(x, id); if (r && !r.del) r.nm = x.nm === 1 ? 1 : 0; return r; };
    return check(rt, p, nmNorm);
  }
  return check(rt, p, R.normRoutine);
});
function check(rt, p, norm) {
  const d = P.diff(rt, p, norm);
  const by = Object.fromEntries(d.change.map((c) => [c.key, c]));
  assert.deepEqual(by.morning.on, [1, 0]);
  assert.deepEqual(by.sound.on, [0, 1]);
  assert.deepEqual(by.sound.nm, [0, 1]);
  assert.deepEqual(by.sound.word[1], "Work");
  assert.equal(by.week, undefined, "week has no check: left as it is, never on with AI");
  // renewals has a check once RT-NOAI (#1721) gives it one
  const want = ["gone:gone"].concat(rt.rtplrenewals.w ? [] : ["renewals:nocheck"], ["week:nocheck"]);
  assert.deepEqual(d.skip.map((x) => x.key + ":" + x.why).sort(), want);
  const ch = P.apply(rt, d.change, 5000);
  assert.equal(ch.rtplmorning.on, 0);
  assert.equal(ch.rtplsound.nm, 1);
  assert.equal(ch.rtplsound.w.word, "Work");
  assert.equal(ch.rtplsound.text, rt.rtplsound.text, "instructions untouched");
  assert.deepEqual(ch.rtplsound.apps, rt.rtplsound.apps);
  assert.ok(ch.rtplsound.m >= 5000);
  assert.equal(rt.rtplsound.on, 0, "the input is not changed");
  // applied = nothing left to propose
  Object.assign(rt, ch);
  assert.equal(P.diff(rt, p, norm).change.length, 0);
  // a deleted template is never brought back
  rt.rtplmorning = { id: "rtplmorning", m: 9000, del: 1 };
  assert.ok(P.diff(rt, p, norm).skip.some((x) => x.key === "morning" && x.why === "gone"));
}

test("RT-PLAN in the Assistant: read from Claude's folder, Apply only, text through el(), EN and EL", () => {
  const a = read("assistant/assistant.js");
  assert.match(read("assistant/index.html"), /<script src="routines\.js\?v=[^"]+"><\/script>\n\s*<script src="rtplan\.js/);
  assert.match(a, /F\.readText\("\/internal\/" \+ RP\.PATH\)/);
  const sec = /function rtPlanBox[\s\S]*?\n  \}\n/.exec(a)[0];
  assert.doesNotMatch(sec, /innerHTML|writeText/);
  assert.match(sec, /button\(t\("rp\.apply"\)/);
  for (const k of ["rp.title", "rp.hint", "rp.on", "rp.off", "rp.nm1", "rp.nm0", "rp.word", "rp.nocheck", "rp.wait", "rp.apply", "rp.later", "rp.done"]) {
    assert.equal(a.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  }
});
