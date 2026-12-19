// PWR-AT (Soffitta P1): Shut down later. The pure core
// (device/powerat-core.js) and its place in Quick settings.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../device/powerat-core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("caps and the running timer are read strictly", () => {
  assert.deepEqual(P.caps("sleep off  reboot hibernate off junk"), ["off", "reboot", "sleep", "hibernate"]);
  assert.deepEqual(P.caps(""), []);
  assert.deepEqual(P.caps(null), []);
  assert.deepEqual(P.parse("1797700000000 off"), { at: 1797700000000, action: "off" });
  ["", "1797700000000", "abc off", "1797700000000 format", "1797700000000 off extra", "-5 off", "17977 off"].forEach((a) => {
    assert.equal(P.parse(a), null, a);
  });
});

test("a choice becomes seconds: minutes, or a clock time today or tomorrow", () => {
  const now = new Date(2026, 11, 19, 22, 10, 30).getTime();
  assert.equal(P.secsFor("30", now), 1800);
  assert.equal(P.secsFor(15, now), 900);
  assert.equal(P.secsFor("23:00", now), 49 * 60 + 30);
  assert.equal(P.secsFor("22:10", now), 86400 - 30, "passed today: tomorrow");
  assert.equal(P.secsFor("22:11", now), 86400, "under a minute away: tomorrow, capped at a day");
  assert.equal(P.secsFor("0", now), 0);
  assert.equal(P.secsFor("1441", now), 0, "over a day");
  assert.equal(P.secsFor("24:00", now), 0);
  assert.equal(P.secsFor("ten", now), 0);
  assert.equal(P.secsFor("", now), 0);
});

test("requests carry only a known action and 60..86400 seconds", () => {
  assert.equal(P.request("off", 1800), "set off 1800");
  assert.equal(P.request("hibernate", 60), "set hibernate 60");
  assert.equal(P.request("off", 59), "");
  assert.equal(P.request("off", 86401), "");
  assert.equal(P.request("rm -rf", 600), "");
  assert.equal(P.request("off", NaN), "");
});

test("the notice a minute before, +5 minutes, the countdown", () => {
  const at = 1797700000000;
  assert.equal(P.warn(at, at - 61000), false);
  assert.equal(P.warn(at, at - 60000), true);
  assert.equal(P.warn(at, at - 1), true);
  assert.equal(P.warn(at, at), false, "at the end the computer acts");
  assert.equal(P.extend(at, at - 30000, 5), 330);
  assert.equal(P.extend(at, at - 86390000, 5), 86400, "never past a day");
  assert.equal(P.fmtLeft(58), "0:58");
  assert.equal(P.fmtLeft(3725), "1:02:05");
  assert.equal(P.left(at, at + 5000), 0);
});

test("Quick settings: Later… only with the extension's caps, the core on demand", () => {
  const qs = read("qsettings.js");
  assert.match(qs, /sc\.src = "device\/powerat-core\.js" \+ \(SELF_V \? "\?v=" \+ SELF_V : ""\);/);
  assert.ok(!read("index.html").includes("powerat-core.js"), "not at start-up");
  assert.match(qs, /attributeFilter: \["data-oros-power-at", "data-oros-power-at-caps"\]/);
  assert.match(qs, /new CustomEvent\("oros-power-at", \{ detail: detail \}\)/);
  assert.match(qs, /doc\.addEventListener\("oros-power-at-done", done\)/);
  assert.match(qs, /box\.hidden = !caps\.length && !run;/);
  // Only the core's request() builds what is sent.
  const sends = qs.match(/paSend\([^)]*\)/g) || [];
  sends.forEach((c) => assert.match(c, /^paSend\((C\.request\(|"cancel"|detail\))/, c));
  assert.doesNotMatch(qs.slice(qs.indexOf("// ---------- Shut down later"), qs.indexOf("function attach(h)")), /innerHTML/, "textContent only");
});

test("Shut down later strings in EN, EL and DE", () => {
  const tr = read("translations.js"), de = read("i18n/de/shell.js");
  ["qs.later", "qs.pa.off", "qs.pa.reboot", "qs.pa.sleep", "qs.pa.hibernate", "qs.pa.what", "qs.pa.when", "qs.pa.time",
    "qs.pa.inM", "qs.pa.in1h", "qs.pa.inH", "qs.pa.atTime", "qs.pa.start", "qs.pa.back", "qs.pa.at", "qs.pa.cancel",
    "qs.pa.more", "qs.pa.warn", "qs.pa.warnBody", "qs.pa.err"].forEach((k) => {
    assert.equal(tr.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
});
