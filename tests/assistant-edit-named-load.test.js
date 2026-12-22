// GL-L5-SYNC (Γλαρόλυκοι 2026-12-21): edit_in_app with a document's name
// and no designs (the Gate's own default) read the open document from the
// disk, not the named one, so every change to the named one was refused
// with «could not be read from this device's disk yet».
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const SRC = fs.readFileSync(path.join(__dirname, "../assistant/assistant.js"), "utf8");

function body(name) {
  const i = SRC.indexOf("function " + name + "(");
  assert.ok(i >= 0, name);
  return SRC.slice(i, SRC.indexOf("\n  }\n", i));
}

test("editLoadFor reads the named document when designs is left out", () => {
  const b = body("editLoadFor");
  assert.match(b, /a\.designs === undefined \|\| a\.designs === "" \? \(String\(a\.name \|\| ""\)\.trim\(\) \? "named" : "open"\)/);
  assert.doesNotMatch(b, /a\.designs \|\| "open"/);
});

test("documents changed since they were read are read again before a change is refused", () => {
  assert.match(body("editLoadWait"), /editLoad\(p\.app, p\.wait\)/);
  assert.match(body("proposeEdit"), /editLoadWait\(args, apps\)\.then/);
  assert.match(body("gateEdit"), /editLoadWait\(args, apps\)\.then\(function \(\) \{ return gateEditNow\(/);
});
