// orOS Layout, T8 (inbox chat-20261212-2 / -9: house styles per kind
// and size set up a sample book without manual fixes): a house style
// learned from a starter turns the starter's sample names into fields,
// a study's sections stay in the text, a book takes the manuscript's
// language, contents in that language, a field the book does not
// give leaves nothing. Synthetic documents only.
// Run: node --test tests/layout-t8-house-kinds.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const S = require(path.join(ROOT, "layout/starters.js"));
const H = require(path.join(ROOT, "layout/house.js"));
const A = require(path.join(ROOT, "layout/autolay.js"));
const W = require(path.join(ROOT, "layout/wordin.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const text = (p) => p.runs.map((r) => r.t).join("");

// the starters' sample strings as the English interface gives them
const EN = { "sx.title": "Title of the book", "sx.author": "Author's name", "sx.publisher": "Publisher", "sx.toc": "Contents", "sx.chap": "Chapter One",
  "sx.rights": "All rights reserved. No part of this book may be reproduced without the publisher's written permission.", "sx.isbn": "ISBN (add it in the book's details)" };
const tEn = (k) => EN[k] || k;
function starterHouse(kind, name) {
  const d = S.build({ kind, t: tEn, now: 3, meta: { title: name }, name });
  return H.learn([d], { now: 5, name: name.replace(" (πηγή)", "") });
}
const outerText = (d) => {
  const pages = {};
  M.pagesInOrder(d).forEach((p) => { if (p.ext && (p.ext.hs === "front" || p.ext.hs === "back")) pages[p.id] = 1; });
  const ids = {};
  d.items.forEach((it) => { if (it.t === "text" && (pages[it.pg] || M.find(d.masters, it.pg))) ids[it.story] = 1; });
  return d.stories.filter((s) => ids[s.id] && !(s.ext && s.ext.hs)).map((s) => s.paras.map(text).join(" | ")).join(" || ");
};

test("T8: the starter's names and the source's title on every front page become fields", () => {
  for (const kind of ["poetry", "study", "novel"]) {
    const res = starterHouse(kind, "Σειρά · " + kind + " (πηγή)");
    const t = outerText(res.doc);
    assert.doesNotMatch(t, /Author's name|Title of the book|\(πηγή\)/, kind + ": " + t);
    assert.match(t, /\{author\}/, kind);
    assert.match(t, /\{title\}/, kind);
  }
});

test("T8: a book from that house: title, author and publisher filled, nothing left when one is missing", () => {
  const hs = starterHouse("poetry", "Σειρά · Ποίηση (πηγή)").doc;
  const list = W.parse("<h1>Συλλογή</h1><h2>Πρωινό</h2><p>" + "ο ήλιος στέκεται στο περβάζι ".repeat(4) + "</p><h2>Λιμάνι</h2><p>" + "δεμένα τα καΐκια κουρασμένα ".repeat(4) + "</p>");
  const a = A.build(hs, list, { title: "Δείγμα", author: "Κάποια", publisher: "Εκδόσεις Χ" }, { now: 9, lang: "el" }).doc;
  const t = outerText(a);
  assert.match(t, /Δείγμα/);
  assert.match(t, /Κάποια/);
  assert.match(t, /Εκδόσεις Χ/);
  assert.doesNotMatch(t, /\{(title|author|publisher)\}/);
  assert.equal(a.setup.ext.lang, "el");
  // the starter's English rights line in a Greek book: the Greek one
  assert.match(t, /Με επιφύλαξη παντός δικαιώματος/);
  assert.doesNotMatch(t, /All rights reserved|add it in the book/);
  // the poems keep their chapter style (no h1 left in the body)
  const body = a.stories.find((s) => s.paras.some((p) => text(p) === "Πρωινό"));
  assert.notEqual(body.paras.find((p) => text(p) === "Λιμάνι").ps, "ps-h2");
  const b = A.build(hs, list, { title: "Δείγμα" }, { now: 9 }).doc;
  assert.doesNotMatch(outerText(b), /\{(author|publisher)\}|Author's name/);
});

test("T8: a study's sections stay in the text when the house's subtitle opens a page", () => {
  const hs = starterHouse("study", "Σειρά · Μελέτη (πηγή)").doc;
  const h = H.houseOf(hs);
  // the house as a chapter number + chapter title opening teaches it:
  // the number the title, the chapter title the subtitle, both opening a page
  h.roles.title = "ps-chno";
  h.roles.subtitle = "ps-chap";
  let html = "";
  for (let c = 1; c <= 2; c++) {
    html += "<h1>Κεφάλαιο " + c + "</h1>";
    for (let s = 1; s <= 2; s++) html += "<h2>" + c + "." + s + " Ενότητα</h2><p>" + "το τυπογραφικό χρώμα της σελίδας ".repeat(6) + "</p>";
  }
  const res = A.build(hs, W.parse(html), { title: "Μελέτη" }, { now: 9, lang: "el", tocHead: "Περιεχόμενα" });
  const body = res.doc.stories.find((s) => s.paras.some((p) => text(p) === "1.1 Ενότητα"));
  const secPs = body.paras.find((p) => text(p) === "1.2 Ενότητα").ps;
  assert.equal(secPs, "ps-h2");
  // two chapters: a few pages, not a page per section
  assert.ok(res.report.body <= 4, "body pages " + res.report.body);
  const toc = res.doc.stories.find((s) => s.ext && s.ext.hs === "toc");
  if (toc) assert.equal(text(toc.paras[0]), "Περιεχόμενα");
});

test("T8: the placeholders the house style knows are the starters' own strings", () => {
  const src = read("layout/house.js");
  const el = read("layout/layout.js"), de = read("i18n/de/layout.js");
  for (const key of ["sx.title", "sx.author", "sx.publisher", "sx.isbn"]) {
    for (const file of [el, de]) {
      const re = new RegExp('"' + key.replace(".", "\\.") + '":\\s*"([^"]+)"', "g");
      let m;
      while ((m = re.exec(file))) assert.ok(src.includes('["' + m[1].replace(/'/g, "'") + '"'), key + " " + m[1]);
    }
  }
  const auto = read("layout/autolay.js");
  for (const file of [el, de]) {
    const re = /"sx\.(?:toc|rights)":\s*"([^"]+)"/g;
    let m;
    while ((m = re.exec(file))) assert.ok(auto.includes('"' + m[1] + '"'), "sx.toc " + m[1]);
  }
});

test("T8: verse in Markdown reads line by line for a verse house; Writer's Markdown keeps hard line breaks", () => {
  const io = read("layout/io.js"), hu = read("layout/houseui.js"), wr = read("writer/io.js");
  assert.match(io, /function verseMd\(text\)/);
  assert.match(io, /if \(md && opts && opts\.lines\) src = verseMd\(src\)/);
  assert.match(hu, /lines: verseHouse\(house\) \? 1 : 0/);
  assert.match(hu, /notesHead: notesHeadFor\(r\.list, meta\.lang\), lang: bookLang\(r\.list, meta\.lang\)/);
  assert.match(wr, /CommonMark hard line break/);
});

test("T8: learning gives the same roles whatever ids the documents' stories got", () => {
  for (const kind of ["children", "study", "poetry"]) {
    const seen = new Set();
    for (let i = 0; i < 6; i++) seen.add(JSON.stringify(H.houseOf(starterHouse(kind, "Σειρά (πηγή)").doc).roles));
    assert.equal(seen.size, 1, kind + ": " + [...seen].join(" / "));
  }
});
