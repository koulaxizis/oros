// ============================================================
// orOS Atelier — photomeaning.js: find your photos by what is in
// them, and photos like one (wave ATM-2, the Canva-level plan wave 2,
// Chris 2026-12-22)
// Uploads › "Search your photos": "dog on the beach" (or «σκύλος στην
// παραλία») finds the pictures of /internal/Assets that show it, and
// the ≈ button of a picture finds the ones that look like it. Same
// engine as Files › Photos "Search by description" (OpenAI CLIP
// ViT-B/32, ../files/clip.js), on this device; nothing is sent.
//   - the model files are Files' (IndexedDB "oros-files-clip"): when
//     photo search is on in Files nothing is downloaded; else the first
//     use asks and downloads them once (with the Greek → English
//     translation model when the interface is Greek, ../translate)
//   - Atelier's own index: one packed CLIP vector per picture, keyed
//     "c|<model version>|<picture id>" in IndexedDB
//     "oros-atelier-meaning" (store "v", beside the text vectors of
//     meaning.js, which reads only 384-number ones); a picture's id is
//     the hash of its content, so a vector never goes stale; vectors of
//     pictures that are gone are dropped; made one picture at a time
//     while the page is idle; never synced; in the factory reset list
//   - pictures only in the cloud are left out (never downloaded for
//     the index)
//   - results are drawn by the caller with its own tiles
// API (AT.photoMeaning):
//   block(host, tile)  the search field and its results into host;
//                      tile(id) → element of one picture
//   similar(id)        show the pictures that look like this one in the
//                      last block drawn
//   simButton(id)      the ≈ button of a picture tile (calls similar)
// ============================================================
(function () {
  "use strict";

  var AT = window.AT, t = AT.t, el = AT.el, A = AT.A;

  var STR = {
    en: {
      "pm.h": "Search your photos",
      "pm.ph": "Describe a photo, e.g. dog on the beach",
      "pm.offer": "Find photos by what is in them",
      "pm.offerHint": "orOS looks at your photos and finds what you describe, or photos that look like one. It downloads an image model once (about {mb} MB); it works on this device, without internet, and your photos never leave it.",
      "pm.offerEl": "For searches in Greek it also downloads the Greek → English model (about {mb} MB).",
      "pm.get": "Download", "pm.getting": "Downloading… {p}%",
      "pm.fail": "The model could not be downloaded. Check the connection and try again.",
      "pm.prep": "Looking at your photos… {i} of {n}",
      "pm.none": "No photo looks like that.",
      "pm.noPics": "No photos on this device yet: upload some first.",
      "pm.sim": "Find similar",
      "pm.simOf": "Photos like this one",
      "pm.simNone": "No other photo looks like this one.",
      "pm.all": "Show all",
      "pm.en": "Searched in English: “{q}”",
      "pm.noGreek": "The Greek → English model is not on this device: try the search in English."
    },
    el: {
      "pm.h": "Ψάξε στις φωτογραφίες σου",
      "pm.ph": "Περίγραψε μια φωτογραφία, π.χ. σκύλος στην παραλία",
      "pm.offer": "Βρες φωτογραφίες από αυτό που δείχνουν",
      "pm.offerHint": "Το orOS κοιτάζει τις φωτογραφίες σου και βρίσκει αυτό που περιγράφεις ή φωτογραφίες που μοιάζουν με μία. Κατεβάζει μία φορά ένα μοντέλο εικόνας (περίπου {mb} MB)· δουλεύει στη συσκευή, χωρίς internet, και οι φωτογραφίες σου δεν φεύγουν από αυτήν.",
      "pm.offerEl": "Για αναζητήσεις στα ελληνικά κατεβάζει και το μοντέλο ελληνικά → αγγλικά (περίπου {mb} MB).",
      "pm.get": "Λήψη", "pm.getting": "Λήψη… {p}%",
      "pm.fail": "Το μοντέλο δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "pm.prep": "Κοιτάζω τις φωτογραφίες σου… {i} από {n}",
      "pm.none": "Καμία φωτογραφία δεν μοιάζει έτσι.",
      "pm.noPics": "Δεν υπάρχουν ακόμη φωτογραφίες σε αυτή τη συσκευή: ανέβασε πρώτα μερικές.",
      "pm.sim": "Βρες παρόμοιες",
      "pm.simOf": "Φωτογραφίες σαν αυτή",
      "pm.simNone": "Καμία άλλη φωτογραφία δεν μοιάζει με αυτή.",
      "pm.all": "Όλες",
      "pm.en": "Αναζήτηση στα αγγλικά: «{q}»",
      "pm.noGreek": "Το μοντέλο ελληνικά → αγγλικά δεν είναι σε αυτή τη συσκευή: δοκίμασε την αναζήτηση στα αγγλικά."
    }
  };
  AT.addStrings(STR);

  var MB_GUESS = 165;            // shown until clip.js says its own size
  var MIN_Q = 2;
  var GREEK = /[\u0370-\u03ff\u1f00-\u1fff]/;

  // ---------- the engines (loaded when first used) ----------
  function stamp() {
    var v = (document.querySelector('script[src*="core.js?v="]') || {}).src || "", m = v.match(/[?&]v=([^&#]+)/);
    return m ? "?v=" + m[1] : "";
  }
  function script(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement("script");
      s.src = src + stamp();
      s.onload = ok;
      s.onerror = function () { fail(new Error("script")); };
      document.head.appendChild(s);
    });
  }
  var clipP = null;
  function clip() {
    if (window.OrosClip) return Promise.resolve(window.OrosClip);
    if (!clipP) {
      clipP = (window.OrosClipCore ? Promise.resolve() : script("../files/clip-core.js")).then(function () {
        return window.OrosClip ? null : script("../files/clip.js");
      }).then(function () {
        if (!window.OrosClip) throw new Error("clip");
        return window.OrosClip;
      });
      clipP.catch(function () { clipP = null; });
    }
    return clipP;
  }
  var readyKnown = false;
  function ready() {
    if (readyKnown) return Promise.resolve(true);
    return clip().then(function (C) { return C.ready(); }).then(function (r) { if (r) readyKnown = true; return !!r; }, function () { return false; });
  }
  var trP = null;
  function translator() {
    if (window.OrosTranslate) return Promise.resolve(window.OrosTranslate);
    if (!trP) {
      trP = script("../translate/engine.js").then(function () { return window.OrosTranslate || null; }, function () { trP = null; return null; });
    }
    return trP;
  }
  // the Greek → English model's size when the interface is Greek and it
  // is not on this device yet, else 0
  function greekMb() {
    if (AT.LANG !== "el") return Promise.resolve(0);
    return translator().then(function (tr) {
      if (!tr || tr.froms().indexOf("el") < 0) return 0;
      return Promise.resolve(tr.status("el", "en")).then(function (st) { return st && !st.ok ? Math.round(st.mb || 0) : 0; }, function () { return 0; });
    }, function () { return 0; });
  }
  // → { q (what CLIP reads), shown (English, when translated), failed }
  // CLIP reads English: Greek letters are put into English first.
  function toEnglish(q) {
    if (!GREEK.test(q)) return Promise.resolve({ q: q });
    return translator().then(function (tr) {
      if (!tr || tr.froms().indexOf("el") < 0) return { q: q, failed: true };
      return tr.translate(q, { from: "el", to: "en", engine: "bergamot" }).then(function (r) {
        var en = r && r.text ? String(r.text).trim() : "";
        return en ? { q: en, shown: en } : { q: q, failed: true };
      }, function () { return { q: q, failed: true }; });
    });
  }

  // ---------- the index ----------
  var DB_NAME = "oros-atelier-meaning", dbP = null;
  function db() {
    if (!dbP) {
      dbP = new Promise(function (resolve, reject) {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains("v")) req.result.createObjectStore("v"); };
        req.onsuccess = function () { var d = req.result; d.onversionchange = function () { d.close(); dbP = null; }; resolve(d); };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error("blocked")); };
      });
      dbP.catch(function () { dbP = null; });
    }
    return dbP;
  }
  function prefix(C) { return "c|" + C.VER + "|"; }
  var vecs = null;                // Map picture id → Int8Array(512)
  function loadVecs(C) {
    if (vecs) return Promise.resolve(vecs);
    var p = prefix(C);
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var out = new Map(), tr = d.transaction("v", "readonly");
        var req = tr.objectStore("v").openCursor(IDBKeyRange.bound(p, p + "\uffff"));
        req.onsuccess = function () {
          var c = req.result;
          if (!c) return;
          if (c.value instanceof Int8Array && c.value.length === 512) out.set(String(c.key).slice(p.length), c.value);
          c.continue();
        };
        tr.oncomplete = function () { resolve(out); };
        tr.onerror = tr.onabort = function () { reject(tr.error || new Error("idb")); };
      });
    }).then(function (m) { vecs = m; return m; }, function () { vecs = new Map(); return vecs; });
  }
  function write(C, puts, drops) {
    var p = prefix(C);
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var tr = d.transaction("v", "readwrite"), s = tr.objectStore("v");
        puts.forEach(function (x) { s.put(x[1], p + x[0]); });
        drops.forEach(function (id) { s.delete(p + id); });
        tr.oncomplete = tr.onerror = tr.onabort = function () { resolve(); };
      });
    }, function () { /* no IndexedDB: kept for this session only */ });
  }
  function fsApi() {
    try { return (window.parent && window.parent.orosFS) || window.orosFS || null; }
    catch (e) { return window.orosFS || null; }
  }
  function within(p, ms) {
    return new Promise(function (resolve, reject) {
      var tm = setTimeout(function () { reject(new Error("timeout")); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(tm); resolve(v); }, function (e) { clearTimeout(tm); reject(e); });
    });
  }
  // the pictures of /internal/Assets on this device → [id] (null: unknown)
  function pictures() {
    var F = fsApi();
    if (!F) return Promise.resolve(null);
    return within(F.ls(A.FOLDER), 20000).then(function (list) {
      return (Array.isArray(list) ? list : []).filter(function (e) {
        return e && !e.dir && !e.cloud && A.ID_RE.test(e.name || "");
      }).map(function (e) { return e.name; });
    }, function (e) { return e && e.code === "ENOENT" ? [] : null; });
  }
  function idle() {
    return new Promise(function (resolve) {
      var go = function () {
        if (document.hidden) { setTimeout(go, 1500); return; }
        if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(function () { resolve(); }, { timeout: 800 });
        else setTimeout(resolve, 30);
      };
      go();
    });
  }
  // ix: the pictures seen (ids), how many have a vector, the running job
  // fresh: a pass ran since the panel was drawn (a new upload draws it again)
  var ix = { ids: null, i: 0, n: 0, job: null, fresh: false };
  function index() {
    if (ix.job || ix.fresh) return ix.job || Promise.resolve();
    ix.fresh = true;
    ix.job = clip().then(function (C) {
      return Promise.all([pictures(), loadVecs(C)]).then(function (r) {
        var ids = r[0], m = r[1];
        if (!ids) { ix.ids = ix.ids || []; return; }
        ix.ids = ids;
        var here = {}, todo = [];
        ids.forEach(function (id) { here[id] = 1; if (!m.has(id)) todo.push(id); });
        var gone = [];
        m.forEach(function (v, id) { if (!here[id]) gone.push(id); });
        gone.forEach(function (id) { m.delete(id); });
        ix.n = ids.length; ix.i = ids.length - todo.length;
        tell();
        var chain = gone.length ? write(C, [], gone) : Promise.resolve();
        todo.forEach(function (id) {
          chain = chain.then(idle).then(function () { return A.blob(id); }).then(function (b) {
            if (!b) return null;
            return C.embedImage(b).then(function (v) { return window.OrosClipCore.pack(v); });
          }).then(function (packed) {
            ix.i++;
            if (!packed) return;
            m.set(id, packed);
            tell();
            return write(C, [[id, packed]], []);
          }, function () { ix.i++; });   // a picture that cannot be read is left out
        });
        return chain;
      });
    }).then(function () { ix.job = null; tell(); }, function () { ix.job = null; tell(); });
    return ix.job;
  }
  var listeners = [], tellTimer = 0;
  function tell() {
    if (tellTimer) return;
    tellTimer = setTimeout(function () {
      tellTimer = 0;
      listeners = listeners.filter(function (fn) { return fn(); });
    }, 400);
  }

  // ---------- searches ----------
  var qCache = { q: "", r: null };
  function byText(q) {
    return clip().then(function (C) {
      var hit = qCache.q === q ? Promise.resolve(qCache.r) : toEnglish(q).then(function (en) {
        return C.embedText(en.q).then(function (v) {
          var r = { v: v, en: en };
          if (!en.failed) qCache = { q: q, r: r };      // a translation that failed is tried again
          return r;
        });
      });
      return hit.then(function (r) {
        return loadVecs(C).then(function (m) {
          var items = [];
          m.forEach(function (v, k) { items.push({ k: k, v: v }); });
          return { keys: window.OrosClipCore.rank(r.v, items, { max: 60 }).map(function (x) { return x.k; }), en: r.en };
        });
      });
    });
  }
  function bySimilar(id) {
    return clip().then(function (C) {
      return loadVecs(C).then(function (m) {
        var self = m.get(id);
        if (!self) return null;           // not looked at yet
        var q = new Float32Array(self.length);
        for (var i = 0; i < self.length; i++) q[i] = self[i];
        var items = [];
        m.forEach(function (v, k) { if (k !== id) items.push({ k: k, v: v }); });
        // two photos of dogs score about 0.72, a dog and a cat 0.67, unrelated photos 0.4–0.5 (packed vectors)
        return { keys: window.OrosClipCore.rank(q, items, { min: 0.65, spread: 0.3, max: 60 }).map(function (x) { return x.k; }) };
      });
    });
  }

  // ---------- the part in Uploads ----------
  var dl = { busy: false, p: 0, err: false };
  var cur = null;                 // { kind: "text", q } | { kind: "sim", id }
  var last = null;                // the last block drawn: { host, draw }
  function mbOf() { return (window.OrosClip && window.OrosClip.MB) || MB_GUESS; }

  function offer(out, redraw) {
    var box = el("div", "mn-offer");
    box.appendChild(el("div", "pn-h", t("pm.offer")));
    box.appendChild(el("p", "hint", t("pm.offerHint", { mb: mbOf() })));
    var elHint = el("p", "hint");
    box.appendChild(elHint);
    greekMb().then(function (n) { if (n) elHint.textContent = t("pm.offerEl", { mb: n }); });
    if (dl.err) box.appendChild(el("p", "hint", t("pm.fail")));
    var b = el("button", "btn primary block", dl.busy ? t("pm.getting", { p: Math.round(dl.p * 100) }) : t("pm.get"));
    b.type = "button";
    b.disabled = dl.busy;
    b.addEventListener("click", function () {
      if (dl.busy) return;
      dl = { busy: true, p: 0, err: false };
      redraw();
      Promise.all([clip(), greekMb()]).then(function (r) {
        var C = r[0], gmb = r[1], share = gmb ? 0.85 : 1;
        return C.install(function (p) { dl.p = p * share; tell(); }).then(function () {
          if (!gmb) return;
          return translator().then(function (tr) {
            if (!tr) return;
            return tr.install("el", "en", { progress: function (p) { dl.p = share + p * (1 - share); tell(); } })
              .catch(function () { /* Greek searches say so */ });
          });
        });
      }).then(function () {
        dl = { busy: false, p: 1, err: false };
        readyKnown = true;
        redraw();
      }, function () {
        dl = { busy: false, p: 0, err: true };
        redraw();
      });
    });
    box.appendChild(b);
    out.appendChild(box);
  }

  function results(out, keys, tile, title) {
    if (title) out.appendChild(el("div", "pn-h mn-h", title));
    var g = el("div", "up-grid");
    keys.forEach(function (id) { g.appendChild(tile(id)); });
    out.appendChild(g);
  }

  function block(host, tile) {
    host.innerHTML = "";
    ix.fresh = false;
    var s = el("div", "pn-sec pm-sec");
    s.appendChild(el("div", "pn-h", t("pm.h")));
    var inp = el("input", "inp sm pm-q");
    inp.type = "search";
    inp.placeholder = t("pm.ph");
    inp.setAttribute("aria-label", t("pm.h"));
    inp.maxLength = 200;
    if (cur && cur.kind === "text") inp.value = cur.q;
    s.appendChild(inp);
    var out = el("div", "pm-out");
    out.setAttribute("aria-live", "polite");
    s.appendChild(out);
    host.appendChild(s);

    var gen = 0;
    // drawn into a box off the page, then swapped in at once: no flicker
    // while the download or the index redraws it
    function draw() {
      var my = ++gen;
      if (!cur) { out.innerHTML = ""; return; }
      var box = el("div");
      function show() {
        if (my !== gen) return;
        out.innerHTML = "";
        while (box.firstChild) out.appendChild(box.firstChild);
      }
      ready().then(function (ok) {
        if (my !== gen) return;
        if (!ok || dl.busy) { offer(box, draw); show(); return; }   // busy: the Greek model may still be coming
        index();
        var top = el("div", "pm-top");
        box.appendChild(top);
        if (ix.job && ix.n) top.appendChild(el("p", "hint", t("pm.prep", { i: Math.min(ix.i, ix.n), n: ix.n })));
        if (ix.ids && !ix.ids.length) { box.appendChild(el("p", "hint", t("pm.noPics"))); show(); return; }
        var p = cur.kind === "sim" ? bySimilar(cur.id) : byText(cur.q);
        p.then(function (r) {
          if (my !== gen) return;
          if (cur.kind === "sim") {
            var bar = el("div", "pm-bar");
            bar.appendChild(el("span", "pn-h", t("pm.simOf")));
            var all = el("button", "btn small", t("pm.all"));
            all.type = "button";
            all.addEventListener("click", function () { cur = null; draw(); });
            bar.appendChild(all);
            top.appendChild(bar);
            var self = el("div", "up-grid pm-self");
            self.appendChild(tile(cur.id));
            top.appendChild(self);
            // r null: not looked at yet, the next step of the index draws again
            if (r && !r.keys.length && !ix.job) box.appendChild(el("p", "hint", t("pm.simNone")));
            else if (r) results(box, r.keys, tile);
          } else {
            if (r.en && r.en.failed) top.appendChild(el("p", "hint", t("pm.noGreek")));
            else if (r.en && r.en.shown) top.appendChild(el("p", "hint", t("pm.en", { q: r.en.shown })));
            if (!r.keys.length) { if (!ix.job) box.appendChild(el("p", "hint", t("pm.none"))); }
            else results(box, r.keys, tile);
          }
          show();
        }, function () {
          box.appendChild(el("p", "hint", t("pm.fail")));
          show();
        });
      });
    }
    var tm = 0;
    inp.addEventListener("input", function () {
      clearTimeout(tm);
      tm = setTimeout(function () {
        var q = inp.value.trim();
        cur = q.length >= MIN_Q ? { kind: "text", q: q } : null;
        draw();
      }, 400);
    });
    listeners.push(function () {
      if (!host.isConnected) return false;
      if (cur) draw();                 // a step of the download or the index, or its end
      return true;
    });
    last = { host: host, draw: draw, inp: inp };
    draw();
  }

  function similar(id) {
    cur = { kind: "sim", id: id };
    if (!last || !last.host.isConnected) return;
    last.inp.value = "";
    last.draw();
    try { last.host.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) { /* old browser */ }
  }

  // the ≈ button of a picture tile
  function simButton(id) {
    var b = el("button", "up-sim", "\u2248");
    b.type = "button";
    b.title = t("pm.sim");
    b.setAttribute("aria-label", t("pm.sim"));
    b.addEventListener("click", function () { similar(id); });
    return b;
  }

  AT.photoMeaning = { block: block, similar: similar, simButton: simButton };
})();
