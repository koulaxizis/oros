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
    const own = l === "el" ? JSON.parse(rd("whatsnew/summaries.el.json")) : null;
    assert.strictEqual(rd("whatsnew/" + l + ".xml"), G.feed(rd("help/topics/whatsnew." + l + ".txt"), l, dates, own), l + ": run node tools/site-gen.js");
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

// KX-SUM (Chris 2026-12-25): every Greek item carries a summary for the
// koulaxizis.gr Updates in the agreed size: at most 280 characters (code
// points, as koulaxizis tools/check-updates.js counts them), exactly one link.
const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const summaries = (x) => [...x.matchAll(/<kx:summary>([^<]*)<\/kx:summary>/g)].map((m) => unxml(m[1]));

test("every Greek feed item has a summary of at most 280 characters with one link", () => {
  const x = rd("whatsnew/el.xml");
  assert.match(x, /xmlns:kx="https:\/\/koulaxizis\.gr\/ns\/updates"/);
  const s = summaries(x);
  assert.strictEqual(s.length, (x.match(/<item>/g) || []).length);
  for (const t of s) {
    assert.ok(Array.from(t).length <= 280, Array.from(t).length + ": " + t);
    assert.strictEqual((t.match(/https?:\/\/\S+/g) || []).length, 1, t);
    assert.doesNotMatch(t, /\*\*|`|\]\(|««/, t);
  }
  assert.ok(s.filter((t) => Array.from(t).length >= 200).length >= s.length / 2, "summaries use the room, not a bare title");
  assert.doesNotMatch(rd("whatsnew/en.xml"), /kx:/);
});

test("a summary names every point it can, then fills the room, and cuts only at its end", () => {
  const long = "Μια πρόταση με αρκετές λέξεις για να γεμίσει τον χώρο. ".repeat(8);
  const one = G.kxSummary("1.2.3", ["- **Νέο εργαλείο.** Μια πρόταση, " + "πολύ μεγάλη, ".repeat(30) + "τέλος."]);
  assert.ok(Array.from(one).length <= 280 && Array.from(one).length >= 240, one);
  assert.match(one, /^orOS 1\.2\.3: Νέο εργαλείο: Μια πρόταση/);
  assert.match(one, /… https:\/\/useoros\.online$/);
  const many = G.kxSummary("2.0.0", ["- **Πρώτο.** Δες [Οδηγό](help:a/x).", "- **Δεύτερο με `Κουμπί`.** Το useoros.online/el/ μένει ολόκληρο. " + long, "- **Τρίτο.** Λίγα."]);
  assert.match(many, /^orOS 2\.0\.0: Πρώτο\. Δεύτερο με «Κουμπί»: Το useoros\.online\/el\/ μένει ολόκληρο\./);
  assert.match(many, /Τρίτο: Λίγα\./);
  assert.doesNotMatch(many, /Δες|help:/);
  assert.strictEqual((many.match(/https?:\/\//g) || []).length, 1);
  const huge = G.kxSummary("3.0.0", ["- **" + "λέξη ".repeat(80) + "**"]);
  assert.ok(Array.from(huge).length <= 280 && /… https:\/\/useoros\.online$/.test(huge), huge);
});

test("a hand-written summary wins and must keep the rules", () => {
  const txt = "## Έκδοση 3.1.0\n- **Νέο.** Κείμενο.\n";
  const own = { "3.1.0": "Γραμμένο με το χέρι. https://useoros.online/welcome/" };
  assert.deepStrictEqual(summaries(G.feed(txt, "el", {}, own)), [own["3.1.0"]]);
  assert.throws(() => G.feed(txt, "el", {}, { "3.1.0": "Χωρίς σύνδεσμο." }), /exactly one link/);
  assert.throws(() => G.feed(txt, "el", {}, { "3.1.0": "α ".repeat(150) + "https://useoros.online" }), /280/);
  assert.ok(G.kxCheck(own["3.1.0"]));
  assert.deepStrictEqual(JSON.parse(rd("whatsnew/summaries.el.json")).constructor, Object);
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
