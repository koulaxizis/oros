// SOFFITTA-LINK: Soffitta is found from the menu search and named in the
// About box and on the welcome page (EN/EL/DE), without HTML from values.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("menu search: Soffitta words, web-only tools, link row built as DOM", () => {
  const s = R("shell.js");
  const m = /var SOFFITTA_WORDS = \{([\s\S]*?)\n  \};/.exec(s);
  assert.ok(m, "SOFFITTA_WORDS");
  assert.match(m[1], /autoclick: \{ web: false, w: "auto-clicker[^"]*αυτόματο κλικ[^"]*"/);
  assert.match(m[1], /shutdown: \{ web: true,/);
  assert.match(m[1], /clean: \{ web: true,/);
  assert.match(s, /if \(d\.web && sys\) return false;/);
  assert.match(s, /a\.href = "https:\/\/soffitta\.site\/";\s*a\.target = "_blank";\s*a\.rel = "noopener";/);
  assert.match(s, /a\.textContent = window\.t\("menu\.soffitta"\)/);
  assert.match(s, /more\.appendChild\(creditLink\("https:\/\/soffitta\.site\/", "Soffitta"\)\)/);
});

test("strings in EN, EL and DE", () => {
  const tr = R("translations.js"), de = R("i18n/de/shell.js");
  for (const k of ["menu.soffitta", "menu.soffitta.autoclick", "menu.soffitta.shutdown", "menu.soffitta.clean", "sc.info.more"]) {
    const n = tr.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(/"sc\.info\.more":\s*"[^"]*\{s\}/.test(tr));
});

test("welcome page names Soffitta in all three languages", () => {
  const w = R("welcome/index.html");
  assert.equal(w.split('<a href="https://soffitta.site/">Soffitta</a>').length - 1, 3);
});
