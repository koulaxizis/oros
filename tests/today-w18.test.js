// Πίνακας W18 (BR-TODAY-45): old reads dimmed, over a day a warning, with Refresh.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), ext = read("today/ext.js"), attn = read("today/attn.js"), de = read("i18n/de/today.js");

test("ages: an hour dims, a day warns", () => {
  const m = ext.match(/function ageOf\(m, now\) \{[^\n]*\}/)[0];
  const OLD_MS = 3600e3, STALE_MS = 864e5;
  const ageOf = new Function("OLD_MS", "STALE_MS", m + "; return ageOf;")(OLD_MS, STALE_MS);
  const now = 1e13;
  assert.equal(ageOf(now - 60e3, now), "");
  assert.equal(ageOf(now - 2 * 3600e3, now), "old");
  assert.equal(ageOf(now - 2 * 864e5, now), "stale");
  assert.match(ext, /var STALE_MS = 24 \* 60 \* 60 \* 1000;/);
});

test("site widgets, the shop chart and Needs you show it, each with Refresh", () => {
  assert.match(ext, /box\.classList\.add\("x-" \+ age\);/);
  assert.match(ext, /if \(age\) f\.appendChild\(refreshBtn\(ctx\)\);/);
  assert.match(ext, /ask\(true\);\n\s+var A = window\.OrosTodayAttn;\n\s+if \(A\) \{ A\.refreshFeeds\(true, ctx\.render\); A\.refreshUrls\(true, ctx\.render\); \}/);
  assert.match(js, /staleNote\(box, r\.shop\.shops\);/);
  assert.match(attn, /var old = staleSources\(ctx\);/);
  assert.match(attn, /ctx\.t\("a\.stale", \{ l: old\.join\(", "\) \}\)/);
});

test("strings in EN, EL and DE", () => {
  ["x.stale", "x.refresh", "x.asked", "a.stale"].forEach((k) => {
    assert.equal(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '": "') >= 0, k + " DE");
  });
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("Old data from") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("Παλιά δεδομένα από") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("Alte Daten von") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-45") >= 0);
});
