// RUN-1 (ΑΥΤ-6 wave 1): Pad's Run panel, a JavaScript console and SQL
// in a sealed box (pad/run.js, pad/runner.js, pad/run.html).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const R = require("../pad/run.js");
const { workerMain } = require("../pad/runner.js");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("CSV: quotes, delimiters, numbers", () => {
  assert.strictEqual(R.guessDelim("a;b;c\n1;2;3", "x.csv"), ";");
  assert.strictEqual(R.guessDelim("a,b\n", "x.csv"), ",");
  assert.strictEqual(R.guessDelim("a,b\n", "x.tsv"), "\t");
  assert.deepStrictEqual(R.parseCsv('\ufeffa,b\r\n"x, ""y""",2\n"multi\nline",\n', ","), [["a", "b"], ['x, "y"', "2"], ["multi\nline", ""]]);
  assert.strictEqual(R.cellValue("12"), 12);
  assert.strictEqual(R.cellValue("-3.5e2"), -350);
  assert.strictEqual(R.cellValue("007"), "007", "a leading zero stays text (codes, phone numbers)");
  assert.strictEqual(R.cellValue("1,5"), "1,5");
  assert.strictEqual(R.cellValue(""), null);
  assert.strictEqual(R.cellValue("12345678901234567890"), "12345678901234567890", "too long for a double stays text");
});

test("SQL names: any script, unique, never a bare number", () => {
  const used = {};
  assert.strictEqual(R.sqlName("Πωλήσεις 2026.csv", used), "Πωλήσεις_2026");
  assert.strictEqual(R.sqlName("πωλήσεις 2026.tsv", used), "πωλήσεις_2026_2", "case-insensitive like SQLite");
  assert.strictEqual(R.sqlName("2026.csv", used), "t_2026");
  assert.strictEqual(R.sqlName("--", used, "c1"), "c1");
  assert.strictEqual(R.sqlName('a"; DROP TABLE x; --', {}), "a_DROP_TABLE_x");
});

test("a CSV tab becomes a table with typed cells", () => {
  const t = R.csvTable("fruit.csv", "name;qty;;\nApple;3\nPear;5;x;y;z\n", {});
  assert.strictEqual(t.name, "fruit");
  assert.deepStrictEqual(t.cols, ["name", "qty", "c3", "c4", "c5"]);
  assert.deepStrictEqual(t.rows, [["Apple", 3, null, null, null], ["Pear", 5, "x", "y", "z"]]);
  assert.strictEqual(R.csvTable("e.csv", "", {}), null);
});

test("Base tables: numbers stay numbers, checks are 1/0, files are left out", () => {
  const C = require("../base/core.js");
  const d = { ver: 1, bases: [{ id: "ba-one", m: 1, name: "Shop" }],
    tables: [{ id: "tb-items", m: 1, base: "ba-one", name: "Items", ord: 0, pf: "fd-name" }],
    fields: [{ id: "fd-name", m: 1, tb: "tb-items", name: "Name", type: "text", ord: 0 },
      { id: "fd-price", m: 1, tb: "tb-items", name: "Price", type: "number", ord: 1 },
      { id: "fd-ok", m: 1, tb: "tb-items", name: "In stock", type: "check", ord: 2 },
      { id: "fd-pic", m: 1, tb: "tb-items", name: "Picture", type: "file", ord: 3 }],
    views: [], links: [], tombs: {},
    recs: [{ id: "rc-a", t: "tb-items", c: 1, m: 1, v: { "fd-name": "Pen", "fd-price": 2.5, "fd-ok": true }, fm: { "fd-name": 1, "fd-price": 1, "fd-ok": 1 } },
      { id: "rc-b", t: "tb-items", c: 1, m: 1, v: { "fd-name": "Book" }, fm: { "fd-name": 1 } }] };
  const out = R.baseTables(C, d, {});
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].name, "Shop_Items");
  assert.deepStrictEqual(out[0].cols, ["Name", "Price", "In_stock"]);
  const rows = out[0].rows.slice().sort((a, b) => a[0] < b[0] ? -1 : 1);
  assert.deepStrictEqual(rows, [["Book", null, null], ["Pen", 2.5, 1]]);
  assert.deepStrictEqual(R.baseTables(C, null, {}), []);
});

test("result as CSV quotes what needs quotes", () => {
  assert.strictEqual(R.toCsv(["a", "b"], [["x,y", null], [1, 'q"']]), 'a,b\r\n"x,y",\r\n1,"q"""\r\n');
});

test("only JavaScript and SQL tabs run directly", () => {
  assert.strictEqual(R.runLangOf("javascript"), "javascript");
  assert.strictEqual(R.runLangOf("sql"), "sql");
  assert.strictEqual(R.runLangOf("typescript"), null);
  assert.strictEqual(R.runLangOf("python"), null);
  assert.strictEqual(R.runLangOf("__proto__"), null);
});

test("the box shows values like a console", () => {
  const posted = [];
  const fake = { postMessage: (m) => posted.push(m), addEventListener() {} };
  const W = workerMain(fake);
  const a = { x: 1, s: "hi", arr: [1, 2] };
  a.self = a;
  assert.strictEqual(W.show(a, 0, [], false), '{x: 1, s: "hi", arr: [1, 2], self: [Circular]}');
  assert.strictEqual(W.show("top", 0, [], true), "top");
  assert.strictEqual(W.show(new Map([[1, "a"]]), 0, [], false), 'Map(1) {1 => "a"}');
  assert.strictEqual(W.show(10n, 0, [], false), "10n");
  assert.strictEqual(W.show(function named() {}, 0, [], false), "ƒ named()");
  assert.strictEqual(W.show(new Uint8Array([1, 2]), 0, [], false), "Uint8Array(2) [1, 2]");
  assert.match(W.show(Array.from({ length: 150 }, (x, i) => i), 0, [], false), /… 50 more\]$/);
  const url = "blob:null/abc";
  const e = new Error("boom"); e.stack = "Error: boom\n    at " + url + ":4:7";
  assert.strictEqual(W.errText(e, 1, url), "Error: boom (line 3)");
  const se = new SyntaxError("Failed to execute 'importScripts' on 'WorkerGlobalScope': Unexpected end of input");
  assert.strictEqual(W.errText(se, 0, url), "SyntaxError: Unexpected end of input");
});

test("sealed box: sandbox without same-origin, no eval, answers read only from the frame", () => {
  const run = read("pad/run.js"), runner = read("pad/runner.js"), html = read("pad/run.html");
  assert.match(run, /setAttribute\("sandbox", "allow-scripts"\)/);
  assert.doesNotMatch(run + runner, /allow-same-origin|allow-top-navigation|allow-popups|allow-forms|allow-modals/);
  assert.match(run, /ev\.source !== frame\.contentWindow/, "Pad reads only its box's messages");
  assert.match(runner, /ev\.source !== win\.parent/, "the box reads only Pad's messages");
  assert.doesNotMatch(run + runner, /\beval\s*\(|new Function|innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(html, /script-src 'self' blob: 'wasm-unsafe-eval'[;"]/, "no unsafe-eval in the box page");
  assert.match(html, /<script src="runner\.js/);
  // Opening a file never runs it: the box only starts from Run….
  const app = read("pad/app.js");
  assert.match(app, /\$\("btn-run"\)\.addEventListener\("click", runNow\)/);
  assert.doesNotMatch(app.replace(/function runNow[^\n]*\n/, ""), /runNow\(\)\s*;\s*\}\s*\)\s*;\s*\/\/ open/);
});

test("sql.js is vendored with its licence", () => {
  for (const f of ["sql-wasm.js", "sql-wasm.wasm", "LICENSE"]) assert.ok(fs.existsSync(path.join(ROOT, "vendor/sqljs", f)), f);
  assert.match(read("vendor/sqljs/LICENSE"), /MIT/);
  assert.match(read("CREDITS.md"), /sql\.js/);
  assert.match(read("shell.js"), /k: "cr\.sqljs"/);
});

test("every Run string in English, Greek and German", () => {
  const run = read("pad/run.js");
  const en = {}, el = {};
  const m = /var STR = (\{[\s\S]*?\n  \});/.exec(run);
  const STR = require("vm").runInNewContext("(" + m[1] + ")");
  Object.assign(en, STR.en); Object.assign(el, STR.el);
  const de = {};
  global.orosPack = (lang, app, t) => { if (app === "pad") Object.assign(de, t); };
  delete require.cache[require.resolve("../i18n/de/pad.js")];
  require("../i18n/de/pad.js");
  for (const k of Object.keys(en)) {
    assert.ok(el[k], "el " + k);
    assert.ok(de[k], "de " + k);
  }
  for (const k of ["btn.run", "m.run", "run.noLoad"]) assert.ok(de[k], "de " + k);
});
