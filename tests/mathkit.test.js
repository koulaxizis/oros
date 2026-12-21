// AUT-5: mathkit (equations in text) and its use in Notes / Wiki.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const M = require("../mathkit/mathkit.js");
const MD = require("../notes/md.js");

function maths(text) { return M.split(text).filter((p) => p.t === "math"); }

test("mathkit: inline and display delimiters", () => {
  assert.deepStrictEqual(maths("so $a^2+b^2=c^2$ holds"), [{ t: "math", tex: "a^2+b^2=c^2", display: false }]);
  assert.deepStrictEqual(maths("$$\\sum_{i=1}^n i$$"), [{ t: "math", tex: "\\sum_{i=1}^n i", display: true }]);
  assert.deepStrictEqual(maths("x \\(\\alpha\\) y"), [{ t: "math", tex: "\\alpha", display: false }]);
  assert.deepStrictEqual(maths("\\[ \\int_0^1 x\\,dx \\]"), [{ t: "math", tex: "\\int_0^1 x\\,dx", display: true }]);
});

test("mathkit: prices and loose dollars stay text (Pandoc rules)", () => {
  assert.strictEqual(maths("costs $5 and $10 each").length, 0);
  assert.strictEqual(maths("$ a$").length, 0);          // space after the opening $
  assert.strictEqual(maths("$a $").length, 0);          // space before the closing $
  assert.strictEqual(maths("only one $ here").length, 0);
  assert.strictEqual(maths("$$").length, 0);
  assert.strictEqual(maths("$a\n\nb$").length, 0);      // never across a blank line
  const p = M.split("pay \\$5 or $x$");
  assert.strictEqual(p[0].v, "pay $5 or ");
  assert.strictEqual(p[1].tex, "x");
  assert.ok(!M.has("4 $ apples"));
});

test("mathkit: wrap gives the text the palette inserts", () => {
  assert.strictEqual(M.wrap(" x^2 ", false), "$x^2$");
  assert.strictEqual(M.wrap("x", true), "$$\nx\n$$");
  assert.deepStrictEqual(maths(M.wrap("\\frac{a}{b}", true)), [{ t: "math", tex: "\\frac{a}{b}", display: true }]);
});

test("mathkit: KaTeX runs with trust off and limits", () => {
  assert.strictEqual(M.OPTS.trust, false);
  assert.strictEqual(M.OPTS.throwOnError, false);
  assert.ok(M.OPTS.maxExpand > 0 && M.OPTS.maxExpand <= 1000);
  const src = fs.readFileSync(path.join(ROOT, "mathkit/mathkit.js"), "utf8");
  assert.ok(!/innerHTML/.test(src), "mathkit builds nodes with textContent only");
  assert.ok(!/\beval\(|new Function/.test(src));
});

test("mathkit: vendored KaTeX is present with its licence", () => {
  for (const f of ["katex.min.js", "katex.min.css", "LICENSE"]) assert.ok(fs.existsSync(path.join(ROOT, "vendor/katex", f)), f);
  const css = fs.readFileSync(path.join(ROOT, "vendor/katex/katex.min.css"), "utf8");
  for (const m of css.matchAll(/url\(([^)]+)\)/g)) {
    const u = m[1].replace(/["']/g, "");
    if (!/\.woff2$/.test(u)) continue;
    assert.ok(fs.existsSync(path.join(ROOT, "vendor/katex", u)), u);
  }
});

test("mathkit: every palette label has EN, EL and DE", () => {
  const de = fs.readFileSync(path.join(ROOT, "i18n/de/mathkit.js"), "utf8");
  const keys = Object.keys(M.STRINGS.en);
  assert.deepStrictEqual(Object.keys(M.STRINGS.el).sort(), keys.slice().sort());
  for (const k of keys) assert.ok(de.indexOf('"' + k + '"') !== -1, "de " + k);
  M.GROUPS.forEach((g) => {
    assert.ok(M.STRINGS.en[g[0]], g[0]);
    g[1].forEach((it) => { if (Array.isArray(it)) assert.ok(M.STRINGS.en[it[0]], it[0]); });
  });
});

test("Notes md.js: equations keep their source, escaped, and skip emphasis", () => {
  const html = MD.render("a $x_1 * y_2 <b>$ b", { math: M });
  assert.ok(html.indexOf('<span class="om-math" data-tex="x_1 * y_2 &lt;b&gt;">$x_1 * y_2 &lt;b&gt;$</span>') !== -1, html);
  assert.ok(html.indexOf("<em>") === -1);
  const d = MD.render("$$\n\\frac{1}{2}\n$$", { math: M });
  assert.ok(/class="om-math om-display" data-tex="\\frac\{1\}\{2\}"/.test(d), d);
  assert.ok(MD.render("`$x$`", { math: M }).indexOf("<code>$x$</code>") !== -1);
  assert.ok(MD.render("$x$", {}).indexOf("om-math") === -1, "no mathkit, no change");
  assert.ok(MD.render("$x$", { math: false }).indexOf("om-math") === -1);
});

test("Wiki core: math node, plain text, no raw markup", () => {
  global.OrosMath = M;
  delete require.cache[require.resolve("../wiki/core.js")];
  const W = require("../wiki/core.js");
  try {
    const p = W.parseDoc("Area $\\pi r^2$ and $5 coins");
    const para = p.blocks[0].c;
    const m = para.find((n) => n.k === "math");
    assert.deepStrictEqual(m, { k: "math", v: "\\pi r^2", d: false });
    assert.ok(para.some((n) => n.k === "t" && /\$5 coins/.test(n.v)));
  } finally {
    delete global.OrosMath;
    delete require.cache[require.resolve("../wiki/core.js")];
  }
});

test("mathkit is loaded by Notes, Wiki and Flashcards with its pack", () => {
  for (const app of ["notes", "wiki", "flashcards"]) {
    const html = fs.readFileSync(path.join(ROOT, app, "index.html"), "utf8");
    assert.ok(/<script src="\.\.\/mathkit\/mathkit\.js[^"]*"><\/script>/.test(html), app + " script");
    assert.ok(/href="\.\.\/mathkit\/mathkit\.css/.test(html), app + " css");
    assert.ok(/data-app="[^"]*\bmathkit\b/.test(html), app + " pack");
  }
});

test("Writer saves equations as LaTeX and offers Insert › Equation", () => {
  const w = fs.readFileSync(path.join(ROOT, "writer/writer.js"), "utf8");
  const save = w.slice(w.indexOf("function editorHTMLForSave"), w.indexOf("function applyI18n"));
  assert.ok(/OrosMath\.strip\(clone\)/.test(save), "editorHTMLForSave strips drawn equations");
  assert.ok(/OrosMath\.watch\(EL\.editor\)/.test(w));
  assert.ok(/eqOpen\(null\)/.test(w.slice(w.indexOf("function openInsertMenu"))));
  const html = fs.readFileSync(path.join(ROOT, "writer/index.html"), "utf8");
  assert.ok(html.indexOf("../mathkit/mathkit.js") < html.indexOf('src="io.js'), "mathkit before io.js (Markdown import)");
  assert.ok(/data-app="[^"]*\bmathkit\b/.test(html));
});

test("Slides: an equation item keeps its LaTeX and never turns", () => {
  const C = require("../slides/core.js").OrosSlidesCore;
  const x = C.normItem({ id: "it-abc123", m: 1, s: "sl-abc123", k: "math", x: 10, y: 20, w: 300, h: 100, r: 45, mt: { x: "\\frac{a}{b}", d: false }, fc: "t:a1" });
  assert.ok(x, "math is a known kind");
  assert.deepStrictEqual(x.mt, { x: "\\frac{a}{b}", d: false });
  assert.strictEqual(x.r, 0);
  assert.strictEqual(x.fc, "t:a1");
  const y = C.normItem({ id: "it-abc124", m: 1, s: "sl-abc123", k: "math", mt: { x: "a\u0000b" } });
  assert.strictEqual(y.mt.x, "a b");
  assert.strictEqual(y.fc, "t:fg");
});

test("designkit: a picture from an equation keeps its LaTeX, style and colour", () => {
  const M = require("../designkit/model.js");
  const N = M.normItem || (M.orosDK && M.orosDK.model && M.orosDK.model.normItem);
  if (!N) return;   // model not exported for Node
  const a = "a".repeat(64) + ".png";
  const it = N({ id: "it-math01", t: "img", pg: "pg-page01", a: a, mx: "\\frac{1}{2}", mxd: 0, mxc: "#AA0000" });
  assert.strictEqual(it.mx, "\\frac{1}{2}");
  assert.strictEqual(it.mxd, 0);
  assert.strictEqual(it.mxc, "#aa0000");
  const plain = N({ id: "it-math02", t: "img", pg: "pg-page01", a: a });
  assert.ok(!("mx" in plain) && !("mxd" in plain) && !("mxc" in plain), "older pictures stay as they were");
});
