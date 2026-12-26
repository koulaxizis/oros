// Reader R6 (Inoreader plan): the Dashboard lines, Automations' "new
// article" event, titles in the reader's language and a list of feeds
// shared by link.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Dashboard: counts only, recent, opening the right list", () => {
  const P = require("../feeds/today.js");
  const now = Date.UTC(2026, 11, 26, 9, 30);
  const s = { v: 1, at: now - 3600e3, unread: 12, later: 1, lists: [{ id: "rabc1234", name: "Σεισμός", n: 3 }, { id: "bad", name: "x", n: 2 }, { id: "rdef5678", name: "Zero", n: 0 }] };
  const rows = P.rows(s, "2026-12-26", now, "el");
  assert.deepEqual(rows.map((r) => r.title), ["12 αδιάβαστα άρθρα στον Αναγνώστη", "1 άρθρο για αργότερα", "Σεισμός: 3 νέα"]);
  assert.deepEqual(rows.map((r) => r.target), [{ view: "all" }, { view: "later" }, { view: "r:rabc1234" }]);
  assert.ok(rows.every((r) => r.kind === "info" && r.due === "2026-12-26"));
  assert.deepEqual(P.rows(Object.assign({}, s, { at: now - 4 * 86400e3 }), "2026-12-26", now, "en"), [], "an old count says nothing");
  assert.deepEqual(P.rows(null, "2026-12-26", now, "en"), []);
  assert.equal(P.id, "feeds");
  const feeds = read("feeds/feeds.js");
  assert.match(feeds, /localStorage\.setItem\(TODAY_KEY/);
  assert.match(feeds, /\(all\|star\|later\|r:r\[a-z0-9\]\{6,24\}\)/, "openTarget takes only known views");
});

test("Automations: feeds.new is an event with a template, and Reader emits it", () => {
  const A = require("../automations/core.js");
  assert.ok(A.EVENTS.indexOf("feeds.new") >= 0);
  const src = read("automations/core.js");
  assert.match(src, /"ev\.feeds\.new": "When a new article arrives in Reader"/);
  assert.match(src, /"ev\.feeds\.new": "Όταν φτάνει νέο άρθρο στον Αναγνώστη"/);
  assert.match(src, /id: "feeds-todo", when: \{ t: "event", ev: "feeds\.new"/);
  assert.ok(read("assistant/core.js").indexOf('"feeds.new"') >= 0);
  const feeds = read("feeds/feeds.js");
  assert.match(feeds, /ev\.emit\("feeds\.new", "feeds:" \+ h\.id, said\)/);
  assert.match(feeds, /!old && !first && evs\.length < EV_MAX/, "not on a feed's first fetch, capped");
});

test("Share: a list of feeds travels in the link, checked, and opens Reader", () => {
  const K = require("../share/kinds.js");
  assert.ok(K.KINDS.indexOf("feeds") >= 0);
  const env = K.pack("feeds", { t: "News", i: [{ u: "https://a.test/feed", t: "A" }, { u: "https://a.test/feed", t: "dup" }, { u: "javascript:alert(1)", t: "x" }, { u: "https://b.test/rss", t: "<b>B</b>" }] });
  assert.equal(env.d.i.length, 2);
  assert.deepEqual(K.target(env, "en"), { app: "feeds", target: { subscribe: { folder: "News", items: [{ url: "https://a.test/feed", title: "A" }, { url: "https://b.test/rss", title: "<b>B</b>" }] } } });
  const f = K.file(env, "en");
  assert.equal(f.name, "News.opml");
  assert.match(f.text, /xmlUrl="https:\/\/b\.test\/rss"/);
  assert.match(f.text, /text="&lt;b&gt;B&lt;\/b&gt;"/);
  assert.equal(K.summary(env, "en"), "Feeds «News» · 2 feeds");
  assert.equal(K.pack("feeds", { t: "x", i: [] }), null);
  return K.encode(env).then((code) => K.decode(code)).then((r) => assert.deepEqual(r.env, env));
});

test("Titles in my language: on this device, the shared engine, no AI", () => {
  const feeds = read("feeds/feeds.js");
  const part = feeds.slice(feeds.indexOf("function translateTitles"), feeds.indexOf("function trOffer"));
  assert.match(part, /engine: "bergamot"/, "never the AI fallback for titles");
  assert.doesNotMatch(part, /innerHTML/);
  assert.match(feeds, /prefs\.trt = p\.trt === 1 \? 1 : 0/);
});
