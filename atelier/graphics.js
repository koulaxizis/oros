// ============================================================
// orOS Atelier — graphics.js: Graphics made by orOS (GFX-1, the
// Canva-level plan wave 6, part A4)
// The Elements panel's "Graphics": Greek motifs (meander, wave scroll,
// olive branch, laurel wreath, column, amphora, key border), frames,
// organic blobs, patterns, dividers and badges, drawn here from a few
// numbers, so they need no download, no licence and no network, and
// look sharp at any size. Each one is SVG markup made by this file
// only (never read from anywhere), placed through Atelier's own SVG
// reader (io.js placeSvgText → svgin.js) as ordinary editable shapes:
// recolour, resize and change them like any other.
// Pure (the generators, unit-tested) + the panel section (browser).
// Exposes window.AtelierGraphics (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  function r1(v) { return Math.round(v * 10) / 10; }
  function svg(w, h, body) { return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '">' + body + "</svg>"; }
  function path(d, fill, extra) { return '<path d="' + d + '" fill="' + fill + '"' + (extra || "") + "/>"; }
  function stroke(d, col, sw, extra) {
    extra = extra || "";
    var def = (/stroke-linejoin/.test(extra) ? "" : ' stroke-linejoin="round"') + (/stroke-linecap/.test(extra) ? "" : ' stroke-linecap="round"');
    return '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + sw + '"' + def + extra + "/>";
  }
  // a seeded random number source (the same graphic every time)
  function rnd(seed) {
    var h = 2166136261 ^ seed;
    return function () { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  }
  // a smooth closed curve through points (Catmull-Rom as cubic Béziers)
  function closedCurve(pts) {
    var n = pts.length, d = "M" + r1(pts[0][0]) + " " + r1(pts[0][1]);
    for (var i = 0; i < n; i++) {
      var p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      d += "C" + r1(p1[0] + (p2[0] - p0[0]) / 6) + " " + r1(p1[1] + (p2[1] - p0[1]) / 6) + " " + r1(p2[0] - (p3[0] - p1[0]) / 6) + " " + r1(p2[1] - (p3[1] - p1[1]) / 6) + " " + r1(p2[0]) + " " + r1(p2[1]);
    }
    return d + "Z";
  }

  // ---------- Greek motifs ----------
  var BLUE = "#0d5eaf", GOLD = "#b08d57", OLIVE = "#5b7a3a", TERRA = "#b5502d";
  // the meander (Greek key): n keys along a band, one line
  function meanderD(n, u, x0, y0) {
    var d = "M" + x0 + " " + (y0 + 4 * u), x = x0;
    for (var i = 0; i < n; i++) {
      d += "L" + (x) + " " + (y0) + "L" + (x + 4 * u) + " " + y0 + "L" + (x + 4 * u) + " " + (y0 + 3 * u) + "L" + (x + 1 * u) + " " + (y0 + 3 * u) +
        "L" + (x + 1 * u) + " " + (y0 + 1 * u) + "L" + (x + 3 * u) + " " + (y0 + 1 * u) + "L" + (x + 3 * u) + " " + (y0 + 2 * u) + "L" + (x + 2 * u) + " " + (y0 + 2 * u) +
        "M" + (x + 4 * u) + " " + (y0 + 4 * u) + "L" + (x) + " " + (y0 + 4 * u) + "M" + (x + 4 * u) + " " + (y0 + 4 * u);
      x += 5 * u;
      d += "L" + x + " " + (y0 + 4 * u);
    }
    return d;
  }
  function meander() { var u = 20; return svg(5 * u * 8 + 2 * u, 5 * u, stroke(meanderD(8, u, u, u / 2), BLUE, u * 0.55, ' stroke-linecap="square" stroke-linejoin="miter"')); }
  function wave() {
    // the wave scroll (running dog): curls along a band
    var d = "M0 150", u = 100;
    for (var i = 0; i < 8; i++) {
      var x = i * u;
      d += "C" + (x + 30) + " 150 " + (x + 40) + " 40 " + (x + 75) + " 40" + "C" + (x + 110) + " 40 " + (x + 112) + " 110 " + (x + 80) + " 110" +
        "C" + (x + 60) + " 110 " + (x + 55) + " 80 " + (x + 72) + " 75" + "M" + (x + 80) + " 110" + "C" + (x + 90) + " 150 " + (x + 95) + " 150 " + (x + 100) + " 150";
    }
    return svg(800, 180, stroke(d, BLUE, 12));
  }
  function leaf(cx, cy, len, ang, col) {
    var a = ang * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), w = len * 0.32;
    function P(x, y) { return r1(cx + x * ca - y * sa) + " " + r1(cy + x * sa + y * ca); }
    return path("M" + P(0, 0) + "C" + P(len * 0.3, -w) + " " + P(len * 0.75, -w * 0.8) + " " + P(len, 0) + "C" + P(len * 0.75, w * 0.8) + " " + P(len * 0.3, w) + " " + P(0, 0) + "Z", col);
  }
  function olive() {
    var body = stroke("M40 260C260 180 520 140 760 60", OLIVE, 8), n = 9;
    for (var i = 1; i <= n; i++) {
      var tt = i / (n + 1), x = 40 + (760 - 40) * tt, y = 260 - 200 * tt - Math.sin(tt * Math.PI) * 40, ang = -20 - 15 * tt;
      body += leaf(x, y, 90, ang - 55, OLIVE) + leaf(x, y, 90, ang + 60, OLIVE);
    }
    body += '<circle cx="300" cy="215" r="16" fill="#2f3b1f"/><circle cx="560" cy="150" r="16" fill="#2f3b1f"/>';
    return svg(800, 320, body);
  }
  function laurel() {
    // two branches up the sides of a circle, open at the top
    var body = "", R = 300, c = 400;
    [-1, 1].forEach(function (side) {
      var arc = "";
      for (var i = 0; i <= 10; i++) {
        var th = (90 + side * (12 + i * 14)) * Math.PI / 180, x = c + R * Math.cos(th), y = c + R * Math.sin(th);
        arc += (i ? "L" : "M") + r1(x) + " " + r1(y);
        var tan = Math.atan2(-Math.cos(th) * side, Math.sin(th) * side) * 180 / Math.PI;   // along the branch, upwards
        body += leaf(x, y, 90, tan - 40, GOLD) + leaf(x, y, 90, tan + 40, GOLD);
      }
      body = stroke(arc, GOLD, 8) + body;
    });
    return svg(800, 800, body);
  }
  function column() {
    var body = path("M60 40H340V80H60Z", GOLD) + path("M90 80H310V110H90Z", GOLD) + path("M110 110H290L280 700H120Z", GOLD) + path("M90 700H310V730H90Z", GOLD) + path("M60 730H340V770H60Z", GOLD);
    for (var i = 0; i < 5; i++) body += path("M" + (138 + i * 31) + " 120H" + (146 + i * 31) + "L" + (145 + i * 30) + " 690H" + (138 + i * 30.5) + "Z", "#8a6a3a");
    return svg(400, 800, body);
  }
  function amphora() {
    var d = "M260 60H340V90C340 110 330 120 325 135C420 170 470 260 470 380C470 520 400 640 330 700V740H270V700C200 640 130 520 130 380C130 260 180 170 275 135C270 120 260 110 260 90Z";
    var handles = stroke("M275 150C210 150 180 220 200 280", TERRA, 22) + stroke("M325 150C390 150 420 220 400 280", TERRA, 22);
    var band = path("M150 330H450V360H150Z", "#2b1a12") + path("M140 470H460V490H140Z", "#2b1a12");
    return svg(600, 800, path(d, TERRA) + handles + band);
  }
  function keyFrame() {
    var u = 16, s = 800, body = "";
    // a meander border along the four sides of a square
    body += stroke(meanderD(9, u, 2 * u, u), BLUE, u * 0.55, ' stroke-linecap="square"');
    body += '<g transform="rotate(180 400 400)">' + stroke(meanderD(9, u, 2 * u, u), BLUE, u * 0.55, ' stroke-linecap="square"') + "</g>";
    body += '<g transform="rotate(90 400 400)">' + stroke(meanderD(9, u, 2 * u, u), BLUE, u * 0.55, ' stroke-linecap="square"') + "</g>";
    body += '<g transform="rotate(270 400 400)">' + stroke(meanderD(9, u, 2 * u, u), BLUE, u * 0.55, ' stroke-linecap="square"') + "</g>";
    return svg(s, s, body);
  }

  // ---------- Frames ----------
  var INK = "#1f2937";
  function frame(kind) {
    var s = 800, m = 40;
    if (kind === "thin") return svg(s, s, stroke("M" + m + " " + m + "H" + (s - m) + "V" + (s - m) + "H" + m + "Z", INK, 6));
    if (kind === "double") return svg(s, s, stroke("M" + m + " " + m + "H" + (s - m) + "V" + (s - m) + "H" + m + "Z", INK, 10) + stroke("M" + (m + 26) + " " + (m + 26) + "H" + (s - m - 26) + "V" + (s - m - 26) + "H" + (m + 26) + "Z", INK, 4));
    if (kind === "rounded") return svg(s, s, '<rect x="' + m + '" y="' + m + '" width="' + (s - 2 * m) + '" height="' + (s - 2 * m) + '" rx="80" fill="none" stroke="' + INK + '" stroke-width="10"/>');
    if (kind === "dotted") {
      var b = "";
      for (var i = 0; i <= 18; i++) { var p = m + i * (s - 2 * m) / 18; b += '<circle cx="' + r1(p) + '" cy="' + m + '" r="8" fill="' + INK + '"/><circle cx="' + r1(p) + '" cy="' + (s - m) + '" r="8" fill="' + INK + '"/>'; if (i && i < 18) b += '<circle cx="' + m + '" cy="' + r1(p) + '" r="8" fill="' + INK + '"/><circle cx="' + (s - m) + '" cy="' + r1(p) + '" r="8" fill="' + INK + '"/>'; }
      return svg(s, s, b);
    }
    if (kind === "corners") {
      var L = 150, c = "";
      [[m, m, 1, 1], [s - m, m, -1, 1], [m, s - m, 1, -1], [s - m, s - m, -1, -1]].forEach(function (q) {
        c += stroke("M" + (q[0] + q[2] * L) + " " + q[1] + "H" + q[0] + "V" + (q[1] + q[3] * L), INK, 10, ' stroke-linecap="square"');
        c += '<circle cx="' + (q[0] + q[2] * 30) + '" cy="' + (q[1] + q[3] * 30) + '" r="10" fill="' + INK + '"/>';
      });
      return svg(s, s, c);
    }
    if (kind === "ticket") {
      var r = 50;
      return svg(s, 500, stroke("M" + m + " " + m + "H" + (s - m) + "V" + (250 - r) + "A" + r + " " + r + " 0 0 0 " + (s - m) + " " + (250 + r) + "V" + (500 - m) + "H" + m + "V" + (250 + r) + "A" + r + " " + r + " 0 0 0 " + m + " " + (250 - r) + "Z", INK, 8) +
        stroke("M" + (s - 220) + " " + (m + 20) + "V" + (500 - m - 20), INK, 4, ' stroke-dasharray="14 12"'));
    }
    if (kind === "arch") return svg(600, 800, stroke("M60 760V300A240 240 0 0 1 540 300V760Z", INK, 10));
    // wavy
    var d = "M" + m + " " + m, n = 10, st = (s - 2 * m) / n;
    for (var k = 0; k < n; k++) d += "Q" + r1(m + st * (k + 0.5)) + " " + (m - 18) + " " + r1(m + st * (k + 1)) + " " + m;
    for (k = 0; k < n; k++) d += "Q" + (s - m + 18) + " " + r1(m + st * (k + 0.5)) + " " + (s - m) + " " + r1(m + st * (k + 1));
    for (k = 0; k < n; k++) d += "Q" + r1(s - m - st * (k + 0.5)) + " " + (s - m + 18) + " " + r1(s - m - st * (k + 1)) + " " + (s - m);
    for (k = 0; k < n; k++) d += "Q" + (m - 18) + " " + r1(s - m - st * (k + 0.5)) + " " + m + " " + r1(s - m - st * (k + 1));
    return svg(s, s, stroke(d + "Z", INK, 8));
  }

  // ---------- Blobs ----------
  var BLOB_COLS = ["#ff7ab6", "#8c52ff", "#2bb673", "#f2b134", "#06b6d4", "#ff7a45", "#a8dadc", "#f2c6d4"];
  function blob(seed) {
    var R = rnd(seed + 1), n = 6 + (seed % 4), pts = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2, r = 280 + R() * 110;
      pts.push([400 + r * Math.cos(a), 400 + r * Math.sin(a)]);
    }
    return svg(800, 800, path(closedCurve(pts), BLOB_COLS[seed % BLOB_COLS.length]));
  }

  // ---------- Patterns (one shape each, a square tile) ----------
  function pattern(kind) {
    var s = 1000, d = "", i, j, col = INK, op = ' opacity="0.14"';
    if (kind === "dots") { for (i = 0; i < 12; i++) for (j = 0; j < 12; j++) { var cx = 42 + i * 83, cy = 42 + j * 83; d += "M" + (cx - 12) + " " + cy + "a12 12 0 1 0 24 0a12 12 0 1 0 -24 0Z"; } return svg(s, s, path(d, col, op)); }
    if (kind === "stripes") { for (j = 0; j < 14; j++) d += "M0 " + (j * 72) + "H1000V" + (j * 72 + 30) + "H0Z"; return svg(s, s, path(d, col, op)); }
    if (kind === "grid") { for (i = 0; i <= 10; i++) d += "M" + (i * 100) + " 0V1000M0 " + (i * 100) + "H1000"; return svg(s, s, stroke(d, col, 4, op)); }
    if (kind === "waves") { for (j = 0; j < 12; j++) { var y = 40 + j * 84; d += "M0 " + y; for (i = 0; i < 10; i++) d += "Q" + (i * 100 + 50) + " " + (y - 30) + " " + (i * 100 + 100) + " " + y; } return svg(s, s, stroke(d, col, 6, op)); }
    if (kind === "chevrons") { for (j = 0; j < 12; j++) { var yy = 30 + j * 84; d += "M0 " + yy; for (i = 0; i < 10; i++) d += "L" + (i * 100 + 50) + " " + (yy + 36) + "L" + (i * 100 + 100) + " " + yy; } return svg(s, s, stroke(d, col, 8, op)); }
    if (kind === "checks") { for (i = 0; i < 10; i++) for (j = 0; j < 10; j++) if ((i + j) % 2 === 0) d += "M" + (i * 100) + " " + (j * 100) + "h100v100h-100Z"; return svg(s, s, path(d, col, ' opacity="0.08"')); }
    if (kind === "triangles") { for (i = 0; i < 10; i++) for (j = 0; j < 10; j++) d += "M" + (i * 100 + 50) + " " + (j * 100 + 20) + "L" + (i * 100 + 80) + " " + (j * 100 + 75) + "L" + (i * 100 + 20) + " " + (j * 100 + 75) + "Z"; return svg(s, s, path(d, col, op)); }
    // confetti: seeded little bars and dots
    var R = rnd(7), b = "", cols = ["#ff7ab6", "#8c52ff", "#2bb673", "#f2b134", "#06b6d4"];
    for (i = 0; i < 70; i++) {
      var x = R() * 960 + 20, y2 = R() * 960 + 20, c = cols[i % cols.length];
      b += i % 3 ? '<rect x="' + r1(x) + '" y="' + r1(y2) + '" width="34" height="12" rx="6" fill="' + c + '" transform="rotate(' + Math.round(R() * 180) + " " + r1(x + 17) + " " + r1(y2 + 6) + ')"/>' : '<circle cx="' + r1(x) + '" cy="' + r1(y2) + '" r="9" fill="' + c + '"/>';
    }
    return svg(s, s, b);
  }

  // ---------- Dividers and badges ----------
  function divider(kind) {
    if (kind === "diamond") return svg(1000, 80, stroke("M40 40H440M560 40H960", INK, 5) + path("M500 10L530 40L500 70L470 40Z", INK));
    if (kind === "wave") { var d = "M20 40"; for (var i = 0; i < 12; i++) d += "Q" + (20 + i * 80 + 40) + " " + (i % 2 ? 70 : 10) + " " + (20 + (i + 1) * 80) + " 40"; return svg(1000, 80, stroke(d, INK, 6)); }
    if (kind === "dots") { var b = ""; for (var j = 0; j < 15; j++) b += '<circle cx="' + (40 + j * 65) + '" cy="40" r="' + (j % 2 ? 6 : 10) + '" fill="' + INK + '"/>'; return svg(1000, 80, b); }
    return svg(1000, 80, stroke("M40 40H400M600 40H960", INK, 4) + '<circle cx="500" cy="40" r="22" fill="none" stroke="' + INK + '" stroke-width="5"/><circle cx="440" cy="40" r="8" fill="' + INK + '"/><circle cx="560" cy="40" r="8" fill="' + INK + '"/>');
  }
  function badge(kind) {
    if (kind === "seal") {
      var d = "", n = 24;
      for (var i = 0; i < n * 2; i++) { var a = i / (n * 2) * Math.PI * 2, r = i % 2 ? 330 : 380; d += (i ? "L" : "M") + r1(400 + r * Math.cos(a)) + " " + r1(400 + r * Math.sin(a)); }
      return svg(800, 800, path(d + "Z", "#e63946") + '<circle cx="400" cy="400" r="270" fill="none" stroke="#ffffff" stroke-width="10"/>');
    }
    if (kind === "ribbon") return svg(1000, 300, path("M120 60H880L840 150L880 240H120L160 150Z", "#e63946") + path("M40 110H160L130 175L160 240H40L70 175Z", "#9d1c27") + path("M840 110H960L930 175L960 240H840L870 175Z", "#9d1c27"));
    // rosette
    var b = "";
    for (var k = 0; k < 12; k++) b += '<ellipse cx="400" cy="210" rx="70" ry="160" fill="#f2b134" transform="rotate(' + (k * 30) + ' 400 400)"/>';
    return svg(800, 800, b + '<circle cx="400" cy="400" r="190" fill="#e9a23b"/><circle cx="400" cy="400" r="150" fill="none" stroke="#ffffff" stroke-width="8"/>');
  }

  // every graphic: [id, group, make()]
  var LIST = [
    ["meander", "greek", meander],
    ["wave", "greek", wave],
    ["olive", "greek", olive],
    ["laurel", "greek", laurel],
    ["column", "greek", column],
    ["amphora", "greek", amphora],
    ["keyframe", "greek", keyFrame]
  ];
  ["thin", "double", "rounded", "dotted", "corners", "ticket", "arch", "wavy"].forEach(function (k) { LIST.push(["frame-" + k, "frames", function () { return frame(k); }]); });
  for (var bi = 0; bi < 8; bi++) (function (i) { LIST.push(["blob-" + (i + 1), "blobs", function () { return blob(i); }]); })(bi);
  ["dots", "stripes", "grid", "waves", "chevrons", "checks", "triangles", "confetti"].forEach(function (k) { LIST.push(["pattern-" + k, "patterns", function () { return pattern(k); }]); });
  ["diamond", "wave", "dots", "ornament"].forEach(function (k) { LIST.push(["divider-" + k, "dividers", function () { return divider(k); }]); });
  ["seal", "ribbon", "rosette"].forEach(function (k) { LIST.push(["badge-" + k, "badges", function () { return badge(k); }]); });
  var GROUPS = ["greek", "frames", "blobs", "patterns", "dividers", "badges"];
  function find(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i][0] === id) return LIST[i]; return null; }
  function make(id) { var g = find(id); return g ? g[2]() : ""; }
  // how big it goes on a page: patterns cover it, the rest a share of it
  function sizeFor(id, w, h) {
    var g = find(id);
    if (!g) return 0;
    if (g[1] === "patterns") return Math.max(w, h);
    if (g[1] === "frames") return Math.min(w, h) * 0.9;
    if (g[1] === "dividers") return w * 0.7;
    return Math.min(w, h) * (g[1] === "greek" && /meander|wave|olive/.test(id) ? 0.8 : 0.45);
  }

  var api = { LIST: LIST, GROUPS: GROUPS, make: make, sizeFor: sizeFor, closedCurve: closedCurve };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.AtelierGraphics = api;

  // ---------- The panel ----------
  var AT = root.AT;
  if (!AT) return;
  var t = AT.t, el = AT.el;
  var STR = {
    en: {
      "gx.h": "Graphics", "gx.hint": "Made by orOS: no download, free for any use, sharp at any size. Each one is made of shapes you can recolour.",
      "gx.g.greek": "Greek motifs", "gx.g.frames": "Frames", "gx.g.blobs": "Shapes", "gx.g.patterns": "Patterns", "gx.g.dividers": "Dividers", "gx.g.badges": "Badges",
      "gx.fail": "This graphic could not be placed.",
      "gx.n.meander": "Meander (Greek key)", "gx.n.wave": "Wave scroll", "gx.n.olive": "Olive branch", "gx.n.laurel": "Laurel wreath", "gx.n.column": "Column", "gx.n.amphora": "Amphora", "gx.n.keyframe": "Meander border"
    },
    el: {
      "gx.h": "Γραφικά", "gx.hint": "Φτιαγμένα από το orOS: χωρίς λήψη, ελεύθερα για κάθε χρήση, καθαρά σε κάθε μέγεθος. Το καθένα είναι από σχήματα που ξαναχρωματίζεις.",
      "gx.g.greek": "Ελληνικά μοτίβα", "gx.g.frames": "Κορνίζες", "gx.g.blobs": "Σχήματα", "gx.g.patterns": "Μοτίβα", "gx.g.dividers": "Διαχωριστικά", "gx.g.badges": "Σήματα",
      "gx.fail": "Αυτό το γραφικό δεν μπόρεσε να μπει.",
      "gx.n.meander": "Μαίανδρος", "gx.n.wave": "Κύμα", "gx.n.olive": "Κλαδί ελιάς", "gx.n.laurel": "Δάφνινο στεφάνι", "gx.n.column": "Κίονας", "gx.n.amphora": "Αμφορέας", "gx.n.keyframe": "Πλαίσιο μαιάνδρου"
    }
  };
  AT.addStrings(STR);
  var thumbs = {};
  function thumb(id) {
    if (!thumbs[id]) thumbs[id] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(make(id));
    return thumbs[id];
  }
  function nameOf(g) { return g[1] === "greek" ? t("gx.n." + g[0]) : t("gx.g." + g[1]) + " " + (LIST.filter(function (x) { return x[1] === g[1]; }).indexOf(g) + 1); }
  var open = "greek";
  function section(body, sec) {
    var s = sec(t("gx.h"));
    s.appendChild(el("p", "hint", t("gx.hint")));
    var chips = el("div", "chips gx-chips");
    GROUPS.forEach(function (g) {
      var c = el("button", "chip-btn" + (g === open ? " on" : ""), t("gx.g." + g)); c.type = "button";
      c.setAttribute("aria-pressed", g === open ? "true" : "false");
      c.addEventListener("click", function () { open = g; AT.renderDrawer(); });
      chips.appendChild(c);
    });
    s.appendChild(chips);
    var grid = el("div", "gx-grid");
    LIST.filter(function (g) { return g[1] === open; }).forEach(function (g) {
      var b = el("button", "gx-tile"); b.type = "button";
      var label = nameOf(g);
      b.title = label; b.setAttribute("aria-label", label);
      var img = el("img"); img.alt = ""; img.src = thumb(g[0]); img.loading = "lazy";
      b.appendChild(img);
      b.addEventListener("click", function () {
        if (!AT.doc) return;
        if (root.matchMedia && root.matchMedia("(max-width: 760px)").matches && AT.closeDrawer) AT.closeDrawer();
        AT.io.placeSvgText(make(g[0]), sizeFor(g[0], AT.doc.setup.w, AT.doc.setup.h)).then(function (ids) { if (!ids.length) AT.toast(t("gx.fail")); });
      });
      grid.appendChild(b);
    });
    s.appendChild(grid);
    body.appendChild(s);
  }
  AT.graphics = { section: section };
})(typeof window !== "undefined" ? window : this);
