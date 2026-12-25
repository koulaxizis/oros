// ============================================================
// orOS — glass.js (Glass for all of orOS, GLASS-1, v1.0.0)
// ------------------------------------------------------------
// A shell component, loaded by shell.js (section 5a-glass) only while
// a Glass is in use (chosen, or the skin's own), so start-up carries
// nothing for everyone else. shell.js keeps the choice ("oros-glass",
// between computers by the LOOK slice) and calls apply(doc, strength,
// tint) after every skin, theme or Glass change; this file stores
// nothing.
//
// One set of CSS variables on the shell root (--og-*) and one
// stylesheet (#oros-glass-css) reach the top bar (Classic, Glass and
// Islands looks; Midnight and Solid are looks of their own), the Dock
// (Classic, Glass and Frosted styles), the desktop widgets, the menu,
// Quick settings, notifications and the app switcher. Strength light /
// medium / strong = blur 8 / 16 / 24 px; "off" = solid panels.
// Tint "theme" (the theme's panel colour), "dark", "light", "clear"
// (the theme's colour, as see-through as its text allows).
// Reduce transparency (data-oros-transparency, incl. the system's ask
// unless "Keep the glass effects") and high contrast always win: no
// glass rule matches under them, and a chosen Glass gives solid panels.
// Text on glass: the tint's opacity is never lower than what keeps the
// text at 4.5:1 over a black AND a white background (minAlpha), so it
// holds over any wallpaper; the dark and light tints' dim text at 3:1.
// Pure logic is unit-tested in node (tests/glass.test.js).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var GLASS_BLUR = { off: 0, light: 8, medium: 16, strong: 24 };
  var GLASS_SAT = { off: 1, light: 1.2, medium: 1.4, strong: 1.6 };
  var GLASS_FLOOR = { theme: 0.7, dark: 0.62, light: 0.66, clear: 0 };   // the tint's own opacity, before the text check
  var GLASS_INK = {
    dark:  { bg: [16, 18, 24], text: [238, 241, 246], dim: "#b9c0cc", panel: "#1b1e26", border: "rgba(255, 255, 255, 0.14)" },
    light: { bg: [248, 249, 251], text: [20, 24, 32], dim: "#4a5263", panel: "#ffffff", border: "rgba(0, 0, 0, 0.12)" }
  };
  var GLASS_MIN = 4.5;
  // [condition on <html>, the rest of the selector]: where the glass goes …
  var GLASS_SURF = [
    [":not([data-oros-bar])", "#oros-bar"],
    ["[data-oros-bar=\"glass\"]", "#oros-bar::before"],
    ["[data-oros-bar=\"islands\"]", "#sb-isl > i"],
    ["[data-oros-bar=\"islands\"]", "#oros-bar #sb-zone-c:not([hidden])"],
    ["", "#ld-dock:is(.ld-s-classic, .ld-s-glass, .ld-s-frosted) .ld-bar"],
    ["", ".wg-card"], ["", "#app-menu"], ["", "#qs-panel"], ["", "#oros-notif-panel"], ["", ".oros-toast"], ["", ".mt-sw-box"]
  ];
  // … and where a dark or light tint changes the text colours.
  var GLASS_INKAT = [
    [":not([data-oros-bar])", "#oros-bar"], ["[data-oros-bar=\"glass\"]", "#oros-bar"], ["[data-oros-bar=\"islands\"]", "#oros-bar"],
    ["", "#ld-dock:is(.ld-s-classic, .ld-s-glass, .ld-s-frosted) .ld-bar"],
    ["", ".wg-card"], ["", "#app-menu"], ["", "#qs-panel"], ["", "#oros-notif-panel"], ["", ".oros-toast"], ["", ".mt-sw-box"]
  ];


  function parse(css) {
    var s = String(css || "").trim(), m;
    if ((m = /^#([0-9a-f]{3})$/i.exec(s))) return m[1].split("").map(function (c) { return parseInt(c + c, 16); });
    if ((m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s))) return [0, 2, 4].map(function (i) { return parseInt(m[1].slice(i, i + 2), 16); });
    if ((m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s))) return [+m[1], +m[2], +m[3]].map(function (x) { return Math.max(0, Math.min(255, Math.round(x))); });
    return null;
  }
  function lum(rgb) {
    var c = rgb.map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function ratio(a, b) {
    var x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function over(bg, a, under) { return bg.map(function (v, i) { return v * a + under[i] * (1 - a); }); }
  // The lowest opacity (in hundredths) of `bg` that keeps `text` at
  // `min` (default GLASS_MIN) over black and over white; 1 when none does.
  function minAlpha(bg, text, min) {
    min = min || GLASS_MIN;
    for (var k = 0; k <= 100; k++) {
      var a = k / 100;
      if (ratio(text, over(bg, a, [0, 0, 0])) >= min && ratio(text, over(bg, a, [255, 255, 255])) >= min) return a;
    }
    return 1;
  }
  // What the root carries: { blur, sat, bg, ink } (ink: the dark or light
  // tint's colours, else null). panel/text: the theme's colours.
  function paint(strength, tint, panel, text) {
    var ink = GLASS_INK[tint] || null, bg = ink ? ink.bg : (panel || [42, 42, 46]), fg = ink ? ink.text : (text || [255, 255, 255]);
    var a = Math.max(GLASS_FLOOR[tint] || 0, minAlpha(bg, fg));
    if (ink) a = Math.max(a, minAlpha(bg, parse(ink.dim), 3));   // the dim text (hints, times) at 3:1
    a = Math.min(1, Math.ceil(a * 100) / 100);
    return {
      blur: (GLASS_BLUR[strength] || 0) + "px", sat: String(GLASS_SAT[strength] || 1),
      bg: "rgba(" + bg.map(Math.round).join(", ") + ", " + a + ")", alpha: a,
      ink: ink ? { text: "rgb(" + ink.text.join(", ") + ")", dim: ink.dim, panel: ink.panel, border: ink.border } : null
    };
  }
  function sel(list, cond) {
    return list.map(function (x) { return "html" + cond + x[0] + " " + x[1]; }).join(",\n");
  }
  function css() {
    var on = "[data-oros-glass]:not([data-oros-glass=\"off\"]):not([data-oros-transparency]):not([data-oros-contrast])";
    var nohc = ":not([data-oros-contrast])";
    return sel(GLASS_SURF, on) + " {\n  background: var(--og-bg) !important;\n" +
      "  -webkit-backdrop-filter: blur(var(--og-blur)) saturate(var(--og-sat)) !important;\n" +
      "  backdrop-filter: blur(var(--og-blur)) saturate(var(--og-sat)) !important;\n}\n" +
      sel(GLASS_SURF, "[data-oros-glass=\"off\"]" + nohc) + ",\n" +
      sel(GLASS_SURF, "[data-oros-glass][data-oros-transparency]" + nohc) + " {\n  background: var(--panel-bg) !important;\n" +
      "  -webkit-backdrop-filter: none !important; backdrop-filter: none !important;\n}\n" +
      sel(GLASS_INKAT, on + "[data-oros-glass-ink]") + " {\n" +
      "  --text: var(--og-text) !important; --text-dim: var(--og-dim) !important; --panel-bg: var(--og-panel) !important;\n" +
      "  --bar-bg: var(--og-panel) !important; --border: var(--og-border) !important; color: var(--og-text);\n}\n";
  }
  var CSS_ID = "oros-glass-css";
  var VARS = ["--og-blur", "--og-sat", "--og-bg", "--og-text", "--og-dim", "--og-panel", "--og-border"];
  // Paint a strength and tint on a document's root, or clear it (null).
  function apply(doc, eff, tint) {
    var r = doc.documentElement;
    if (!eff) {
      r.removeAttribute("data-oros-glass");
      r.removeAttribute("data-oros-glass-ink");
      VARS.forEach(function (v) { r.style.removeProperty(v); });
      return;
    }
    if (!doc.getElementById(CSS_ID)) {
      var st = doc.createElement("style");
      st.id = CSS_ID;
      st.textContent = css();
      (doc.head || r).appendChild(st);
    }
    var cs = null;
    try { cs = (doc.defaultView || root).getComputedStyle(r); } catch (e) { cs = null; }
    var panel = cs ? parse(cs.getPropertyValue("--panel-bg")) : null, text = cs ? parse(cs.getPropertyValue("--text")) : null;
    var p = paint(eff, tint, panel, text);
    r.setAttribute("data-oros-glass", eff);
    r.style.setProperty("--og-blur", p.blur);
    r.style.setProperty("--og-sat", p.sat);
    r.style.setProperty("--og-bg", p.bg);
    if (p.ink) {
      r.setAttribute("data-oros-glass-ink", tint);
      r.style.setProperty("--og-text", p.ink.text);
      r.style.setProperty("--og-dim", p.ink.dim);
      r.style.setProperty("--og-panel", p.ink.panel);
      r.style.setProperty("--og-border", p.ink.border);
    } else {
      r.removeAttribute("data-oros-glass-ink");
      ["--og-text", "--og-dim", "--og-panel", "--og-border"].forEach(function (q) { r.style.removeProperty(q); });
    }
  }

  root.orosGlass = {
    VER: VER, apply: apply,
    _: { BLUR: GLASS_BLUR, INK: GLASS_INK, parse: parse, lum: lum, ratio: ratio, over: over, minAlpha: minAlpha,
         paint: paint, css: css }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = root.orosGlass;
})(typeof window !== "undefined" ? window : globalThis);
