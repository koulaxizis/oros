// BRK-1 (Soffitta P7): the break timer (device/breaks-core.js) and its
// place in Screen time (device/screentime.js, Settings › Screen time).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const B = require("../device/breaks-core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const MIN = 60000;

// n minutes of use in 15-second ticks from t0.
function use(st, t0, mins) {
  let t = t0;
  for (let i = 0; i < mins * 4; i++) { t += 15000; st = B.step(st, t, true); }
  return { st, t };
}

test("off by default; nothing counts or is due while off", () => {
  const st = B.clean(null);
  assert.equal(st.eyes, false);
  assert.equal(st.stand, false);
  assert.equal(st.every, 45);
  const r = use(st, 1e12, 120);
  assert.equal(r.st.e, 0);
  assert.equal(B.due(r.st), "");
});

test("eyes after 20 minutes of use, stand after the chosen minutes", () => {
  let st = B.set(null, { eyes: true });
  st.at = 1e12;
  let r = use(st, 1e12, 19);
  assert.equal(B.due(r.st), "");
  r = use(r.st, r.t, 1);
  assert.equal(B.due(r.st), "eyes");
  st = B.set(null, { stand: true, every: 30 });
  st.at = 1e12;
  r = use(st, 1e12, 29);
  assert.equal(B.due(r.st), "");
  r = use(r.st, r.t, 1);
  assert.equal(B.due(r.st), "stand");
  assert.equal(B.set(null, { stand: true, every: 50 }).every, 45, "only 30, 45, 60");
});

test("standing up comes first and rests the eyes too", () => {
  let st = B.set(null, { eyes: true, stand: true, every: 30 });
  st.at = 1e12;
  st.e = 25 * MIN; st.s = 31 * MIN;
  assert.equal(B.due(st), "stand");
  st = B.answer(st, "stand", "done");
  assert.equal(st.e, 0);
  assert.equal(st.s, 0);
  assert.equal(B.due(st), "");
});

test("time away is a break: a minute rests the eyes, five minutes the legs", () => {
  let st = B.set(null, { eyes: true, stand: true });
  st.at = 1e12;
  let r = use(st, 1e12, 18);
  let t = r.t + 2 * MIN;                      // two minutes away
  st = B.step(r.st, t, true);
  assert.equal(st.e, 0);
  assert.ok(st.s >= 18 * MIN - 1 && st.s < 19 * MIN, "away time is not use");
  st = B.step(st, t + 6 * MIN, true);         // six minutes away
  assert.equal(st.s, 0);
  // Not in use: nothing is added, and the gap is measured from the last use.
  const idle = B.step(st, t + 7 * MIN, false);
  assert.equal(idle.at, st.at);
});

test("Later asks again after 5 more minutes of use; Skip starts again", () => {
  let st = B.set(null, { eyes: true });
  st.at = 1e12; st.e = 20 * MIN;
  assert.equal(B.due(st), "eyes");
  st = B.answer(st, "eyes", "later");
  assert.equal(B.due(st), "");
  let r = use(st, 1e12, 4);
  assert.equal(B.due(r.st), "");
  r = use(r.st, r.t, 1);
  assert.equal(B.due(r.st), "eyes");
  st = B.answer(r.st, "eyes", "skip");
  assert.equal(st.e, 0);
  assert.equal(B.due(st), "");
  assert.deepEqual(B.answer(st, "nap", "done"), B.clean(st), "unknown kinds change nothing");
});

test("quiet: focus modes, games, full screen, calls, hidden, locked", () => {
  assert.equal(B.quiet({}), false);
  ["hidden", "locked", "focus", "game", "fullscreen", "call"].forEach((k) => {
    assert.equal(B.quiet({ [k]: true }), true, k);
  });
});

test("in use needs the screen, no lock, the focus and input in the last minute", () => {
  assert.equal(B.inUse({ visible: true, focused: true, idle: 30000 }), true);
  assert.equal(B.inUse({ visible: true, focused: true, idle: 61000 }), false);
  assert.equal(B.inUse({ visible: true, focused: false, idle: 0 }), false);
  assert.equal(B.inUse({ visible: true, focused: true, locked: true, idle: 0 }), false);
  assert.equal(B.inUse({ visible: false, focused: true, idle: 0 }), false);
});

test("junk in storage falls back field by field; a clock going back adds nothing", () => {
  const st = B.clean({ eyes: "yes", stand: true, every: "x", e: -5, s: 1e15, at: "?" });
  assert.equal(st.eyes, false);
  assert.equal(st.every, 45);
  assert.equal(st.e, 0);
  assert.equal(st.s, 86400000);
  let o = B.set(null, { eyes: true });
  o.at = 2e12; o.e = MIN;
  o = B.step(o, 1e12, true);
  assert.equal(o.e, MIN);
  assert.equal(o.at, 1e12);
  assert.deepEqual(B.left(B.set(null, { eyes: true })), { eyes: 20, stand: -1 });
  assert.deepEqual(B.clean(B.set({ eyes: true, e: 5 }, { eyes: false })).e, 0, "all off clears the counts");
});

test("Screen time loads the timer on demand and draws the Breaks card", () => {
  const st = read("device/screentime.js");
  assert.match(st, /sc\.src = "device\/breaks-core\.js" \+ \(SELF_V \? "\?v=" \+ SELF_V : ""\);/);
  assert.match(st, /checkBreaks\(\);\n  \}/, "every tick");
  assert.match(st, /breaks: breaksSnapshot\(\)/);
  assert.match(st, /setBreaks: setBreaks/);
  assert.match(st, /"oros-breaks"/);
  assert.ok(!/brk[^\n]*innerHTML/.test(st), "textContent only");
  assert.ok(!read("index.html").includes("breaks-core.js"), "not at start-up");
  const sh = read("shell.js");
  assert.match(sh, /case "screentimeBreaks":/);
  assert.match(sh, /game: function \(\) \{\n\s+var a = state\.running;/);
  const set = read("settings/screentime.js");
  assert.match(set, /function stBreaksCard\(host, b\)/);
  assert.match(read("settings/core.js"), /\["screentime-breaks", "screentime", "st\.brk"\]/);
});

test("Breaks strings in EN, EL and DE", () => {
  const tr = read("translations.js");
  const set = read("settings/screentime.js"), core = read("settings/core.js");
  ["brk.eyes.title", "brk.eyes.body", "brk.eyes.start", "brk.eyes.left", "brk.stand.title", "brk.stand.body", "brk.done", "brk.stop", "brk.later", "brk.skip"].forEach((k) => {
    assert.equal(tr.split('"' + k + '":').length - 1, 2, k + " EN+EL");
  });
  ["st.brk.hint", "st.brk.eyes", "st.brk.eyes.hint", "st.brk.stand", "st.brk.stand.hint", "st.brk.every", "st.brk.next"].forEach((k) => {
    assert.equal(set.split('"' + k + '":').length - 1, 2, k + " EN+EL");
  });
  ["st.brk", "w.screentime-breaks"].forEach((k) => {
    assert.equal(core.split('"' + k + '":').length - 1, 2, k + " EN+EL");
  });
});

// BRK-HOURS (Soffitta round 2, Chris 2026-12-22): working hours and days.
test("inHours: off = always; Mon-Fri 09:00-18:00 by default; overnight runs on", function () {
  const B = require("../device/breaks-core.js");
  const d = (y, mo, da, h, mi) => new Date(y, mo, da, h, mi);
  let st = B.set({ eyes: true }, {});
  assert.equal(B.inHours(st, d(2026, 11, 26, 3, 0)), true, "off: always");
  st = B.set(st, { hours: true });
  assert.equal(B.inHours(st, d(2026, 11, 21, 9, 0)), true, "Monday 09:00");
  assert.equal(B.inHours(st, d(2026, 11, 21, 8, 59)), false);
  assert.equal(B.inHours(st, d(2026, 11, 21, 18, 0)), false, "18:00 is outside");
  assert.equal(B.inHours(st, d(2026, 11, 26, 10, 0)), false, "Saturday");
  st = B.set(st, { from: "22:00", to: "02:00", days: [5] });
  assert.equal(B.inHours(st, d(2026, 11, 25, 23, 0)), true, "Friday night");
  assert.equal(B.inHours(st, d(2026, 11, 26, 1, 30)), true, "after midnight, Friday's hours");
  assert.equal(B.inHours(st, d(2026, 11, 26, 2, 0)), false);
  st = B.set(st, { from: "25:00", to: "x", days: [9, "a", 3, 3] });
  assert.equal(st.wf, 1320, "bad times keep the old ones");
  assert.deepEqual(st.wd, [3]);
  assert.equal(B.hm("9:05"), 545);
  assert.equal(B.hm("24:00"), -1);
  const c = B.clean({ wh: "yes", wf: 2000, wd: "1" });
  assert.equal(c.wh, false);
  assert.equal(c.wf, 540);
  assert.deepEqual(c.wd, [1, 2, 3, 4, 5]);
});
