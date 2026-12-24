// ============================================================
// orOS Photo Lab — adjustments (no DOM)
// Colour changes on a layer's pixels { w, h, data RGBA }, applied in
// place. The photo sliders and the 13 named looks come from the
// shared designkit/fx.js (Atelier owns it; used read-only here);
// this file adds what a pixel editor needs on top.
//
//   run(img, id, p, FX)   id: "fx" (p = fx adjustment record) |
//                         "preset" (p.id = fx filter id) | "invert" |
//                         "gray" | "threshold" (p.t) | "posterize"
//                         (p.n) | "hsl" (p.h, p.s, p.l) | "levels"
//                         (p.ib, p.iw, p.g, p.ob, p.ow) | "curves"
//                         (p.s, p.m, p.h: outputs at 64/128/192) |
//                         "balance" (p.r, p.g, p.b midtones ±100) |
//                         "bc" (p.b brightness, p.c contrast) |
//                         "photo" (p.c tint, p.d density %) |
//                         "gradmap" (p.c0 shadows → p.c1 highlights) |
//                         "cube" (p.lut = parseCube(), p.a amount %)
//   parseCube(text)       a .cube 3D LUT → { n, data } or null (PRF-3)
//   lookCube(FX, id, n, title)  an orOS look (fx FILTERS) as .cube text
//   masked(before, after, mask, ox, oy)  mixes by the selection:
//                         after = before where the mask is 0
//   histogram(img), histograms(img), vectorscope(img, n), leanOf()
//                         the scopes (read only, PL-CMP)
//
// Alpha is never changed. UMD: module.exports in Node (tests),
// window.PhotoLab.adjust in the app.
// ============================================================
(function (root) {
  "use strict";

  var IDS = ["fx", "preset", "invert", "gray", "threshold", "posterize", "hsl", "levels",
    "curves", "balance", "bc", "photo", "gradmap", "cube"];

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function num(v, lo, hi, d) { v = Number(v); return isFinite(v) ? clamp(v, lo, hi) : d; }

  function lum(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }

  function eachRGB(img, fn) {
    var d = img.data, px = [0, 0, 0];
    for (var i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      px[0] = d[i]; px[1] = d[i + 1]; px[2] = d[i + 2];
      fn(px);
      d[i] = px[0]; d[i + 1] = px[1]; d[i + 2] = px[2];
    }
  }
  function lutRun(img, lut) {
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]];
    }
  }

  // RGB 0-255 ↔ HSL (h 0-360, s/l 0-1)
  function toHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0;
    if (mx !== mn) {
      var dd = mx - mn;
      s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
      if (mx === r) h = (g - b) / dd + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / dd + 2;
      else h = (r - g) / dd + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function hue2(p, q, t) {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }
  function fromHsl(h, s, l, out) {
    if (!s) { out[0] = out[1] = out[2] = Math.round(l * 255); return out; }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, hh = h / 360;
    out[0] = Math.round(hue2(p, q, hh + 1 / 3) * 255);
    out[1] = Math.round(hue2(p, q, hh) * 255);
    out[2] = Math.round(hue2(p, q, hh - 1 / 3) * 255);
    return out;
  }

  function levelsLut(p) {
    var ib = num(p.ib, 0, 254, 0), iw = num(p.iw, ib + 1, 255, 255), g = num(p.g, 0.1, 9.99, 1);
    var ob = num(p.ob, 0, 255, 0), ow = num(p.ow, 0, 255, 255), lut = new Uint8ClampedArray(256);
    for (var v = 0; v < 256; v++) {
      var t = clamp((v - ib) / (iw - ib), 0, 1);
      lut[v] = Math.round(ob + Math.pow(t, 1 / g) * (ow - ob));
    }
    return lut;
  }

  function hexRgb(h, d) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(h || ""));
    var v = parseInt(m ? m[1] : d, 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  // Monotone cubic (Fritsch-Carlson) through (0,0) (64,s) (128,m)
  // (192,h) (255,255) → 256-entry LUT.
  function curvesLut(p) {
    var xs = [0, 64, 128, 192, 255];
    var ys = [0, num(p.s, 0, 255, 64), num(p.m, 0, 255, 128), num(p.h, 0, 255, 192), 255];
    var n = xs.length, dx = [], sl = [], tg = [], i;
    for (i = 0; i < n - 1; i++) { dx[i] = xs[i + 1] - xs[i]; sl[i] = (ys[i + 1] - ys[i]) / dx[i]; }
    tg[0] = sl[0]; tg[n - 1] = sl[n - 2];
    for (i = 1; i < n - 1; i++) tg[i] = sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2;
    for (i = 0; i < n - 1; i++) {
      if (!sl[i]) { tg[i] = tg[i + 1] = 0; continue; }
      var a = tg[i] / sl[i], b = tg[i + 1] / sl[i], q = a * a + b * b;
      if (q > 9) { var t = 3 / Math.sqrt(q); tg[i] = t * a * sl[i]; tg[i + 1] = t * b * sl[i]; }
    }
    var lut = new Uint8ClampedArray(256), seg = 0;
    for (var v = 0; v < 256; v++) {
      while (seg < n - 2 && v > xs[seg + 1]) seg++;
      var h = dx[seg], u = (v - xs[seg]) / h, u2 = u * u, u3 = u2 * u;
      lut[v] = Math.round((2 * u3 - 3 * u2 + 1) * ys[seg] + (u3 - 2 * u2 + u) * h * tg[seg] +
        (-2 * u3 + 3 * u2) * ys[seg + 1] + (u3 - u2) * h * tg[seg + 1]);
    }
    return lut;
  }
  function bcLut(p) {
    var br = num(p.b, -150, 150, 0), c = num(p.c, -100, 100, 0) * 2.55;
    var f = (259 * (c + 255)) / (255 * (259 - c)), lut = new Uint8ClampedArray(256);
    for (var v = 0; v < 256; v++) lut[v] = Math.round(f * (v + br - 128) + 128);
    return lut;
  }

  // ---------- Colour looks from .cube files (PRF-3) ----------
  // Only numbers are read: a .cube is a table, never code. 3D tables of
  // 2–64 points a side (the same limits as Montage's parseCube), red
  // fastest; DOMAIN_MIN/MAX rescale to 0–1. → { n, data } or null.
  var MAX_LUT = 64;
  function parseCube(text) {
    var lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    var n = 0, lo = [0, 0, 0], hi = [1, 1, 1], data = null, i = 0;
    for (var li = 0; li < lines.length; li++) {
      var ln = lines[li].replace(/#.*/, "").trim();
      if (!ln) continue;
      var w = ln.split(/\s+/);
      if (/^LUT_3D_SIZE$/i.test(w[0])) {
        n = Number(w[1]);
        if (data || n !== Math.floor(n) || n < 2 || n > MAX_LUT) return null;
        data = new Float32Array(n * n * n * 3);
      } else if (/^LUT_1D_SIZE$/i.test(w[0])) return null;
      else if (/^DOMAIN_MIN$/i.test(w[0])) lo = w.slice(1, 4).map(Number);
      else if (/^DOMAIN_MAX$/i.test(w[0])) hi = w.slice(1, 4).map(Number);
      else if (/^[-+.\d]/.test(w[0])) {
        if (!data || w.length < 3 || i >= data.length) return null;
        for (var c = 0; c < 3; c++) {
          var v = Number(w[c]), span = hi[c] - lo[c];
          if (!isFinite(v) || !(span > 0)) return null;
          data[i++] = clamp((v - lo[c]) / span, 0, 1);
        }
      }
    }
    return data && i === data.length ? { n: n, data: data } : null;
  }
  // The table on every pixel, trilinear, mixed with the original by a.
  function cubeRun(img, lut, a) {
    if (!lut || !lut.data || !(lut.n >= 2) || lut.data.length !== lut.n * lut.n * lut.n * 3) return false;
    var n = lut.n, L = lut.data, k = (n - 1) / 255, mix = num(a, 0, 100, 100) / 100;
    if (!mix) return true;
    var n2 = n * n, out = [0, 0, 0];
    eachRGB(img, function (c) {
      var fr = c[0] * k, fg = c[1] * k, fb = c[2] * k;
      var r0 = Math.min(n - 2, Math.floor(fr)), g0 = Math.min(n - 2, Math.floor(fg)), b0 = Math.min(n - 2, Math.floor(fb));
      var dr = fr - r0, dg = fg - g0, db = fb - b0;
      for (var j = 0; j < 3; j++) {
        var i000 = ((b0 * n2) + g0 * n + r0) * 3 + j, iR = 3, iG = n * 3, iB = n2 * 3;
        var c00 = L[i000] + (L[i000 + iR] - L[i000]) * dr;
        var c10 = L[i000 + iG] + (L[i000 + iG + iR] - L[i000 + iG]) * dr;
        var c01 = L[i000 + iB] + (L[i000 + iB + iR] - L[i000 + iB]) * dr;
        var c11 = L[i000 + iB + iG] + (L[i000 + iB + iG + iR] - L[i000 + iB + iG]) * dr;
        var c0 = c00 + (c10 - c00) * dg, c1 = c01 + (c11 - c01) * dg;
        out[j] = (c0 + (c1 - c0) * db) * 255;
      }
      for (var q = 0; q < 3; q++) c[q] = clamp(Math.round(c[q] + (out[q] - c[q]) * mix), 0, 255);
    });
    return true;
  }
  // A table holds colour only: vignette, blur and sharpen (which depend
  // on where a pixel is) stay out of a .cube.
  function colourOnly(p) {
    var o = {};
    Object.keys(p || {}).forEach(function (k) { o[k] = (k === "vignette" || k === "blur" || k === "sharpen") ? 0 : p[k]; });
    return o;
  }
  // An orOS look (designkit fx FILTERS id) written as a .cube table of
  // n points a side (default 33), so other programs (Montage, OBS,
  // darktable, DaVinci…) can use it. "" for an unknown look.
  function lookCube(FX, id, n, title) {
    var f = FX && FX.filterById(id);
    if (!f) return "";
    n = Math.round(num(n, 2, MAX_LUT, 33));
    var px = new Uint8ClampedArray(n * n * n * 4), i = 0;
    for (var b = 0; b < n; b++) for (var g = 0; g < n; g++) for (var r = 0; r < n; r++) {
      px[i++] = Math.round(r * 255 / (n - 1)); px[i++] = Math.round(g * 255 / (n - 1)); px[i++] = Math.round(b * 255 / (n - 1)); px[i++] = 255;
    }
    var cp = colourOnly(f.p);
    if (!FX.isIdentity(cp)) FX.adjustPixels(px, n * n, n, cp);
    var name = String(title || id).replace(/[\u0000-\u001f"\\]/g, " ").slice(0, 80);
    var out = ["# orOS look " + id + " (CC0, made by orOS Photo Lab)", "TITLE \"" + name + "\"", "LUT_3D_SIZE " + n];
    for (var j = 0; j < px.length; j += 4) out.push((px[j] / 255).toFixed(6) + " " + (px[j + 1] / 255).toFixed(6) + " " + (px[j + 2] / 255).toFixed(6));
    return out.join("\n") + "\n";
  }

  function run(img, id, p, FX) {
    p = p || {};
    switch (id) {
      case "fx":
        if (FX && !FX.isIdentity(p)) FX.adjustPixels(img.data, img.w, img.h, FX.normAdjust(p));
        return true;
      case "preset":
        var f = FX && FX.filterById(p.id);
        if (!f) return false;
        if (!FX.isIdentity(f.p)) FX.adjustPixels(img.data, img.w, img.h, f.p);
        return true;
      case "invert":
        eachRGB(img, function (c) { c[0] = 255 - c[0]; c[1] = 255 - c[1]; c[2] = 255 - c[2]; });
        return true;
      case "gray":
        eachRGB(img, function (c) { c[0] = c[1] = c[2] = Math.round(lum(c[0], c[1], c[2])); });
        return true;
      case "threshold":
        var t = num(p.t, 0, 255, 128);
        eachRGB(img, function (c) { c[0] = c[1] = c[2] = lum(c[0], c[1], c[2]) >= t ? 255 : 0; });
        return true;
      case "posterize":
        var n = Math.round(num(p.n, 2, 255, 4)), lut = new Uint8ClampedArray(256);
        for (var v = 0; v < 256; v++) lut[v] = Math.round(Math.round(v / 255 * (n - 1)) * 255 / (n - 1));
        lutRun(img, lut);
        return true;
      case "hsl":
        var dh = num(p.h, -180, 180, 0), ds = num(p.s, -100, 100, 0) / 100, dl = num(p.l, -100, 100, 0) / 100;
        if (!dh && !ds && !dl) return true;
        eachRGB(img, function (c) {
          var x = toHsl(c[0], c[1], c[2]);
          var h = (x[0] + dh + 360) % 360;
          var s = ds >= 0 ? x[1] + (1 - x[1]) * ds * (x[1] > 0 ? 1 : 0) : x[1] * (1 + ds);
          var l = dl >= 0 ? x[2] + (1 - x[2]) * dl : x[2] * (1 + dl);
          fromHsl(h, clamp(s, 0, 1), clamp(l, 0, 1), c);
        });
        return true;
      case "levels":
        lutRun(img, levelsLut(p));
        return true;
      case "curves":
        lutRun(img, curvesLut(p));
        return true;
      case "bc":
        lutRun(img, bcLut(p));
        return true;
      case "balance":
        var add = [num(p.r, -100, 100, 0) * 0.64, num(p.g, -100, 100, 0) * 0.64, num(p.b, -100, 100, 0) * 0.64];
        if (!add[0] && !add[1] && !add[2]) return true;
        eachRGB(img, function (c) {
          var l = lum(c[0], c[1], c[2]) / 255, w = 4 * l * (1 - l);
          c[0] = clamp(Math.round(c[0] + add[0] * w), 0, 255);
          c[1] = clamp(Math.round(c[1] + add[1] * w), 0, 255);
          c[2] = clamp(Math.round(c[2] + add[2] * w), 0, 255);
        });
        return true;
      case "photo":
        var tc = hexRgb(p.c, "ec8a00"), dens = num(p.d, 1, 100, 25) / 100;
        var tl = lum(tc[0], tc[1], tc[2]) || 1;
        eachRGB(img, function (c) {
          var l = lum(c[0], c[1], c[2]), k = l / tl;
          for (var j = 0; j < 3; j++) {
            var tv = tc[j] * k;
            c[j] = clamp(Math.round(c[j] + (Math.min(tv, 255) - c[j]) * dens), 0, 255);
          }
        });
        return true;
      case "gradmap":
        var c0 = hexRgb(p.c0, "000000"), c1 = hexRgb(p.c1, "ffffff");
        eachRGB(img, function (c) {
          var t = lum(c[0], c[1], c[2]) / 255;
          for (var j = 0; j < 3; j++) c[j] = Math.round(c0[j] + (c1[j] - c0[j]) * t);
        });
        return true;
      case "cube":
        return cubeRun(img, p.lut, p.a);
    }
    return false;
  }

  // Selection mix. before/after: same-size images at canvas offset
  // (ox, oy); mask: canvas-sized selection or null (= all of it).
  function masked(before, after, mask, ox, oy) {
    if (!mask) return after;
    var w = after.w, h = after.h, a = after.data, b = before.data;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var cx = x + (ox || 0), cy = y + (oy || 0);
        var m = cx < 0 || cy < 0 || cx >= mask.w || cy >= mask.h ? 0 : mask.data[cy * mask.w + cx];
        if (m === 255) continue;
        var i = (y * w + x) * 4, k = m / 255;
        for (var c = 0; c < 4; c++) a[i + c] = Math.round(b[i + c] + (a[i + c] - b[i + c]) * k);
      }
    }
    return after;
  }

  // Luminance histogram (256 bins) of the opaque-ish pixels, for Levels.
  function histogram(img) {
    var hist = new Uint32Array(256), d = img.data;
    for (var i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) hist[Math.round(lum(d[i], d[i + 1], d[i + 2]))]++;
    return hist;
  }

  // ---------- Scopes (PL-CMP, read only) ----------
  // Every k-th pixel so a scope never reads more than ~250,000.
  function strideOf(img) { return Math.max(1, Math.ceil(img.w * img.h / 250000)); }

  // Red, green, blue and luminance histograms (256 bins each) of the
  // opaque-ish pixels; n = pixels counted.
  function histograms(img) {
    var r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
    var d = img.data, k = strideOf(img) * 4, n = 0;
    for (var i = 0; i < d.length; i += k) {
      if (d[i + 3] < 128) continue;
      r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++;
      l[Math.round(lum(d[i], d[i + 1], d[i + 2]))]++;
      n++;
    }
    return { r: r, g: g, b: b, l: l, n: n };
  }

  // BT.709 colour difference of one pixel (0–255 in), each in −0.5…0.5.
  function chroma(R, G, B) {
    var y = lum(R, G, B) / 255;
    return { cb: (B / 255 - y) / 1.8556, cr: (R / 255 - y) / 1.5748 };
  }
  // The six colour targets of the graticule (100 % colours).
  var TARGETS = [["r", 255, 0, 0], ["y", 255, 255, 0], ["g", 0, 255, 0], ["c", 0, 255, 255], ["b", 0, 0, 255], ["m", 255, 0, 255]]
    .map(function (t) { var c = chroma(t[1], t[2], t[3]); return { id: t[0], cb: c.cb, cr: c.cr, rgb: [t[1], t[2], t[3]] }; });
  // The skin-tone line (the "I" line of a vectorscope), in degrees from
  // +Cb towards +Cr.
  var SKIN_DEG = 123;

  // Vectorscope: an n × n grid of how many pixels have each chroma
  // (x = Cb left → right, y = Cr bottom → top, the centre is grey);
  // gain 2 spreads weak colours twice as far (the edge clips).
  // Returns { n, bins, max, count, cb, cr } with the mean chroma
  // (always without the gain).
  function vectorscope(img, n, gain) {
    n = Math.max(16, Math.min(512, n | 0 || 128));
    gain = gain > 0 ? gain : 1;
    var bins = new Uint32Array(n * n), d = img.data, k = strideOf(img) * 4;
    var max = 0, count = 0, scb = 0, scr = 0, m = n - 1;
    for (var i = 0; i < d.length; i += k) {
      if (d[i + 3] < 128) continue;
      var c = chroma(d[i], d[i + 1], d[i + 2]);
      var x = Math.round((c.cb * gain + 0.5) * m), y = Math.round((0.5 - c.cr * gain) * m);
      count++; scb += c.cb; scr += c.cr;
      if (x < 0 || y < 0 || x > m || y > m) continue;    // past the edge with a gain
      var v = ++bins[y * n + x];
      if (v > max) max = v;
    }
    return { n: n, bins: bins, max: max, count: count, cb: count ? scb / count : 0, cr: count ? scr / count : 0 };
  }

  // Which way the colours lean, from a vectorscope's mean chroma:
  // { id: "none" | "r" | "y" | "g" | "c" | "b" | "m", amt 0…1, skin }.
  // skin = the lean lies within 12° of the skin-tone line.
  function leanOf(v) {
    var amt = Math.hypot(v.cb, v.cr);
    if (amt < 0.02) return { id: "none", amt: amt, skin: false };
    var a = Math.atan2(v.cr, v.cb), best = null, bd = 9;
    TARGETS.forEach(function (t) {
      var dd = Math.abs(Math.atan2(Math.sin(a - Math.atan2(t.cr, t.cb)), Math.cos(a - Math.atan2(t.cr, t.cb))));
      if (dd < bd) { bd = dd; best = t.id; }
    });
    var sk = Math.abs(Math.atan2(Math.sin(a - SKIN_DEG * Math.PI / 180), Math.cos(a - SKIN_DEG * Math.PI / 180)));
    return { id: best, amt: Math.min(1, amt / 0.5), skin: sk <= 12 * Math.PI / 180 };
  }

  var API = { IDS: IDS, run: run, masked: masked, histogram: histogram, toHsl: toHsl, fromHsl: fromHsl, levelsLut: levelsLut,
    curvesLut: curvesLut, bcLut: bcLut, parseCube: parseCube, lookCube: lookCube, colourOnly: colourOnly, MAX_LUT: MAX_LUT,
    histograms: histograms, chroma: chroma, vectorscope: vectorscope, leanOf: leanOf, TARGETS: TARGETS, SKIN_DEG: SKIN_DEG };

  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else { root.PhotoLab = root.PhotoLab || {}; root.PhotoLab.adjust = API; }
})(typeof window !== "undefined" ? window : this);
