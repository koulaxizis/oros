// Πίνακας W7 (BR-TODAY-28): the command bar inside the Dashboard is
// the shell's own command bar (commands/bar.js), opened with what was
// typed: no second search or command engine, no AI.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the cmd widget: every size, full width by default, right after the top lines in «Όλα»", () => {
  assert.deepEqual(L.WIDGETS.cmd, { kind: "tile", sizes: ["S", "M", "L", "F"], def: "F" });
  assert.equal(L.PROFILES.all[1], "cmd");
  assert.ok(!L.PROFILES.freelancer.includes("cmd"), "the starter profiles stay as they were");
});

test("the field hands the text to the shell's bar on the first character or Enter, and keeps nothing", () => {
  const tj = read("today/today.js");
  const fn = tj.slice(tj.indexOf("function cmdWidget"), tj.indexOf("function askWidget"));
  assert.match(fn, /p\.__orosOpenCmdBar\(function \(\) \{/, "a getter: what is typed while the bar loads is kept");
  assert.match(fn, /inp\.value = "";/);
  assert.match(fn, /inp\.addEventListener\("input", function \(\) \{ if \(inp\.value\.trim\(\)\) hand\(\); \}\);/);
  assert.doesNotMatch(fn, /innerHTML|localStorage|fetch\(/);
  const sh = read("shell.js");
  assert.ok(sh.includes('window.__orosOpenCmdBar = function (text) {\n    openCmdBar(typeof text === "function" ? text : cmdClean(text));'));
  assert.ok(sh.includes('var caret = typeof text === "function";\n      if (caret) text = cmdClean(text);'), "read when the bar opens: what was typed meanwhile is kept");
  assert.ok(sh.includes('.slice(0, 300) : undefined;'));
  assert.ok(read("commands/bar.js").includes("if (host.caret) input.setSelectionRange(input.value.length, input.value.length); else input.select();"),
    "the caret at the end, so typing goes on");
});

test("strings EN/EL/DE", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  for (const k of ["w.cmd", "d.cmd", "c.ph", "c.hint"]) {
    assert.equal((tj.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  }
});
