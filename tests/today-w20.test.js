// Πίνακας W20 (BR-TODAY-47): the day in one sentence.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), attn = read("today/attn.js"), de = read("i18n/de/today.js");

test("the sentence: now, late, lowest cash; amounts hidden with Hide amounts", () => {
  const body = js.slice(js.indexOf("function headline(res)"), js.indexOf("// ---------- Πίνακας W25"));
  assert.match(body, /A\.nowCount\(attnCtx\(\)\)/);
  assert.match(body, /t\("hl\.now1"\) : now \? t\("hl\.nowN", \{ n: now \}\) : t\("hl\.now0"\)/);
  assert.match(body, /if \(late\) bits\.push/);
  assert.match(body, /f\.known && f\.low && f\.low\.a < f\.start/);
  assert.match(body, /cashMoney\(f\.low\.a, f\.cur\)/);
  assert.ok(body.indexOf("innerHTML") < 0);
  assert.match(js, /var hl = !editing && sets\.mode !== "focus" \? headline\(res\) : null;/);
});

test("Needs you counts its Now lines over every tab", () => {
  assert.match(attn, /function nowCount\(ctx\) \{/);
  assert.match(attn, /return S\.rank\(\[own\]\.concat\(feedItems\(ctx\)\), S\.prune\(load\(\), res\.today\), res\.today\)\.now\.length;/);
  assert.match(attn, /nowCount: nowCount,/);
});

test("strings in EN, EL and DE", () => {
  ["hl.now0", "hl.now1", "hl.nowN", "hl.late1", "hl.lateN", "hl.low"].forEach((k) => {
    assert.equal(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '": "') >= 0, k + " DE");
  });
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("in one sentence") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("σε μία πρόταση") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("in einem Satz") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-47") >= 0);
});
