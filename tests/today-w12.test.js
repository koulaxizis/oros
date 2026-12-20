// Πίνακας W12 (BR-TODAY-33): AI use this month on the Dashboard, the
// smart bar's own AI-BAL / CLAUDE-CARD figures.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const B = require("../smartbar-apps.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the figures come from the smart bar's own aiSummary / claudeSummary", () => {
  const prefs = { usage: { "2026-12": { anthropic: { i: 1000, o: 500, usd: 0.42 }, local: { i: 9e6, o: 9e6 } } }, cap: 10, srch: { "2026-12": { tavily: 850 } } };
  const a = B.aiSummary(prefs, "2026-12", Date.UTC(2026, 11, 20));
  assert.equal(a.v, "usd");
  assert.equal(a.tok, 1500, "local models never count");
  assert.equal(a.near, true, "Tavily 85 % of the free searches");
  const h = read("today/host.js");
  assert.match(h, /function aiUse\(\)/);
  assert.match(h, /var ai = locked \? null : B\.aiSummary\(readJSON\("oros-assistant-prefs"\)/);
  assert.match(h, /B\.claudeSummary\(readJSON\("oros-gate"\), readJSON\("oros-gate-log"\), readJSON\("oros-gate-changes"\), wait,/);
  assert.match(h, /money: !strictOn\(\)/);
  assert.match(h, /loadOne\("smartbar-apps\.js"/);
  assert.match(h, /aiUse: aiUse,/);
});

test("the widget: layout, money rules, no markup strings, the claude.ai link only, strings EN/EL/DE", () => {
  assert.equal(L.WIDGETS.ai.def, "M");
  assert.ok(L.PROFILES.all.includes("ai"));
  assert.ok(L.ORDER.includes("ai"));
  const js = read("today/today.js");
  const w = js.slice(js.indexOf("function aiLoad"), js.indexOf("function askWidget"));
  assert.ok(w.length > 1000);
  assert.doesNotMatch(w, /innerHTML|insertAdjacentHTML/);
  assert.match(w, /money = o\.money && !cashHidden\(\)/);
  assert.match(w, /\/\^https:\\\/\\\/claude\\\.ai\\\/\/\.test\(o\.usage\)/);
  assert.match(w, /lk\.rel = "noopener noreferrer"/);
  assert.match(w, /__orosOpenAt\("settings", \{ section: "services", item: "gate-wait" \}\)/);
  assert.match(js, /if \(id === "ai"\) return aiWidget\(it, res\);/);
  const de = read("i18n/de/today.js");
  ["w.ai", "d.ai", "ai.open", "ai.est", "ai.tok", "ai.near", "ai.over", "ai.web", "ai.tav", "ai.none", "ai.gate", "ai.wait", "ai.see", "ai.limits"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
  assert.match(read("today/help.en.txt"), /## AI use/);
  assert.match(read("today/help.el.txt"), /## Χρήση AI/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-33 · Πίνακας W12/);
});
