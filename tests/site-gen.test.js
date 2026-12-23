// SITE-GEN (design exchange 2026-12-23): el/welcome/ and llms.txt are made
// from their sources by tools/site-gen.js.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const G = require("../tools/site-gen.js");

const root = path.join(__dirname, "..");
const rd = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("the Greek welcome page is the welcome page with Greek shown", () => {
  const out = G.elWelcome(rd("welcome/index.html"));
  assert.match(out, /<html lang="el">/);
  assert.match(out, /<article lang="en"[^>]* hidden>/);
  assert.match(out, /<article lang="el"[^>]*data-desc="[^"]+"(?![^>]* hidden)[^>]*>/);
  assert.match(out, /<link rel="canonical" href="https:\/\/useoros\.online\/el\/welcome\/">/);
  assert.match(out, /<meta property="og:url" content="https:\/\/useoros\.online\/el\/welcome\/">/);
  assert.match(out, /<meta property="og:locale" content="el_GR">/);
  assert.match(out, /<title>orOS: ένα δωρεάν/);
  assert.match(out, /<meta name="description" content="Το orOS/);
  assert.match(out, /hreflang="el" href="https:\/\/useoros\.online\/el\/welcome\/"/);
  // Scripts and pictures by absolute paths (or from the root), so they load from /el/welcome/ too.
  for (const m of out.matchAll(/<(?:script|img|link)\b[^>]*(?:src|href)="([^"]+)"/g)) {
    assert.ok(/^(\/|https:|\.\.\/\.\.\/)/.test(m[1]), "relative path in the Greek page: " + m[1]);
  }
});

test("the Greek welcome page on disk follows its source", () => {
  assert.strictEqual(rd("el/welcome/index.html"), G.elWelcome(rd("welcome/index.html")),
    "run: node tools/site-gen.js");
});

test("llms.txt names the key pages and every app with its guide's first line", () => {
  const apps = JSON.parse(rd("apps.json")).apps;
  const out = G.llms(apps, (id) => { try { return rd(id + "/help.en.txt"); } catch (e) { return ""; } });
  assert.match(out, /^# orOS\n\n> /);
  for (const p of ["/welcome/", "/el/welcome/", "/download/", "/help/", "/privacy.html", "/apps.json"]) {
    assert.ok(out.includes("https://useoros.online" + p), p);
  }
  for (const a of apps) {
    const line = out.split("\n").find((l) => l.startsWith("- [" + a.name + "](https://useoros.online/" + a.url));
    assert.ok(line, "app missing: " + a.id);
    assert.ok(/\): .{20,}/.test(line), "no description for " + a.id);
    assert.ok(!/[`*]|\]\(/.test(line.slice(line.indexOf("): ") + 3)), "Markdown left in " + a.id);
  }
});

test("guideLine takes the first paragraph and cuts at a sentence", () => {
  assert.strictEqual(G.guideLine("# App\n\nDoes **one** thing with `Add`.\n\n## Start\nx"), "Does one thing with Add.");
  const long = "# A\n\n" + "Word one two three. ".repeat(30);
  const got = G.guideLine(long, 100);
  assert.ok(got.length <= 100 && /\.$/.test(got));
});
