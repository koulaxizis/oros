// TOOLS-1 / BYHAND-1: Help › Tools and Help › Everything by hand are drawn
// from tools.json and byhand.json by help/gen.js. The pages must parse as
// guide pages, carry only the allowed links, name every tool, and keep
// markup out of the list texts. OROS_BIBLE.md TOOLS-1, BYHAND-1.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const G = require("../help/gen.js");
// The page parser of help.js, cut out the same way tests/help.test.js does.
const src = read("help/help.js");
function block(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return src.slice(i, j);
}
const H = new Function(
  block("  var TOPICS_URL", "  // ---------- 1.") +
  block("  // ---------- 2. Page parser", "  // ---------- 4. Loading") +
  "\nreturn { parsePage };")();
const TOOLS = JSON.parse(read("tools.json"));
const BYHAND = JSON.parse(read("byhand.json"));
const name = (id) => "App " + id;

function links(txt) {
  return [...txt.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map((m) => m[2]);
}

["en", "el", "de"].forEach((lang) => {
  test("Help › Tools page (" + lang + ") parses and names every tool", () => {
    const txt = G.toolsPage(TOOLS, name, lang);
    const pg = H.parsePage(txt);
    assert.ok(pg.title);
    assert.equal(pg.blocks.filter((b) => b.t === "h2").length, 3);
    TOOLS.tools.forEach((t) => assert.ok(txt.includes("### " + t.name), t.id));
    links(txt).forEach((l) => assert.match(l, /^(app:[a-z0-9-]+|help:t\/[a-z0-9-]+|https:\/\/\S+)$/, l));
  });
  test("Help › Everything by hand page (" + lang + ") parses and names every tool", () => {
    const txt = G.byhandPage(BYHAND, name, lang);
    assert.ok(H.parsePage(txt).title);
    Object.keys(BYHAND.tools).forEach((k) => assert.ok(txt.includes("`" + k + "`"), k));
    links(txt).forEach((l) => assert.match(l, /^(app:[a-z0-9-]+|help:t\/[a-z0-9-]+|https:\/\/\S+)$/, l));
  });
});

test("markup in a list text does not reach the page", () => {
  const evil = { version: 1, tools: [{ id: "x", name: "X](app:evil) **b**", tier: "web", mb: 1, licence: "MIT", home: "javascript:alert(1)",
    what: { en: "a [link](https://evil) `c`" }, used: [{ app: "../x", how: { en: "h" } }] }] };
  const txt = G.toolsPage(evil, name, "en");
  const ls = links(txt);
  assert.ok(!txt.includes("javascript:"));
  assert.ok(!ls.some((l) => /evil|\.\./.test(l)), ls.join(" "));
  assert.ok(!/\*\*b\*\*|`c`/.test(txt));
});

test("Help loads the generator and lists both pages", () => {
  const html = read("help/index.html");
  assert.ok(html.indexOf("gen.js") > 0 && html.indexOf("gen.js") < html.indexOf("help.js"));
  const ids = JSON.parse(read("help/topics.json")).topics.filter((t) => t.gen).map((t) => t.id);
  assert.deepEqual(ids.sort(), ["byhand", "tools"]);
});
