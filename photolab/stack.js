// ============================================================
// orOS Photo Lab — merge photos (STACK-1, v1.0.0, no DOM)
// Several photos of the same scene become one:
//   - "hdr":   exposure fusion (Mertens, Kautz, Van Reeth 2007): each
//              pixel weighted by contrast, saturation and how well
//              exposed it is, blended through Laplacian pyramids, so
//              bracketed shots give one picture with detail in the
//              shadows and the highlights (no tone mapping step);
//   - "focus": focus stacking: at every pyramid level the detail of
//              the sharpest photo there wins (largest local Laplacian
//              energy), the coarsest level is the average.
// Photos held by hand move a little between shots, and refocusing
// changes the size slightly: align() finds the similarity transform
// (shift, rotation, scale) from a photo to the reference by Gauss-
// Newton on contrast-equalised grey pyramids, coarse to fine, after
// a brute-force shift search on the coarsest level.
//
//   gray(img) → Float32Array 0..1        equalize(g) → histogram-equalised
//   prepare(img, maxSide) → reference for align (its grey pyramid)
//   align(ref, img) → m = [a, b, tx, c, d, ty]  (x' = a x + b y + tx …)
//                     mapping the reference's pixels to img's
//   warp(img, m, w, h) → img in the reference's frame (outside: clamped)
//   merger(mode, w, h) → { weigh(img), add(img), result() }
//     hdr needs weigh() of every photo first, then add() of each;
//     focus needs only add().
//
// Images are { w, h, data RGBA }; the result is opaque.
// UMD: module.exports in Node (tests), PhotoLab.stack in the app/worker.
// ============================================================
(function (root) {
  "use strict";

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // ---------- grey and pyramids ----------
  function gray(img) {
    var n = img.w * img.h, d = img.data, g = new Float32Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) g[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
    return g;
  }
  function equalize(g) {
    var H = new Uint32Array(256), n = g.length, i;
    for (i = 0; i < n; i++) H[Math.min(255, (g[i] * 255) | 0)]++;
    var cdf = new Float32Array(256), acc = 0;
    for (i = 0; i < 256; i++) { acc += H[i]; cdf[i] = acc / n; }
    var out = new Float32Array(n);
    for (i = 0; i < n; i++) out[i] = cdf[Math.min(255, (g[i] * 255) | 0)];
    return out;
  }
  // 5-tap [1 4 6 4 1] blur and halve; c channels interleaved.
  var K = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
  function reduce(f, w, h, c) {
    var W = Math.max(1, (w + 1) >> 1), Hh = Math.max(1, (h + 1) >> 1);
    var tmp = new Float32Array(W * h * c), out = new Float32Array(W * Hh * c), x, y, k, ch;
    for (y = 0; y < h; y++) for (x = 0; x < W; x++) for (ch = 0; ch < c; ch++) {
      var s = 0;
      for (k = -2; k <= 2; k++) s += K[k + 2] * f[(y * w + clamp(2 * x + k, 0, w - 1)) * c + ch];
      tmp[(y * W + x) * c + ch] = s;
    }
    for (y = 0; y < Hh; y++) for (x = 0; x < W; x++) for (ch = 0; ch < c; ch++) {
      var s2 = 0;
      for (k = -2; k <= 2; k++) s2 += K[k + 2] * tmp[(clamp(2 * y + k, 0, h - 1) * W + x) * c + ch];
      out[(y * W + x) * c + ch] = s2;
    }
    return { f: out, w: W, h: Hh };
  }
  // Back up to W × H, bilinear from the half-size level.
  function expand(f, w, h, c, W, H) {
    var out = new Float32Array(W * H * c);
    for (var y = 0; y < H; y++) {
      var sy = clamp((y - 0.5) / 2, 0, h - 1), y0 = sy | 0, y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
      for (var x = 0; x < W; x++) {
        var sx = clamp((x - 0.5) / 2, 0, w - 1), x0 = sx | 0, x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
        for (var ch = 0; ch < c; ch++) {
          var a = f[(y0 * w + x0) * c + ch], b = f[(y0 * w + x1) * c + ch], d = f[(y1 * w + x0) * c + ch], e = f[(y1 * w + x1) * c + ch];
          out[(y * W + x) * c + ch] = (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
        }
      }
    }
    return out;
  }
  function gaussPyr(f, w, h, c, n) {
    var P = [{ f: f, w: w, h: h }];
    for (var i = 1; i < n; i++) { var p = P[i - 1]; P.push(reduce(p.f, p.w, p.h, c)); }
    return P;
  }
  function lapPyr(f, w, h, c, n) {
    var G = gaussPyr(f, w, h, c, n), L = [];
    for (var i = 0; i < n - 1; i++) {
      var up = expand(G[i + 1].f, G[i + 1].w, G[i + 1].h, c, G[i].w, G[i].h), d = new Float32Array(G[i].f.length);
      for (var k = 0; k < d.length; k++) d[k] = G[i].f[k] - up[k];
      L.push({ f: d, w: G[i].w, h: G[i].h });
    }
    L.push(G[n - 1]);
    return L;
  }
  function collapse(L, c) {
    var cur = L[L.length - 1];
    for (var i = L.length - 2; i >= 0; i--) {
      var up = expand(cur.f, cur.w, cur.h, c, L[i].w, L[i].h), f = new Float32Array(up.length);
      for (var k = 0; k < f.length; k++) f[k] = up[k] + L[i].f[k];
      cur = { f: f, w: L[i].w, h: L[i].h };
    }
    return cur;
  }
  function levelsFor(w, h) { return Math.max(1, Math.min(12, Math.floor(Math.log2(Math.min(w, h))) - 2)); }
  function rgbF(img) {
    var n = img.w * img.h, d = img.data, f = new Float32Array(n * 3);
    for (var i = 0, j = 0; i < n; i++, j += 4) { f[i * 3] = d[j] / 255; f[i * 3 + 1] = d[j + 1] / 255; f[i * 3 + 2] = d[j + 2] / 255; }
    return f;
  }

  // ---------- alignment ----------
  function sampleG(g, w, h, x, y) {
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return NaN;
    var x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
    var a = g[y0 * w + x0], b = g[y0 * w + x1], c = g[y1 * w + x0], d = g[y1 * w + x1];
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }
  // Small, equalised, blurred grey pyramid (coarsest last).
  function prepare(img, maxSide) {
    maxSide = maxSide || 1024;
    var g = { f: equalize(gray(img)), w: img.w, h: img.h }, k = 1;
    while (Math.max(g.w, g.h) > maxSide) { g = reduce(g.f, g.w, g.h, 1); k *= 2; }
    var n = Math.max(1, Math.floor(Math.log2(Math.min(g.w, g.h) / 24)) + 1);
    return { P: gaussPyr(g.f, g.w, g.h, 1, n), k: k, W: img.w, H: img.h };
  }
  // Brute-force shift on the coarsest level (± a quarter of its size).
  function coarseShift(A, B) {
    var w = A.w, h = A.h, R = Math.max(2, Math.round(Math.min(w, h) / 6)), best = Infinity, bx = 0, by = 0;
    for (var dy = -R; dy <= R; dy++) for (var dx = -R; dx <= R; dx++) {
      var s = 0, n = 0;
      for (var y = 0; y < h; y += 1) {
        var yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (var x = 0; x < w; x += 1) {
          var xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          var e = A.f[y * w + x] - B.f[yy * w + xx]; s += e * e; n++;
        }
      }
      if (n > w * h * 0.4 && s / n < best) { best = s / n; bx = dx; by = dy; }
    }
    return [bx, by];
  }
  // Gauss-Newton for p = [s, r, tx, ty]: x' = (1+s) x − r y + tx, y' = r x + (1+s) y + ty,
  // coordinates about the level's centre.
  function refine(A, B, p, iters) {
    var w = A.w, h = A.h, cx = (w - 1) / 2, cy = (h - 1) / 2, step = Math.max(1, Math.round(Math.sqrt(w * h / 40000)));
    for (var it = 0; it < iters; it++) {
      var H = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], g = [0, 0, 0, 0], n = 0;
      for (var y = 1; y < h - 1; y += step) for (var x = 1; x < w - 1; x += step) {
        var X = x - cx, Y = y - cy;
        var u = (1 + p[0]) * X - p[1] * Y + p[2] + cx, v = p[1] * X + (1 + p[0]) * Y + p[3] + cy;
        var b0 = sampleG(B.f, w, h, u, v);
        if (b0 !== b0) continue;
        var gx = (sampleG(B.f, w, h, u + 1, v) - sampleG(B.f, w, h, u - 1, v)) / 2;
        var gy = (sampleG(B.f, w, h, u, v + 1) - sampleG(B.f, w, h, u, v - 1)) / 2;
        if (gx !== gx || gy !== gy) continue;
        var e = A.f[y * w + x] - b0;
        var J = [gx * X + gy * Y, -gx * Y + gy * X, gx, gy];
        for (var i = 0; i < 4; i++) { g[i] += J[i] * e; for (var j = 0; j < 4; j++) H[i * 4 + j] += J[i] * J[j]; }
        n++;
      }
      if (n < 16) break;
      for (var d = 0; d < 4; d++) H[d * 5] += 1e-6 * (H[d * 5] + 1);
      var dp = solve4(H, g);
      if (!dp) break;
      for (var q = 0; q < 4; q++) p[q] += dp[q];
      if (Math.abs(dp[2]) + Math.abs(dp[3]) < 0.005 && Math.abs(dp[0]) + Math.abs(dp[1]) < 1e-5) break;
    }
    return p;
  }
  function solve4(H, g) {
    var M = [], i, j, k;
    for (i = 0; i < 4; i++) M.push([H[i * 4], H[i * 4 + 1], H[i * 4 + 2], H[i * 4 + 3], g[i]]);
    for (i = 0; i < 4; i++) {
      var piv = i;
      for (k = i + 1; k < 4; k++) if (Math.abs(M[k][i]) > Math.abs(M[piv][i])) piv = k;
      if (Math.abs(M[piv][i]) < 1e-12) return null;
      var t = M[i]; M[i] = M[piv]; M[piv] = t;
      for (k = i + 1; k < 4; k++) { var f = M[k][i] / M[i][i]; for (j = i; j < 5; j++) M[k][j] -= f * M[i][j]; }
    }
    var x = [0, 0, 0, 0];
    for (i = 3; i >= 0; i--) { var s = M[i][4]; for (j = i + 1; j < 4; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
    return x;
  }
  // → matrix [a, b, tx, c, d, ty] in full-size pixels: a reference pixel
  // (x, y) is at (a x + b y + tx, c x + d y + ty) in img.
  function align(ref, img) {
    var B = prepare(img, Math.max(ref.P[0].w, ref.P[0].h) * ref.k);
    var n = Math.min(ref.P.length, B.P.length), top = n - 1;
    var A0 = ref.P[top], B0 = B.P[top];
    if (A0.w !== B0.w || A0.h !== B0.h) return null;
    var sh = coarseShift(A0, B0), p = [0, 0, sh[0], sh[1]];
    for (var l = top; l >= 0; l--) {
      if (l < top) { p[2] *= 2; p[3] *= 2; }
      refine(ref.P[l], B.P[l], p, l === 0 ? 30 : 15);
    }
    // level 0 of the pyramid is the image shrunk by k: back to pixels
    var k = ref.k, A = ref.P[0], cx = (A.w - 1) / 2, cy = (A.h - 1) / 2;
    var s = 1 + p[0], r = p[1], tx = p[2] * k, ty = p[3] * k;
    // about the full image's centre
    var CX = (ref.W - 1) / 2, CY = (ref.H - 1) / 2;
    void cx; void cy;
    return [s, -r, tx + CX - s * CX + r * CY, r, s, ty + CY - r * CX - s * CY];
  }
  function warp(img, m, w, h) {
    w = w || img.w; h = h || img.h;
    var out = new Uint8ClampedArray(w * h * 4), d = img.data, W = img.w, H = img.h;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var u = clamp(m[0] * x + m[1] * y + m[2], 0, W - 1), v = clamp(m[3] * x + m[4] * y + m[5], 0, H - 1);
      var x0 = u | 0, y0 = v | 0, x1 = x0 + 1 < W ? x0 + 1 : x0, y1 = y0 + 1 < H ? y0 + 1 : y0, fx = u - x0, fy = v - y0, o = (y * w + x) * 4;
      for (var c = 0; c < 4; c++) {
        var a = d[(y0 * W + x0) * 4 + c], b = d[(y0 * W + x1) * 4 + c], e = d[(y1 * W + x0) * 4 + c], f = d[(y1 * W + x1) * 4 + c];
        out[o + c] = (a + (b - a) * fx) * (1 - fy) + (e + (f - e) * fx) * fy;
      }
    }
    return { w: w, h: h, data: out };
  }

  // ---------- fusion ----------
  function mertensWeight(img) {
    var w = img.w, h = img.h, d = img.data, g = gray(img), out = new Float32Array(w * h), SIG = 2 * 0.2 * 0.2;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var i = y * w + x, j = i * 4;
      var lap = Math.abs(4 * g[i] - g[y * w + Math.max(0, x - 1)] - g[y * w + Math.min(w - 1, x + 1)] - g[Math.max(0, y - 1) * w + x] - g[Math.min(h - 1, y + 1) * w + x]);
      var r = d[j] / 255, gg = d[j + 1] / 255, b = d[j + 2] / 255, mu = (r + gg + b) / 3;
      var sat = Math.sqrt(((r - mu) * (r - mu) + (gg - mu) * (gg - mu) + (b - mu) * (b - mu)) / 3);
      var ex = Math.exp(-(r - 0.5) * (r - 0.5) / SIG) * Math.exp(-(gg - 0.5) * (gg - 0.5) / SIG) * Math.exp(-(b - 0.5) * (b - 0.5) / SIG);
      out[i] = (lap + 1e-3) * (sat + 1e-3) * ex + 1e-12;
    }
    return out;
  }
  function merger(mode, w, h) {
    var n = levelsFor(w, h), sum = null, acc = null, energy = null, count = 0;
    function blankPyr(c) {
      var P = [], W = w, Hh = h;
      for (var i = 0; i < n; i++) { P.push({ f: new Float32Array(W * Hh * c), w: W, h: Hh }); W = Math.max(1, (W + 1) >> 1); Hh = Math.max(1, (Hh + 1) >> 1); }
      return P;
    }
    function check(img) { if (img.w !== w || img.h !== h) throw new Error("size"); }
    return {
      levels: n,
      weigh: function (img) {
        check(img);
        var wt = mertensWeight(img);
        if (!sum) sum = new Float32Array(w * h);
        for (var i = 0; i < wt.length; i++) sum[i] += wt[i];
      },
      add: function (img) {
        check(img);
        var L = lapPyr(rgbF(img), w, h, 3, n), i, k, l;
        if (!acc) acc = blankPyr(3);
        if (mode === "hdr") {
          if (!sum) throw new Error("weigh");
          var wt = mertensWeight(img);
          for (i = 0; i < wt.length; i++) wt[i] /= sum[i];
          var G = gaussPyr(wt, w, h, 1, n);
          for (l = 0; l < n; l++) {
            var a = acc[l].f, lf = L[l].f, gf = G[l].f;
            for (k = 0; k < gf.length; k++) { var q = gf[k]; a[k * 3] += q * lf[k * 3]; a[k * 3 + 1] += q * lf[k * 3 + 1]; a[k * 3 + 2] += q * lf[k * 3 + 2]; }
          }
        } else {
          if (!energy) energy = blankPyr(1).map(function (p) { p.f.fill(-1); return p; });
          for (l = 0; l < n - 1; l++) {
            var lw = L[l].w, lh = L[l].h, f = L[l].f, E = energy[l].f, A = acc[l].f;
            // local energy: |coefficients| summed over a 3 × 3 window
            var e1 = new Float32Array(lw * lh);
            for (k = 0; k < e1.length; k++) e1[k] = Math.abs(f[k * 3]) + Math.abs(f[k * 3 + 1]) + Math.abs(f[k * 3 + 2]);
            for (var y = 0; y < lh; y++) for (var x = 0; x < lw; x++) {
              var s = 0;
              for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) s += e1[clamp(y + dy, 0, lh - 1) * lw + clamp(x + dx, 0, lw - 1)];
              var o = y * lw + x;
              if (s > E[o]) { E[o] = s; A[o * 3] = f[o * 3]; A[o * 3 + 1] = f[o * 3 + 1]; A[o * 3 + 2] = f[o * 3 + 2]; }
            }
          }
          var top = acc[n - 1].f, tf = L[n - 1].f;
          for (k = 0; k < tf.length; k++) top[k] += tf[k];
        }
        count++;
      },
      result: function () {
        if (!acc || !count) throw new Error("empty");
        if (mode !== "hdr") { var top = acc[n - 1].f; for (var k = 0; k < top.length; k++) top[k] /= count; }
        var R = n > 1 ? collapse(acc, 3) : acc[0], out = new Uint8ClampedArray(w * h * 4);
        for (var i = 0; i < w * h; i++) {
          out[i * 4] = R.f[i * 3] * 255 + 0.5; out[i * 4 + 1] = R.f[i * 3 + 1] * 255 + 0.5; out[i * 4 + 2] = R.f[i * 3 + 2] * 255 + 0.5; out[i * 4 + 3] = 255;
        }
        return { w: w, h: h, data: out };
      }
    };
  }

  // The Photo Lab job "stack" (worker or main thread): one merge at a
  // time, its state kept here between the steps.
  //   { cmd: "begin", mode, w, h } · { cmd: "ref", img } · { cmd: "align", img } → m | null
  //   { cmd: "weigh" | "add", img, m? } (m: warp into the reference first) · { cmd: "end" } → img
  var job_ = null;
  function job(a) {
    a = a || {};
    if (a.cmd === "begin") { job_ = { m: merger(a.mode === "hdr" ? "hdr" : "focus", a.w, a.h), ref: null, w: a.w, h: a.h }; return true; }
    if (!job_) throw new Error("stack");
    var S = job_;
    switch (a.cmd) {
      case "ref": S.ref = prepare(a.img); return true;
      case "align": return S.ref ? align(S.ref, a.img) : null;
      case "weigh": S.m.weigh(a.m ? warp(a.img, a.m, S.w, S.h) : a.img); return true;
      case "add": S.m.add(a.m ? warp(a.img, a.m, S.w, S.h) : a.img); return true;
      case "end": job_ = null; return S.m.result();
      case "cancel": job_ = null; return true;
    }
    throw new Error("stack");
  }
  // A found transform that is plausible for photos of one scene: a
  // little turned, sized and moved (the middle at most 10 % of the
  // longer side when w, h are given).
  function sane(m, w, h) {
    if (!m || m.some(function (v) { return !isFinite(v); })) return false;
    var s = Math.sqrt(m[0] * m[0] + m[3] * m[3]);
    if (!(s > 0.8 && s < 1.25 && Math.abs(Math.atan2(m[3], m[0])) < 0.2)) return false;
    if (!w || !h) return true;
    var cx = (w - 1) / 2, cy = (h - 1) / 2, dx = m[0] * cx + m[1] * cy + m[2] - cx, dy = m[3] * cx + m[4] * cy + m[5] - cy;
    return Math.sqrt(dx * dx + dy * dy) <= 0.1 * Math.max(w, h);
  }

  var API = { job: job, sane: sane, gray: gray, equalize: equalize, reduce: reduce, expand: expand, gaussPyr: gaussPyr, lapPyr: lapPyr, collapse: collapse,
              prepare: prepare, align: align, warp: warp, mertensWeight: mertensWeight, merger: merger, levelsFor: levelsFor };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else { root.PhotoLab = root.PhotoLab || {}; root.PhotoLab.stack = API; }
})(typeof self !== "undefined" ? self : this);
