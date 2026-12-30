// NOAI-1 (monthly ideas 2026-12 #14): Settings › Connected services ›
// «No AI» hides every AI button in every app; synced, newest wins.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const shell = R("shell.js");

function noaiApi() {
  const a = shell.indexOf("  var NOAI_KEY");
  const b = shell.indexOf("  function registerNoaiSlice");
  assert.ok(a > 0 && b > a, "NOAI block found");
  const store = {};
  const events = [];
  const win = {};
  const sandbox = {
    window: win,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    CustomEvent: function (n, o) { this.type = n; this.detail = o && o.detail; },
    a11yApply: () => events.push("a11y"), renderMenu: () => events.push("menu")
  };
  win.dispatchEvent = (e) => events.push(e.type);
  const fn = new Function(...Object.keys(sandbox), shell.slice(a, b) + "\nreturn { noaiRead, noaiOn, noaiMerge };");
  return Object.assign(fn(...Object.values(sandbox)), { win, store, events });
}

test("off by default; set stores {on, m}, marks every document and tells the apps", () => {
  const A = noaiApi();
  assert.strictEqual(A.noaiOn(), false);
  assert.ok(A.win.orosNoAI.set(true));
  assert.strictEqual(A.noaiOn(), true);
  const d = JSON.parse(A.store["oros-noai"]);
  assert.strictEqual(d.on, true);
  assert.ok(d.m > 0);
  assert.ok(A.events.includes("a11y") && A.events.includes("oros-noai"));
  A.win.orosNoAI.set(false);
  assert.strictEqual(A.noaiOn(), false);
  assert.ok(JSON.parse(A.store["oros-noai"]).m > d.m, "a later choice always has a later stamp");
});

test("merge: the newer choice wins, a tie keeps AI hidden, junk counts as off", () => {
  const { noaiMerge } = noaiApi();
  assert.deepStrictEqual(noaiMerge({ on: true, m: 5 }, { on: false, m: 9 }), { on: false, m: 9 });
  assert.deepStrictEqual(noaiMerge({ on: true, m: 9 }, { on: false, m: 5 }), { on: true, m: 9 });
  assert.deepStrictEqual(noaiMerge({ on: false, m: 7 }, { on: true, m: 7 }), { on: true, m: 7 });
  assert.deepStrictEqual(noaiMerge({ on: false, m: 7 }, { on: true, m: 7 }), noaiMerge({ on: true, m: 7 }, { on: false, m: 7 }));
  assert.deepStrictEqual(noaiMerge(null, "x"), { on: false, m: 0 });
  assert.deepStrictEqual(noaiMerge({ on: "yes", m: -3 }, null), { on: false, m: 0 });
});

test("the shell hides the Assistant and every .oros-ai; apps mark their AI buttons", () => {
  assert.match(shell, /html\[data-oros-noai\] \.oros-ai \{ display: none !important; \}/);
  assert.match(shell, /a11yAttr\(r, "data-oros-noai", noaiOn\(\) \? "on" : null\)/);
  assert.match(shell, /if \(id === "assistant" && noaiOn\(\)\) return true;/);
  assert.match(shell, /function openAssistant\(q\) \{\n    if \(noaiOn\(\)\) return;/);
  assert.match(shell, /registerSlice\("noai"/);
  assert.match(R("quickmenu.js"), /function hasAssistant\(\) \{ return !noAI\(\) && /);
  assert.match(R("feeds/feeds.js"), /"icon-btn sm oros-ai", UI\.spark, t\("dg\.btn"\)/);
  assert.match(R("feeds/feeds.js"), /svgBtn\("icon-btn oros-ai"/);
  assert.match(R("atelier/panels.js"), /id === "ai" \? " oros-ai"/);
  assert.match(R("atelier/index.html"), /id="home-magic" class="home-magic oros-ai"/);
  assert.match(R("photolab/panels.js"), /\{ id: "aiFill", run: aiFillDialog, on: hasSel, ai: true \}/);
  assert.match(R("photolab/panels.js"), /"menu-item" \+ \(it\.ai \? " oros-ai" : ""\)/);
  assert.match(R("writer/writer.js"), /class="fb-btn oros-ai" id="img-alt-auto"/);
  assert.match(R("today/today.js"), /if \(!assist \|\| noAI\(\)\) return false;/);
});

test("Settings: the switch, its strings in EN and EL, help in both", () => {
  global.window = global.window || {};
  const C = require("../settings/core.js");
  const S = C.STRINGS || (global.window.OrosSettingsCore || {}).STRINGS;
  for (const lang of ["en", "el"]) {
    for (const k of ["na.title", "na.switch", "na.hint", "na.on", "w.noai"]) assert.ok(S[lang][k], lang + " " + k);
  }
  assert.strictEqual(C.SCOPE.noai, "all");
  assert.ok(C.FIND.some((f) => f[0] === "noai" && f[1] === "services"));
  assert.match(R("settings/help.en.txt"), /\*\*No AI\.\*\*/);
  assert.match(R("settings/help.el.txt"), /\*\*Χωρίς AI\.\*\*/);
});
