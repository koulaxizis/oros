// ============================================================
// orOS Atelier — packs.js: more icons and emoji (wave PK-1, the
// Canva-level plan wave 1, Chris 2026-12-22)
// The Elements panel's "More icons and emoji": Tabler (outline, solid),
// Phosphor (five weights), Lucide and Fluent Emoji (colour, one colour),
// about 16 000 icons and 3 200 emoji from orOS's own mirror
// (designkit/packs.js). A pack downloads the first time it is opened
// (its size is on the button), is checked, and stays on this device.
//   - an icon is placed as an icon element that carries its own
//     outlines (ext.ip): it recolours like the built-in icons and
//     draws in every export and on every device without the pack
//   - an emoji becomes a group of ordinary shapes (the SVG read by
//     Layout's reader, atelier/svgin.js): every part can be recoloured,
//     and the context bar's Colours changes one colour in all of it
//   - Greek words find icons through the Greek words of the built-in
//     icons (library/icons.js): "καρδιά" looks for "heart"
// Nothing is placed from the pack's text as markup: icon outlines are
// checked path data; emoji thumbnails are pictures (<img>) of the
// sanitized SVG, which run nothing.
// ============================================================
(function () {
  "use strict";

  var AT = window.AT, t = AT.t, el = AT.el, ED = AT.ed;
  var PK = window.orosDK && window.orosDK.packs, MEDIA = window.orosDK && window.orosDK.media;
  var ICONS = window.ATELIER_ICONS;
  if (!PK) return;

  var STR = {
    en: {
      "pk.title": "More icons and emoji",
      "pk.hint": "Free sets from orOS's own library. Each downloads once, the first time you open it, and then works without internet.",
      "pk.set.tabler": "Tabler", "pk.set.phosphor": "Phosphor", "pk.set.lucide": "Lucide", "pk.set.fluent": "Emoji",
      "pk.st.tabler-line": "Outline", "pk.st.tabler-solid": "Solid",
      "pk.st.phosphor-regular": "Regular", "pk.st.phosphor-bold": "Bold", "pk.st.phosphor-fill": "Filled", "pk.st.phosphor-light": "Light", "pk.st.phosphor-thin": "Thin",
      "pk.st.lucide": "Outline", "pk.st.fluent-flat": "Colour", "pk.st.fluent-mono": "One colour",
      "pk.info": "{n} icons · {mb} MB · {lic}", "pk.infoE": "{n} emoji · {mb} MB · {lic}",
      "pk.get": "Download ({mb} MB)", "pk.getting": "Downloading…",
      "pk.fail": "The pack could not be downloaded. Check the connection and try again.",
      "pk.bad": "The pack did not match orOS's check, so it was not kept.",
      "pk.search": "Search {n}", "pk.none": "Nothing found. Try another word, or the English one.",
      "pk.remove": "Remove from this device", "pk.removed": "Removed. It downloads again when you open it.",
      "pk.credit": "{name} by {by}, {lic} licence: free for any use.",
      "pk.placing": "Adding…", "pk.placeFail": "This one could not be added."
    },
    el: {
      "pk.title": "Περισσότερα εικονίδια και emoji",
      "pk.hint": "Δωρεάν σετ από τη βιβλιοθήκη του orOS. Το καθένα κατεβαίνει μία φορά, την πρώτη φορά που θα το ανοίξεις, και μετά δουλεύει χωρίς internet.",
      "pk.set.tabler": "Tabler", "pk.set.phosphor": "Phosphor", "pk.set.lucide": "Lucide", "pk.set.fluent": "Emoji",
      "pk.st.tabler-line": "Περίγραμμα", "pk.st.tabler-solid": "Γεμάτα",
      "pk.st.phosphor-regular": "Κανονικά", "pk.st.phosphor-bold": "Έντονα", "pk.st.phosphor-fill": "Γεμάτα", "pk.st.phosphor-light": "Λεπτά", "pk.st.phosphor-thin": "Πολύ λεπτά",
      "pk.st.lucide": "Περίγραμμα", "pk.st.fluent-flat": "Έγχρωμα", "pk.st.fluent-mono": "Μονόχρωμα",
      "pk.info": "{n} εικονίδια · {mb} MB · {lic}", "pk.infoE": "{n} emoji · {mb} MB · {lic}",
      "pk.get": "Λήψη ({mb} MB)", "pk.getting": "Λήψη…",
      "pk.fail": "Το πακέτο δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "pk.bad": "Το πακέτο δεν πέρασε τον έλεγχο του orOS, γι' αυτό δεν κρατήθηκε.",
      "pk.search": "Αναζήτηση σε {n}", "pk.none": "Δεν βρέθηκε τίποτα. Δοκίμασε άλλη λέξη ή την αγγλική.",
      "pk.remove": "Αφαίρεση από τη συσκευή", "pk.removed": "Αφαιρέθηκε. Θα κατέβει ξανά όταν το ανοίξεις.",
      "pk.credit": "{name}, δημιουργός: {by}, άδεια {lic}: ελεύθερο για κάθε χρήση.",
      "pk.placing": "Προσθήκη…", "pk.placeFail": "Αυτό δεν μπόρεσε να προστεθεί."
    }
  };
  AT.addStrings(STR);

  // ---------- Greek words → English (from the built-in icons) ----------
  var GR = null;
  function greek() {
    if (GR) return GR;
    GR = {};
    ((ICONS && ICONS.list) || []).forEach(function (e) {
      var en = [e[0].replace(/-/g, " ")].concat(String(e[2] || "").split(/\s+/).slice(0, 3));
      String(e[3] || "").split(/[\s,]+/).forEach(function (w) {
        w = PK.fold(w);
        if (w.length < 3) return;
        var list = GR[w] = GR[w] || [];
        en.forEach(function (x) { x = PK.fold(x); if (x && list.indexOf(x) < 0 && list.length < 8) list.push(x); });
      });
    });
    return GR;
  }
  var HAS_GREEK = /[\u0370-\u03ff\u1f00-\u1fff]/;
  function syn(w) {
    if (!HAS_GREEK.test(w)) return [];
    var g = greek(), out = [];
    Object.keys(g).forEach(function (k) {
      if (k.indexOf(w) === 0 && out.length < 16) g[k].forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
    });
    return out;
  }

  // What search by meaning reads of a pack item: its name and words.
  function packMeaningText(item) {
    return [String(item[0]).replace(/-/g, " "), item[2]].filter(Boolean).join(". ");
  }
  AT.packMeaningText = packMeaningText;

  // ---------- state ----------
  var st = { set: PK.SETS[0].id, pack: PK.SETS[0].packs[0], q: "", limit: 120, busy: "", err: "", have: {} };
  var urls = [];
  function dropUrls() { urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; }
  function mb(n) { return (n / 1048576).toFixed(1); }
  function btn(cls, label, fn) {
    var b = el("button", cls, label);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function setOf(id) { return PK.SETS.filter(function (s) { return s.id === id; })[0] || PK.SETS[0]; }

  function credit(P, id, item) {
    var kind = P.kind === "color" ? "illus" : "icon";
    var c = { src: "orospacks", id: "orospacks:" + id + "/" + item[0], kind: kind, title: item[0].replace(/-/g, " "),
      author: P.by, authorUrl: "", page: P.url, lic: "permissive", licVer: "", licUrl: PK.MIRROR + "LICENSE-" + P.set + ".txt" };
    return MEDIA ? MEDIA.normCredit(c) : null;
  }
  function boxSize() { return Math.min(AT.doc.setup.w, AT.doc.setup.h) * 0.25; }

  function placeMono(pack, item) {
    var ip = PK.iconExt(pack, item);
    if (!ip) { AT.toast(t("pk.placeFail")); return; }
    var P = PK.PACKS[pack.id], s = boxSize();
    var ico = ("pk-" + item[0]).replace(/[^a-z0-9-]/g, "-").slice(0, 48);
    var spec = { k: "icon", ico: ico, sc: "#000000", w: s, h: s, sw: pack.mode === "f" ? 0 : (pack.sw || 2), ext: { ip: ip } };
    var cr = credit(P, pack.id, item);
    if (cr) spec.cr = cr;
    if (window.matchMedia("(max-width: 760px)").matches && AT.closeDrawer) AT.closeDrawer();
    ED.add(spec);
  }
  function placeColor(pack, item) {
    var P = PK.PACKS[pack.id];
    if (!AT.io || !AT.io.placeSvgText) return;
    AT.io.placeSvgText(item[3], boxSize(), { cr: credit(P, pack.id, item) }).then(function (ids) {
      if (!ids.length) AT.toast(t("pk.placeFail"));
    });
  }

  // a mono icon's thumbnail, built node by node from checked path data
  var SVG_NS = "http://www.w3.org/2000/svg";
  function monoThumb(pack, item, size) {
    var ip = PK.iconExt(pack, item);
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + pack.vb + " " + pack.vb);
    svg.setAttribute("width", String(size)); svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    if (pack.mode === "f") { svg.setAttribute("fill", "currentColor"); svg.setAttribute("stroke", "none"); }
    else {
      svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", String((pack.sw || 2) * pack.vb / 24)); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    }
    (ip ? ip.p : []).forEach(function (d) {
      var p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    });
    return svg;
  }
  // a colour emoji's thumbnail: a picture of the sanitized SVG
  function colorThumb(item, size) {
    var img = el("img");
    img.width = size; img.height = size; img.alt = ""; img.loading = "lazy"; img.decoding = "async";
    var clean = MEDIA && MEDIA.sanitizeSvg ? MEDIA.sanitizeSvg(item[3]) : null;
    if (clean && clean.svg) {
      var u = URL.createObjectURL(new Blob([clean.svg], { type: "image/svg+xml" }));
      urls.push(u);
      img.src = u;
    }
    return img;
  }

  function open(id) {
    st.pack = id; st.err = ""; st.limit = 120;
    var P = PK.PACKS[id];
    if (!P) return;
    PK.has(id).then(function (h) {
      st.have[id] = h;
      if (h) return load(id);
      AT.renderDrawer();
    });
  }
  function load(id) {
    st.busy = id; st.err = "";
    AT.renderDrawer();
    return PK.get(id).then(function () {
      st.busy = ""; st.have[id] = true;
      AT.renderDrawer();
    }, function (e) {
      st.busy = "";
      st.err = e && (e.message === "sha" || e.message === "size" || e.message === "pack") ? "bad" : "fail";
      AT.renderDrawer();
    });
  }

  // PK-G (wave 4, Gate parity): the Assistant's and Ask Atelier's "add
  // an icon" also finds the icons of the packs this device has: the
  // stored outline packs are read first (packsReady), then packIcon(word)
  // answers at once: a pack icon whose name is the word (or its English
  // word, for a Greek one), as an icon element's fields, or null.
  var MONO = PK.SETS.filter(function (s) { return s.kind === "mono"; }).reduce(function (a, s) { return a.concat(s.packs); }, []);
  AT.packsReady = function () {
    return PK.stored().then(function (have) {
      return Promise.all(MONO.filter(function (id) { return have[id]; }).map(function (id) { return PK.get(id).then(null, function () { return null; }); }));
    }, function () { return []; });
  };
  AT.packIcon = function (word) {
    var w = PK.fold(String(word || "")).trim().replace(/\s+/g, "-");
    if (!w) return null;
    var alts = [w].concat((syn(w) || []).map(function (x) { return PK.fold(x).replace(/\s+/g, "-"); }));
    for (var i = 0; i < MONO.length; i++) {
      var pack = PK.loaded(MONO[i]);
      if (!pack) continue;
      for (var j = 0; j < pack.items.length; j++) {
        var item = pack.items[j];
        if (alts.indexOf(item[0]) < 0) continue;
        var ip = PK.iconExt(pack, item);
        if (!ip) continue;
        var o = { ico: ("pk-" + item[0]).replace(/[^a-z0-9-]/g, "-").slice(0, 48), ext: { ip: ip }, sw: pack.mode === "f" ? 0 : (pack.sw || 2) };
        var cr = credit(PK.PACKS[MONO[i]], MONO[i], item);
        if (cr) o.cr = cr;
        return o;
      }
    }
    return null;
  };

  AT.packsSection = function (body, sec) {
    dropUrls();
    var s = sec(t("pk.title"));
    s.appendChild(el("p", "hint", t("pk.hint")));
    // the sets
    var sets = el("div", "chips");
    PK.SETS.forEach(function (S) {
      sets.appendChild(btn("chip-btn" + (st.set === S.id ? " on" : ""), t("pk.set." + S.id), function () {
        st.set = S.id; open(S.packs[0]);
      }));
    });
    s.appendChild(sets);
    var S = setOf(st.set);
    if (S.packs.indexOf(st.pack) < 0) st.pack = S.packs[0];
    if (S.packs.length > 1) {
      var styles = el("div", "chips");
      S.packs.forEach(function (id) {
        styles.appendChild(btn("chip-btn" + (st.pack === id ? " on" : ""), t("pk.st." + id), function () { open(id); }));
      });
      s.appendChild(styles);
    }
    var P = PK.PACKS[st.pack];
    if (!P) { body.appendChild(s); return; }
    var info = t(P.kind === "color" ? "pk.infoE" : "pk.info", { n: P.count.toLocaleString(AT.locale()), mb: mb(P.size), lic: P.lic });

    var pack = PK.loaded(st.pack);
    if (!pack) {
      // not in memory: on this device (read it) or not yet (offer the download)
      var id = st.pack;
      if (!st.busy && !st.err && st.have[id] !== false) setTimeout(function () { if (st.pack === id && !st.busy) open(id); }, 0);
      s.appendChild(el("p", "pk-info", info));
      if (st.err) s.appendChild(el("p", "hint warn", t(st.err === "bad" ? "pk.bad" : "pk.fail")));
      if (st.busy === id) s.appendChild(el("p", "hint", t("pk.getting")));
      else if (st.have[id] === false || st.err) {
        s.appendChild(btn("btn primary block", t("pk.get", { mb: mb(P.size) }), function () { load(id); }));
      }
      body.appendChild(s);
      return;
    }
    var q = el("input", "inp sm");
    q.type = "search"; q.placeholder = t("pk.search", { n: P.count.toLocaleString(AT.locale()) }); q.setAttribute("aria-label", q.placeholder);
    q.value = st.q;
    s.appendChild(q);
    var grid = el("div", "ico-grid" + (pack.kind === "color" ? " pk-emoji" : ""));
    s.appendChild(grid);
    function fill() {
      dropUrls();
      grid.innerHTML = "";
      var list = PK.search(pack, st.q, { syn: syn });
      if (!list.length) grid.appendChild(el("p", "hint", t("pk.none")));
      list.slice(0, st.limit).forEach(function (item) { grid.appendChild(tile(item)); });
      if (list.length > st.limit) {
        grid.appendChild(btn("btn small block", "+" + (list.length - st.limit), function () { st.limit += 240; fill(); }));
      }
      if (AT.meaning) {
        // the pack's items found by meaning too (atelier/meaning.js)
        var host = el("div", "mn-part");
        grid.appendChild(host);
        AT.meaning.block(host, st.q, function () {
          return pack.items.map(function (item) { return { k: item[0], text: packMeaningText(item) }; });
        }, list.map(function (item) { return item[0]; }), function (keys, box) {
          box.className = "mn-box ico-grid" + (pack.kind === "color" ? " pk-emoji" : "");
          var by = {};
          pack.items.forEach(function (item) { by[item[0]] = item; });
          keys.forEach(function (k) { if (by[k]) box.appendChild(tile(by[k])); });
        }, function () {
          // the pack's vectors made ahead (designkit/packs.js vectors), so
          // the device does not embed thousands of names
          var id = st.pack;
          return PK.vectors(id).then(function (v) {
            return v ? AT.meaning.seed(pack.items.map(packMeaningText), v) : false;
          });
        });
      }
    }
    function tile(item) {
      var b = el("button", "el-tile ico");
      b.type = "button";
      b.title = item[0].replace(/-/g, " "); b.setAttribute("aria-label", b.title);
      b.appendChild(pack.kind === "color" ? colorThumb(item, 30) : monoThumb(pack, item, 26));
      b.addEventListener("click", function () {
        if (pack.kind === "color") placeColor(pack, item); else placeMono(pack, item);
      });
      return b;
    }
    var timer = null;
    q.addEventListener("input", function () {
      st.q = q.value; st.limit = 120;
      clearTimeout(timer);
      timer = setTimeout(fill, 120);
    });
    fill();
    s.appendChild(el("p", "hint", t("pk.credit", { name: P.name, by: P.by, lic: P.lic }) + " " + info));
    s.appendChild(btn("btn small", t("pk.remove"), function () {
      PK.remove(st.pack).then(function () {
        st.have[st.pack] = false;
        AT.toast(t("pk.removed"));
        AT.renderDrawer();
      });
    }));
    body.appendChild(s);
  };
})();
