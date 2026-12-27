// ============================================================
// orOS Photo Lab — panorama (PANO-1, v1.0.0, no DOM)
// 2 to 12 overlapping photos taken by turning the camera become one
// wide picture:
//   1. features: Harris corners on a small grey copy of each photo,
//      each described by an 8 × 8 patch sampled from a blurred 40 × 40
//      window, mean and contrast normalised (MOPS, Brown, Szeliski and
//      Winder 2005); matched both ways with Lowe's ratio test;
//   2. every pair: a homography by RANSAC (4 points, Hartley
//      normalised DLT); a pair counts when its inliers pass Brown and
//      Lowe's test (n > 5.9 + 0.22 · matches, at least 12);
//   3. the photos that connect to the best connected one (most
//      inliers) are kept, the rest are named as left out;
//   4. "cyl" (cylinder, the default): the focal length comes from the
//      EXIF 35 mm equivalent, else from the homographies (Szeliski's
//      focal-from-homography, median), else 0.8 × the longer side; the
//      inlier points go onto the cylinder and one least-squares solve
//      over all pairs gives each photo a similarity (turn, small roll,
//      size), so no error piles up along the chain;
//      "flat": the homographies chained from the reference over the
//      tree of strongest pairs (for a few photos of a flat thing);
//   5. exposure: one gain per photo from the patches around the inlier
//      points (Brown and Lowe 2007 gain compensation);
//   6. render in tiles with a margin: each output pixel takes the
//      photo whose middle is nearest (feather weight), seams blended
//      through Laplacian pyramids (multi-band, Burt and Adelson), only
//      the photos that reach a tile are read; optionally cropped to the
//      largest rectangle that every pixel of is covered.
//
//   job({cmd:"begin", proj, cap}) · job({cmd:"add", img, f35}) → features
//   job({cmd:"solve"}) → { used, left, w, h, f } | throws "pano-none"
//   job({cmd:"render", crop}) → { w, h, data } (alpha 0 = not covered)
// Pure helpers are exported for the tests. Needs PhotoLab.stack
// (pyramids). UMD: module.exports in Node, PhotoLab.pano in the app.
// ============================================================
(function (root) {
  "use strict";

  var S = (typeof module !== "undefined" && module.exports) ? require("./stack.js") : root.PhotoLab.stack;
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // ---------- small grey copy ----------
  // Box average to at most maxSide on the longer side; k = full / small.
  function shrinkGray(img, maxSide) {
    var g = S.gray(img), w = img.w, h = img.h, k = Math.max(1, Math.max(w, h) / maxSide);
    if (k <= 1) return { g: g, w: w, h: h, k: 1 };
    var W = Math.max(1, Math.round(w / k)), H = Math.max(1, Math.round(h / k)), out = new Float32Array(W * H);
    var kx = w / W, ky = h / H;
    for (var y = 0; y < H; y++) {
      var y0 = Math.floor(y * ky), y1 = Math.max(y0 + 1, Math.floor((y + 1) * ky));
      for (var x = 0; x < W; x++) {
        var x0 = Math.floor(x * kx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * kx)), s = 0;
        for (var yy = y0; yy < y1; yy++) for (var xx = x0; xx < x1; xx++) s += g[yy * w + xx];
        out[y * W + x] = s / ((y1 - y0) * (x1 - x0));
      }
    }
    return { g: out, w: W, h: H, k: w / W };
  }
  var K5 = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
  function blur(f, w, h) {
    var t = new Float32Array(w * h), o = new Float32Array(w * h), x, y, k, s;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      s = 0; for (k = -2; k <= 2; k++) s += K5[k + 2] * f[y * w + clamp(x + k, 0, w - 1)]; t[y * w + x] = s;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      s = 0; for (k = -2; k <= 2; k++) s += K5[k + 2] * t[clamp(y + k, 0, h - 1) * w + x]; o[y * w + x] = s;
    }
    return o;
  }

  // ---------- features ----------
  var R_DESC = 20;   // half the descriptor window (40 × 40, 8 × 8 samples 5 px apart)
  function harris(g, w, h, n) {
    var b = blur(g, w, h), ix = new Float32Array(w * h), iy = new Float32Array(w * h), x, y, i;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x; ix[i] = (b[i + 1] - b[i - 1]) / 2; iy[i] = (b[i + w] - b[i - w]) / 2;
    }
    var xx = new Float32Array(w * h), yy = new Float32Array(w * h), xy = new Float32Array(w * h);
    for (i = 0; i < w * h; i++) { xx[i] = ix[i] * ix[i]; yy[i] = iy[i] * iy[i]; xy[i] = ix[i] * iy[i]; }
    xx = blur(blur(xx, w, h), w, h); yy = blur(blur(yy, w, h), w, h); xy = blur(blur(xy, w, h), w, h);
    var R = new Float32Array(w * h), m = R_DESC + 2;
    for (y = m; y < h - m; y++) for (x = m; x < w - m; x++) {
      i = y * w + x; var tr = xx[i] + yy[i];
      R[i] = xx[i] * yy[i] - xy[i] * xy[i] - 0.04 * tr * tr;
    }
    // local maxima (radius 3), the strongest per cell so they spread out
    var cell = Math.max(8, Math.round(Math.sqrt(w * h / n) * 1.5)), cw = Math.ceil(w / cell), best = {};
    for (y = m; y < h - m; y++) for (x = m; x < w - m; x++) {
      i = y * w + x; var r = R[i];
      if (!(r > 1e-7)) continue;
      var top = true;
      for (var dy = -3; dy <= 3 && top; dy++) for (var dx = -3; dx <= 3; dx++) {
        if ((dx || dy) && R[i + dy * w + dx] > r) { top = false; break; }
      }
      if (!top) continue;
      var c = ((y / cell) | 0) * cw + ((x / cell) | 0);
      (best[c] = best[c] || []).push({ x: x, y: y, r: r });
    }
    var out = [];
    Object.keys(best).forEach(function (c) {
      best[c].sort(function (a, b2) { return b2.r - a.r; });
      for (var j = 0; j < Math.min(4, best[c].length); j++) out.push(best[c][j]);
    });
    out.sort(function (a, b2) { return b2.r - a.r; });
    return out.slice(0, n);
  }
  function describe(g, w, h, pts) {
    var b = blur(blur(g, w, h), w, h), D = new Float32Array(pts.length * 64);
    for (var p = 0; p < pts.length; p++) {
      var o = p * 64, mu = 0, sd = 0, k = 0;
      for (var j = 0; j < 8; j++) for (var i = 0; i < 8; i++) {
        var x = pts[p].x + (i - 3.5) * 5, y = pts[p].y + (j - 3.5) * 5;
        var x0 = clamp(x | 0, 0, w - 2), y0 = clamp(y | 0, 0, h - 2), fx = x - x0, fy = y - y0, q = y0 * w + x0;
        var v = (b[q] * (1 - fx) + b[q + 1] * fx) * (1 - fy) + (b[q + w] * (1 - fx) + b[q + w + 1] * fx) * fy;
        D[o + k++] = v; mu += v;
      }
      mu /= 64;
      for (k = 0; k < 64; k++) { D[o + k] -= mu; sd += D[o + k] * D[o + k]; }
      sd = Math.sqrt(sd / 64) || 1;
      for (k = 0; k < 64; k++) D[o + k] /= sd;
    }
    return D;
  }
  // → { pts: [{x, y}] in FULL-size pixels, D, n }
  function features(img, maxSide, n) {
    var s = shrinkGray(img, maxSide || 800), pts = harris(s.g, s.w, s.h, n || 600);
    var D = describe(s.g, s.w, s.h, pts);
    return { pts: pts.map(function (p) { return { x: (p.x + 0.5) * s.k - 0.5, y: (p.y + 0.5) * s.k - 0.5 }; }), D: D, n: pts.length, small: s };
  }
  function nearest(DA, ia, DB, nb) {
    var b1 = Infinity, b2 = Infinity, bi = -1, oa = ia * 64;
    for (var j = 0; j < nb; j++) {
      var ob = j * 64, s = 0;
      for (var k = 0; k < 64; k++) { var e = DA[oa + k] - DB[ob + k]; s += e * e; if (s > b2) break; }
      if (s < b1) { b2 = b1; b1 = s; bi = j; } else if (s < b2) b2 = s;
    }
    return { j: bi, d1: b1, d2: b2 };
  }
  // Mutual nearest neighbours that pass the ratio test (0.8 on distance).
  function match(A, B) {
    var out = [];
    for (var i = 0; i < A.n; i++) {
      var r = nearest(A.D, i, B.D, B.n);
      if (r.j < 0 || !(r.d1 < 0.64 * r.d2)) continue;
      var back = nearest(B.D, r.j, A.D, A.n);
      if (back.j === i) out.push([i, r.j]);
    }
    return out;
  }

  // ---------- homography ----------
  function solve(M, n) {   // M: n rows of n+1, in place; → x or null
    for (var i = 0; i < n; i++) {
      var piv = i;
      for (var k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[piv][i])) piv = k;
      if (Math.abs(M[piv][i]) < 1e-12) return null;
      var t = M[i]; M[i] = M[piv]; M[piv] = t;
      for (k = i + 1; k < n; k++) { var f = M[k][i] / M[i][i]; if (f) for (var j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
    }
    var x = new Array(n);
    for (i = n - 1; i >= 0; i--) { var s = M[i][n]; for (var j2 = i + 1; j2 < n; j2++) s -= M[i][j2] * x[j2]; x[i] = s / M[i][i]; }
    return x;
  }
  // Least-squares homography (h33 = 1) through normal equations, with
  // Hartley normalisation; a, b arrays of {x, y}; a → b.
  function normT(p) {
    var mx = 0, my = 0, d = 0, n = p.length, i;
    for (i = 0; i < n; i++) { mx += p[i].x; my += p[i].y; }
    mx /= n; my /= n;
    for (i = 0; i < n; i++) d += Math.hypot(p[i].x - mx, p[i].y - my);
    var s = d > 0 ? Math.SQRT2 * n / d : 1;
    return { s: s, mx: mx, my: my };
  }
  function homography(a, b) {
    var n = a.length;
    if (n < 4) return null;
    var Ta = normT(a), Tb = normT(b), A = [], i, r, c;
    for (r = 0; r < 8; r++) { A.push([0, 0, 0, 0, 0, 0, 0, 0, 0]); }
    for (i = 0; i < n; i++) {
      var x = (a[i].x - Ta.mx) * Ta.s, y = (a[i].y - Ta.my) * Ta.s, u = (b[i].x - Tb.mx) * Tb.s, v = (b[i].y - Tb.my) * Tb.s;
      var r1 = [x, y, 1, 0, 0, 0, -u * x, -u * y, u], r2 = [0, 0, 0, x, y, 1, -v * x, -v * y, v];
      for (r = 0; r < 8; r++) for (c = 0; c < 9; c++) A[r][c] += r1[r] * r1[c] + r2[r] * r2[c];
    }
    var hn = solve(A, 8);
    if (!hn) return null;
    hn.push(1);
    // H = Tb^-1 · Hn · Ta
    var Ta3 = [Ta.s, 0, -Ta.s * Ta.mx, 0, Ta.s, -Ta.s * Ta.my, 0, 0, 1];
    var Tbi = [1 / Tb.s, 0, Tb.mx, 0, 1 / Tb.s, Tb.my, 0, 0, 1];
    var H = mul3(Tbi, mul3(hn, Ta3));
    if (!(Math.abs(H[8]) > 1e-12)) return null;
    for (i = 0; i < 9; i++) H[i] /= H[8];
    return H;
  }
  function mul3(A, B) {
    var C = new Array(9);
    for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
    return C;
  }
  function inv3(m) {
    var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
    var A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    if (!(Math.abs(det) > 1e-18)) return null;
    return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
  }
  function apply3(H, x, y) {
    var w = H[6] * x + H[7] * y + H[8];
    return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w, w: w };
  }
  // A small seeded random (the result does not change between runs).
  function rng(seed) { var s = seed >>> 0 || 1; return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
  function ransacH(a, b, thr, iters) {
    var n = a.length, rnd = rng(n * 7919 + 17), best = null, bestIn = [], t2 = thr * thr;
    if (n < 4) return null;
    for (var it = 0; it < (iters || 600); it++) {
      var idx = [];
      while (idx.length < 4) { var q = (rnd() * n) | 0; if (idx.indexOf(q) < 0) idx.push(q); }
      var H = homography(idx.map(function (i) { return a[i]; }), idx.map(function (i) { return b[i]; }));
      if (!H) continue;
      var inl = [];
      for (var i = 0; i < n; i++) {
        var p = apply3(H, a[i].x, a[i].y);
        if (p.w > 0) { var dx = p.x - b[i].x, dy = p.y - b[i].y; if (dx * dx + dy * dy < t2) inl.push(i); }
      }
      if (inl.length > bestIn.length) { bestIn = inl; best = H; if (inl.length > 0.9 * n) break; }
    }
    if (!best || bestIn.length < 4) return null;
    var H2 = homography(bestIn.map(function (i) { return a[i]; }), bestIn.map(function (i) { return b[i]; })) || best;
    var fin = [];
    for (var j = 0; j < n; j++) {
      var p2 = apply3(H2, a[j].x, a[j].y);
      if (p2.w > 0) { var ex = p2.x - b[j].x, ey = p2.y - b[j].y; if (ex * ex + ey * ey < t2) fin.push(j); }
    }
    return { H: H2, inliers: fin.length >= bestIn.length ? fin : bestIn };
  }

  // Focal length (pixels) from a homography between two views turned
  // about the camera centre (coordinates about the image centres).
  // Szeliski 2006 / OpenCV focalsFromHomography; null when it does not fit.
  function focalFromH(H) {
    var h = H, f0 = null, f1 = null, d1, d2, v1, v2, t;
    d1 = h[6] * h[7]; d2 = (h[7] - h[6]) * (h[7] + h[6]);
    v1 = -(h[0] * h[1] + h[3] * h[4]) / d1; v2 = (h[0] * h[0] + h[3] * h[3] - h[1] * h[1] - h[4] * h[4]) / d2;
    if (v1 < v2) { t = v1; v1 = v2; v2 = t; }
    if (v1 > 0 && v2 > 0) f1 = Math.sqrt(Math.abs(d1) > Math.abs(d2) ? v1 : v2); else if (v1 > 0) f1 = Math.sqrt(v1);
    d1 = h[0] * h[3] + h[1] * h[4]; d2 = h[0] * h[0] + h[1] * h[1] - h[3] * h[3] - h[4] * h[4];
    v1 = -h[2] * h[5] / d1; v2 = (h[5] * h[5] - h[2] * h[2]) / d2;
    if (v1 < v2) { t = v1; v1 = v2; v2 = t; }
    if (v1 > 0 && v2 > 0) f0 = Math.sqrt(Math.abs(d1) > Math.abs(d2) ? v1 : v2); else if (v1 > 0) f0 = Math.sqrt(v1);
    if (!(f0 > 0 && f1 > 0 && isFinite(f0) && isFinite(f1))) return null;
    return Math.sqrt(f0 * f1);
  }
  function median(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return s[s.length >> 1]; }

  // ---------- cylinder ----------
  // Centred image point → cylinder (pixels: f·angle, f·height) and back.
  function toCyl(x, y, f) { return { x: f * Math.atan2(x, f), y: f * y / Math.hypot(x, f) }; }
  function fromCyl(u, v, f) {
    var th = u / f;
    if (!(Math.abs(th) < Math.PI / 2 - 0.02)) return null;
    var c = Math.cos(th);
    return { x: f * Math.tan(th), y: v / c };
  }

  // One least-squares solve for every photo's similarity on the
  // cylinder: P = [a −b; b a]·q + t, the reference fixed at identity.
  // pairs: [{ i, j, A: [{x,y}], B: [{x,y}] }] (A in photo i, B in photo j).
  function globalSim(n, ref, pairs) {
    var idx = [], k = 0, i;
    for (i = 0; i < n; i++) idx.push(i === ref ? -1 : (k++) * 4);
    var N = k * 4;
    if (!N) return [[1, 0, 0, 0]];
    var M = [], r, c;
    for (r = 0; r < N; r++) { var row = new Array(N + 1); for (c = 0; c <= N; c++) row[c] = 0; M.push(row); }
    function addRow(coef, rhs) {   // coef: {col: value}; Σ coef·p = rhs
      var cols = Object.keys(coef).map(Number);
      for (var a = 0; a < cols.length; a++) {
        var ca = cols[a];
        for (var b = 0; b < cols.length; b++) M[ca][cols[b]] += coef[ca] * coef[cols[b]];
        M[ca][N] += coef[ca] * rhs;
      }
    }
    pairs.forEach(function (p) {
      var oi = idx[p.i], oj = idx[p.j], wgt = 1 / Math.sqrt(p.A.length);
      for (var m = 0; m < p.A.length; m++) {
        var qa = p.A[m], qb = p.B[m];
        // x: (a_i qa.x − b_i qa.y + tx_i) − (a_j qb.x − b_j qb.y + tx_j) = 0
        // y: (b_i qa.x + a_i qa.y + ty_i) − (b_j qb.x + a_j qb.y + ty_j) = 0
        var cx = {}, cy = {}, rx = 0, ry = 0;
        if (oi < 0) { rx -= qa.x; ry -= qa.y; } else { cx[oi] = qa.x; cx[oi + 1] = -qa.y; cx[oi + 2] = 1; cy[oi] = qa.y; cy[oi + 1] = qa.x; cy[oi + 3] = 1; }
        if (oj < 0) { rx += qb.x; ry += qb.y; } else {
          cx[oj] = (cx[oj] || 0) - qb.x; cx[oj + 1] = (cx[oj + 1] || 0) + qb.y; cx[oj + 2] = (cx[oj + 2] || 0) - 1;
          cy[oj] = (cy[oj] || 0) - qb.y; cy[oj + 1] = (cy[oj + 1] || 0) - qb.x; cy[oj + 3] = (cy[oj + 3] || 0) - 1;
        }
        for (var key in cx) cx[key] *= wgt;
        for (key in cy) cy[key] *= wgt;
        addRow(cx, rx * wgt); addRow(cy, ry * wgt);
      }
    });
    for (r = 0; r < N; r += 4) { M[r][r] += 1e-6; M[r][N] += 1e-6; M[r + 1][r + 1] += 1e-6; M[r + 2][r + 2] += 1e-9; M[r + 3][r + 3] += 1e-9; }
    var x = solve(M, N);
    if (!x) return null;
    var out = [];
    for (i = 0; i < n; i++) out.push(i === ref ? [1, 0, 0, 0] : [x[idx[i]], x[idx[i] + 1], x[idx[i] + 2], x[idx[i] + 3]]);
    return out;
  }

  function simResidual(pairs, T) {
    var e = 0, n = 0;
    pairs.forEach(function (p) {
      var a = T[p.i], b = T[p.j];
      for (var m = 0; m < p.A.length; m++) {
        var qa = p.A[m], qb = p.B[m];
        var dx = (a[0] * qa.x - a[1] * qa.y + a[2]) - (b[0] * qb.x - b[1] * qb.y + b[2]);
        var dy = (a[1] * qa.x + a[0] * qa.y + a[3]) - (b[1] * qb.x + b[0] * qb.y + b[3]);
        e += dx * dx + dy * dy; n++;
      }
    });
    return n ? e / n : Infinity;
  }

  // Exposure gains (Brown and Lowe 2007): I[i][j] mean grey of photo i
  // where it overlaps j, N[i][j] how many samples.
  function gains(n, I, N) {
    var sN = 10 / 255, sg = 0.1, M = [], i, j;
    for (i = 0; i < n; i++) { var row = new Array(n + 1); for (j = 0; j <= n; j++) row[j] = 0; M.push(row); }
    for (i = 0; i < n; i++) {
      for (j = 0; j < n; j++) {
        if (i === j || !N[i][j]) continue;
        var nij = N[i][j];
        M[i][i] += nij * (2 * I[i][j] * I[i][j] / (sN * sN) + 2 / (sg * sg)) / 2;
        M[i][j] -= nij * (2 * I[i][j] * I[j][i] / (sN * sN)) / 2;
        M[i][n] += nij * (2 / (sg * sg)) / 2;
      }
      if (!M[i][i]) { M[i][i] = 1; M[i][n] = 1; }
    }
    var g = solve(M, n);
    return g ? g.map(function (v) { return clamp(v, 0.5, 2); }) : null;
  }

  // Largest rectangle of ones in a w × h grid (histogram method).
  function largestRect(cov, w, h) {
    var H = new Int32Array(w), best = { x: 0, y: 0, w: 0, h: 0, a: 0 };
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) H[x] = cov[y * w + x] ? H[x] + 1 : 0;
      var st = [];
      for (var x2 = 0; x2 <= w; x2++) {
        var hh = x2 < w ? H[x2] : 0, start = x2;
        while (st.length && st[st.length - 1][1] >= hh) {
          var top = st.pop(), a = top[1] * (x2 - top[0]);
          if (a > best.a) best = { x: top[0], y: y - top[1] + 1, w: x2 - top[0], h: top[1], a: a };
          start = top[0];
        }
        st.push([start, hh]);
      }
    }
    return best;
  }

  // ---------- the job ----------
  var J = null;
  function begin(a) {
    J = { proj: a.proj === "flat" ? "flat" : "cyl", cap: a.cap || 100e6, imgs: [], feats: [], f35: [], solved: null };
    return true;
  }
  function add(a) {
    var img = a.img;
    J.imgs.push(img);
    J.feats.push(features(img));
    J.f35.push(+a.f35 > 0 ? +a.f35 : 0);
    return J.feats[J.feats.length - 1].n;
  }

  // Map between a photo's pixels and the panorama plane.
  function forward(P, i, x, y) {   // photo pixel → panorama
    var im = P.imgs[i], X = x - (im.w - 1) / 2, Y = y - (im.h - 1) / 2;
    if (P.proj === "flat") { var q = apply3(P.H[i], X, Y); return q.w > 0 ? q : null; }
    var c = toCyl(X, Y, P.f), m = P.T[i];
    return { x: m[0] * c.x - m[1] * c.y + m[2], y: m[1] * c.x + m[0] * c.y + m[3] };
  }
  function inverseFn(P, i) {       // → function(panorama x, y, out) → bool, out = photo pixel
    var im = P.imgs[i], cx = (im.w - 1) / 2, cy = (im.h - 1) / 2, W = im.w, Hh = im.h;
    if (P.proj === "flat") {
      var Hi = P.Hinv[i];
      return function (u, v, o) {
        var w = Hi[6] * u + Hi[7] * v + Hi[8];
        o.c = w > 0;
        if (!o.c) return false;
        o.x = (Hi[0] * u + Hi[1] * v + Hi[2]) / w + cx; o.y = (Hi[3] * u + Hi[4] * v + Hi[5]) / w + cy;
        return o.x >= 0 && o.y >= 0 && o.x <= W - 1 && o.y <= Hh - 1;
      };
    }
    var m = P.T[i], d = m[0] * m[0] + m[1] * m[1], f = P.f, lim = Math.PI / 2 - 0.02;
    return function (u, v, o) {
      var du = u - m[2], dv = v - m[3];
      var qx = (m[0] * du + m[1] * dv) / d, qy = (-m[1] * du + m[0] * dv) / d, th = qx / f;
      o.c = Math.abs(th) < lim;
      if (!o.c) return false;
      var c = Math.cos(th);
      o.x = f * Math.tan(th) + cx; o.y = qy / c + cy;
      return o.x >= 0 && o.y >= 0 && o.x <= W - 1 && o.y <= Hh - 1;
    };
  }

  function solveJob() {
    var n = J.imgs.length, i, j;
    if (n < 2) throw new Error("pano-none");
    // 1. pairs
    var pairs = [];
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
      var A = J.feats[i], B = J.feats[j], mt = match(A, B);
      if (mt.length < 12) continue;
      var ci = { x: (J.imgs[i].w - 1) / 2, y: (J.imgs[i].h - 1) / 2 }, cj = { x: (J.imgs[j].w - 1) / 2, y: (J.imgs[j].h - 1) / 2 };
      var a = mt.map(function (m) { return { x: A.pts[m[0]].x - ci.x, y: A.pts[m[0]].y - ci.y }; });
      var b = mt.map(function (m) { return { x: B.pts[m[1]].x - cj.x, y: B.pts[m[1]].y - cj.y }; });
      var thr = 3 * Math.max(A.small.k, B.small.k);
      var r = ransacH(a, b, thr, 800);
      if (!r || r.inliers.length < 12 || r.inliers.length <= 5.9 + 0.22 * mt.length) continue;
      pairs.push({ i: i, j: j, H: r.H, A: r.inliers.map(function (q) { return a[q]; }), B: r.inliers.map(function (q) { return b[q]; }),
        mi: r.inliers.map(function (q) { return mt[q]; }) });
    }
    if (!pairs.length) throw new Error("pano-none");
    // 2. the connected group around the photo with the most inliers
    var score = new Array(n).fill(0);
    pairs.forEach(function (p) { score[p.i] += p.A.length; score[p.j] += p.A.length; });
    var start = score.indexOf(Math.max.apply(null, score)), inSet = new Array(n).fill(false), q = [start];
    inSet[start] = true;
    while (q.length) {
      var c = q.shift();
      pairs.forEach(function (p) {
        var o = p.i === c ? p.j : (p.j === c ? p.i : -1);
        if (o >= 0 && !inSet[o]) { inSet[o] = true; q.push(o); }
      });
    }
    var used = [], left = [];
    for (i = 0; i < n; i++) (inSet[i] ? used : left).push(i);
    pairs = pairs.filter(function (p) { return inSet[p.i] && inSet[p.j]; });
    // reference: the middle of the tree (fewest hops to the farthest photo)
    function hops(s) {
      var d = new Array(n).fill(-1); d[s] = 0; var qq = [s];
      while (qq.length) { var c2 = qq.shift(); pairs.forEach(function (p) { var o = p.i === c2 ? p.j : (p.j === c2 ? p.i : -1); if (o >= 0 && d[o] < 0) { d[o] = d[c2] + 1; qq.push(o); } }); }
      return d;
    }
    var ref = used[0], bestE = Infinity;
    used.forEach(function (u) { var e = Math.max.apply(null, hops(u)) * 1e6 - score[u]; if (e < bestE) { bestE = e; ref = u; } });
    var P = { proj: J.proj, imgs: J.imgs, ref: ref, used: used };
    if (J.proj === "flat") {
      // maximum spanning tree from the reference (strongest pairs first)
      var Hs = new Array(n).fill(null); Hs[ref] = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      var done = 1, sorted = pairs.slice().sort(function (x, y) { return y.A.length - x.A.length; });
      while (done < used.length) {
        var grew = false;
        for (var s = 0; s < sorted.length; s++) {
          var p = sorted[s];
          if (Hs[p.i] && !Hs[p.j]) { var Hi = inv3(p.H); if (Hi) { Hs[p.j] = mul3(Hs[p.i], Hi); done++; grew = true; break; } }
          if (Hs[p.j] && !Hs[p.i]) { Hs[p.i] = mul3(Hs[p.j], p.H); done++; grew = true; break; }
        }
        if (!grew) break;
      }
      P.H = Hs; P.Hinv = Hs.map(function (H) { return H ? inv3(H) : null; });
      if (used.some(function (u) { return !P.Hinv[u]; })) throw new Error("pano-none");
    } else {
      var fs = [];
      for (i = 0; i < used.length; i++) {
        var u = used[i], m35 = J.f35[u], im = J.imgs[u];
        if (m35 > 0) fs.push(m35 * Math.hypot(im.w, im.h) / Math.hypot(36, 24));
      }
      var f = median(fs);
      var side = Math.max(J.imgs[ref].w, J.imgs[ref].h);
      if (!f) f = median(pairs.map(function (p) { return focalFromH(p.H); }).filter(function (v) { return v > 0.2 * side && v < 20 * side; }));
      if (!f) f = 0.8 * side;
      // Without EXIF the estimate is refined: the focal length whose
      // cylinder lets every pair agree best (residual in angle).
      var fit = function (ff) {
        var cp = pairs.map(function (p) {
          return { i: p.i, j: p.j, A: p.A.map(function (z) { return toCyl(z.x, z.y, ff); }), B: p.B.map(function (z) { return toCyl(z.x, z.y, ff); }) };
        });
        var T = globalSim(n, ref, cp);
        return { T: T, e: T ? simResidual(cp, T) / (ff * ff) : Infinity };
      };
      if (!fs.length) {
        var lo = Math.log(f * 0.6), hi = Math.log(f * 1.6), gr = (Math.sqrt(5) - 1) / 2;
        var c1 = hi - gr * (hi - lo), c2 = lo + gr * (hi - lo), e1 = fit(Math.exp(c1)).e, e2 = fit(Math.exp(c2)).e;
        for (var it = 0; it < 24; it++) {
          if (e1 < e2) { hi = c2; c2 = c1; e2 = e1; c1 = hi - gr * (hi - lo); e1 = fit(Math.exp(c1)).e; }
          else { lo = c1; c1 = c2; e1 = e2; c2 = lo + gr * (hi - lo); e2 = fit(Math.exp(c2)).e; }
        }
        f = Math.exp((lo + hi) / 2);
      }
      P.f = f;
      var T = fit(f).T;
      if (!T) throw new Error("pano-none");
      P.T = T;
    }
    // exposure gains from 9 × 9 patches around the inlier points
    var I = [], N = [];
    for (i = 0; i < n; i++) { I.push(new Array(n).fill(0)); N.push(new Array(n).fill(0)); }
    pairs.forEach(function (p) {
      var sa = J.feats[p.i].small, sb = J.feats[p.j].small, A2 = J.feats[p.i].pts, B2 = J.feats[p.j].pts;
      var ma = 0, mb = 0;
      p.mi.forEach(function (m) { ma += patch(sa, A2[m[0]]); mb += patch(sb, B2[m[1]]); });
      I[p.i][p.j] = ma / p.mi.length; I[p.j][p.i] = mb / p.mi.length; N[p.i][p.j] = N[p.j][p.i] = p.mi.length;
    });
    var g = gains(n, I, N) || new Array(n).fill(1);
    P.gain = g;
    // bounds from the borders of every photo
    P.box = [];
    used.forEach(function (u) {
      var im = J.imgs[u], b = [Infinity, Infinity, -Infinity, -Infinity];
      for (var t = 0; t <= 32; t++) {
        var e = t / 32, pts = [[e * (im.w - 1), 0], [e * (im.w - 1), im.h - 1], [0, e * (im.h - 1)], [im.w - 1, e * (im.h - 1)]];
        for (var k = 0; k < 4; k++) {
          var z = forward(P, u, pts[k][0], pts[k][1]);
          if (z) { b[0] = Math.min(b[0], z.x); b[1] = Math.min(b[1], z.y); b[2] = Math.max(b[2], z.x); b[3] = Math.max(b[3], z.y); }
        }
      }
      P.box[u] = b;
    });
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    used.forEach(function (u) { var b = P.box[u]; minX = Math.min(minX, b[0]); minY = Math.min(minY, b[1]); maxX = Math.max(maxX, b[2]); maxY = Math.max(maxY, b[3]); });
    var area0 = used.reduce(function (s2, u) { return s2 + J.imgs[u].w * J.imgs[u].h; }, 0);
    var bw = maxX - minX, bh = maxY - minY;
    if (!(bw > 0 && bh > 0) || bw * bh > 40 * area0) throw new Error(J.proj === "flat" ? "pano-flat" : "pano-none");
    var sc = Math.min(1, Math.sqrt(J.cap / (bw * bh)));
    P.minX = minX; P.minY = minY; P.scale = sc;
    P.w = Math.max(1, Math.ceil(bw * sc)); P.h = Math.max(1, Math.ceil(bh * sc));
    P.inv = []; used.forEach(function (u) { P.inv[u] = inverseFn(P, u); });
    J.solved = P;
    return { used: used, left: left, w: P.w, h: P.h, f: P.f || 0, ref: ref, scale: sc, minX: minX, minY: minY, T: P.T || null };
  }
  function patch(s, p) {
    var x = clamp(Math.round((p.x + 0.5) / s.k - 0.5), 4, s.w - 5), y = clamp(Math.round((p.y + 0.5) / s.k - 0.5), 4, s.h - 5), t = 0;
    for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) t += s.g[(y + dy) * s.w + x + dx];
    return t / 81;
  }

  // Feather weight of a photo pixel: 1 in the middle, 0 at the border.
  function feather(x, y, w, h) { return (1 - Math.abs(2 * x / (w - 1) - 1)) * (1 - Math.abs(2 * y / (h - 1) - 1)) + 1e-6; }

  // Which output cells (c × c pixels) are covered all over, sampled
  // at their corners and middle.
  function coverage(P, c) {
    var cw = Math.ceil(P.w / c), ch = Math.ceil(P.h / c), cov = new Uint8Array(cw * ch), o = { x: 0, y: 0 };
    function hit(X, Y) {
      var u = X / P.scale + P.minX, v = Y / P.scale + P.minY;
      for (var k = 0; k < P.used.length; k++) if (P.inv[P.used[k]](u, v, o)) return true;
      return false;
    }
    for (var y = 0; y < ch; y++) for (var x = 0; x < cw; x++) {
      var x0 = x * c, y0 = y * c, x1 = Math.min(P.w - 1, x0 + c), y1 = Math.min(P.h - 1, y0 + c);
      cov[y * cw + x] = hit(x0, y0) && hit(x1, y0) && hit(x0, y1) && hit(x1, y1) && hit((x0 + x1) / 2, (y0 + y1) / 2) &&
        hit((x0 + x1) / 2, y0) && hit((x0 + x1) / 2, y1) && hit(x0, (y0 + y1) / 2) && hit(x1, (y0 + y1) / 2) ? 1 : 0;
    }
    return { cov: cov, w: cw, h: ch, c: c };
  }
  function cropRect(P) {
    var c = Math.max(2, Math.ceil(Math.max(P.w, P.h) / 600)), C = coverage(P, c), r = largestRect(C.cov, C.w, C.h);
    if (!r.a) return null;
    var x = r.x * c + 1, y = r.y * c + 1, w = Math.min(P.w - x, r.w * c - 2), h = Math.min(P.h - y, r.h * c - 2);
    return w > 8 && h > 8 ? { x: x, y: y, w: w, h: h } : null;
  }

  // Render the rectangle R of the panorama, tile by tile.
  function render(a) {
    var P = J && J.solved;
    if (!P) throw new Error("pano-none");
    var R = (a && a.crop && cropRect(P)) || { x: 0, y: 0, w: P.w, h: P.h };
    var out = new Uint8ClampedArray(R.w * R.h * 4), TS = 512, LV = 6, MG = 96, o = { x: 0, y: 0 };
    for (var ty = 0; ty < R.h; ty += TS) for (var tx = 0; tx < R.w; tx += TS) {
      var cw = Math.min(TS, R.w - tx), ch = Math.min(TS, R.h - ty);
      var X0 = R.x + tx - MG, Y0 = R.y + ty - MG, W = cw + 2 * MG, H = ch + 2 * MG, n = W * H;
      // per photo: source coordinates and weight; argmax per pixel
      var best = new Float32Array(n), who = new Int8Array(n).fill(-1), list = [];
      var bx0 = X0 / P.scale + P.minX, by0 = Y0 / P.scale + P.minY, bx1 = (X0 + W) / P.scale + P.minX, by1 = (Y0 + H) / P.scale + P.minY;
      P.used.forEach(function (u) {
        var bb = P.box[u];
        if (bb[0] > bx1 || bb[2] < bx0 || bb[1] > by1 || bb[3] < by0) return;
        var inv = P.inv[u], im = P.imgs[u], xs = new Float32Array(n).fill(NaN), ys = new Float32Array(n), any = false;
        for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
          var pu = (X0 + x) / P.scale + P.minX, pv = (Y0 + y) / P.scale + P.minY, i = y * W + x;
          o.c = false;
          var ok = inv(pu, pv, o);
          if (o.c) { xs[i] = o.x; ys[i] = o.y; }
          if (!ok) continue;
          any = true;
          var f = feather(o.x, o.y, im.w, im.h);
          if (f > best[i]) { best[i] = f; who[i] = list.length; }
        }
        if (any) list.push({ u: u, xs: xs, ys: ys });
      });
      if (!list.length) continue;
      var lv = Math.min(LV, S.levelsFor(W, H));
      var acc = null, wsum = null;
      for (var li = 0; li < list.length; li++) {
        var L = list[li], im2 = P.imgs[L.u], g = P.gain[L.u], col = new Float32Array(n * 3), mask = new Float32Array(n), has = false, k;
        // colour, edge-extended (clamped) where the photo does not
        // reach, so the pyramids do not pull black in; the hard mask
        var fx0 = 0, fy0 = 0;
        for (k = 0; k < n; k++) if (L.xs[k] === L.xs[k]) { fx0 = L.xs[k]; fy0 = L.ys[k]; break; }
        for (var k = 0; k < n; k++) {
          var sx = L.xs[k], sy = L.ys[k];
          if (sx !== sx) { sx = fx0; sy = fy0; } else { fx0 = sx; fy0 = sy; }
          if (who[k] === li) { mask[k] = 1; has = true; }
          sample(im2, sx, sy, col, k * 3, g);
        }
        if (!has) continue;
        var Lp = S.lapPyr(col, W, H, 3, lv), Gm = S.gaussPyr(mask, W, H, 1, lv);
        if (!acc) {
          acc = Lp.map(function (q) { return new Float32Array(q.f.length); });
          wsum = Gm.map(function (q) { return new Float32Array(q.f.length); });
        }
        for (var l = 0; l < lv; l++) {
          var A = acc[l], lf = Lp[l].f, gf = Gm[l].f, Ws = wsum[l];
          for (k = 0; k < gf.length; k++) { var q = gf[k]; if (!q) continue; Ws[k] += q; A[k * 3] += q * lf[k * 3]; A[k * 3 + 1] += q * lf[k * 3 + 1]; A[k * 3 + 2] += q * lf[k * 3 + 2]; }
        }
      }
      if (!acc) continue;
      var Lr = [], Wl = W, Hl = H;
      for (l = 0; l < lv; l++) {
        var Af = acc[l], Wf = wsum[l];
        for (k = 0; k < Wf.length; k++) { var s = Wf[k]; if (s > 1e-8) { Af[k * 3] /= s; Af[k * 3 + 1] /= s; Af[k * 3 + 2] /= s; } }
        Lr.push({ f: Af, w: Wl, h: Hl }); Wl = Math.max(1, (Wl + 1) >> 1); Hl = Math.max(1, (Hl + 1) >> 1);
      }
      var Rc = lv > 1 ? S.collapse(Lr, 3) : Lr[0];
      for (var yy = 0; yy < ch; yy++) for (var xx = 0; xx < cw; xx++) {
        var si = (yy + MG) * W + xx + MG, di = ((ty + yy) * R.w + tx + xx) * 4;
        if (who[si] < 0) continue;
        out[di] = Rc.f[si * 3] * 255 + 0.5; out[di + 1] = Rc.f[si * 3 + 1] * 255 + 0.5; out[di + 2] = Rc.f[si * 3 + 2] * 255 + 0.5; out[di + 3] = 255;
      }
    }
    return { w: R.w, h: R.h, data: out, crop: R };
  }
  function sample(im, x, y, out, o, g) {
    var W = im.w, H = im.h, d = im.data;
    x = clamp(x, 0, W - 1); y = clamp(y, 0, H - 1);
    var x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < W ? x0 + 1 : x0, y1 = y0 + 1 < H ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
    var a = (y0 * W + x0) * 4, b = (y0 * W + x1) * 4, c = (y1 * W + x0) * 4, e = (y1 * W + x1) * 4;
    for (var ch = 0; ch < 3; ch++) {
      var v = (d[a + ch] + (d[b + ch] - d[a + ch]) * fx) * (1 - fy) + (d[c + ch] + (d[e + ch] - d[c + ch]) * fx) * fy;
      out[o + ch] = Math.min(1, v * g / 255);
    }
  }

  function job(a) {
    a = a || {};
    switch (a.cmd) {
      case "begin": return begin(a);
      case "add": if (!J) throw new Error("pano"); return add(a);
      case "solve": if (!J) throw new Error("pano"); return solveJob();
      case "render": if (!J) throw new Error("pano"); var r = render(a); J = null; return r;
      case "cancel": J = null; return true;
    }
    throw new Error("pano");
  }

  var API = { job: job, shrinkGray: shrinkGray, harris: harris, features: features, match: match, homography: homography, ransacH: ransacH,
              apply3: apply3, inv3: inv3, mul3: mul3, focalFromH: focalFromH, toCyl: toCyl, fromCyl: fromCyl, globalSim: globalSim,
              gains: gains, largestRect: largestRect };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else { root.PhotoLab = root.PhotoLab || {}; root.PhotoLab.pano = API; }
})(typeof self !== "undefined" ? self : this);
