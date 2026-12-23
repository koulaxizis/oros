// OS-FIRST (design exchange soffitta-2): the visitor's system first on
// the downloads page.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const O = require("../download/os-first.js");

test("the system comes from the browser's own platform", () => {
  assert.strictEqual(O.detect("Windows", ""), "windows");
  assert.strictEqual(O.detect("Win32", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.strictEqual(O.detect("Linux x86_64", "Mozilla/5.0 (X11; Linux x86_64)"), "linux");
  assert.strictEqual(O.detect("Linux armv8l", "Mozilla/5.0 (Linux; Android 14; Pixel 8)"), "android");
  assert.strictEqual(O.detect("Android", ""), "android");
  assert.strictEqual(O.detect("MacIntel", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", 0), "mac");
  assert.strictEqual(O.detect("MacIntel", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", 5), "ios");
  assert.strictEqual(O.detect("iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)"), "ios");
  assert.strictEqual(O.detect("Linux x86_64", "Mozilla/5.0 (X11; CrOS x86_64 15000)"), "chromeos");
  assert.strictEqual(O.detect("", ""), "");
});

test("every system the page knows has a card in both languages", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "download", "index.html"), "utf8");
  const el = html.indexOf('<article lang="el"');
  for (const os of ["windows", "linux", "mac", "android", "ios", "chromeos"]) {
    const re = new RegExp('<section data-os="[^"]*\\b' + os + '\\b');
    assert.ok(re.test(html.slice(0, el)), "EN card for " + os);
    assert.ok(re.test(html.slice(el)), "EL card for " + os);
  }
  assert.ok(html.includes('<script src="/download/os-first.js" defer></script>'));
  // Every "First time opening it?" exists in both languages.
  const en = (html.slice(0, el).match(/<summary>First time opening it\?<\/summary>/g) || []).length;
  const gr = (html.slice(el).match(/<summary>Πρώτη φορά που το ανοίγεις;<\/summary>/g) || []).length;
  assert.ok(en >= 6 && en === gr, en + " / " + gr);
});
