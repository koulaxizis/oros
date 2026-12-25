// ============================================================
// orOS Atelier — Greek occasion sets (data only, wave A6b part 1 of
// the Canva-level plan, Chris 2026-12-22)
// Ten occasions of the Greek year, each as a set in three sizes that
// look alike: an Instagram post, a story and a printed piece (card,
// invitation, poster or flyer). Made the same way as templates.js
// (shapes, text, the bundled Tabler icons): free, offline, no image
// files. Each entry carries `set` (the occasion) so the library can
// show the set together; the category is "sets".
// A set is a theme (colours, icon, motif, texts) drawn by three
// layouts (square, tall, wide), all in fractions of the page, so a
// new occasion is a theme and its texts.
// ============================================================
(function (root) {
  "use strict";

  var TPL = typeof module !== "undefined" && module.exports ? require("./templates.js") : root.ATELIER_TEMPLATES;
  var H = TPL.h, tx = H.tx, sh = H.sh, ic = H.ic, ln = H.ln, MM = H.MM;
  var A4W = H.A4W, A4H = H.A4H, A5W = H.A5W, A5H = H.A5H;
  var IW = 127 * MM, IH = 178 * MM, PW = 148 * MM, PH = 105 * MM;

  // Texts by key: "t.<id>" the template's name, "t.<id>.tags" search
  // words, "set.<set>.<n>" the set's four texts (1 title, 2 subtitle,
  // 3 when / where, 4 a small line), "set.<set>" the set's name.
  var S = {
    en: {
      "tcat.sets": "Greek occasions",
      "set.easter": "Easter", "set.christmas": "Christmas", "set.newyear": "New Year",
      "set.march25": "25 March", "set.oct28": "28 October", "set.nameday": "Name day",
      "set.baptism": "Christening", "set.wedding": "Wedding", "set.carnival": "Carnival",
      "set.cleanmonday": "Clean Monday",
      "set.post": "post", "set.story": "story", "set.card": "card", "set.invite": "invitation",
      "set.poster": "poster", "set.flyer": "flyer",
      "set.easter.1": "Happy Easter", "set.easter.2": "Christ is risen!",
      "set.easter.3": "With love from the Papadopoulos family", "set.easter.4": "Easter 2027",
      "set.easter.tags": "easter pascha orthodox spring eggs candle wishes greece",
      "set.christmas.1": "Merry Christmas", "set.christmas.2": "and a happy new year",
      "set.christmas.3": "From all of us at The Little Café", "set.christmas.4": "Season's greetings",
      "set.christmas.tags": "christmas holidays winter tree gift wishes greece",
      "set.newyear.1": "Happy New Year 2027", "set.newyear.2": "Cutting of the vasilopita",
      "set.newyear.3": "Sunday 17 January, 11:00", "set.newyear.4": "Club hall · We look forward to seeing you",
      "set.newyear.tags": "new year vasilopita pie club association event january greece",
      "set.march25.1": "25 March", "set.march25.2": "Greek Independence Day",
      "set.march25.3": "School celebration · Wednesday 24 March, 10:00", "set.march25.4": "Yard of the 3rd Primary School",
      "set.march25.tags": "national holiday independence school celebration flag greece 1821",
      "set.oct28.1": "28 October", "set.oct28.2": "Ochi Day",
      "set.oct28.3": "Parade · Thursday 28 October, 11:00", "set.oct28.4": "Central square",
      "set.oct28.tags": "national holiday ochi day parade school flag greece 1940",
      "set.nameday.1": "Happy name day!", "set.nameday.2": "George, many happy returns",
      "set.nameday.3": "23 April · Open house from 19:00", "set.nameday.4": "With love",
      "set.nameday.tags": "name day celebration wishes party greece",
      "set.baptism.1": "My christening", "set.baptism.2": "Eleni",
      "set.baptism.3": "Sunday 6 June, 12:00 · Church of St Nicholas", "set.baptism.4": "Reception at Elia estate",
      "set.baptism.tags": "christening baptism baby girl boy church invitation greece",
      "set.wedding.1": "Save the date", "set.wedding.2": "Maria & Nikos",
      "set.wedding.3": "Saturday 11 September 2027 · Naxos", "set.wedding.4": "Invitation to follow",
      "set.wedding.tags": "wedding save the date marriage couple invitation greece island",
      "set.carnival.1": "Carnival party", "set.carnival.2": "Come in costume!",
      "set.carnival.3": "Saturday 6 March, 21:00", "set.carnival.4": "The best costume wins a prize",
      "set.carnival.tags": "carnival apokries party costume mask confetti greece",
      "set.cleanmonday.1": "Clean Monday", "set.cleanmonday.2": "Kites and a picnic on the hill",
      "set.cleanmonday.3": "Monday 15 March, from 11:00", "set.cleanmonday.4": "Lagana, taramas and music for everyone",
      "set.cleanmonday.tags": "clean monday kathara deftera koulouma kite picnic lent greece"
    },
    el: {
      "tcat.sets": "Ελληνικές γιορτές",
      "set.easter": "Πάσχα", "set.christmas": "Χριστούγεννα", "set.newyear": "Πρωτοχρονιά",
      "set.march25": "25η Μαρτίου", "set.oct28": "28η Οκτωβρίου", "set.nameday": "Ονομαστική γιορτή",
      "set.baptism": "Βάφτιση", "set.wedding": "Γάμος", "set.carnival": "Απόκριες",
      "set.cleanmonday": "Καθαρά Δευτέρα",
      "set.post": "ανάρτηση", "set.story": "story", "set.card": "κάρτα", "set.invite": "πρόσκληση",
      "set.poster": "αφίσα", "set.flyer": "φυλλάδιο",
      "set.easter.1": "Καλό Πάσχα", "set.easter.2": "Χριστός Ανέστη!",
      "set.easter.3": "Με αγάπη, η οικογένεια Παπαδοπούλου", "set.easter.4": "Πάσχα 2027",
      "set.easter.tags": "πάσχα ανάσταση λαμπάδα αυγά άνοιξη ευχές",
      "set.christmas.1": "Καλά Χριστούγεννα", "set.christmas.2": "και ευτυχισμένο το νέο έτος",
      "set.christmas.3": "Από όλους εμάς στο Μικρό Καφέ", "set.christmas.4": "Χρόνια πολλά",
      "set.christmas.tags": "χριστούγεννα γιορτές χειμώνας δέντρο δώρο ευχές",
      "set.newyear.1": "Καλή χρονιά 2027", "set.newyear.2": "Κοπή της βασιλόπιτας",
      "set.newyear.3": "Κυριακή 17 Ιανουαρίου, 11:00", "set.newyear.4": "Αίθουσα του συλλόγου · Σας περιμένουμε",
      "set.newyear.tags": "πρωτοχρονιά βασιλόπιτα πίτα σύλλογος εκδήλωση ιανουάριος",
      "set.march25.1": "25η Μαρτίου", "set.march25.2": "Χρόνια πολλά, Ελλάδα!",
      "set.march25.3": "Σχολική γιορτή · Τετάρτη 24 Μαρτίου, 10:00", "set.march25.4": "Αυλή του 3ου Δημοτικού Σχολείου",
      "set.march25.tags": "εθνική γιορτή επανάσταση σχολείο γιορτή σημαία 1821",
      "set.oct28.1": "28η Οκτωβρίου", "set.oct28.2": "Επέτειος του ΟΧΙ",
      "set.oct28.3": "Παρέλαση · Πέμπτη 28 Οκτωβρίου, 11:00", "set.oct28.4": "Κεντρική πλατεία",
      "set.oct28.tags": "εθνική γιορτή όχι παρέλαση σχολείο σημαία 1940",
      "set.nameday.1": "Χρόνια πολλά!", "set.nameday.2": "Γιώργο, να τα εκατοστήσεις",
      "set.nameday.3": "23 Απριλίου · Ανοιχτό σπίτι από τις 19:00", "set.nameday.4": "Με αγάπη",
      "set.nameday.tags": "ονομαστική γιορτή ευχές πάρτι χρόνια πολλά",
      "set.baptism.1": "Η βάφτισή μου", "set.baptism.2": "Ελένη",
      "set.baptism.3": "Κυριακή 6 Ιουνίου, 12:00 · Ιερός Ναός Αγίου Νικολάου", "set.baptism.4": "Δεξίωση στο κτήμα Ελιά",
      "set.baptism.tags": "βάφτιση βαπτίσεις μωρό κορίτσι αγόρι εκκλησία πρόσκληση",
      "set.wedding.1": "Κρατήστε την ημερομηνία", "set.wedding.2": "Μαρία & Νίκος",
      "set.wedding.3": "Σάββατο 11 Σεπτεμβρίου 2027 · Νάξος", "set.wedding.4": "Η πρόσκληση θα ακολουθήσει",
      "set.wedding.tags": "γάμος ημερομηνία ζευγάρι πρόσκληση νησί",
      "set.carnival.1": "Αποκριάτικο πάρτι", "set.carnival.2": "Έλα μασκαρεμένος!",
      "set.carnival.3": "Σάββατο 6 Μαρτίου, 21:00", "set.carnival.4": "Η καλύτερη στολή κερδίζει δώρο",
      "set.carnival.tags": "απόκριες καρναβάλι πάρτι στολή μάσκα κομφετί",
      "set.cleanmonday.1": "Καθαρά Δευτέρα", "set.cleanmonday.2": "Κούλουμα και χαρταετοί στον λόφο",
      "set.cleanmonday.3": "Δευτέρα 15 Μαρτίου, από τις 11:00", "set.cleanmonday.4": "Λαγάνα, ταραμάς και μουσική για όλους",
      "set.cleanmonday.tags": "καθαρά δευτέρα κούλουμα χαρταετός πικνίκ σαρακοστή"
    }
  };
  var STRS = H.strings(S), L = STRS.L, PACK = H.PACK;

  // ---------- themes ----------
  // bg page, ink text, accent the motif, acc2 a second motif colour,
  // soft a pale shape behind the icon; ico a Tabler icon; motif one of
  // sun | arch | frame | meander | confetti | kite | rings.
  var THEMES = [
    { set: "easter", bg: "#fff8ec", ink: "#5a1e1e", accent: "#c0392b", acc2: "#f2b134", soft: "#fde7c8", ico: "candle", motif: "arch", print: "card" },
    { set: "christmas", bg: "#123524", ink: "#fdf6e3", accent: "#c8102e", acc2: "#e9c46a", sub: "#e9c46a", soft: "#1d4d35", ico: "christmas-tree", motif: "confetti", print: "card" },
    { set: "newyear", bg: "#1b1f3b", ink: "#ffffff", accent: "#e9c46a", acc2: "#f4a261", soft: "#2b3163", ico: "sparkles", motif: "confetti", print: "invite" },
    { set: "march25", bg: "#ffffff", ink: "#0d3b8c", accent: "#0d5eaf", acc2: "#0d5eaf", soft: "#e6efff", ico: "flag", motif: "meander", print: "poster" },
    { set: "oct28", bg: "#f4f7fb", ink: "#0b2f6b", accent: "#0d5eaf", acc2: "#7fa7e0", soft: "#dde8f7", ico: "flag", motif: "meander", print: "poster" },
    { set: "nameday", bg: "#fff1f2", ink: "#4a1d3f", accent: "#e11d74", acc2: "#f9a8d4", soft: "#ffe4ec", ico: "cake", motif: "confetti", print: "card" },
    { set: "baptism", bg: "#f5f9ff", ink: "#29425e", accent: "#8fb8de", sub: "#3f6f9e", acc2: "#f2c6d4", soft: "#e3eefa", ico: "baby-carriage", motif: "frame", print: "invite" },
    { set: "wedding", bg: "#fbf8f3", ink: "#3d3a35", accent: "#b08d57", sub: "#86663a", acc2: "#d9c7a7", soft: "#f1e9dc", ico: "heart", motif: "rings", print: "invite" },
    { set: "carnival", bg: "#2a0845", ink: "#ffffff", accent: "#ff4f9a", acc2: "#ffd23f", soft: "#4b1474", ico: "mask", motif: "confetti", print: "poster" },
    { set: "cleanmonday", bg: "#e8f6ff", ink: "#12395b", accent: "#ff7a45", sub: "#b8431a", acc2: "#2bb673", soft: "#ffffff", ico: "wind", motif: "kite", print: "flyer" }
  ];

  // ---------- motifs (W × H page, u = the short side) ----------
  // a Greek key band, `n` keys across, from y
  function meander(W, y, n, col, sw) {
    var u = W / n, out = [], k = u * 0.8, m = u * 0.1;
    for (var i = 0; i < n; i++) {
      var x = i * u + m;
      out.push(ln(x, y + k, 0, -k, col, sw));            // up
      out.push(ln(x, y, k, 0, col, sw));                 // right
      out.push(ln(x + k, y, 0, k * 0.7, col, sw));       // down
      out.push(ln(x + k, y + k * 0.7, -k * 0.45, 0, col, sw));   // left
      out.push(ln(x + k * 0.55, y + k * 0.7, 0, -k * 0.35, col, sw));  // up
    }
    out.push(ln(0, y + k, W, 0, col, sw));               // the base under all keys
    return out;
  }
  // confetti along the edges, away from the texts in the middle
  var DOTS = [[0.08, 0.1, 1], [0.86, 0.07, 0.7], [0.05, 0.3, 0.5], [0.93, 0.3, 1.1], [0.05, 0.55, 0.8], [0.94, 0.6, 0.6],
    [0.07, 0.9, 1], [0.92, 0.93, 0.9], [0.5, 0.04, 0.6], [0.35, 0.96, 0.7]];
  function motif(th, W, H, top, c) {
    var u = Math.min(W, H), out = [];
    if (th.motif === "sun") {
      out.push(sh("circle", W - u * 0.45, -u * 0.25, u * 0.7, u * 0.7, th.accent, { op: 85 }));
    } else if (th.motif === "arch") {
      out.push(sh("arch", W / 2 - c * 0.7, top - c * 0.15, c * 1.4, c * 1.35, th.soft));
      out.push(sh("circle", -u * 0.18, H - u * 0.3, u * 0.5, u * 0.5, th.acc2, { op: 35 }));
      out.push(sh("circle", W - u * 0.28, -u * 0.12, u * 0.4, u * 0.4, th.accent, { op: 20 }));
    } else if (th.motif === "frame") {
      var p = u * 0.05;
      out.push(sh("rounded", p, p, W - 2 * p, H - 2 * p, "", { sc: th.accent, sw: Math.max(2, u * 0.006), rd: 8 }));
      out.push(sh("rounded", p * 1.6, p * 1.6, W - 3.2 * p, H - 3.2 * p, "", { sc: th.acc2, sw: Math.max(1, u * 0.003), rd: 8 }));
      out.push(sh("circle", W / 2 - c / 2, top, c, c, th.soft));
    } else if (th.motif === "meander") {
      var n = Math.max(6, Math.round(W / (u * 0.14)));
      out = out.concat(meander(W, u * 0.04, n, th.accent, Math.max(2, u * 0.006)));
      out = out.concat(meander(W, H - u * 0.04 - W / n * 0.8, n, th.accent, Math.max(2, u * 0.006)));
      out.push(sh("circle", W / 2 - c / 2, top, c, c, th.soft));
    } else if (th.motif === "confetti") {
      DOTS.forEach(function (d, i) {
        var s = u * 0.035 * d[2];
        out.push(sh(i % 3 === 0 ? "star" : "circle", W * d[0] - s / 2, H * d[1] - s / 2, s, s, i % 2 ? th.accent : th.acc2, { op: 90 }));
      });
      out.push(sh("circle", W / 2 - c / 2, top, c, c, th.soft));
    } else if (th.motif === "rings") {
      var r = c * 0.75;
      out.push(sh("circle", W / 2 - r * 0.85, top + c * 0.12, r, r, "", { sc: th.accent, sw: Math.max(2, u * 0.008) }));
      out.push(sh("circle", W / 2 - r * 0.15, top + c * 0.12, r, r, "", { sc: th.acc2, sw: Math.max(2, u * 0.008) }));
      out.push(sh("rounded", u * 0.06, u * 0.06, W - u * 0.12, H - u * 0.12, "", { sc: th.acc2, sw: Math.max(1, u * 0.003), rd: 4 }));
    } else if (th.motif === "kite") {
      var kw = c * 0.55, kx = W / 2 - kw / 2, ky = top;
      out.push(sh("circle", -u * 0.2, H - u * 0.25, u * 0.7, u * 0.5, th.acc2, { op: 30 }));
      out.push(sh("diamond", kx, ky, kw, kw * 1.3, th.accent));
      out.push(ln(kx + kw / 2, ky + kw * 1.3, u * 0.12, u * 0.08, th.ink, Math.max(1, u * 0.004)));
      out.push(sh("diamond", W * 0.14, ky + c * 0.3, kw * 0.6, kw * 0.78, th.acc2));
      out.push(ln(W * 0.14 + kw * 0.3, ky + c * 0.3 + kw * 0.78, u * 0.08, u * 0.05, th.ink, Math.max(1, u * 0.003)));
    }
    return out;
  }
  // the icon of the set, in the middle of its pale shape (c × c from top)
  function icon(th, W, top, c) {
    if (th.motif === "rings" || th.motif === "kite") return [];
    var size = c * 0.5;
    return [ic(th.ico, W / 2 - size / 2, top + (c - size) / 2, size, th.accent, { sw: 1.4 })];
  }
  function texts(th, W, x, w, y, u, sizes, al) {
    var k = "set." + th.set + ".", o = al ? { al: al } : { al: "c" };
    function mix(a) { var r = {}; Object.keys(o).forEach(function (q) { r[q] = o[q]; }); Object.keys(a).forEach(function (q) { r[q] = a[q]; }); return r; }
    return [
      tx(x, y[0], w, L(k + "1"), mix({ font: "serif", b: 1, size: u * sizes[0], fc: th.ink, lh: 110 })),
      tx(x, y[1], w, L(k + "2"), mix({ font: "serif", i: 1, size: u * sizes[1], fc: th.sub || th.accent, lh: 115 })),
      tx(x, y[2], w, L(k + "3"), mix({ size: u * sizes[2], fc: th.ink, lh: 125 })),
      tx(x, y[3], w, L(k + "4"), mix({ size: u * sizes[3], fc: th.ink, op: 80, tr: 40, lh: 125 }))
    ];
  }

  // ---------- layouts ----------
  // How tall a text of the set will be (lines estimated from the longer
  // of its English and Greek texts; ~0.56 em a letter): the layouts
  // stack the texts from these, so nothing overlaps in either language.
  var LH = [1.38, 1.38, 1.42, 1.42];   // a text box is about 1.36 × its size for one line
  function heights(th, w, u, f) {
    return f.map(function (fs, n) {
      var o = L("set." + th.set + "." + (n + 1)), len = Math.max(String(o.en).length, String(o.el).length);
      var lines = Math.max(1, Math.ceil(len * 0.56 * fs * u / w));
      return lines * fs * u * LH[n];
    });
  }
  function stack(t0, hs, room, minGap) {
    var need = hs.reduce(function (a, b) { return a + b; }, 0);
    var gap = Math.max(minGap, Math.min(minGap * 4, (room - need) / 4));
    var y = [t0];
    for (var k = 1; k < hs.length; k++) y.push(y[k - 1] + hs[k - 1] + gap);
    return y;
  }
  // tall (post, story, invitation, poster, flyer): the motif and icon
  // in the top part, the texts under them, in the room that is left
  function tall(th, W, H) {
    var u = Math.min(W, H), r = H / W, sq = r < 1.2;
    var top = H * (r > 1.6 ? 0.14 : sq ? 0.07 : 0.1), c = u * (sq ? 0.3 : 0.42);
    if (th.motif === "meander") { top = Math.max(top, u * 0.15); if (sq) c = u * 0.22; }
    var f = sq ? [0.09, 0.055, 0.036, 0.03] : r > 1.6 ? [0.13, 0.072, 0.048, 0.04] : [0.11, 0.065, 0.042, 0.034];
    var bottom = u * (th.motif === "meander" ? 0.15 : 0.07);
    var t0 = top + c + u * 0.05, hs = heights(th, W * 0.8, u, f);
    var y = stack(t0, hs, H - t0 - bottom, u * 0.02);
    return motif(th, W, H, top, c).concat(icon(th, W, top, c)).concat(texts(th, W, W * 0.1, W * 0.8, y, u, f));
  }
  // wide (a card): the icon left, the texts right
  function wide(th, W, H) {
    var u = Math.min(W, H), items = motif(th, W, H, H * 0.12, u * 0.6);
    if (th.motif !== "rings" && th.motif !== "kite") {
      items = items.filter(function (it) { return !(it.k === "shape" && it.fc === th.soft); });
      items.push(sh("circle", W * 0.08, H / 2 - u * 0.3, u * 0.6, u * 0.6, th.soft));
      items.push(ic(th.ico, W * 0.08 + u * 0.12, H / 2 - u * 0.18, u * 0.36, th.accent, { sw: 1.4 }));
    }
    var f = [0.13, 0.075, 0.055, 0.047], hs = heights(th, W * 0.52, u, f);
    var need = hs.reduce(function (a, b) { return a + b; }, 0) + u * 0.12;
    var y = stack(Math.max(H * 0.08, (H - need) / 2), hs, Math.min(H * 0.84, need), u * 0.03);
    return items.concat(texts(th, W, W * 0.42, W * 0.52, y, u, f, "l"));
  }

  var PRINT = {
    card: { preset: "card-post", w: PW, h: PH, unit: "mm", draw: wide },
    invite: { preset: "invite", w: IW, h: IH, unit: "mm", draw: tall },
    poster: { preset: "poster-a4", w: A4W, h: A4H, unit: "mm", draw: tall },
    flyer: { preset: "flyer-a5", w: A5W, h: A5H, unit: "mm", draw: tall }
  };
  function nameOf(th, kind) {
    var a = L("set." + th.set), b = L("set." + kind), o = {};
    Object.keys(a).forEach(function (lg) { o[lg] = a[lg] + " · " + (b[lg] != null ? b[lg] : b.en); });
    return o;
  }
  function T(th, kind, preset, w, h, unit, draw) {
    var id = "set-" + th.set + "-" + kind, nm = nameOf(th, kind);
    var tpl = { id: id, cat: "sets", set: th.set, preset: preset, en: nm.en, el: nm.el, w: w, h: h, unit: unit,
      tags: L("set." + th.set + ".tags"), pages: [{ bg: th.bg, items: draw(th, w, h) }] };
    if (PACK) tpl[PACK] = nm[PACK];
    return tpl;
  }

  var SETS = [];
  THEMES.forEach(function (th) {
    var p = PRINT[th.print];
    SETS.push(T(th, "post", "ig-post", 1080, 1080, "px", tall));
    SETS.push(T(th, "story", "story", 1080, 1920, "px", tall));
    SETS.push(T(th, th.print, p.preset, p.w, p.h, p.unit, p.draw));
  });

  var cat = L("tcat.sets"), row = ["sets", cat.en, cat.el];
  if (PACK && cat[PACK] != null) row[PACK] = cat[PACK];
  if (!TPL.CATS.some(function (c) { return c[0] === "sets"; })) TPL.CATS.unshift(row);
  SETS.forEach(function (tpl) { TPL.list.push(tpl); });
  TPL.SETS = THEMES.map(function (th) { return th.set; });
  if (typeof module !== "undefined" && module.exports) module.exports = TPL;
})(this);
