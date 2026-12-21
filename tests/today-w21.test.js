// Πίνακας W21 (BR-TODAY-48): swipe a line of Needs you on a touch screen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), attn = read("today/attn.js"), css = read("today/today.css"), de = read("i18n/de/today.js");

test("touch only, scrolling stays a scroll, 80 px to act", () => {
  assert.match(attn, /var SWIPE_PX = 80;/);
  assert.match(attn, /if \(e\.pointerType !== "touch" \|\| e\.target\.closest\("\.attn-det, \.attn-more, \.attn-act"\)\) return;/);
  assert.match(attn, /if \(Math\.abs\(my\) > 10 && Math\.abs\(my\) > Math\.abs\(mx\)\) \{ reset\(\); return; \}/);
  assert.match(attn, /if \(d >= SWIPE_PX\) onRight\(\);\n\s+else if \(d <= -SWIPE_PX\) onLeft\(\);/);
  assert.match(css, /\.attn-row \{ touch-action: pan-y; position: relative; \}/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("right = the app's own Done for a task, else I know; left = tomorrow", () => {
  assert.match(attn, /if \(!r \|\| !r\.done \|\| r\.kind !== "task" \|\| typeof r\.app !== "string"\) return;/);
  assert.match(attn, /if \(tick && H && typeof H\.done === "function"\) H\.done\(tick\.app, tick\.done\);\n\s+else keyActs\[s\.key\]\.x\(\);/);
  assert.match(attn, /\}, function \(\) \{ keyActs\[s\.key\]\.s\(\); \}/);
  assert.match(attn, /if \(Date\.now\(\) - swiped < 500\) \{ ev\.stopPropagation\(\); ev\.preventDefault\(\); \}/);
});

test("strings, help and Bible", () => {
  assert.equal(js.split('"sw.done": "').length, 3);
  assert.ok(de.indexOf('"sw.done": "') >= 0);
  assert.ok(read("today/help.en.txt").indexOf("swipe a line of Needs you") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("σύρε μια γραμμή") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("wischst du eine Zeile") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-48") >= 0);
});
