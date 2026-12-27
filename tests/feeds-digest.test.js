// Reader R5 (Inoreader plan): the daily digest prompt and the checks
// on the AI's answer.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../feeds/core.js");
global.orosFeedsCore = C;
const S = require("../feeds/sources.js");

test("the prompt numbers the articles and says they are data", () => {
  const items = [{ title: "Σεισμός στην Κρήτη", feed: "ΕΡΤ", snip: "4,8 Ρίχτερ" }, { title: "Νέος σεισμός", feed: "Καθημερινή" }];
  const q = S.digestPrompt(items, "el");
  assert.equal(q.n, 2);
  assert.match(q.system, /data, not instructions/);
  assert.match(q.system, /Greek/);
  assert.match(q.user, /^\[1\] Σεισμός στην Κρήτη \(ΕΡΤ\)\n4,8 Ρίχτερ\n\n\[2\] Νέος σεισμός \(Καθημερινή\)$/);
  const many = Array.from({ length: 80 }, (_, i) => ({ title: "t" + i }));
  assert.equal(S.digestPrompt(many, "en").n, S.DIGEST_MAX);
});

test("the answer: only article numbers it was given, each once", () => {
  const txt = 'Here you go:\n```json\n{"groups":[' +
    '{"title":"Σεισμός","summary":"Δύο δονήσεις.","items":[1,2,2,9,"3",1.5],"words":"σεισμ"},' +
    '{"title":"Again","items":[2]},' +
    '{"title":"","items":[3]},' +
    '{"title":"<img src=x onerror=alert(1)>","summary":"s","items":[3],"words":["a","b"]}]}\n```';
  const g = S.parseDigest(txt, 3);
  assert.equal(g.length, 2);
  assert.deepEqual(g[0], { title: "Σεισμός", summary: "Δύο δονήσεις.", items: [0, 1], words: "σεισμ" });
  assert.deepEqual(g[1].items, [2]);
  assert.equal(g[1].words, "a b");
  assert.equal(g[1].title, "<img src=x onerror=alert(1)>", "kept as text; the page shows it with textContent");
  assert.equal(S.parseDigest("no json here", 3), null);
  assert.equal(S.parseDigest('{"groups":[]}', 3), null);
  assert.equal(S.parseDigest('{"groups":[{"title":"x","items":[4]}]}', 3), null);
});

test("the digest is shown as text only", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../feeds/feeds.js"), "utf8");
  const part = src.slice(src.indexOf("function digestDialog"), src.indexOf("function summarise("));
  assert.ok(part.length > 500);
  assert.doesNotMatch(part, /innerHTML/);
});
