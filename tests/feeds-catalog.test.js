// SUGGEST-1 (Chris 2027-01-02): the Reader's suggested sources.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../feeds/core.js");
const X = require("../feeds/catalog.js");
const ROOT = path.join(__dirname, "..");

test("every source has a tab, a unique id and feed, an https address and a language", () => {
  const tabs = new Set(X.TABS.map((t) => t.id)), ids = new Set(), feeds = new Set();
  for (const s of X.SOURCES) {
    assert.ok(tabs.has(s.tab), s.id + ": unknown tab " + s.tab);
    assert.ok(/^[a-z0-9]{2,24}$/.test(s.id), s.id);
    assert.ok(!ids.has(s.id), "two sources " + s.id); ids.add(s.id);
    assert.strictEqual(new URL(s.url).protocol, "https:", s.id);
    assert.ok(C.normUrl(s.url), s.id + ": the Reader cannot read the address");
    const f = C.feedId(s.url);
    assert.ok(f && !feeds.has(f), s.id + ": same feed twice"); feeds.add(f);
    assert.ok(s.lang === "el" || s.lang === "en", s.id);
    assert.ok(s.name && s.name.length <= 80, s.id);
  }
  for (const t of X.TABS) assert.ok(X.SOURCES.some((s) => s.tab === t.id), "empty tab " + t.id);
});

test("every tab and source is described in English and Greek, nothing more", () => {
  const want = ["xp.title", "xp.btn", "xp.hint", "xp.search", "xp.follow", "xp.following", "xp.folders", "xp.none", "xp.count",
    "xp.done", "xp.lang.el", "xp.lang.en", "xp.close"]
    .concat(X.TABS.map((t) => "xp.t." + t.id), X.SOURCES.map((s) => "xp.s." + s.id)).sort();
  assert.deepStrictEqual(Object.keys(X.STRINGS.en).sort(), want);
  assert.deepStrictEqual(Object.keys(X.STRINGS.el).sort(), want);
  for (const k of want) assert.match(X.STRINGS.el[k], /[\u0370-\u03ff]/, "not in Greek: " + k);
});

test("the makers' starter feeds and the never-listed projects are not suggestions", () => {
  const starter = new Set(C.STARTER.map((x) => C.feedId(x.url)));
  for (const s of X.SOURCES) {
    assert.ok(!starter.has(C.feedId(s.url)), s.id + " is a starter feed");
    for (const n of C.STARTER_NEVER) assert.ok(!(s.id + s.url + s.name).toLowerCase().includes(n), s.id + " names " + n);
  }
});

test("Greek readers see the Greek tabs first, everyone else the international ones", () => {
  const el = X.tabsFor("el"), en = X.tabsFor("en"), fr = X.tabsFor("fr");
  assert.strictEqual(el[0], "gr-news");
  assert.strictEqual(en[0], "world");
  assert.deepStrictEqual(fr, en);
  assert.deepStrictEqual([...el].sort(), [...en].sort());
  assert.strictEqual(el.length, X.TABS.length);
});

test("search looks through every tab, accents and case ignored", () => {
  assert.deepStrictEqual(X.pick("comics", "").map((s) => s.tab).filter((t) => t !== "comics"), []);
  const d = (s) => X.STRINGS.el["xp.s." + s.id];
  assert.ok(X.pick("world", "ΚΑΘΗΜΕΡΙΝΗ", d).some((s) => s.id === "kathimerini"));
  assert.ok(X.pick("world", "linux", d).length >= 5);
  assert.ok(X.pick("world", "θεσσαλονικη", d).some((s) => s.id === "makthes"));
  assert.deepStrictEqual(X.pick("world", "zzzz nothing", d), []);
});

test("nothing is added by itself: only the Follow button subscribes", () => {
  const js = fs.readFileSync(path.join(ROOT, "feeds/feeds.js"), "utf8");
  const uses = js.split("XP.SOURCES").length - 1;
  assert.strictEqual(uses, 0, "feeds.js reads the catalogue only through XP.pick");
  const boot = js.slice(js.indexOf("function boot()"), js.indexOf("function boot()") + 800);
  assert.ok(!/XP\b/.test(boot), "boot() must not touch the suggestions");
  assert.match(js, /function follow\(s, b\)[\s\S]{0,400}subscribe\(/);
  const html = fs.readFileSync(path.join(ROOT, "feeds/index.html"), "utf8");
  assert.ok(html.indexOf("catalog.js") > 0 && html.indexOf("catalog.js") < html.indexOf('src="feeds.js'), "catalog.js loads before feeds.js");
});
