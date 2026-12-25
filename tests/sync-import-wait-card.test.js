"use strict";
// SY-IMP: Settings › Sync lists the apps an imported backup still waits for.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const shell = fs.readFileSync(path.join(root, "shell.js"), "utf8");
const settings = fs.readFileSync(path.join(root, "settings", "settings.js"), "utf8");
const core = fs.readFileSync(path.join(root, "settings", "core.js"), "utf8");

test("the sync snapshot carries the waiting imports", () => {
  assert.match(shell, /importWait: \(S && typeof S\.importWaiting === "function"\)/);
});
test("the sync page shows them with an Open button per app, text only", () => {
  assert.match(settings, /var iwc = importWaitCard\(y\);/);
  const fn = settings.slice(settings.indexOf("function importWaitCard"), settings.indexOf("function sigDate"));
  assert.match(fn, /act\("openApp", w\.name\)/);
  assert.doesNotMatch(fn, /innerHTML/);
});
test("every string is in English and Greek", () => {
  ["y.iw.title", "y.iw.body", "y.iw.open"].forEach((k) => {
    const n = core.split('"' + k + '":').length - 1;
    assert.strictEqual(n, 2, k + " should be in EN and EL");
  });
});
