// ============================================================
// orOS Atelier — meaning.js: search by meaning (wave ATM-1, the
// Canva-level plan wave 2, Chris 2026-12-22)
// "γιορτή στη θάλασσα" finds templates, icons and emoji whose names say
// it in other words, in Greek or English, with the same model as the
// shell's Search by meaning (multilingual-e5-small, ../semantic.js) on
// this device. Nothing is sent anywhere.
//   - the model files are the shell's (IndexedDB "oros-meaning"): when
//     Search by meaning is on in Settings nothing is downloaded; else
//     the first use asks and downloads them once, without turning the
//     shell's switch on (install quiet)
//   - Atelier's own index: one packed vector per distinct text, keyed
//     by the text's hash, in IndexedDB "oros-atelier-meaning" (store
//     "v"); made a few dozen texts at a time while the page is idle,
//     never synced, in the factory reset list (shell.js)
//   - results are drawn by the caller with its own tiles (textContent,
//     checked outlines): this file only returns keys
// API (AT.meaning):
//   block(host, q, items, shown, draw)
//      host   element the "By meaning" part goes into (emptied)
//      q      what was typed (3+ characters to search)
//      items  function → [{ k, text }] every item that can be found
//      shown  keys the word search already shows (left out)
//      draw   function (keys, box) puts the tiles of those keys in box
//      prepare  optional function → Promise, run before the search
//             (a pack seeds its vectors made ahead)
//   find(q, items, max) → Promise [keys], best first ([] when the model
//      is not on this device)
//   ready() → Promise bool
//   seed(texts, Int8Array) → Promise: vectors made ahead for texts
// ============================================================
(function () {
  "use strict";

  var AT = window.AT, t = AT.t, el = AT.el;

  var STR = {
    en: {
      "mn.title": "By meaning",
      "mn.offer": "Search by meaning too",
      "mn.offerHint": "Finds what you mean in other words, in Greek or English. orOS downloads a language model once (about {mb} MB); it works on this device, without internet, and nothing you type is sent.",
      "mn.get": "Download ({mb} MB)", "mn.getting": "Downloading… {p}%",
      "mn.fail": "The model could not be downloaded. Check the connection and try again.",
      "mn.prep": "Getting search by meaning ready… {p}%",
      "mn.none": "Nothing more by meaning."
    },
    el: {
      "mn.title": "Με νόημα",
      "mn.offer": "Ψάξε και με νόημα",
      "mn.offerHint": "Βρίσκει αυτό που εννοείς και με άλλα λόγια, στα ελληνικά ή στα αγγλικά. Το orOS κατεβάζει μία φορά ένα γλωσσικό μοντέλο (περίπου {mb} MB)· δουλεύει στη συσκευή, χωρίς internet, και ό,τι γράφεις δεν στέλνεται πουθενά.",
      "mn.get": "Λήψη ({mb} MB)", "mn.getting": "Λήψη… {p}%",
      "mn.fail": "Το μοντέλο δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "mn.prep": "Ετοιμάζεται η αναζήτηση με νόημα… {p}%",
      "mn.none": "Τίποτα άλλο με νόημα."
    }
  };
  AT.addStrings(STR);

  var MB_GUESS = 124;              // shown until semantic.js says its own size
  var BATCH = 24;                  // short texts per model run
  var MIN_Q = 3;

  // ---------- the engine (../semantic.js, loaded when first used) ----------
  var engP = null;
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
  function engine() {
    if (window.orosMeaning && window.orosMeaning.passages) return Promise.resolve(window.orosMeaning);
    if (!engP) {
      engP = Promise.all([
        window.OrosModelFetch ? null : script("../modelfetch.js"),
        window.OrosSemanticCore ? null : script("../semantic-core.js")
      ]).then(function () {
        return window.orosMeaning ? null : script("../semantic.js");
      }).then(function () {
        if (!window.orosMeaning || !window.orosMeaning.passages) throw new Error("semantic");
        return window.orosMeaning;
      });
      engP.catch(function () { engP = null; });
    }
    return engP;
  }
  var readyKnown = null;
  function ready() {
    if (readyKnown) return Promise.resolve(true);
    return engine().then(function (M) { return M.ready(); }).then(function (r) { if (r) readyKnown = true; return !!r; }, function () { return false; });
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
  var mem = null, memP = null;      // Map text hash → Int8Array
  function all() {
    if (mem) return Promise.resolve(mem);
    if (!memP) {
      memP = db().then(function (d) {
        return new Promise(function (resolve, reject) {
          var out = new Map(), tr = d.transaction("v", "readonly"), req = tr.objectStore("v").openCursor();
          req.onsuccess = function () {
            var c = req.result;
            if (!c) return;
            if (c.value instanceof Int8Array && c.value.length === 384) out.set(String(c.key), c.value);
            c.continue();
          };
          tr.oncomplete = function () { resolve(out); };
          tr.onerror = tr.onabort = function () { reject(tr.error || new Error("idb")); };
        });
      }).then(function (m) { mem = m; memP = null; return m; }, function () { memP = null; mem = new Map(); return mem; });
    }
    return memP;
  }
  function save(recs) {
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var tr = d.transaction("v", "readwrite"), s = tr.objectStore("v");
        recs.forEach(function (r) { s.put(r[1], r[0]); });
        tr.oncomplete = tr.onerror = tr.onabort = function () { resolve(); };
      });
    }, function () { /* no IndexedDB: kept for this session only */ });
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
  // job: the texts still without a vector, embedded in the background;
  // one job at a time, a newer list replaces the waiting one.
  var job = null, want = null, onStep = [];
  function hashOf(M, text) { return M.hash("a1|" + text); }
  function ensure(M, items) {
    return all().then(function (m) {
      var seen = {}, todo = [];
      items.forEach(function (it) {
        var h = hashOf(M, it.text);
        if (seen[h] || m.has(h)) return;
        seen[h] = 1;
        todo.push({ h: h, text: it.text });
      });
      if (!todo.length) return { left: 0, total: 0 };
      want = { todo: todo, total: todo.length };
      if (!job) job = run(M, m);
      return { left: todo.length, total: todo.length };
    });
  }
  function run(M, m) {
    function next() {
      if (!want || !want.todo.length) { job = null; want = null; tell(); return Promise.resolve(); }
      var part = want.todo.splice(0, BATCH);
      return idle().then(function () { return M.passages(part.map(function (x) { return x.text; })); }).then(function (vecs) {
        var recs = part.map(function (x, i) { m.set(x.h, vecs[i]); return [x.h, vecs[i]]; });
        tell();
        return save(recs);
      }).then(next);
    }
    return next().catch(function () { job = null; want = null; tell(); });
  }
  function progress() {
    if (!want) return 1;
    return 1 - want.todo.length / Math.max(1, want.total);
  }
  var tellTimer = 0;
  function tell() {
    if (tellTimer) return;
    tellTimer = setTimeout(function () {
      tellTimer = 0;
      var l = onStep.slice();
      l.forEach(function (fn) { try { fn(); } catch (e) { /* a gone panel */ } });
    }, 400);
  }

  var qCache = { q: "", v: null };
  function find(q, items, max) {
    q = String(q || "").trim();
    if (q.length < MIN_Q) return Promise.resolve([]);
    return ready().then(function (ok) {
      if (!ok) return [];
      return engine().then(function (M) {
        return ensure(M, items).then(function () { return all(); }).then(function (m) {
          var qv = qCache.q === q ? Promise.resolve(qCache.v) : M.query(q).then(function (v) { qCache = { q: q, v: v }; return v; });
          return qv.then(function (v) {
            var entries = [];
            items.forEach(function (it) {
              var p = m.get(hashOf(M, it.text));
              if (p) entries.push({ k: it.k, v: [p] });
            });
            return M.rank(v, entries, { max: max || 48, spread: 0.05 }).map(function (x) { return x.k; });
          });
        });
      });
    });
  }

  // ---------- the part under a search ----------
  var dl = { busy: false, p: 0, err: false };
  function mbOf() { return (window.orosMeaning && window.orosMeaning.MB) || MB_GUESS; }
  // Vectors made ahead (a pack's .e5 file, oros-models make-e5.js):
  // texts[i] has vecs[i*384 .. +384]; kept in memory only (the pack
  // store keeps the file), so the device embeds none of them.
  function seed(texts, vecs) {
    if (!vecs || vecs.length !== texts.length * 384) return Promise.resolve(false);
    return engine().then(function (M) {
      return all().then(function (m) {
        texts.forEach(function (text, i) {
          var h = hashOf(M, text);
          if (!m.has(h)) m.set(h, vecs.subarray(i * 384, i * 384 + 384));
        });
        return true;
      });
    });
  }
  function block(host, q, items, shown, draw, prepare) {
    host.innerHTML = "";
    q = String(q || "").trim();
    if (q.length < MIN_Q) return;
    var token = {};
    host.mnToken = token;
    function live() { return host.mnToken === token && host.isConnected; }
    function offer() {
      if (!live()) return;
      host.innerHTML = "";
      var s = el("div", "mn-offer");
      s.appendChild(el("div", "pn-h", t("mn.offer")));
      s.appendChild(el("p", "hint", t("mn.offerHint", { mb: mbOf() })));
      if (dl.err) s.appendChild(el("p", "hint warn", t("mn.fail")));
      if (dl.busy) s.appendChild(el("p", "hint", t("mn.getting", { p: Math.round(dl.p * 100) })));
      else {
        var b = el("button", "btn small", t("mn.get", { mb: mbOf() }));
        b.type = "button";
        // the panel may draw this part again while the download runs: the
        // newest part of this host is the one that shows the progress
        b.addEventListener("click", function () { get(function () { if (host.isConnected) block(host, q, items, shown, draw, prepare); }); offer(); });
        s.appendChild(b);
      }
      host.appendChild(s);
    }
    ready().then(function (ok) {
      if (!live()) return;
      if (!ok) { offer(); return; }
      var list = items();
      (prepare ? prepare().then(null, function () { /* the device embeds them */ }) : Promise.resolve()).then(function () {
        return find(q, list, 36);
      }).then(function (keys) {
        if (!live()) return;
        host.innerHTML = "";
        var skip = {};
        (shown || []).forEach(function (k) { skip[k] = 1; });
        keys = keys.filter(function (k) { return !skip[k]; });
        var p = progress();
        var head = el("div", "pn-h mn-h", t("mn.title"));
        host.appendChild(head);
        if (p < 1) host.appendChild(el("p", "hint", t("mn.prep", { p: Math.round(p * 100) })));
        if (keys.length) {
          var box = el("div", "mn-box");
          draw(keys, box);
          host.appendChild(box);
        } else if (p >= 1) host.appendChild(el("p", "hint", t("mn.none")));
        if (p < 1) {
          var again = function () {
            onStep.splice(onStep.indexOf(again), 1);
            if (live()) block(host, q, items, shown, draw, prepare);
          };
          onStep.push(again);
        }
      }, function () { if (live()) host.innerHTML = ""; });
    });
  }
  function get(done) {
    if (dl.busy) return;
    dl.busy = true; dl.err = false; dl.p = 0;
    engine().then(function (M) {
      return M.install(function (p) { dl.p = p; }, null, { quiet: true });
    }).then(function () {
      dl.busy = false; readyKnown = true;
      done();
    }, function () {
      dl.busy = false; dl.err = true;
      done();
    });
    var tick = setInterval(function () { if (!dl.busy) { clearInterval(tick); return; } done(); }, 1000);
  }

  AT.meaning = { block: block, find: find, ready: ready, seed: seed };
})();
