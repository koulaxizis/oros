// Πίνακας W15 (BR-TODAY-36): a compact top.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const js = fs.readFileSync(path.join(__dirname, "..", "today", "today.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "..", "today", "today.css"), "utf8");

test("the command bar, then Attention, come first outside Customise", () => {
  assert.match(js, /sort\(function \(a, b\) \{ return editing \? 0 : cmdFirst\(b\) - cmdFirst\(a\); \}\)/);
  assert.match(js, /id === "cmd" \? 3 : id === "attn" \? 2 : id === "kpi" \? 1 : 0/);
});

test("Continue and the suggestion are slim lines", () => {
  assert.match(js, /el\("section", "disc slim"\)/);
  assert.match(js, /"disc cont slim"/);
  assert.match(css, /\.disc\.slim \{/);
  assert.match(css, /\.disc\.slim \.disc-line \{ display: none; \}/);
});

test("a list line lights up whole", () => {
  assert.match(css, /\.row:has\(> \.open:hover:not\(\[disabled\]\)\) \{ background: var\(--accent-soft\); \}/);
});
