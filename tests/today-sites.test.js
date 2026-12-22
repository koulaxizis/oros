// Πίνακας proposal 20 (BR-TODAY-70): your sites, from orOS Connect's attention items.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function slice(src, start, end) {
  const i = src.indexOf(start), j = src.indexOf(end, i + 1);
  assert.ok(i > 0 && j > i, start);
  return src.slice(i, j);
}

test("five checks from the site's attention items, by id", () => {
  const tj = read("today/today.js");
  const f = new Function(slice(tj, "  var SITE_CHECKS", "  function sitesWidget") + "\nreturn siteChecks;")();
  const att = [
    { id: "orc-ssl-expiry", title: "SSL in 5 days", level: "deadline" },
    { id: "orc-updates-plugins", title: "Plugins: 3", level: "soon" },
    { id: "orc-updates-core", title: "WordPress 7.1", level: "soon" },
    { id: "orc-fatal-errors", title: "Errors: 2", level: "now" },
    { id: "orc-health-critical-x", title: "Health", level: "soon" },
    { id: "shop-pending", title: "not a health item", level: "now" },
    { id: "orc-backupish", title: "no prefix match", level: "now" }
  ];
  const r = f(att);
  assert.deepEqual(r.map((c) => c.c), ["upd", "bak", "ssl", "err", "hlt"]);
  assert.deepEqual(r.map((c) => c.list.length), [2, 0, 1, 1, 1]);
  assert.deepEqual(f(undefined).map((c) => c.list.length), [0, 0, 0, 0, 0]);
});

test("the widget is on the board, reads only, opens links through ext.js", () => {
  assert.deepEqual(L.WIDGETS.sites.sizes, ["S", "M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("sites"), L.PROFILES.all.indexOf("ship") + 1);
  assert.equal(L.PROFILES.shop.indexOf("sites"), L.PROFILES.shop.indexOf("ship") + 1);
  assert.ok(L.inTab("sites", "shop") && L.inTab("sites", "work") && !L.inTab("sites", "life"));
  const tj = read("today/today.js");
  const w = slice(tj, "  // ---------- Πίνακας proposal 20 (BR-TODAY-70)", "  // Πίνακας W7: the shell's command bar");
  const sw = w.slice(w.indexOf("  function sitesWidget"));
  assert.doesNotMatch(sw, /localStorage|innerHTML|fetch\(|H\.act\(|window\.open/);
  assert.match(sw, /X\.openUrl\(link\)/);
  assert.match(sw, /!X\.allowed\(ctx\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-sites"\)/);
  assert.match(tj, /L\.withNew\(layout, \["sites"\], \["ship"/);
  assert.match(tj, /if \(id === "sites"\) return sitesWidget\(it, res\);/);
  const ex = read("today/ext.js");
  assert.match(ex, /allowed: function \(ctx\) \{ return shopAllowed\(\) && shopOn\(ctx\); \}, openUrl: openUrl/);
  assert.match(ex, /window\.open\(u, "_blank", "noopener,noreferrer"\)/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.sites", "d.sites", "si.upd", "si.bak", "si.ssl", "si.err", "si.hlt", "si.ok", "si.none", "si.need", "si.row", "si.open"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Your sites`/);
  assert.match(read("today/help.el.txt"), /`Ιστότοποί σου`/);
  assert.match(read("i18n/de/help/today.txt"), /`Deine Websites`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-70 · Πίνακας proposal 20/);
});
