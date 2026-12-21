// Πίνακας proposal 29 (BR-TODAY-84): recent Studio projects and Layout documents.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the search providers give a name and a change time per project and document", () => {
  const S = require("../studio/search.js"), Y = require("../layout/search.js");
  const st = { projects: [{ id: "pabc1234", m: 200, name: "Song" }, { id: "pgone123", m: 100, name: "Gone" }], tombs: { pgone123: 150 }, tracks: [] };
  const hits = S.search({ readJSON: (k) => k === "oros-studio-data" ? st : null, lang: "en" });
  assert.deepEqual(hits.map((h) => [h.id, h.title, h.when]), [["pabc1234", "Song", 200]]);
  const ix = { docs: [{ id: "doc001", name: "Book", tx: "secret text", m: 300 }] };
  const yh = Y.search({ readJSON: (k) => k === "oros-layout-index" ? ix : null, lang: "en" });
  assert.deepEqual(yh.map((h) => [h.id, h.title, h.when]), [["doc001", "Book", 300]]);
});

test("the host keeps names and times only, hides them during Sensitive work", () => {
  const host = read("today/host.js");
  const k = host.indexOf("function recentWork()"), e = host.indexOf("\n  function ", k + 30);
  const f = host.slice(k, e);
  assert.ok(f.indexOf("strictOn()") > 0 && f.indexOf("strictOn()") < f.indexOf("loadOne("));
  assert.match(f, /\{ app: a\.id, name: [^}]*id: h\.id, t: [^}]*when: h\.when \}/);
  assert.doesNotMatch(f, /h\.text/);
  assert.match(host, /var RECENT_APPS = \["studio", "layout"\]/);
  assert.match(host, /recentWork: recentWork/);
});

test("the widget is on the board, reads only, opens the project or the document", () => {
  assert.deepEqual(L.WIDGETS.recent.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("recent"), L.PROFILES.all.indexOf("pubplan") + 1);
  assert.equal(L.PROFILES.creator.indexOf("recent"), L.PROFILES.creator.indexOf("pubplan") + 1);
  assert.ok(L.inTab("recent", "work") && !L.inTab("recent", "shop"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 29 (BR-TODAY-84)"), j = tj.indexOf("  // ---------- Πίνακας proposal 25 (BR-TODAY-83)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\(x\.app, x\.app === "studio" \? \{ project: x\.id \} : \{ doc: x\.id \}\)/);
  assert.match(w, /k\.strict/);
});
