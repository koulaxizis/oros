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

// RSS-1 (Chris 2026-12-24): one English and one Greek What's new feed.
test("the What's new feeds on disk follow the guides and the Bible", () => {
  const dates = G.releaseDates(rd("OROS_BIBLE.md"));
  for (const l of ["en", "el"]) {
    assert.strictEqual(rd("whatsnew/" + l + ".xml"), G.feed(rd("help/topics/whatsnew." + l + ".txt"), l, dates), l + ": run node tools/site-gen.js");
  }
});

test("a feed holds the newest releases, dated, escaped, never raw HTML", () => {
  const txt = "# What's new\nIntro.\n\n## Version 2.0.0\n- **New <b>thing</b>.** See [it](https://useoros.online/x/) & `code`.\n\n## Version 1.0.0\n- **Old.** Text.\n";
  const x = G.feed(txt, "en", { "2.0.0": "2026-12-24" });
  assert.match(x, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.strictEqual((x.match(/<item>/g) || []).length, 2);
  assert.match(x, /<title>orOS 2\.0\.0: New &lt;b&gt;thing&lt;\/b&gt;<\/title>/);
  assert.match(x, /<pubDate>Thu, 24 Dec 2026 12:00:00 \+0000<\/pubDate>/);
  assert.strictEqual((x.match(/<pubDate>/g) || []).length, 1, "no Part XII heading, no date");
  assert.match(x, /&lt;a href=&quot;https:\/\/useoros.online\/x\/&quot;&gt;it&lt;\/a&gt; &amp;amp; &lt;code&gt;code&lt;\/code&gt;/);
  assert.doesNotMatch(x.replace(/<description>[\s\S]*?<\/description>/g, ""), /<b>|<a /);
  const el = G.feed("## Έκδοση 3.1.0\n- **Νέο.** Κείμενο.\n", "el", {});
  assert.match(el, /<language>el<\/language>/);
  assert.match(el, /useoros\.online\/whatsnew\/el\.xml/);
  assert.match(el, /<guid isPermaLink="false">useoros.online\/whatsnew\/el\/3\.1\.0<\/guid>/);
  const many = Array.from({ length: 40 }, (_, i) => "## Version 1.0." + (40 - i) + "\n- **X.** Y.\n").join("\n");
  assert.strictEqual((G.feed(many, "en", {}).match(/<item>/g) || []).length, 30);
});

test("the welcome page offers both feeds behind a button", () => {
  const h = rd("welcome/index.html");
  for (const l of ["en", "el"]) {
    assert.match(h, new RegExp('<link rel="alternate" type="application/rss\\+xml"[^>]*href="/whatsnew/' + l + '\\.xml">'));
    assert.match(h, new RegExp('<input type="text" readonly value="https://useoros.online/whatsnew/' + l + '\\.xml"'));
  }
  assert.strictEqual((h.match(/<dialog class="rss-dlg"/g) || []).length, 2);
  assert.match(h.slice(h.indexOf("<article lang=\"el\"")), /href="https:\/\/koulaxizis\.gr\/feed\.xml"/);
});
