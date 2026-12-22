// ============================================================
// orOS — audioviz.js: the audio visualizer (VIS-1, Π21, Chris
// 2026-12-22 «Ναι, Studio και Μουσική»).
// ------------------------------------------------------------
// A full-window picture that follows the sound, opened from Studio
// (Views › Visualizer, from the master output) and from the Music
// player's Now playing. The sound is only read (an AnalyserNode's
// arrays), never changed. The app owns the sound; the kit owns the
// window, the drawing and the controls:
//
//   <script src="../audioviz.js"></script>     (or loaded on first use)
//   var w = OrosAudioViz.open({
//     lang:    "en" | "el",
//     source:  function () { return { live, f, w, rate } | null },
//              // f = byte frequency bins, w = byte time-domain samples
//              // (OrosAudioViz.fromAnalyser(node) makes one)
//     playing: function () { return bool },
//     title:   function () { return "song" }, sub: function () { return "artist" },
//     toggle:  function () {},       // optional: a play / pause button
//     accent:  function () { return "#rrggbb" },   // optional
//     onClose: function () {}
//   });
//   w.paint() after a player change; w.close().
//
// Modes bars / wave / circle / particles. Controls (device-local,
// localStorage "oros-audioviz", shared by Studio and Music):
//   React    0..100  how strongly it follows the level and the beat
//   Chaos    0..100  random drift (wobble, scatter, slow colour drift)
//   Trails   0..100  how long the picture fades (0 = cleared each frame)
//   Symmetry 1, 2, 4, 8 mirrored copies around the centre
//   Colours  accent (the orOS accent) / sunset / ocean / forest / mono
//
// Photosensitivity (WCAG 2.3.1): the background never flashes more
// than 3 times a second (flashGate: at least 334 ms between two beat
// glows), a glow stays under 0.22 alpha over a near-black background,
// colours are never white (lightness <= 66 %), alpha <= 0.9, colours
// drift at most 12 degrees a second. Reduce motion (the system's or
// orOS's own, data-oros-motion) shows a calm bar meter instead: no
// mode, no trails, no glow, updated 8 times a second with slow levels.
// At most 30 frames a second, nothing while the page is hidden,
// canvas at devicePixelRatio <= 1.5 and <= 2.4 M pixels.
// "Save picture" saves the current frame as a PNG (no video).
// Nothing is sent anywhere. The pure part runs in Node:
// tests/audioviz.test.js.
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var KEY = "oros-audioviz";
  var MODES = ["bars", "wave", "circle", "particles"];
  var SYMS = [1, 2, 4, 8];
  var PALS = ["accent", "sunset", "ocean", "forest", "mono"];
  var FLASH_GAP = 334;          // ms between two glows: at most 3 a second
  var GLOW_MAX = 0.22;
  var L_MAX = 66;               // lightness cap (%): never white
  var HUE_RATE = 12;            // degrees a second at most
  var FPS_GAP = 1000 / 30, CALM_GAP = 125;
  var BG = "#07070c";

  var STR = {
    en: {
      title: "Visualizer", close: "Close", mode: "Mode",
      bars: "Bars", wave: "Wave", circle: "Circle", particles: "Particles",
      react: "React", chaos: "Chaos", trails: "Trails", sym: "Symmetry", pal: "Colours",
      symN: "{n}×", symOff: "None",
      accent: "orOS accent", sunset: "Sunset", ocean: "Ocean", forest: "Forest", mono: "Mono",
      full: "Full screen", back: "Show the controls", save: "Save picture", saved: "Picture saved: {f}",
      play: "Play", pause: "Pause",
      calm: "Reduce motion is on: a calm level meter instead of the moving picture.",
      quiet: "Nothing is playing. Press Play and the picture follows the sound.",
      noRead: "This sound cannot be read (a stream from a site that does not allow it): the picture moves on its own.",
      ctrl: "Visualizer controls"
    },
    el: {
      title: "Οπτικοποίηση", close: "Κλείσιμο", mode: "Μορφή",
      bars: "Μπάρες", wave: "Κύμα", circle: "Κύκλος", particles: "Σωματίδια",
      react: "Αντίδραση", chaos: "Χάος", trails: "Ίχνη", sym: "Συμμετρία", pal: "Χρώματα",
      symN: "{n}×", symOff: "Καμία",
      accent: "Χρώμα orOS", sunset: "Ηλιοβασίλεμα", ocean: "Ωκεανός", forest: "Δάσος", mono: "Μονόχρωμο",
      full: "Πλήρης οθόνη", back: "Εμφάνιση χειριστηρίων", save: "Αποθήκευση εικόνας", saved: "Η εικόνα αποθηκεύτηκε: {f}",
      play: "Αναπαραγωγή", pause: "Παύση",
      calm: "Οι μειωμένες κινήσεις είναι ενεργές: ένας ήρεμος μετρητής στάθμης αντί για την κινούμενη εικόνα.",
      quiet: "Δεν παίζει τίποτα. Πάτησε Αναπαραγωγή και η εικόνα ακολουθεί τον ήχο.",
      noRead: "Αυτός ο ήχος δεν διαβάζεται (ροή από ιστότοπο που δεν το επιτρέπει): η εικόνα κινείται μόνη της.",
      ctrl: "Χειριστήρια οπτικοποίησης"
    }
  };
  function lang2(l) { l = String(l || "").slice(0, 2).toLowerCase(); return STR[l] ? l : "en"; }
  function label(k, l, vars) {
    var s = STR[lang2(l)][k];
    if (s == null) s = STR.en[k] != null ? STR.en[k] : k;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, n) { return vars[n] != null ? String(vars[n]) : m; });
    return s;
  }

  // ---------- Pure part ----------
  function clampInt(v, a, b, d) { v = Math.round(+v); return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; }
  function normOpts(o) {
    o = o && typeof o === "object" ? o : {};
    return {
      mode: MODES.indexOf(o.mode) >= 0 ? o.mode : "bars",
      react: clampInt(o.react, 0, 100, 60),
      chaos: clampInt(o.chaos, 0, 100, 20),
      trails: clampInt(o.trails, 0, 100, 35),
      sym: SYMS.indexOf(+o.sym) >= 0 ? +o.sym : 1,
      pal: PALS.indexOf(o.pal) >= 0 ? o.pal : "accent"
    };
  }
  // A beat glow may start only FLASH_GAP after the last one.
  function flashGate(s, t) {
    s = s || { last: -1e9 };
    if (t - s.last >= FLASH_GAP) return { s: { last: t }, ok: true };
    return { s: s, ok: false };
  }
  // n log-spaced bands (40 Hz .. 16 kHz) from byte bins, 0..1 each.
  function bands(f, n, rate) {
    var out = [];
    n = Math.max(1, n | 0);
    if (!f || !f.length) { for (var z = 0; z < n; z++) out.push(0); return out; }
    var hz = (rate || 48000) / 2 / f.length, lo = 40, hi = Math.min(16000, (rate || 48000) / 2);
    for (var i = 0; i < n; i++) {
      var a = lo * Math.pow(hi / lo, i / n), b = lo * Math.pow(hi / lo, (i + 1) / n);
      var i0 = Math.max(0, Math.floor(a / hz)), i1 = Math.max(i0 + 1, Math.min(f.length, Math.ceil(b / hz)));
      var m = 0;
      for (var j = i0; j < i1; j++) if (f[j] > m) m = f[j];
      out.push(m / 255);
    }
    return out;
  }
  function level(f) {
    if (!f || !f.length) return 0;
    var s = 0;
    for (var i = 0; i < f.length; i++) s += f[i];
    return Math.min(1, s / f.length / 160);
  }
  // Bass onset: a rise of the bass well above its recent rises. React
  // lowers the bar (0 = hardly any beats, 100 = many), never under 200 ms.
  function beat(s, x, t, react) {
    s = s || { prev: x, mean: 0, sd: 0.05, last: -1e9 };
    var d = Math.max(0, x - s.prev);
    var k = 2.6 - 1.6 * Math.max(0, Math.min(1, (react == null ? 60 : react) / 100));
    var hit = d > Math.max(0.05, s.mean + k * s.sd) && x > 0.25 && t - s.last >= 200;
    var mean = s.mean * 0.94 + d * 0.06;
    var sd = Math.sqrt(s.sd * s.sd * 0.94 + (d - mean) * (d - mean) * 0.06);
    return { s: { prev: x, mean: mean, sd: Math.max(0.01, sd), last: hit ? t : s.last }, hit: hit };
  }
  function smooth(prev, next, up, down) { return prev + (next - prev) * (next > prev ? up : down); }
  function hexRgb(c) {
    c = String(c || "").trim();
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    if (!m) {
      var r = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(c);
      return r ? [+r[1], +r[2], +r[3]] : null;
    }
    var h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function hue(rgb) {
    if (!rgb) return 210;
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!d) return 210;
    var h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return Math.round((h * 60 + 360) % 360);
  }
  // Three [h, s, l] colours; lightness never over L_MAX.
  function palette(name, accent) {
    var P = {
      sunset: [[340, 80, 58], [18, 90, 58], [44, 95, 60]],
      ocean: [[200, 85, 55], [180, 70, 50], [235, 70, 62]],
      forest: [[140, 55, 45], [95, 55, 50], [60, 60, 55]],
      mono: [[220, 8, 66], [220, 6, 52], [220, 5, 40]]
    };
    var p = P[name];
    if (!p) { var h = hue(hexRgb(accent)); p = [[h, 80, 58], [(h + 30) % 360, 75, 60], [(h + 330) % 360, 70, 52]]; }
    return p.map(function (c) { return [c[0], c[1], Math.min(L_MAX, c[2])]; });
  }
  function hsla(c, dh, a) {
    return "hsla(" + Math.round((c[0] + (dh || 0) + 360) % 360) + "," + c[1] + "%," + Math.min(L_MAX, c[2]) + "%," + Math.max(0, Math.min(0.9, a)).toFixed(3) + ")";
  }
  // Trails 0..100 → how much of the last frame is covered each frame.
  function fadeAlpha(trails) { return Math.max(0.08, 1 - Math.max(0, Math.min(100, trails)) * 0.0092); }
  function fit(w, h, dpr) {
    var r = Math.max(1, Math.min(1.5, dpr || 1));
    var px = w * h * r * r;
    if (px > 2.4e6) r = Math.max(0.5, Math.sqrt(2.4e6 / (w * h)));
    return { w: Math.max(1, Math.round(w * r)), h: Math.max(1, Math.round(h * r)), r: r };
  }
  function fileName(d) {
    d = d || new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return "visualizer-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + ".png";
  }
  // A small deterministic noise for the chaos drift.
  function drift(t, i) { return Math.sin(t * 0.0011 + i * 1.7) * 0.6 + Math.sin(t * 0.0023 + i * 0.37) * 0.4; }
  function reducedMotion(doc) {
    try { if (doc.documentElement.hasAttribute("data-oros-motion")) return true; } catch (e) {}
    try { return !!doc.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
  }
  function loadOpts() { try { return normOpts(JSON.parse(root.localStorage.getItem(KEY) || "null")); } catch (e) { return normOpts(null); } }
  function saveOpts(o) { try { root.localStorage.setItem(KEY, JSON.stringify(normOpts(o))); } catch (e) {} }
  // A source() from an AnalyserNode (any realm): byte arrays, read on demand.
  function fromAnalyser(an, live) {
    var f = null, w = null;
    return function () {
      if (!an) return null;
      try {
        if (!f || f.length !== an.frequencyBinCount) { f = new Uint8Array(an.frequencyBinCount); w = new Uint8Array(an.fftSize); }
        an.getByteFrequencyData(f); an.getByteTimeDomainData(w);
        return { live: live ? !!live() : true, f: f, w: w, rate: an.context ? an.context.sampleRate : 48000 };
      } catch (e) { return null; }
    };
  }

  // ---------- Drawing ----------
  // Each mode draws one copy centred on (0, 0) in a box of W × H; the
  // symmetry draws it `sym` times, turned and every second one mirrored.
  function drawBars(g, W, H, L, pal, t, o, dh) {
    var n = L.b.length, w = W / n, k = 0.35 + o.react / 100 * 0.75;
    for (var i = 0; i < n; i++) {
      var v = L.b[i] * (1 + L.p * 0.25 * o.react / 100);
      if (o.chaos) v *= 1 + drift(t, i) * o.chaos / 260;
      var h = Math.max(2, Math.min(1, v) * H * 0.46 * k);
      g.fillStyle = hsla(pal[i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2], dh + i * 0.8, 0.55 + 0.35 * Math.min(1, v));
      g.fillRect(-W / 2 + i * w + w * 0.12, H / 2 - h, w * 0.76, h);
    }
  }
  function drawWave(g, W, H, L, pal, t, o, dh) {
    var w = L.w, n = w ? w.length : 0;
    g.lineWidth = Math.max(1.5, Math.min(W, H) * (0.004 + L.p * 0.003));
    g.lineJoin = "round";
    for (var pass = 0; pass < 2; pass++) {
      g.strokeStyle = hsla(pal[pass], dh, pass ? 0.45 : 0.85);
      g.beginPath();
      var steps = 160, amp = H * 0.38 * (0.3 + o.react / 100 * 0.9);
      for (var s = 0; s <= steps; s++) {
        var x = -W / 2 + W * s / steps;
        var v = n ? (w[Math.min(n - 1, Math.floor(s / steps * (n - 1)))] - 128) / 128 : 0;
        var y = -v * amp * (pass ? 0.6 : 1);
        if (o.chaos) y += drift(t, s * 0.05 + pass) * H * 0.05 * o.chaos / 100;
        if (s) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    }
  }
  function drawCircle(g, W, H, L, pal, t, o, dh) {
    var m = Math.min(W, H), n = L.b.length;
    var r0 = m * (0.16 + L.lv * 0.05 * o.react / 100 + L.p * 0.03 * o.react / 100);
    g.lineCap = "round";
    g.lineWidth = Math.max(2, m * Math.PI * 2 * 0.16 / n * 0.42);
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2 - Math.PI / 2 + (o.chaos ? drift(t, 1) * 0.3 * o.chaos / 100 : 0);
      var v = Math.min(1, L.b[i] * (0.5 + o.react / 100));
      var len = m * 0.02 + v * m * 0.24;
      if (o.chaos) len *= 1 + drift(t, i) * o.chaos / 300;
      g.strokeStyle = hsla(pal[i % 3], dh + i * 1.5, 0.5 + 0.4 * v);
      g.beginPath();
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      g.lineTo(Math.cos(a) * (r0 + len), Math.sin(a) * (r0 + len));
      g.stroke();
    }
    g.strokeStyle = hsla(pal[0], dh, 0.6);
    g.lineWidth = Math.max(1.5, m * 0.004);
    g.beginPath(); g.arc(0, 0, r0 * 0.92, 0, Math.PI * 2); g.stroke();
  }
  function drawParticles(g, W, H, L, pal, t, o, dh, st, dt) {
    var m = Math.min(W, H), P = st.pts || (st.pts = []);
    var spawn = Math.round((L.lv * 6 + (L.hit ? 14 : 0)) * (0.3 + o.react / 100));
    for (var k = 0; k < spawn && P.length < 180; k++) {
      var a = Math.random() * Math.PI * 2, sp = m * (0.0004 + Math.random() * 0.0009) * (0.6 + L.lv + L.p * 0.6);
      P.push({ x: 0, y: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, c: k % 3, s: m * (0.004 + Math.random() * 0.008) * (0.6 + L.hi) });
    }
    var ch = o.chaos / 100;
    for (var i = P.length - 1; i >= 0; i--) {
      var p = P[i];
      if (ch) { p.vx += (Math.random() - 0.5) * m * 0.00004 * ch * dt; p.vy += (Math.random() - 0.5) * m * 0.00004 * ch * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.life -= dt / 2600;
      if (p.life <= 0 || Math.abs(p.x) > W / 2 + 20 || Math.abs(p.y) > H / 2 + 20) { P.splice(i, 1); continue; }
      g.fillStyle = hsla(pal[p.c], dh, p.life * 0.85);
      g.beginPath(); g.arc(p.x, p.y, p.s, 0, Math.PI * 2); g.fill();
    }
  }
  // The copies of one drawing for a symmetry: radial modes turn around
  // the centre (every second copy mirrored); bars and wave fold into
  // halves (2), quarters (4) and quarters turned a quarter (8).
  function copies(sym, radial, W, H) {
    sym = SYMS.indexOf(+sym) >= 0 ? +sym : 1;
    var out = [], i;
    if (radial) {
      for (i = 0; i < sym; i++) out.push({ rot: i / sym * Math.PI * 2, sx: i % 2 ? -1 : 1, sy: 1, dx: 0, dy: 0, w: W, h: H });
      return out;
    }
    if (sym === 1) return [{ rot: 0, sx: 1, sy: 1, dx: 0, dy: 0, w: W, h: H }];
    if (sym === 2) return [{ rot: 0, sx: 1, sy: 1, dx: 0, dy: -H / 4, w: W, h: H / 2 }, { rot: 0, sx: 1, sy: -1, dx: 0, dy: -H / 4, w: W, h: H / 2 }];
    for (i = 0; i < 4; i++) out.push({ rot: 0, sx: i & 1 ? -1 : 1, sy: i & 2 ? -1 : 1, dx: -W / 4, dy: -H / 4, w: W / 2, h: H / 2 });
    if (sym === 8) for (i = 0; i < 4; i++) out.push({ rot: Math.PI / 2, sx: i & 1 ? -1 : 1, sy: i & 2 ? -1 : 1, dx: -H / 4, dy: -W / 4, w: H / 2, h: W / 2 });
    return out;
  }
  var DRAW = { bars: drawBars, wave: drawWave, circle: drawCircle, particles: drawParticles };

  // The calm meter (Reduce motion): 12 bars side by side, slow levels.
  function drawCalm(g, W, H, cb, pal) {
    g.globalAlpha = 1;
    g.fillStyle = BG; g.fillRect(0, 0, W, H);
    var n = cb.length, bw = Math.min(W * 0.86 / (n * 1.5 - 0.5), H * 0.06), gap = bw * 0.5, tw = n * bw + (n - 1) * gap;
    var x0 = (W - tw) / 2, base = H * 0.62, hh = H * 0.3;
    for (var i = 0; i < n; i++) {
      g.fillStyle = "rgba(255,255,255,0.07)";
      g.fillRect(x0 + i * (bw + gap), base - hh, bw, hh);
      g.fillStyle = hsla(pal[0], 0, 0.75);
      var h = Math.max(2, cb[i] * hh);
      g.fillRect(x0 + i * (bw + gap), base - h, bw, h);
    }
  }

  // ---------- The window ----------
  var CSS = [
    ".oav{position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:" + BG + ";color:#f1f1f6;color-scheme:dark;overflow:hidden;font:inherit}",
    ".oav::backdrop{background:" + BG + "}",
    ".oav-c{position:absolute;inset:0;width:100%;height:100%;display:block}",
    ".oav-top{position:absolute;top:0;left:0;right:0;z-index:1;display:flex;align-items:center;gap:8px;padding:max(8px,env(safe-area-inset-top)) 12px 0}",
    ".oav-tt{flex:1;min-width:0;display:flex;flex-direction:column}",
    ".oav-t{font-weight:800;font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 3px #000}",
    ".oav-s{font-size:13px;opacity:.78;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 3px #000}",
    ".oav-bot{position:absolute;left:0;right:0;bottom:0;z-index:1;padding:10px 12px calc(12px + env(safe-area-inset-bottom));background:linear-gradient(transparent,rgba(7,7,12,.88) 30%);display:flex;flex-direction:column;gap:8px;align-items:center}",
    ".oav-row{display:flex;flex-wrap:wrap;gap:8px 12px;justify-content:center;align-items:center;max-width:980px}",
    ".oav-b{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:44px;min-height:44px;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:rgba(7,7,12,.6);color:inherit;font:inherit;font-size:14px;padding:0 14px;cursor:pointer}",
    ".oav-b[aria-pressed=true]{background:#f1f1f6;color:#07070c;border-color:#f1f1f6}",
    ".oav-b svg{width:20px;height:20px;flex:none}",
    ".oav-b:focus-visible,.oav input:focus-visible,.oav select:focus-visible{outline:2px solid #fff;outline-offset:2px}",
    ".oav-x{border:0;background:transparent;padding:0}",
    ".oav-seg{display:inline-flex;gap:4px;flex-wrap:wrap;justify-content:center}",
    ".oav-f{display:inline-flex;align-items:center;gap:6px;font-size:13px;min-height:44px}",
    ".oav-f input[type=range]{width:110px;accent-color:#f1f1f6}",
    ".oav-f select{min-height:36px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:#15151c;color:inherit;font:inherit;font-size:13px;padding:0 6px}",
    ".oav-note{margin:0;font-size:13px;opacity:.85;text-align:center;max-width:520px;line-height:1.4}",
    ".oav-note[hidden]{display:none}",
    ".oav-backb{display:none;position:absolute;z-index:2;top:max(8px,env(safe-area-inset-top));left:8px;opacity:.65}",
    ".oav-imm .oav-top,.oav-imm .oav-bot{visibility:hidden}",
    ".oav-imm .oav-backb{display:inline-flex}",
    "@media (max-width:420px){.oav-f input[type=range]{width:84px}.oav-b{font-size:13px;padding:0 10px}.oav-row{gap:6px 8px}}"
  ].join("\n");
  var ICON = {
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
  };

  function open(o) {
    o = o || {};
    var doc = o.doc || root.document, win = doc.defaultView || root, l = o.lang;
    if (!doc.getElementById("oav-css")) {
      var css = doc.createElement("style");
      css.id = "oav-css";
      css.textContent = CSS;
      (doc.head || doc.documentElement).appendChild(css);
    }
    var opt = loadOpts();
    var mk = function (tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    // the icons: this file's own fixed SVG, parsed into DOM nodes
    var svg = function (name) {
      try { return doc.importNode(new win.DOMParser().parseFromString(ICON[name].replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '), "image/svg+xml").documentElement, true); }
      catch (e) { return mk("span"); }
    };
    var btn = function (cls, icon, text, aria, fn) {
      var b = mk("button", "oav-b " + cls);
      b.type = "button";
      if (icon) b.appendChild(svg(icon));
      if (text) b.appendChild(mk("span", "", text));
      if (aria) { b.setAttribute("aria-label", aria); b.title = aria; }
      b.addEventListener("click", fn);
      return b;
    };
    var dlg = mk("dialog", "oav");
    dlg.setAttribute("aria-label", label("title", l));
    var cv = mk("canvas", "oav-c"); cv.setAttribute("aria-hidden", "true");
    var top = mk("div", "oav-top"), bot = mk("div", "oav-bot");
    bot.setAttribute("role", "group"); bot.setAttribute("aria-label", label("ctrl", l));
    top.appendChild(btn("oav-x", "close", "", label("close", l), function () { close(); }));
    var tbox = mk("div", "oav-tt"), tt = mk("div", "oav-t"), ts = mk("div", "oav-s");
    tbox.appendChild(tt); tbox.appendChild(ts); top.appendChild(tbox);
    var play = o.toggle ? btn("oav-p", "play", "", label("play", l), function () { try { o.toggle(); } catch (e) {} paint(); }) : null;
    if (play) top.appendChild(play);
    top.appendChild(btn("", "save", "", label("save", l), savePic));
    top.appendChild(btn("", "full", "", label("full", l), function () { imm(true); }));

    // modes
    var seg = mk("div", "oav-seg");
    seg.setAttribute("role", "group"); seg.setAttribute("aria-label", label("mode", l));
    var modeB = {};
    MODES.forEach(function (m) {
      var b = btn("", "", label(m, l), "", function () { set({ mode: m }); });
      modeB[m] = b; seg.appendChild(b);
    });
    var row1 = mk("div", "oav-row"); row1.appendChild(seg);
    var row2 = mk("div", "oav-row");
    function slider(k) {
      var f = mk("label", "oav-f");
      f.appendChild(mk("span", "", label(k, l)));
      var r = mk("input");
      r.type = "range"; r.min = "0"; r.max = "100"; r.step = "1"; r.value = String(opt[k]);
      r.addEventListener("input", function () { var p = {}; p[k] = +r.value; set(p); });
      f.appendChild(r); row2.appendChild(f);
      return r;
    }
    var rR = slider("react"), rC = slider("chaos"), rT = slider("trails");
    function select(k, list, txt) {
      var f = mk("label", "oav-f");
      f.appendChild(mk("span", "", label(k, l)));
      var s = mk("select");
      list.forEach(function (v) { var op = mk("option", "", txt(v)); op.value = String(v); s.appendChild(op); });
      s.value = String(opt[k]);
      s.addEventListener("change", function () { var p = {}; p[k] = k === "sym" ? +s.value : s.value; set(p); });
      f.appendChild(s); row2.appendChild(f);
      return s;
    }
    var sS = select("sym", SYMS, function (n) { return n === 1 ? label("symOff", l) : label("symN", l, { n: n }); });
    var sP = select("pal", PALS, function (p) { return label(p, l); });
    var note = mk("p", "oav-note"); note.setAttribute("aria-live", "polite"); note.hidden = true;
    bot.appendChild(row1); bot.appendChild(row2); bot.appendChild(note);
    var back = btn("oav-backb oav-x", "close", "", label("back", l), function (e) { e.stopPropagation(); imm(false); });
    dlg.appendChild(cv); dlg.appendChild(top); dlg.appendChild(bot); dlg.appendChild(back);

    function set(p) {
      for (var k in p) opt[k] = p[k];
      opt = normOpts(opt);
      saveOpts(opt);
      if (p.mode) st = {};
      paint();
      if (!raf) wake();
    }
    function fsEl() { return doc.fullscreenElement || doc.webkitFullscreenElement || null; }
    function imm(on) {
      dlg.classList.toggle("oav-imm", !!on);
      if (on) {
        try { var f = dlg.requestFullscreen || dlg.webkitRequestFullscreen; if (f) { var pr = f.call(dlg); if (pr && pr.catch) pr.catch(function () {}); } } catch (e) {}
      } else if (fsEl() === dlg) {
        try { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); } catch (e) {}
      }
      try { (on ? back : top.lastChild).focus({ preventScroll: true }); } catch (e) {}
    }
    function onFs() { if (!fsEl() && dlg.classList.contains("oav-imm")) imm(false); }
    doc.addEventListener("fullscreenchange", onFs);
    dlg.addEventListener("cancel", function (e) { if (dlg.classList.contains("oav-imm")) { e.preventDefault(); imm(false); } });
    dlg.addEventListener("click", function (e) { if (dlg.classList.contains("oav-imm") && !back.contains(e.target)) { e.stopImmediatePropagation(); imm(false); } }, true);
    dlg.addEventListener("keydown", function (e) { if (dlg.classList.contains("oav-imm") && e.key !== "Tab") { if (e.key === "Escape") e.preventDefault(); imm(false); } });

    function playing() { try { return !!(o.playing && o.playing()); } catch (e) { return false; } }
    var live = true, calm = false;
    function paint() {
      var a = "", b = "";
      try { a = o.title ? o.title() || "" : ""; b = o.sub ? o.sub() || "" : ""; } catch (e) {}
      a = a || label("title", l);
      if (tt.textContent !== a) tt.textContent = a;
      if (ts.textContent !== b) ts.textContent = b;
      var p = playing();
      if (play && play._p !== p) {
        play._p = p;
        play.replaceChild(svg(p ? "pause" : "play"), play.firstChild);
        play.setAttribute("aria-label", label(p ? "pause" : "play", l)); play.title = play.getAttribute("aria-label");
      }
      MODES.forEach(function (m) { modeB[m].setAttribute("aria-pressed", opt.mode === m ? "true" : "false"); });
      rR.value = String(opt.react); rC.value = String(opt.chaos); rT.value = String(opt.trails);
      sS.value = String(opt.sym); sP.value = opt.pal;
      calm = reducedMotion(doc);
      seg.hidden = calm; row2.hidden = calm;
      var msg = calm ? label("calm", l) : !p ? label("quiet", l) : !live ? label("noRead", l) : "";
      if (note.textContent !== msg) note.textContent = msg;
      note.hidden = !msg;
      if (p && !raf) wake();
    }

    // drawing loop
    var g = null;
    try { g = cv.getContext("2d"); } catch (e) { g = null; }
    var raf = 0, restT = 0, lastP = null, last = 0, prevT = 0, dead = false, st = {}, bs = null, fg = null, glow = 0, dh = 0, quiet = 0;
    var L = { b: [], w: null, lv: 0, hi: 0, p: 0, hit: false }, calmB = [];
    function accent() {
      var a = "";
      try { a = o.accent ? o.accent() : ""; } catch (e) {}
      if (!a) try { a = win.getComputedStyle(doc.documentElement).getPropertyValue("--accent"); } catch (e) {}
      return a;
    }
    function size() {
      var f = fit(cv.clientWidth || 320, cv.clientHeight || 320, win.devicePixelRatio);
      if (cv.width !== f.w || cv.height !== f.h) { cv.width = f.w; cv.height = f.h; if (g) { g.fillStyle = BG; g.fillRect(0, 0, f.w, f.h); } }
      return f;
    }
    function read() {
      var s = null;
      try { s = o.source ? o.source() : null; } catch (e) { s = null; }
      return s;
    }
    function frame(t) {
      if (!g) return;
      var f = size(), W = f.w, H = f.h, dt = prevT ? Math.min(100, t - prevT) : FPS_GAP;
      prevT = t;
      var p = playing(), s = p ? read() : null, real = !!(s && s.live && s.f);
      if (p !== lastP) { lastP = p; paint(); }
      if (p && real !== live) { live = real; paint(); }
      var pal = palette(opt.pal, accent());
      if (calm) {
        var cb = real ? bands(s.f, 12, s.rate) : [];
        for (var c = 0; c < 12; c++) calmB[c] = smooth(calmB[c] || 0, cb[c] || 0, 0.25, 0.08);
        drawCalm(g, W, H, calmB, pal);
        quiet = !p && calmB.every(function (v) { return v < 0.01; }) ? quiet + 1 : 0;
        return;
      }
      var n = opt.mode === "circle" ? 72 : 48, nb;
      if (real) nb = bands(s.f, n, s.rate);
      else if (p) { nb = []; for (var i = 0; i < n; i++) nb.push(0.18 + 0.12 * (drift(t * 0.6, i * 0.3) + 1) / 2); }   // moves on its own, never a beat
      else { nb = []; for (var j = 0; j < n; j++) nb.push(0); }
      for (var k = 0; k < n; k++) L.b[k] = smooth(L.b[k] || 0, nb[k], 0.55, 0.16);
      L.b.length = n;
      L.w = real ? s.w : null;
      var lv = real ? level(s.f) : p ? 0.2 : 0;
      L.lv = smooth(L.lv, lv, 0.4, 0.1);
      L.hi = real ? (nb.slice(Math.floor(n * 0.7)).reduce(function (a, b) { return a + b; }, 0) / Math.max(1, n - Math.floor(n * 0.7))) : 0;
      L.hit = false;
      if (real) {
        var bass = (nb[0] + nb[1] + nb[2] + nb[3]) / 4, r = beat(bs, bass, t, opt.react);
        bs = r.s;
        if (r.hit) { L.hit = true; L.p = 1; var gt = flashGate(fg, t); fg = gt.s; if (gt.ok) glow = 1; }
      } else bs = null;
      L.p *= Math.pow(0.86, dt / FPS_GAP);
      glow *= Math.pow(0.8, dt / FPS_GAP);
      if (opt.chaos) dh += Math.max(-HUE_RATE, Math.min(HUE_RATE, drift(t, 9) * HUE_RATE * opt.chaos / 100)) * dt / 1000;
      // the fade (trails)
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      g.fillStyle = "rgba(7,7,12," + fadeAlpha(opt.trails).toFixed(3) + ")";
      g.fillRect(0, 0, W, H);
      if (glow > 0.02) {
        var gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.6);
        gr.addColorStop(0, hsla(pal[0], dh, glow * GLOW_MAX * (0.4 + opt.react / 170)));
        gr.addColorStop(1, "rgba(7,7,12,0)");
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
      var sym = opt.sym, radial = opt.mode === "circle" || opt.mode === "particles";
      // the free space between the title and the controls (whole window in full screen)
      var imm = dlg.classList.contains("oav-imm");
      var tH = imm ? 0 : Math.min(H * 0.3, top.offsetHeight * f.r), bH = imm ? 0 : Math.min(H * 0.5, bot.offsetHeight * f.r);
      var BH = Math.max(H * 0.3, H - tH - bH), cy = tH + BH / 2;
      var cps = copies(sym, radial, W, BH);
      for (var q = 0; q < cps.length; q++) {
        var cp = cps[q];
        g.setTransform(1, 0, 0, 1, W / 2, cy);
        if (cp.rot) g.rotate(cp.rot);
        g.scale(cp.sx, cp.sy);
        g.translate(cp.dx, cp.dy);
        try { DRAW[opt.mode](g, cp.w, cp.h, L, pal, t, opt, dh, st, dt); } catch (e) {}
        if (opt.mode === "particles") break;           // one cloud, drawn once (copies below)
      }
      if (opt.mode === "particles" && sym > 1) {
        // mirrored copies of the one cloud: drawn again turned, no new particles
        var pts = st.pts || [];
        for (var z = 1; z < sym; z++) {
          g.setTransform(1, 0, 0, 1, W / 2, cy);
          g.rotate(z / sym * Math.PI * 2);
          if (z % 2) g.scale(-1, 1);
          for (var pi = 0; pi < pts.length; pi++) {
            var pp = pts[pi];
            g.fillStyle = hsla(pal[pp.c], dh, pp.life * 0.85);
            g.beginPath(); g.arc(pp.x, pp.y, pp.s, 0, Math.PI * 2); g.fill();
          }
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      quiet = !p && L.lv < 0.01 && (!st.pts || !st.pts.length) ? quiet + 1 : 0;
    }
    function loop(t) {
      raf = 0;
      if (dead) return;
      if (doc.hidden) { prevT = 0; return; }          // visibilitychange wakes it
      var gap = calm ? CALM_GAP : FPS_GAP;
      if (t - last >= gap - 2) { last = t; frame(t); }
      if (quiet > 40) {                                 // nothing playing and settled: rest,
        prevT = 0; quiet = 0;                           // look again every 400 ms
        restT = setTimeout(look, 400);
        return;
      }
      raf = win.requestAnimationFrame(loop);
    }
    function look() { restT = 0; if (dead) return; if (playing()) wake(); else restT = setTimeout(look, 400); }
    function wake() { if (!dead && !raf) { clearTimeout(restT); restT = 0; quiet = 0; prevT = 0; raf = win.requestAnimationFrame(loop); } }
    function onVis() { if (!doc.hidden) wake(); }
    doc.addEventListener("visibilitychange", onVis);
    var mq = null;
    function onMq() { paint(); wake(); }
    try { mq = win.matchMedia("(prefers-reduced-motion: reduce)"); if (mq.addEventListener) mq.addEventListener("change", onMq); } catch (e) { mq = null; }
    var mo = null;
    try { mo = new win.MutationObserver(onMq); mo.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-oros-motion"] }); } catch (e) { mo = null; }
    function onResize() { wake(); }
    win.addEventListener("resize", onResize);

    function savePic() {
      try {
        var name = fileName(new Date());
        cv.toBlob(function (b) {
          if (!b) return;
          var u = win.URL.createObjectURL(b), a = mk("a");
          a.href = u; a.download = name;
          doc.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { win.URL.revokeObjectURL(u); }, 4000);
          note.textContent = label("saved", l, { f: name }); note.hidden = false;
          setTimeout(function () { if (!dead) paint(); }, 4000);
        }, "image/png");
      } catch (e) {}
    }
    function close() { try { dlg.close(); } catch (e) { finish(); } }
    function finish() {
      if (dead) return;
      dead = true;
      if (raf) { try { win.cancelAnimationFrame(raf); } catch (e) {} raf = 0; }
      clearTimeout(restT);
      doc.removeEventListener("visibilitychange", onVis);
      doc.removeEventListener("fullscreenchange", onFs);
      win.removeEventListener("resize", onResize);
      try { if (mq && mq.removeEventListener) mq.removeEventListener("change", onMq); } catch (e) {}
      try { if (mo) mo.disconnect(); } catch (e) {}
      if (fsEl() === dlg) { try { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); } catch (e) {} }
      try { dlg.remove(); } catch (e) {}
      try { if (o.onClose) o.onClose(); } catch (e) {}
    }
    dlg.addEventListener("close", finish);
    doc.body.appendChild(dlg);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
    paint();
    wake();
    return { el: dlg, paint: paint, close: close, opts: function () { return normOpts(opt); } };
  }

  var api = {
    v: VER, KEY: KEY, MODES: MODES, SYMS: SYMS, PALS: PALS, FLASH_GAP: FLASH_GAP, GLOW_MAX: GLOW_MAX, L_MAX: L_MAX, STR: STR,
    open: open, label: label, normOpts: normOpts, flashGate: flashGate, bands: bands, level: level, beat: beat,
    palette: palette, hsla: hsla, copies: copies, fadeAlpha: fadeAlpha, fit: fit, fileName: fileName, fromAnalyser: fromAnalyser, reducedMotion: reducedMotion
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosAudioViz = api;
})(typeof window !== "undefined" ? window : this);
