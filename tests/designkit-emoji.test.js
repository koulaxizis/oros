// orOS designkit — emoji in text (EMOJI-W, shared inbox 2026-12-21):
// an emoji the face does not draw is measured as the host's emoji
// font draws it (1.25 em without a canvas), joiners, selectors, skin
// tones and flag partners take no room, and clusters() keeps every
// emoji whole for letter-by-letter drawing.
// Run: node --test tests/designkit-emoji.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const T = require(path.join(ROOT, "designkit/text.js"));
function buf(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
T.allKeys().forEach((k) => T.register(k, buf("vendor/noto/" + T.fontFile(k))));
const K = "sans-b", S = 34;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + " ≠ " + b);

test("a leading emoji takes an emoji's width, not the missing-glyph box", () => {
  const cake = T.measure(K, "🎂", S);
  near(cake, 1.25 * S);
  near(T.measure(K, "🎂 Σήμερα", S), cake + T.measure(K, " Σήμερα", S));
  assert.ok(cake > T.measure(K, "Σ", S), "wider than a capital");
});

test("joined emoji, skin tones, selectors and flags are one picture", () => {
  const one = T.measure(K, "🎂", S);
  for (const s of ["👨‍👩‍👧", "👍🏽", "❤️", "🇬🇷", "🏳️‍🌈"]) near(T.measure(K, s, S), one);
  near(T.measure(K, "🇬🇷🇩🇪", S), 2 * one);
  // tracking counts pictures, not code points
  near(T.measure(K, "👨‍👩‍👧", S, 100), one + S * 0.1);
});

test("text the face draws is measured as before", () => {
  near(T.measure(K, "A\u00A0B", S), T.measure(K, "A", S) + T.measure(K, "\u00A0", S) + T.measure(K, "B", S));
  near(T.measure(K, "Σ\uFE0E", S), T.measure(K, "Σ", S));
});

test("clusters keep every emoji whole and sum to measure()", () => {
  const s = "🎂 Γιορτή 👨‍👩‍👧 🇬🇷!";
  const cs = T.clusters(s);
  assert.equal(cs.join(""), s);
  assert.ok(cs.includes("👨‍👩‍👧") && cs.includes("🇬🇷") && cs.includes("🎂"));
  const sum = cs.reduce((w, c) => w + T.measure(K, c, S, 40), 0);
  near(sum, T.measure(K, s, S, 40));
});

test("draw paths go piece by piece, never by UTF-16 unit", () => {
  const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
  assert.doesNotMatch(src("atelier/draw.js"), /r\.t\[i\]/);
  assert.doesNotMatch(src("designkit/render.js"), /r\.t\[i\]/);
  assert.match(src("atelier/draw.js"), /T\.clusters\(r\.t\)/);
});
