// Πίνακας W24 (BR-TODAY-39): plain words and an ⓘ on every card.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js");

test("plain names in EN, EL and DE", () => {
  assert.match(js, /"w\.attn": "Needs you",/);
  assert.match(js, /"w\.attn": "Χρειάζονται εσένα",/);
  assert.match(js, /"w\.feeds": "From other programs",/);
  assert.match(js, /"w\.feeds": "Από άλλα προγράμματα",/);
  assert.ok(read("today/help.el.txt").indexOf("Προσοχ") < 0, "EL help uses the new name");
  assert.ok(read("today/help.en.txt").indexOf("Attention") < 0, "EN help uses the new name");
});

test("every titled card gets an ⓘ with its sentence, as text", () => {
  assert.match(js, /function about\(node, it\) \{/);
  assert.match(js, /if \(it\.id === "cmd"\) return;/);
  assert.match(js, /var p = el\("p", "w-about", text\);/);
  assert.match(js, /about\(node, it\);/);
  ["ab.what", "ab.whatOf"].forEach((k) => {
    assert.strictEqual(js.split('"' + k + '": "').length, 3, k);
  });
});
