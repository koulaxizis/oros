// GLASS-1 (Π16, Chris 2026-12-22): one Glass setting for all of orOS.
// Strength Off/Light/Medium/Strong, tint theme/dark/light/clear, a
// default per skin, reduce transparency and high contrast always win,
// text on glass at 4.5:1 over any background, carried by LOOK-1.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SHELL = read("shell.js");

function cut(src, name) {
  const i = src.indexOf("  function " + name + "(");
  if (i < 0) throw new Error("missing function " + name);
  let depth = 0, j = src.indexOf("{", i);
  for (; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) break;
  }
  return src.slice(i, j + 1);
}
const block = (re) => { const m = SHELL.match(re); if (!m) throw new Error("missing " + re); return m[0]; };

const GL = require("../glass.js")._;
const SH = new Function([
  block(/  var GLASS_KEY = [\s\S]*?var glassP = null;\n/),
  ...["glassLoad", "glassEffective"].map((n) => cut(SHELL, n)),
  "return { GLASS_STRENGTHS, GLASS_TINTS, GLASS_SKIN, glassLoad, glassEffective };"
].join("\n"))();
const G = { ...SH, GLASS_BLUR: GL.BLUR, GLASS_INK: GL.INK, glassParse: GL.parse, glassRatio: GL.ratio, glassOver: GL.over,
            glassMinAlpha: GL.minAlpha, glassPaint: GL.paint, glassCss: GL.css };

// The theme colours of every skin (style.css), dark and light.
function skinColours() {
  const css = read("style.css"), out = [];
  const re = /\[data-skin="([a-z0-9]+)"\]\[data-theme="(dark|light)"\]\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const p = /--panel-bg:\s*([^;]+);/.exec(m[3]), t = /--text:\s*([^;]+);/.exec(m[3]);
    if (p && t) out.push({ skin: m[1], theme: m[2], panel: G.glassParse(p[1]), text: G.glassParse(t[1]) });
  }
  return out;
}

test("choices: strength and tint, anything else is the default", () => {
  assert.deepEqual(G.GLASS_STRENGTHS, ["auto", "off", "light", "medium", "strong"]);
  assert.deepEqual(G.GLASS_TINTS, ["theme", "dark", "light", "clear"]);
  assert.deepEqual(G.GLASS_BLUR, { off: 0, light: 8, medium: 16, strong: 24 });
  assert.deepEqual(G.glassLoad(null), { s: "auto", t: "theme" });
  assert.deepEqual(G.glassLoad("{bad"), { s: "auto", t: "theme" });
  assert.deepEqual(G.glassLoad('{"s":"ultra","t":"pink"}'), { s: "auto", t: "theme" });
  assert.deepEqual(G.glassLoad('{"s":"strong","t":"dark","x":1}'), { s: "strong", t: "dark" });
});

test("each skin says its default; the person's choice wins", () => {
  assert.equal(G.glassEffective({ s: "auto" }, "elementary"), "medium");
  assert.equal(G.glassEffective({ s: "auto" }, "signal"), "off");
  assert.equal(G.glassEffective({ s: "auto" }, "oros"), null, "a skin that says nothing keeps the usual look");
  assert.equal(G.glassEffective({ s: "auto" }, "toString"), null);
  assert.equal(G.glassEffective({ s: "strong" }, "signal"), "strong");
  assert.equal(G.glassEffective({ s: "off" }, "elementary"), "off");
  const skins = new Set(block(/var SKINS = \[[\s\S]*?\];/).match(/id: "([a-z]+)"/g).map((x) => x.slice(5, -1)));
  Object.keys(G.GLASS_SKIN).forEach((k) => {
    assert.ok(skins.has(k), "a real skin: " + k);
    assert.ok(G.GLASS_STRENGTHS.includes(G.GLASS_SKIN[k]) && G.GLASS_SKIN[k] !== "auto");
  });
});

test("colours parse from the theme variables", () => {
  assert.deepEqual(G.glassParse("#fff"), [255, 255, 255]);
  assert.deepEqual(G.glassParse(" #1c1c25 "), [28, 28, 37]);
  assert.deepEqual(G.glassParse("rgba(48, 48, 51, 0.95)"), [48, 48, 51]);
  assert.deepEqual(G.glassParse("rgb(1 2 3)"), [1, 2, 3]);
  assert.equal(G.glassParse("var(--x)"), null);
});

test("text on glass stays at 4.5:1 over black and white, every skin and tint", () => {
  const all = skinColours();
  assert.ok(all.length >= 30, "the skins were read from style.css: " + all.length);
  const check = (p, fg, what) => {
    const bg = p.bg.match(/[\d.]+/g).map(Number), rgb = bg.slice(0, 3), a = bg[3];
    for (const under of [[0, 0, 0], [255, 255, 255], [128, 128, 128]]) {
      const r = G.glassRatio(fg, G.glassOver(rgb, a, under));
      assert.ok(r >= 4.5, what + " over " + under + ": " + r.toFixed(2));
    }
  };
  for (const c of all) {
    for (const tint of ["theme", "clear"]) {
      for (const s of ["light", "medium", "strong"]) check(G.glassPaint(s, tint, c.panel, c.text), c.text, c.skin + "/" + c.theme + "/" + tint);
    }
  }
  for (const tint of ["dark", "light"]) {
    const ink = G.GLASS_INK[tint], p = G.glassPaint("medium", tint, null, null);
    check(p, ink.text, tint);
    const dim = G.glassParse(ink.dim), bg = p.bg.match(/[\d.]+/g).map(Number);
    for (const under of [[0, 0, 0], [255, 255, 255]]) {
      assert.ok(G.glassRatio(dim, G.glassOver(bg.slice(0, 3), bg[3], under)) >= 3, tint + " dim text");
    }
    assert.ok(p.ink && p.ink.panel && p.ink.border);
  }
});

test("clear is thinner than the theme tint, never thinner than its text allows", () => {
  const panel = [28, 28, 37], text = [234, 232, 240];
  const th = G.glassPaint("medium", "theme", panel, text), cl = G.glassPaint("medium", "clear", panel, text);
  assert.ok(cl.alpha < th.alpha, cl.alpha + " < " + th.alpha);
  assert.equal(cl.alpha, Math.ceil(G.glassMinAlpha(panel, text) * 100) / 100);
  assert.equal(G.glassPaint("strong", "theme", panel, text).blur, "24px");
  assert.equal(G.glassPaint("light", "theme", panel, text).blur, "8px");
  assert.equal(G.glassPaint("medium", "theme", panel, text).ink, null);
});

test("one stylesheet: every surface, and reduce transparency and high contrast always win", () => {
  const css = G.glassCss();
  for (const s of ["#oros-bar", "#oros-bar::before", "#sb-isl > i", "#sb-zone-c", ".ld-bar", ".wg-card", "#app-menu",
                   "#qs-panel", "#oros-notif-panel", ".oros-toast", ".mt-sw-box"]) assert.ok(css.includes(s), s);
  const rules = css.split("}\n").filter(Boolean);
  assert.equal(rules.length, 3);
  // Glass: only when neither asks for solid panels
  rules[0].split("{")[0].split(",\n").forEach((sel) => {
    assert.match(sel, /:not\(\[data-oros-transparency\]\):not\(\[data-oros-contrast\]\)/, sel);
    assert.match(sel, /:not\(\[data-oros-glass="off"\]\)/, sel);
  });
  assert.match(rules[0], /backdrop-filter: blur\(var\(--og-blur\)\)/);
  // Solid: Off, and a chosen Glass under reduce transparency
  assert.match(rules[1], /\[data-oros-glass="off"\]/);
  assert.match(rules[1], /\[data-oros-glass\]\[data-oros-transparency\]/);
  assert.match(rules[1], /background: var\(--panel-bg\) !important/);
  assert.match(rules[1], /backdrop-filter: none !important/);
  // Ink only under the same conditions as the glass
  rules[2].split("{")[0].split(",\n").forEach((sel) => assert.match(sel, /:not\(\[data-oros-contrast\]\)\[data-oros-glass-ink\]/, sel));
  // explicit looks of their own are left alone
  assert.ok(!/data-oros-bar="midnight"|data-oros-bar="solid"|ld-s-solid|ld-s-neon|ld-s-smoke/.test(css));
});

test("glass.js loads only while a Glass is in use", () => {
  const ap = cut(SHELL, "glassApply");
  assert.match(ap, /if \(!eff \|\| glassP\) return;/);
  assert.match(ap, /glass\.js\?v=" \+ APP_VERSION/);
  assert.match(read("glass.js"), /root\.orosGlass = /);
});

test("Glass travels between computers in the LOOK slice and has its settings", () => {
  assert.match(block(/var LOOK_ENTRIES = \{[\s\S]*?\};/), /glass: "oros-glass"/);
  assert.match(cut(SHELL, "lookApply"), /has\("glass"\)\) step\(glassApply\)/);
  assert.match(cut(SHELL, "applySkin"), /glassApply\(\)/);
  assert.match(cut(SHELL, "applyTheme"), /glassApply\(\)/);
  assert.match(SHELL, /case "glass:strength": glassSetUser\("strength"/);
  assert.match(SHELL, /case "glass:tint": +glassSetUser\("tint"/);
  const core = read("settings/core.js");
  assert.match(core, /glass: "computers"/);
  for (const k of ["a.glass", "a.glass.strength", "a.glass.auto", "a.glass.usual", "a.glass.off", "a.glass.light", "a.glass.medium",
                   "a.glass.strong", "a.glass.tint", "a.glass.tint.theme", "a.glass.tint.dark", "a.glass.tint.light", "a.glass.tint.clear",
                   "a.glass.preview", "a.glass.sample", "a.glass.hint", "a.glass.solid", "w.glass", "w.glass-tint"]) {
    const n = core.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " in EN and EL");
  }
  for (const f of ["help/topics/appearance.en.txt", "help/topics/appearance.el.txt"]) assert.match(read(f), /^## (Glass|Γυαλί)$/m, f);
});
