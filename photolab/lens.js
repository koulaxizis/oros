// ============================================================
// orOS Photo Lab — lens correction (LENS-1, v1.0.0, no DOM)
// Undoes what a lens does to a picture: distortion (barrel,
// pincushion), lateral chromatic aberration (colour fringes towards
// the corners) and vignetting (dark corners), from a lens profile of
// the Lensfun database or from manual sliders.
//
// The profiles are the Lensfun database (CC BY-SA 3.0, the Lensfun
// contributors), turned into one JSON by oros-models-large
// tools/lensfun_db.py:
//   { v: 1, mounts: { name: [compatible mounts] },
//     cams: [[maker, model, mount, crop]],
//     lenses: [{ m, n, mt: [mounts], c: crop, a?: aspect, t?: type,
//                d: [[focal, "p", a, b, c (, realFocal)] | [f, "3", k1] | [f, "5", k1, k2]],
//                tc: [[f, "l", kr, kb] | [f, "3", vr, cr, br, vb, cb, bb]],
//                v: [[focal, aperture, k1, k2, k3]] }] }
// The models and their units are Lensfun's (libs/lensfun, own code
// here, no Lensfun code):
//   - distortion and TCA in Hugin units: r = 1 is half the shorter
//     side of the calibration sensor (crop c, aspect a, default 1.5);
//     ptlens r_d = r (a r³ + b r² + c r + 1 − a − b − c),
//     poly3 r_d = r (1 − k1 + k1 r²), poly5 r_d = r (1 + k1 r² + k2 r⁴),
//     with r taken over d = 1 − a − b − c (poly3: 1 − k1) so the
//     middle keeps its size (Lensfun's rescaling);
//     TCA linear r = k r, poly3 r_d = r (b r² + c r + v), per channel;
//   - vignetting "pa": r = 1 at the corner of the calibration sensor,
//     the light is multiplied by 1 + k1 r² + k2 r⁴ + k3 r⁶; it is
//     undone in linear light.
// Coefficients between two calibrated focal lengths are interpolated
// as Lensfun does (Hermite spline over the neighbours, terms scaled
// by the focal length); vignetting by inverse distance weighting
// (power 3.5) over focal length and aperture.
//
//   norm(s) → words           Lensfun's fuzzy words (lower case,
//                             numbers whole, lone punctuation and "f" out)
//   findCamera(db, make, model) → cam row | null
//   findLenses(db, cam, lensMake, lensModel) → [{ lens, score }]
//   search(db, query, cam, max) → [lens]  words of the query in maker + name
//   forMount(db, cam) → [lens]            lenses for the camera's mount
//   imageCrop(exif, cam, lens) → crop factor of the picture
//   profile(lens, focal, aperture) → { crop, aspect, dist, tca, vig } | null
//   plan(w, h, o) → the mapping (used by apply, tested on its own)
//   apply(img, o) → img'      { w, h, data RGBA } → a new image
//     o = { prof, crop,               a profile and the picture's crop
//           dAmt 0..200 (100), vAmt 0..200 (100), tca true,
//           md, mv, mr, mb −100..100 (manual distortion, vignetting,
//           red / blue fringe), fill true (enlarge so no empty edge) }
//
// UMD: module.exports in Node (tests), window.PhotoLab.lens in the app.
// ============================================================
(function (root) {
  "use strict";

  var DIAG = Math.sqrt(36 * 36 + 24 * 24);

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function num(v, lo, hi, d) { v = Number(v); return isFinite(v) ? clamp(v, lo, hi) : d; }
  function low(s) { return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, " ").trim(); }

  // ---------- Lensfun's fuzzy words ----------
  function isDigit(c) { return c >= "0" && c <= "9"; }
  function isSpace(c) { return /\s/.test(c); }
  function isPunct(c) { return /[!-\/:-@\[-`{-~]/.test(c); }
  function norm(s) {
    s = String(s == null ? "" : s);
    var out = [], i = 0, n = s.length;
    while (i < n) {
      while (i < n && isSpace(s[i])) i++;
      if (i >= n) break;
      var start = i++, strip = 0;
      if (isDigit(s[start])) {
        while (i < n && (isDigit(s[i]) || s[i] === ".")) i++;
        if (i - start >= 2 && s[i - 2] === "." && s[i - 1] === "0") strip = 2;
      } else if (isPunct(s[start])) {
        while (i < n && isPunct(s[i])) i++;
      } else {
        while (i < n && !isSpace(s[i]) && !isDigit(s[i]) && !isPunct(s[i])) i++;
      }
      if (i - start === 1 && (isPunct(s[start]) || s[start].toLowerCase() === "f") && s[start] !== "*" && s[start] !== "+") continue;
      out.push(s.slice(start, i - strip).toLowerCase());
    }
    return out;
  }
  // Every word of the pattern in the name (as Lensfun's strict search):
  // 0, else 200 × matched / (pattern words + name words).
  function fuzzy(pw, name) {
    var nw = norm(name), left = nw.slice(), hit = 0;
    if (!pw.length || !nw.length) return 0;
    for (var i = 0; i < pw.length; i++) {
      var j = left.indexOf(pw[i]);
      if (j < 0) return 0;
      left.splice(j, 1);
      hit++;
    }
    return Math.floor(hit * 200 / (pw.length + nw.length));
  }

  // ---------- cameras and lenses ----------
  function squash(s) { return low(s).replace(/[\s_-]+/g, ""); }
  function findCamera(db, make, model) {
    if (!db || !db.cams || !model) return null;
    var mk = squash(make), md = squash(model), best = null;
    for (var i = 0; i < db.cams.length; i++) {
      var c = db.cams[i];
      if (squash(c[1]) !== md) continue;
      if (squash(c[0]) === mk) return c;
      if (!best && mk && (squash(c[0]).indexOf(mk) === 0 || mk.indexOf(squash(c[0])) === 0)) best = c;
    }
    return best;
  }
  function mountsOf(db, cam) {
    if (!cam || !cam[2]) return null;
    var list = [cam[2]];
    ((db && db.mounts && db.mounts[cam[2]]) || []).forEach(function (m) { if (list.indexOf(m) < 0) list.push(m); });
    return list;
  }
  // Lensfun's MatchScore, without the focal range guesses.
  function cropScore(cam, lens) {
    if (!cam) return 0;
    var cc = cam[3], lc = lens.c || 1;
    if (cc > 0.01 && cc < lc * 0.96) return -1;
    if (cc >= lc * 1.41) return 2;
    if (cc >= lc * 1.31) return 4;
    if (cc >= lc * 1.21) return 6;
    if (cc >= lc * 1.11) return 8;
    if (cc >= lc * 1.01) return 10;
    if (cc >= lc) return 5;
    return 3;
  }
  function mountScore(db, cam, lens) {
    var ms = mountsOf(db, cam);
    if (!ms || !lens.mt || !lens.mt.length) return 0;
    if (lens.mt.indexOf(cam[2]) >= 0) return 10;
    for (var i = 1; i < ms.length; i++) if (lens.mt.indexOf(ms[i]) >= 0) return 9;
    return -1;
  }
  function findLenses(db, cam, lensMake, lensModel) {
    if (!db || !db.lenses) return [];
    var pw = norm(lensModel), out = [];
    if (!pw.length) return [];
    var mk = low(lensMake);
    db.lenses.forEach(function (L) {
      var cs = cropScore(cam, L);
      if (cs < 0) return;
      var mt = mountScore(db, cam, L);
      if (mt < 0) return;
      var s = cs + mt;
      if (mk && L.m) {
        var lm = low(L.m);
        if (lm !== mk && lm.indexOf(mk) !== 0 && mk.indexOf(lm) !== 0) return;
        s += 10;
      }
      var f = fuzzy(pw, L.n);
      if (!f) f = fuzzy(pw, L.m + " " + L.n);
      if (!f) return;
      s += Math.max(1, Math.floor(f * 4 / 10));
      out.push({ lens: L, score: s });
    });
    out.sort(function (a, b) { return b.score - a.score || name(a.lens).localeCompare(name(b.lens)); });
    return out;
  }
  function plain(s) { return low(s).normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function name(L) {
    var n = L.n || "", m = L.m || "";
    return m && plain(n).indexOf(plain(m)) < 0 ? m + " " + n : n;
  }
  function fits(db, cam, L) { return cropScore(cam, L) >= 0 && mountScore(db, cam, L) >= 0; }
  // A typed search: every word of the query starts a word of maker + name.
  function search(db, query, cam, max) {
    if (!db || !db.lenses) return [];
    var q = low(query).split(/[^\p{L}\p{N}.]+/u).filter(Boolean), out = [];
    max = max || 50;
    for (var i = 0; i < db.lenses.length && out.length < max; i++) {
      var L = db.lenses[i];
      if (cam && !fits(db, cam, L)) continue;
      var hay = " " + low(L.m + " " + L.n).replace(/[^\p{L}\p{N}.]+/gu, " ") + " ";
      if (q.every(function (w) { return hay.indexOf(" " + w) >= 0; })) out.push(L);
    }
    return out;
  }
  function forMount(db, cam) {
    if (!db || !db.lenses || !cam) return [];
    return db.lenses.filter(function (L) { return mountScore(db, cam, L) > 0 && cropScore(cam, L) >= 0; });
  }
  function imageCrop(exif, cam, lens) {
    var f = exif && +exif.focal, f35 = exif && +exif.f35;
    if (f > 0 && f35 > 0 && f35 >= f * 0.9) return f35 / f;
    if (cam && cam[3] > 0) return cam[3];
    return lens && lens.c > 0 ? lens.c : 1;
  }

  // ---------- interpolation (Lensfun lens.cpp) ----------
  function hermite(y1, y2, y3, y4, t) {
    var tg2 = y1 === null ? y3 - y2 : (y3 - y1) * 0.5;
    var tg3 = y4 === null ? y3 - y2 : (y4 - y2) * 0.5;
    var t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y2 + (t3 - 2 * t2 + t) * tg2 + (-2 * t3 + 3 * t2) * y3 + (t3 - t2) * tg3;
  }
  // rows: [[focal, model, terms...]] of one model; scaled(i) says
  // whether term i is multiplied by the focal length first.
  function spline(rows, focal, first, scaled) {
    var model = null, list = [];
    rows.forEach(function (r) {
      if (model === null) model = r[1];
      if (r[1] === model) list.push(r);
    });
    if (!list.length) return null;
    var lo = [], hi = [];
    for (var i = 0; i < list.length; i++) {
      var df = focal - list[i][0];
      if (df === 0) return { m: model, t: list[i].slice(first) };
      (df > 0 ? lo : hi).push(list[i]);
    }
    lo.sort(function (a, b) { return b[0] - a[0]; });
    hi.sort(function (a, b) { return a[0] - b[0]; });
    if (!lo.length || !hi.length) return { m: model, t: (lo[0] || hi[0]).slice(first) };
    var p0 = lo[1] || null, p1 = lo[0], p2 = hi[0], p3 = hi[1] || null;
    var t = (focal - p1[0]) / (p2[0] - p1[0]), n = p1.length - first, out = [];
    for (var k = 0; k < n; k++) {
      var sc = function (r) { return r ? (scaled(k) ? r[0] : 1) : 1; };
      var v = function (r) { return r ? r[first + k] * sc(r) : null; };
      out.push(hermite(v(p0), v(p1), v(p2), v(p3), t) / (scaled(k) ? focal : 1));
    }
    return { m: model, t: out };
  }
  function vignetting(lens, focal, aperture) {
    var rows = lens.v;
    if (!rows || !rows.length) return null;
    var fmin = Infinity, fmax = -Infinity;
    (lens.d || []).concat(lens.tc || [], rows).forEach(function (r) { fmin = Math.min(fmin, r[0]); fmax = Math.max(fmax, r[0]); });
    var df = fmax - fmin, sum = 0, acc = [0, 0, 0], near = Infinity;
    function nf(f) { return df ? (f - fmin) / df : f - fmin; }
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var d = Math.sqrt(Math.pow(nf(r[0]) - nf(focal), 2) + Math.pow(4 / r[1] - 4 / aperture, 2));
      if (d < 0.0001) return [r[2], r[3], r[4]];
      near = Math.min(near, d);
      var w = 1 / Math.pow(d, 3.5);
      for (var k = 0; k < 3; k++) acc[k] += w * r[2 + k];
      sum += w;
    }
    if (near > 1 || !sum) return null;
    return [acc[0] / sum, acc[1] / sum, acc[2] / sum];
  }
  function lensFocals(lens) {
    var f = [];
    (lens.d || []).concat(lens.tc || [], lens.v || []).forEach(function (r) { if (f.indexOf(r[0]) < 0) f.push(r[0]); });
    return f.sort(function (a, b) { return a - b; });
  }
  function profile(lens, focal, aperture) {
    if (!lens) return null;
    var fs = lensFocals(lens);
    if (!fs.length) return null;
    focal = +focal > 0 ? +focal : fs[0];
    aperture = +aperture > 0 ? +aperture : 0;
    var d = lens.d && lens.d.length ? spline(lens.d.map(function (r) { return r.slice(0, r[1] === "p" ? 5 : r[1] === "5" ? 4 : 3); }), focal, 2, function () { return true; }) : null;
    var tc = lens.tc && lens.tc.length ? spline(lens.tc, focal, 2, function (k) {
      // linear: none; poly3 (vr, cr, br, vb, cb, bb): the v terms are not scaled
      return !(k === 0 || k === 3);
    }) : null;
    if (tc && tc.m === "l") tc = spline(lens.tc, focal, 2, function () { return false; });
    var vg = aperture ? vignetting(lens, focal, aperture) : null;
    return { crop: lens.c > 0 ? lens.c : 1, aspect: lens.a > 0 ? lens.a : 1.5, focal: focal, aperture: aperture,
             dist: d, tca: tc, vig: vg };
  }

  // ---------- the mapping ----------
  // Distortion as a factor: r_src = r × g(r), r in Hugin units of the
  // corrected picture.
  function distFn(dist) {
    if (!dist) return null;
    var t = dist.t;
    if (dist.m === "p") {
      var a = t[0], b = t[1], c = t[2], d = 1 - a - b - c;
      if (!(Math.abs(d) > 1e-6)) return null;
      return function (r) { var q = r / d; return (a * q * q * q + b * q * q + c * q + d) / d; };
    }
    if (dist.m === "3") {
      var k = t[0], d3 = 1 - k;
      if (!(Math.abs(d3) > 1e-6)) return null;
      return function (r) { var q = r / d3; return (1 - k + k * q * q) / d3; };
    }
    if (dist.m === "5") {
      var k1 = t[0], k2 = t[1];
      return function (r) { var r2 = r * r; return 1 + k1 * r2 + k2 * r2 * r2; };
    }
    return null;
  }
  // TCA: the red and blue factors at r (Hugin units, distorted).
  function tcaFn(tca) {
    if (!tca) return null;
    var t = tca.t;
    if (tca.m === "l") {
      var kr = t[0] || 1, kb = t[1] || 1;
      return function () { return [kr, kb]; };
    }
    if (tca.m === "3") {
      return function (r) { return [t[2] * r * r + t[1] * r + t[0], t[5] * r * r + t[4] * r + t[3]]; };
    }
    return null;
  }
  function plan(w, h, o) {
    o = o || {};
    var prof = o.prof || null, crop = +o.crop > 0 ? +o.crop : (prof ? prof.crop : 1);
    var W = Math.max(1, w), H = Math.max(1, h), diag = Math.sqrt(W * W + H * H);
    var kd, kv;
    if (prof) {
      kd = 2 * prof.crop * Math.sqrt(prof.aspect * prof.aspect + 1) / (crop * diag);
      kv = 2 * prof.crop / (crop * diag);
    } else {
      kd = 2 / Math.min(W, H);
      kv = 2 / diag;
    }
    var ds = num(o.dAmt, 0, 200, 100) / 100, vs = num(o.vAmt, 0, 200, 100) / 100;
    var pd = prof && ds ? distFn(prof.dist) : null;
    var pt = prof && o.tca !== false ? tcaFn(prof.tca) : null;
    var pv = prof && vs && prof.vig ? prof.vig : null;
    var km = -num(o.md, -100, 100, 0) / 100 * 0.15;           // + straightens barrel
    var am = num(o.mv, -100, 100, 0) / 100;                    // + lightens the corners
    var mr = 1 + num(o.mr, -100, 100, 0) / 100 * 0.004, mb = 1 + num(o.mb, -100, 100, 0) / 100 * 0.004;
    var kvm = 2 / diag;
    function g(r) {
      var gm = km ? 1 + km * r * r : 1, r2 = r * gm, gp = 1;
      if (pd) { gp = pd(r2); gp = 1 + ds * (gp - 1); }
      return gm * gp;
    }
    var geom = !!(pd || km);
    var tcaOn = !!(pt || mr !== 1 || mb !== 1);
    function chan(r) {
      var f = pt ? pt(r) : [1, 1];
      return [f[0] * mr, f[1] * mb];
    }
    function gain(rv, rm) {
      var v = 1;
      if (pv) {
        var q = rv * rv, m = 1 + pv[0] * q + pv[1] * q * q + pv[2] * q * q * q;
        v = m > 0.05 ? Math.pow(1 / m, vs) : Math.pow(20, vs);
      }
      if (am) v *= Math.max(0, 1 + am * rm * rm);
      return v;
    }
    var vigOn = !!(pv || am);
    // Fill: the smallest enlargement that leaves no empty edge (8 points
    // of the border, as Lensfun's GetAutoScale).
    var scale = 1;
    if (o.fill !== false && (geom || tcaOn)) {
      scale = 0;
      var cx = (W - 1) / 2, cy = (H - 1) / 2, pts = [cx, cy, Math.sqrt(cx * cx + cy * cy)];
      pts.forEach(function (b) {
        if (!(b > 0)) return;
        var B = b * kd, lo = 0, hi = B * 4;
        function src(u) {
          var s = u * g(u);
          if (tcaOn) { var c = chan(s); s *= Math.max(c[0], c[1], 1); }
          return s;
        }
        if (src(hi) < B) { scale = Math.max(scale, 0.25); return; }
        for (var it = 0; it < 60; it++) { var mid = (lo + hi) / 2; if (src(mid) < B) lo = mid; else hi = mid; }
        if (lo > 0) scale = Math.max(scale, B / lo);
        else scale = Math.max(scale, 4);
      });
      scale = scale ? clamp(scale * 1.001, 0.25, 4) : 1;
    }
    return { w: W, h: H, kd: kd, kv: kv, kvm: kvm, scale: scale, g: g, geom: geom, tca: tcaOn, chan: chan, gain: gain, vig: vigOn };
  }

  // sRGB ↔ linear tables (vignetting is light, so it is undone in linear).
  var TO_LIN = null, TO_SRGB = null;
  function tables() {
    if (TO_LIN) return;
    TO_LIN = new Float32Array(1025);
    for (var i = 0; i <= 1024; i++) {
      var c = i / 1024;
      TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    TO_SRGB = new Uint8ClampedArray(4097);
    for (var j = 0; j <= 4096; j++) {
      var l = j / 4096;
      TO_SRGB[j] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055));
    }
  }
  function lin(v) { var x = v * 4.015686; var i = x | 0; return i >= 1024 ? TO_LIN[1024] : TO_LIN[i] + (TO_LIN[i + 1] - TO_LIN[i]) * (x - i); }
  function srgb(l) { if (l <= 0) return 0; if (l >= 1) return 255; return TO_SRGB[Math.round(l * 4096)]; }

  function apply(img, o) {
    var w = img.w, h = img.h, src = img.data, out = new Uint8ClampedArray(w * h * 4);
    var P = plan(w, h, o), cx = (w - 1) / 2, cy = (h - 1) / 2, inv = 1 / P.scale;
    if (P.vig) tables();
    function sample(x, y, c) {
      if (x < -0.5 || y < -0.5 || x > w - 0.5 || y > h - 0.5) return -1;
      x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1);
      var x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
      var a = src[(y0 * w + x0) * 4 + c], b = src[(y0 * w + x1) * 4 + c], d = src[(y1 * w + x0) * 4 + c], e = src[(y1 * w + x1) * 4 + c];
      return (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
    }
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var dx = (x - cx) * inv, dy = (y - cy) * inv, o4 = (y * w + x) * 4;
        var r = Math.sqrt(dx * dx + dy * dy) * P.kd, f = P.geom ? P.g(r) : 1;
        var gx = cx + dx * f, gy = cy + dy * f;
        var G = sample(gx, gy, 1);
        if (G < 0) continue;
        var A = sample(gx, gy, 3), R, B;
        if (P.tca) {
          var ch = P.chan(r * f);
          R = sample(cx + dx * f * ch[0], cy + dy * f * ch[0], 0);
          B = sample(cx + dx * f * ch[1], cy + dy * f * ch[1], 2);
          if (R < 0) R = sample(gx, gy, 0);
          if (B < 0) B = sample(gx, gy, 2);
        } else {
          R = sample(gx, gy, 0); B = sample(gx, gy, 2);
        }
        if (P.vig) {
          var ex = gx - cx, ey = gy - cy, rr = Math.sqrt(ex * ex + ey * ey);
          var k = P.gain(rr * P.kv, rr * P.kvm);
          out[o4] = srgb(lin(R) * k); out[o4 + 1] = srgb(lin(G) * k); out[o4 + 2] = srgb(lin(B) * k);
        } else {
          out[o4] = R; out[o4 + 1] = G; out[o4 + 2] = B;
        }
        out[o4 + 3] = A;
      }
    }
    return { w: w, h: h, data: out };
  }
  // Whether the options change anything at all.
  function active(o) {
    o = o || {};
    var p = o.prof;
    var prof = p && ((p.dist && num(o.dAmt, 0, 200, 100)) || (p.tca && o.tca !== false) || (p.vig && num(o.vAmt, 0, 200, 100)));
    return !!(prof || +o.md || +o.mv || +o.mr || +o.mb);
  }

  var API = { norm: norm, fuzzy: fuzzy, findCamera: findCamera, findLenses: findLenses, search: search, forMount: forMount,
              name: name, imageCrop: imageCrop, profile: profile, focals: lensFocals, plan: plan, apply: apply, active: active,
              hermite: hermite };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else { root.PhotoLab = root.PhotoLab || {}; root.PhotoLab.lens = API; }
})(typeof self !== "undefined" ? self : this);
