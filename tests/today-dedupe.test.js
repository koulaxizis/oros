// Πίνακας items 11 + 14 (BR-TODAY-49): Needs you is the one place for tasks.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), attn = read("today/attn.js");

test("Needs you names the tasks it holds; closed areas and muted sources are not covered", () => {
  assert.match(attn, /function covered\(ctx\) \{/);
  assert.match(attn, /if \(s\.area && !S\.areaOn\(st, s\.area\)\) return;\n\s+if \(st\.mute\[s\.source\]\) return;/);
  assert.match(attn, /nowCount: nowCount, covered: covered,/);
});

test("Overdue, Today and Coming up drop covered tasks only, never in Customise", () => {
  assert.match(js, /var DEDUPE_IDS = \["overdue", "today", "soon"(, "todos")?\];/);
  assert.match(js, /if \(editing \|\| on\.indexOf\("attn"\) < 0 \|\| !L\.inTab\("attn", lens\(\)\)/);
  assert.match(js, /if \(r\.kind !== "task"\) return true;/);
  assert.match(js, /\}\)\.filter\(function \(p\) \{ return p\.rows\.length; \}\);/);
  // the empty-day count comes first
  assert.ok(js.indexOf("var emptyAt = on.indexOf") < js.indexOf("parts = withoutCovered(parts, on);"));
});

test("the evening card comes after the command bar, Needs you and the number row", () => {
  assert.match(js, /if \(ev && !cmdFirst\(b\)\) \{ put\(ev\); ev = null; \}/);
  assert.match(js, /var rows = uncovered\(day \? day\.rows : \[\]\);/);
  assert.ok(js.indexOf("if (ev) main.appendChild(ev)") < 0);
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("the one place for your tasks") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("το ένα σημείο για τις εργασίες σου") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("der eine Ort für deine Aufgaben") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-49") >= 0);
});
