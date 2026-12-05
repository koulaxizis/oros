// SH-9 (security hardening, 2026-12-04): where the browser has the HTML
// Sanitizer API, Mail, Reader/Bookmarks and Writer/Layout imports run its
// safe sanitizer (Document.parseHTML) once more over their own allowlist's
// result; without the API the result stands. The Chromium comparison of
// both paths is in the PR; here: the wiring, and that the fallback is used
// as it is. Run: node --test tests/sanitizer-api.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Mail and Reader pass the allowlist's result through the browser sanitizer", () => {
  [["mail/sanitize.js", "browserPass(box.outerHTML)"], ["feeds/sanitize.js", "browserPass(box.innerHTML)"]].forEach(([f, call]) => {
    const s = read(f);
    const at = s.indexOf("function browserPass(html)"), fn = s.slice(at, s.indexOf("\n  window.oros", at)).trim();
    assert.match(fn, /typeof Document\.parseHTML === "function"/, f);
    assert.match(fn, /\{ sanitizer: \{\} \}/, f);                 // the safe method with nothing removed from its default allow
    assert.doesNotMatch(fn, /parseHTMLUnsafe|setHTMLUnsafe/, f);   // never the unsafe forms
    assert.match(fn, /return html;\s*\}$/, f);                     // no API: the allowlist's result stands
    assert.ok(s.indexOf(call) > 0, f);
    assert.match(s, /new DOMParser\(\)\.parseFromString\(String\(html \|\| ""\), "text\/html"\)/, f);   // the allowlist still parses first
  });
});

test("Writer imports (also Layout) get the same last pass", () => {
  const s = read("writer/io.js");
  const fn = s.slice(s.indexOf("function ioBrowserPass(html)"), s.indexOf("function ioSanitizeHtml(html)"));
  assert.match(fn, /typeof Document\.parseHTML === 'function'/);
  assert.match(fn, /\{ sanitizer: \{\} \}/);
  assert.doesNotMatch(fn, /Unsafe/);
  const san = s.slice(s.indexOf("function ioSanitizeHtml(html)"), s.indexOf("/* ----- Mini Markdown parser"));
  assert.match(san, /return ioBrowserPass\(box\.innerHTML\);/);
});
