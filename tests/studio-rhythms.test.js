// BYHAND-1 (ΑΥΤ-4, Chris 2026-12-21): the Assistant's music_rhythms has
// a button in Studio. Rhythms (studio/rhythms.js) reads the same
// nullfx/rhythms.json, matches the same way, has every string in
// English, Greek and German and puts the file in as text only.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const R = require("../studio/rhythms.js");
const DATA = JSON.parse(read("studio/nullfx/rhythms.json"));

test("finds rhythms by name (also Greek, accents aside), style and meter", () => {
  assert.equal(R.filter(DATA, {}).length, DATA.rhythms.length);
  const z = R.filter(DATA, { q: "καλαματιανος" });
  assert.ok(z.length >= 1 && z.every((r) => /kalamatian/i.test(r.id + r.name)));
  assert.ok(R.filter(DATA, { meter: "9/8" }).every((r) => r.meter === "9/8"));
  const st = DATA.rhythms[0].style;
  assert.ok(R.filter(DATA, { style: st }).every((r) => r.style === st));
  assert.deepEqual(R.filter(null, {}), []);
  assert.ok(R.meters(DATA).length >= 3);
});

test("strings in three languages; text only; https links only", () => {
  const ks = Object.keys(R.STR.en).sort();
  assert.deepEqual(Object.keys(R.STR.el).sort(), ks);
  // German lives in the studio pack (i18n/de/studio.js), like the rest of the app.
  let de = null;
  new Function("orosPack", read("i18n/de/studio.js"))((c, a, tbl) => { de = tbl; });
  ks.forEach((k) => assert.ok(typeof de[k] === "string" && de[k].trim(), "de: " + k));
  const src = read("studio/rhythms.js");
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src));
  assert.match(src, /\^https:\\\/\\\/\[\^\\s"'<>\\\\\]\+\$/);
});

test("Studio opens it from a button and an action, loaded on first use", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  assert.match(html, /id="rh-btn"[^>]*data-i18n="rh.btn"/);
  assert.match(js, /\$\("rh-btn"\)\.addEventListener\("click", openRhythms\)/);
  assert.match(js, /\{ id: "rhythms", g: "vw", k: \[\], run: function \(\) \{ openRhythms\(\); \} \}/);
  assert.ok(!html.includes("rhythms.js"), "not loaded at start-up");
  ["ac.rhythms", "rh.btn", "rh.fail"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k);
    assert.ok(de.includes('"' + k + '":'), "de " + k);
  });
});
