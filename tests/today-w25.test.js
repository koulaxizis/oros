// Πίνακας W25 (BR-TODAY-42): first run in three steps.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), de = read("i18n/de/today.js");

const KEYS = ["st.title", "st.step", "st.q1", "st.h1", "st.q2", "st.h2", "st.q3", "st.h3",
  "st.simple", "st.full", "st.skip", "st.back", "st.next", "st.done", "st.ready"];

test("every first-run string in EN, EL and DE", () => {
  KEYS.forEach((k) => {
    assert.strictEqual(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '": "') >= 0, k + " DE");
  });
  assert.match(js, /"st\.q1": "Τι κάνεις κυρίως;"/);
});

test("only a new device gets the card, and only once", () => {
  assert.match(js, /var START_KEY = "oros-today-start";/);
  assert.match(js, /if \(!used\) localStorage\.setItem\(START_KEY, "1"\);/);
  assert.match(js, /return localStorage\.getItem\(START_KEY\) === "1";/);
  assert.match(js, /localStorage\.setItem\(START_KEY, "done"\)/);
  assert.match(js, /var sc = !editing && startOn\(\) \? startCard\(res\) : null;/);
  assert.match(js, /var cc = sc \? null : contCard\(\);/);
  assert.match(js, /var dc = sc \? null : discCard\(\);/);
});

test("the three steps: profile, apps (never private ones), simple or full", () => {
  assert.match(js, /setLayout\(L\.profile\(name\)\); go\(2\);/);
  assert.match(js, /filter\(function \(a\) \{ return !a\.sensitive; \}\)/);
  assert.match(js, /H\.setSetting\("app", c\.checked, a\.id\)/);
  assert.match(js, /setSimple\(o\[1\]\)/);
  const body = js.slice(js.indexOf("function startCard("), js.indexOf("function cmdFirst("));
  assert.ok(body.indexOf("innerHTML") < 0, "text only");
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("three things, one step each") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("τρία πράγματα") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("drei Dinge") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-42") >= 0);
});
