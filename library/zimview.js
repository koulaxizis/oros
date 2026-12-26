// ============================================================
// orOS Library — offline encyclopedias (KIWIX-1)
// ZIM archives (Kiwix: Wikipedia, Wiktionary, Wikivoyage…) read in
// place with zim.js: the file stays where it is on this device and is
// never copied to the orOS disk or synced (they run to many GB).
// Chromium keeps the file's handle in IndexedDB "oros-lib-zim", so
// the encyclopedia opens again next time after one "Allow"; other
// browsers ask for the file again (matched by the archive's UUID).
// The list, the last page read and nothing else is kept, per device.
// A page: zim.js gives its HTML, sanitize.js rebuilds it from an
// allowlist (no script, no form, no URL survives as a URL), the
// archive's pictures and styles become blob: URLs, and it is shown in
// an iframe whose document starts with a no-script CSP, as EPUB
// chapters are (epub.js). Links inside the archive open in place,
// outside links are asked first. Titles are searched (no full text).
// Exposes LIB.zim { open(), list(), refresh() }.
// ============================================================
(function () {
  "use strict";

  var LIB = window.LIB, t = LIB.t, el = LIB.el, $ = LIB.$, UI = LIB.UI, S = window.LibSanitize, Z = window.LibZim;
  var DB = "oros-lib-zim", STORE = "files", LAST = "oros-lib-zim-last";
  var CSP = "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; font-src blob: data:; media-src blob:";
  var MAX_IMGS = 400, MAX_RES = 16 * 1024 * 1024, MAX_HTML = 8 * 1024 * 1024, MAX_ITEMS = 50;
  var KIWIX = "https://library.kiwix.org/";
  var cur = null;       // { rec, arc, key, back[], fwd[], urls[] }
  var built = false, items = [], gen = 0;

  // ---------- Device list (IndexedDB) ----------
  function db() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error("no idb")); return; }
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(STORE, { keyPath: "id" }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var x = d.transaction(STORE, mode), s = x.objectStore(STORE), out;
        out = fn(s);
        x.oncomplete = function () { d.close(); res(out && out.result !== undefined ? out.result : out); };
        x.onerror = function () { d.close(); rej(x.error); };
      });
    });
  }
  function load() {
    return tx("readonly", function (s) { return s.getAll(); }).then(function (l) {
      items = (l || []).sort(function (a, b) { return (b.used || 0) - (a.used || 0); });
      return items;
    }).catch(function () { items = items || []; return items; });
  }
  function save(rec) {
    var copy = Object.assign({}, rec);
    delete copy.file;   // a File without a handle lives only this session
    return tx("readwrite", function (s) { return s.put(copy); }).catch(function () {
      // a handle that cannot be stored (older browser): keep the rest
      delete copy.handle;
      return tx("readwrite", function (s) { return s.put(copy); }).catch(function () {});
    });
  }
  function forget(id) { return tx("readwrite", function (s) { return s.delete(id); }).catch(function () {}); }
  var live = {};   // id → File picked this session (no handle)

  // ---------- Opening a file ----------
  function zstd(b) { return window.fzstd.decompress(b); }
  function needZstd() {
    if (window.fzstd) return Promise.resolve();
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = "../vendor/fzstd/fzstd.umd.js";
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error("fzstd")); };
      document.head.appendChild(s);
    });
  }
  function reader(file) {
    return function (off, len) {
      var end = Math.min(file.size, off + len);
      if (off >= file.size) return Promise.resolve(new Uint8Array(0));
      return file.slice(off, end).arrayBuffer().then(function (b) { return new Uint8Array(b); });
    };
  }
  function openFile(file) {
    return needZstd().then(function () { return Z.open(reader(file), { zstd: zstd }); }).then(function (arc) {
      return Promise.all([arc.meta("Title"), arc.meta("Language"), arc.meta("Description")]).then(function (m) {
        return { arc: arc, title: (m[0] || file.name.replace(/\.zim$/i, "")).slice(0, 200), lang: (m[1] || "").slice(0, 40), desc: (m[2] || "").slice(0, 400) };
      });
    });
  }
  function errText(e) {
    var c = e && e.code;
    if (c === "notzim") return t("zim.err.notzim");
    if (c === "xz") return t("zim.err.xz");
    if (c === "version") return t("zim.err.version");
    if (c === "big") return t("zim.err.big");
    if (c === "perm") return t("zim.err.perm");
    return t("zim.err.read");
  }
  function pick() {
    if (window.showOpenFilePicker) {
      return window.showOpenFilePicker({ multiple: false, types: [{ description: "ZIM", accept: { "application/octet-stream": [".zim"] } }] })
        .then(function (hs) { return hs[0].getFile().then(function (f) { return { file: f, handle: hs[0] }; }); }, function () { return null; });
    }
    return new Promise(function (res) {
      var inp = document.createElement("input");
      inp.type = "file";
      inp.accept = ".zim";
      inp.addEventListener("change", function () { res(inp.files && inp.files[0] ? { file: inp.files[0], handle: null } : null); });
      inp.click();
    });
  }
  function add() {
    return pick().then(function (got) {
      if (!got) return;
      LIB.busy(true, t("zim.opening"));
      return openFile(got.file).then(function (o) {
        var id = o.arc.uuid;
        var rec = items.filter(function (r) { return r.id === id; })[0] || { id: id, added: Date.now() };
        Object.assign(rec, { name: got.file.name.slice(0, 200), size: got.file.size, title: o.title, lang: o.lang, desc: o.desc,
                             count: o.arc.count, used: Date.now() });
        if (got.handle) rec.handle = got.handle;
        live[id] = got.file;
        if (items.indexOf(rec) < 0) items.unshift(rec);
        if (items.length > MAX_ITEMS) items.length = MAX_ITEMS;
        return save(rec).then(function () { LIB.busy(false); show(rec, o.arc); });
      }).catch(function (e) { LIB.busy(false); LIB.toast(errText(e)); });
    });
  }
  // the file of a known encyclopedia: this session's, else its handle (asks once), else picked again
  function fileOf(rec) {
    if (live[rec.id]) return Promise.resolve(live[rec.id]);
    var h = rec.handle;
    if (!h || !h.getFile) return Promise.resolve(null);
    var ask = h.queryPermission ? h.queryPermission({ mode: "read" }) : Promise.resolve("granted");
    return Promise.resolve(ask).then(function (p) {
      if (p === "granted") return p;
      return h.requestPermission ? h.requestPermission({ mode: "read" }) : "denied";
    }).then(function (p) {
      if (p !== "granted") throw Object.assign(new Error("perm"), { code: "perm" });
      return h.getFile();
    });
  }
  function reopen(rec) {
    LIB.busy(true, t("zim.opening"));
    return fileOf(rec).then(function (f) {
      if (f) return f;
      LIB.busy(false);
      return LIB.confirm(rec.title, t("zim.findAgain", { name: rec.name }), t("zim.pickFile")).then(function (yes) {
        if (!yes) return null;
        return pick().then(function (g) {
          if (!g) return null;
          LIB.busy(true, t("zim.opening"));
          if (g.handle) rec.handle = g.handle;
          return g.file;
        });
      });
    }).then(function (f) {
      if (!f) { LIB.busy(false); return; }
      return openFile(f).then(function (o) {
        if (o.arc.uuid !== rec.id) { LIB.busy(false); LIB.toast(t("zim.other")); return; }
        live[rec.id] = f;
        rec.used = Date.now();
        save(rec);
        LIB.busy(false);
        show(rec, o.arc);
      });
    }).catch(function (e) { LIB.busy(false); LIB.toast(errText(e)); });
  }

  // ---------- The shelf on the Library's home ----------
  function shelf() {
    var box = $("zim-shelf");
    if (!box) return;
    box.textContent = "";
    box.hidden = !items.length;
    if (!items.length) return;
    box.appendChild(el("h2", "sec-h", t("zim.shelf")));
    var ul = el("ul", "zim-list");
    items.forEach(function (rec) {
      var li = el("li", "zim-row");
      var b = el("button", "zim-open");
      b.type = "button";
      b.insertAdjacentHTML("afterbegin", UI.globe);
      var tx = el("span", "zim-tx");
      tx.appendChild(el("span", "zim-name", rec.title));
      tx.appendChild(el("span", "zim-sub", [rec.lang, LIB.size(rec.size || 0), rec.name].filter(Boolean).join(" · ")));
      b.appendChild(tx);
      b.addEventListener("click", function () { reopen(rec); });
      li.appendChild(b);
      li.appendChild(LIB.btn("icon-btn", t("zim.remove", { name: rec.title }), UI.trash, function () {
        LIB.confirm(t("zim.removeQ"), t("zim.removeText", { name: rec.title }), t("zim.removeOk")).then(function (yes) {
          if (!yes) return;
          items = items.filter(function (r) { return r !== rec; });
          delete live[rec.id];
          try { localStorage.removeItem(LAST + ":" + rec.id); } catch (e) {}
          forget(rec.id).then(shelf);
        });
      }));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  function refresh() { return load().then(shelf); }

  // ---------- The reading screen ----------
  // The app's fixed SVG icons, parsed rather than written as HTML.
  function icon(btn, svg) {
    try {
      var src = String(svg);
      if (src.indexOf("xmlns=") < 0) src = src.replace("<svg ", "<svg xmlns=\"http://www.w3.org/2000/svg\" ");
      var d = new DOMParser().parseFromString(src, "image/svg+xml").documentElement;
      if (d && d.nodeName.toLowerCase() === "svg") btn.appendChild(document.importNode(d, true));
    } catch (e) {}
  }
  function build() {
    if (built) return;
    built = true;
    var back = $("zm-close");
    icon(back, UI.back);
    back.setAttribute("aria-label", t("zim.close"));
    back.title = t("zim.close");
    back.addEventListener("click", close);
    [["zm-prev", UI.back, "zim.prev", function () { history(-1); }],
     ["zm-next", UI.next, "zim.next", function () { history(1); }],
     ["zm-home", UI.book, "zim.home", function () { if (cur) cur.arc.main().then(function (e) { if (e) go(e.key, "", true); }); }],
     ["zm-rand", UI.refresh, "zim.random", function () { if (cur) cur.arc.random().then(function (e) { if (e) go(e.key, "", true); }); }]
    ].forEach(function (d) {
      var b = $(d[0]);
      icon(b, d[1]);
      b.setAttribute("aria-label", t(d[2]));
      b.title = t(d[2]);
      b.addEventListener("click", d[3]);
    });
    var q = $("zm-q");
    q.placeholder = t("zim.searchPh");
    q.setAttribute("aria-label", t("zim.search"));
    var timer = null;
    q.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(suggest, 150);
    });
    q.addEventListener("keydown", function (e) {
      var list = $("zm-sug"), bs = list ? list.querySelectorAll("button") : [];
      if (e.key === "ArrowDown" && bs.length) { e.preventDefault(); bs[0].focus(); }
      if (e.key === "Escape") { hideSug(); }
    });
    $("zm-form").addEventListener("submit", function (e) {
      e.preventDefault();
      if (!cur) return;
      var my = ++gen;
      cur.arc.suggest(q.value, 1).then(function (l) {
        if (my !== gen) return;
        if (l.length) { hideSug(); go(l[0].key, "", true); }
        else LIB.toast(t("zim.none"));
      });
    });
    $("zm-sug").addEventListener("keydown", function (e) {
      var bs = [].slice.call($("zm-sug").querySelectorAll("button")), i = bs.indexOf(document.activeElement);
      if (e.key === "ArrowDown" && i < bs.length - 1) { e.preventDefault(); bs[i + 1].focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); if (i > 0) bs[i - 1].focus(); else q.focus(); }
      if (e.key === "Escape") { hideSug(); q.focus(); }
    });
  }
  function hideSug() { var s = $("zm-sug"); s.hidden = true; s.textContent = ""; }
  function suggest() {
    var q = $("zm-q").value, my = ++gen;
    if (!cur || !q.trim()) { hideSug(); return; }
    cur.arc.suggest(q, 12).then(function (l) {
      if (my !== gen) return;
      var s = $("zm-sug");
      s.textContent = "";
      if (!l.length) { s.appendChild(el("p", "zim-none", t("zim.none"))); s.hidden = false; return; }
      l.forEach(function (e) {
        var b = el("button", "zim-sug-b", e.title);
        b.type = "button";
        b.setAttribute("role", "option");
        b.addEventListener("click", function () { hideSug(); $("zm-q").value = ""; go(e.key, "", true); });
        s.appendChild(b);
      });
      s.hidden = false;
    }).catch(function () {});
  }
  function show(rec, arc) {
    build();
    freeUrls();
    cur = { rec: rec, arc: arc, key: "", back: [], fwd: [], urls: [] };
    $("zm-title").textContent = rec.title;
    $("home").hidden = true;
    $("reader").hidden = true;
    $("zim").hidden = false;
    var last = "";
    try { last = localStorage.getItem(LAST + ":" + rec.id) || ""; } catch (e) {}
    (last ? arc.resolve(last) : Promise.resolve(null)).then(function (e) { return e || arc.main(); }).then(function (e) {
      if (e) go(e.key, "", false);
      else page(null, t("zim.noMain"));
    }).catch(function (e) { page(null, errText(e)); });
    shelf();
  }
  function close() {
    freeUrls();
    loading(false);
    cur = null;
    $("zim").hidden = true;
    $("home").hidden = false;
    var f = $("zm-frame");
    if (f) f.srcdoc = "";
  }
  function freeUrls() {
    if (!cur) return;
    cur.urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
    cur.urls = [];
  }
  function history(dir) {
    if (!cur) return;
    var from = dir < 0 ? cur.back : cur.fwd, to = dir < 0 ? cur.fwd : cur.back;
    if (!from.length) return;
    to.push(cur.key);
    go(from.pop(), "", false);
  }
  function bars() {
    if (!cur) return;
    $("zm-prev").disabled = !cur.back.length;
    $("zm-next").disabled = !cur.fwd.length;
  }
  var dec = new TextDecoder("utf-8");
  // go(key, frag, push): open an entry of the archive (redirects followed)
  function go(key, frag, push) {
    if (!cur) return;
    var c = cur;
    c.gen = (c.gen || 0) + 1;
    var my = c.gen;
    // ZIM-LOAD: a page that takes a while (a big archive's main page) says so
    clearTimeout(c.wait);
    c.wait = setTimeout(function () { if (c === cur && my === c.gen) loading(true); }, 250);
    return c.arc.resolve(key).then(function (e) {
      if (c !== cur || my !== c.gen) return;
      if (!e) { LIB.toast(t("zim.missing")); return; }
      if (!/^text\/html/.test(e.mime)) {
        // a picture or a file: shown alone, or offered as a download
        return c.arc.content(e).then(function (b) {
          if (/^image\/(png|jpeg|gif|webp|svg\+xml|avif)$/.test(e.mime) && b.length <= MAX_RES && e.mime !== "image/svg+xml") {
            var u = URL.createObjectURL(new Blob([b], { type: e.mime }));
            c.urls.push(u);
            if (push && c.key) { c.back.push(c.key); c.fwd = []; }
            c.key = e.key;
            page("<p><img alt=\"\" src=\"" + u + "\"></p>", "", e.title);
            return;
          }
          var a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([b], { type: "application/octet-stream" }));
          a.download = (e.path.split("/").pop() || "file").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120);
          document.body.appendChild(a);
          a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
        });
      }
      return c.arc.content(e).then(function (b) {
        if (b.length > MAX_HTML) throw Object.assign(new Error("big"), { code: "big" });
        return render(c, e, dec.decode(b));
      }).then(function (html) {
        if (c !== cur || my !== c.gen || html == null) return;
        if (push && c.key && c.key !== e.key) { c.back.push(c.key); c.fwd = []; }
        c.key = e.key;
        try { localStorage.setItem(LAST + ":" + c.rec.id, e.key); } catch (er) {}
        page(html, "", e.title, frag);
      });
    }).catch(function (er) { if (c === cur) LIB.toast(errText(er)); }).then(function () {
      if (c === cur && my === c.gen) { clearTimeout(c.wait); loading(false); }
      bars();
    });
  }
  function loading(on) {
    var s = $("zm-load");
    if (s) { s.textContent = t("zim.loading"); s.hidden = !on; }
    var f = $("zm-frame");
    if (f) f.setAttribute("aria-busy", on ? "true" : "false");
  }
  // the page's HTML, cleaned, with its pictures and styles as blob: URLs
  function render(c, e, text) {
    var base = e.key, prep = S.prepare(text, base), res = {};
    function blobOf(path, type) {
      return c.arc.resolve(path).then(function (x) {
        if (!x || x.cluster < 0) return "";
        return c.arc.content(x).then(function (b) {
          if (b.length > MAX_RES) return "";
          var u = URL.createObjectURL(new Blob([b], { type: type || x.mime }));
          c.urls.push(u);
          return u;
        });
      }).catch(function () { return ""; });
    }
    var jobs = prep.imgs.slice(0, MAX_IMGS).map(function (p) {
      return c.arc.resolve(p).then(function (x) {
        // SVG pictures (maths in Wikipedia) are fine as <img>: an SVG image runs no script
        if (!x || x.cluster < 0 || !/^image\//.test(x.mime)) return;
        return blobOf(p, x.mime).then(function (u) { if (u) res[p] = u; });
      }).catch(function () {});
    });
    var css = [];
    var cssJobs = prep.css.slice(0, 20).map(function (p, i) {
      return c.arc.resolve(p).then(function (x) {
        if (!x || x.cluster < 0) return;
        return c.arc.content(x).then(function (b) {
          if (b.length > MAX_RES) return;
          var txt = dec.decode(b), urls = [], seen = {};
          txt.replace(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi, function (a, q, u) {
            var rp = LIB.C.resolvePath(p, u);
            if (rp && !seen[rp.path]) { seen[rp.path] = 1; urls.push(rp.path); }
          });
          return Promise.all(urls.slice(0, 50).map(function (u) {
            return blobOf(u).then(function (b2) { if (b2) res[u] = b2; });
          })).then(function () { css[i] = S.css(txt, p, function (k) { return res[k] || ""; }); });
        });
      }).catch(function () {});
    });
    return Promise.all(jobs.concat(cssJobs)).then(function () {
      if (c !== cur) return null;
      var own = prep.styles.map(function (s) { return S.css(s, base, function (k) { return res[k] || ""; }); });
      var body = S.build(prep, base, function (k) { return res[k] || ""; });
      return { body: body, css: css.filter(Boolean).join("\n") + "\n" + own.join("\n"), lang: prep.lang, dir: prep.dir, bodyClass: prep.bodyClass };
    });
  }
  function page(html, msg, title, frag) {
    var f = $("zm-frame");
    $("zm-sub").textContent = title || "";
    if (!html) {
      $("zm-msg").textContent = msg || "";
      $("zm-msg").hidden = false;
      f.hidden = true;
      return;
    }
    $("zm-msg").hidden = true;
    f.hidden = false;
    var p = typeof html === "string" ? { body: html, css: "", lang: "", dir: "" } : html;
    var doc = "<!doctype html><html" + (p.lang ? " lang=\"" + p.lang + "\"" : "") + (p.dir ? " dir=\"" + p.dir + "\"" : "") + ">" +
      "<head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"" + CSP + "\">" +
      "<style>" + p.css + "</style><style>" + baseCss() + "</style></head><body>" + S.wrap(p.body) + "</body></html>";
    f.onload = function () {
      var d = f.contentDocument;
      if (!d) return;
      var r = d.getElementById(S.ROOT_ID);
      if (r && p.bodyClass) r.className = p.bodyClass;
      if (r) { fitTables(d, r); dropMapMarks(d, r); }
      d.addEventListener("click", click);
      d.addEventListener("keydown", function (e) {
        LIB.forwardShortcut(e);
        if (e.key === "Enter" && e.target && e.target.getAttribute && e.target.getAttribute("role") === "link") click(e);
        if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); history(-1); }
        if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); history(1); }
      });
      if (frag) {
        var at = d.getElementById(frag);
        if (at) at.scrollIntoView();
      } else if (d.scrollingElement) d.scrollingElement.scrollTop = 0;
    };
    f.srcdoc = doc;
  }
  // ZIM-360: a table wider than the page scrolls on its own, inside a
  // box, so the page itself never scrolls sideways (phones, 360 px).
  function fitTables(d, r) {
    var w = r.clientWidth;
    [].slice.call(r.querySelectorAll("table"), 0, 2000).forEach(function (tb) {
      if (tb.parentNode && tb.parentNode.closest && tb.parentNode.closest("table")) return;
      if (tb.scrollWidth <= w + 1) return;
      var box = d.createElement("div");
      box.className = "zm-wide";
      tb.parentNode.insertBefore(box, tb);
      box.appendChild(tb);
    });
  }
  // ZIM-MAP: archives without pictures (nopic) keep a location map's
  // marks and labels, placed over a picture that is not there, so they
  // land on the text above. A placed mark whose frame shows no picture
  // is hidden.
  function dropMapMarks(d, r) {
    var win = d.defaultView;
    [].slice.call(r.querySelectorAll("[style*='absolute'], .od, .locmap div, .locmap span"), 0, 4000).forEach(function (n) {
      if (!win || win.getComputedStyle(n).position !== "absolute") return;
      var box = n.offsetParent;
      if (!box || box === r || box === d.body || !r.contains(box)) return;
      var img = box.querySelector("img[src]");
      if (!img) n.style.display = "none";
    });
  }
  function baseCss() {
    return "html{background:#fff;color:#202122}body{margin:0;font:16px/1.6 system-ui,sans-serif}" +
      "#" + S.ROOT_ID + "{max-width:960px;margin:0 auto;padding:12px 16px 48px}img{max-width:100%;height:auto}" +
      "table{max-width:100%;overflow-x:auto;display:block}.zm-wide{max-width:100%;overflow-x:auto;margin:0 0 1em}" +
      ".zm-wide>table{display:table;max-width:none;overflow:visible;margin:0}" +
      "@media (max-width:600px){table{float:none!important;margin-left:0!important;margin-right:0!important}" +
      "#" + S.ROOT_ID + " table[style*='width']{width:auto!important}}" +
      "a[data-lh],a[data-lx]{color:#3366cc;cursor:pointer}" +
      "a[data-lx]::after{content:' ↗';font-size:.8em}pre{white-space:pre-wrap}";
  }
  function click(e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (!a) return;
    e.preventDefault();
    var lh = a.getAttribute("data-lh"), lx = a.getAttribute("data-lx");
    if (lh) {
      var h = lh.indexOf("#"), key = h >= 0 ? lh.slice(0, h) : lh, frag = h >= 0 ? lh.slice(h + 1) : "";
      if (key === cur.key && frag) {
        var at = $("zm-frame").contentDocument.getElementById(frag);
        if (at) at.scrollIntoView();
        return;
      }
      go(key, frag, true);
    } else if (lx) outside(lx);
  }
  function outside(url) {
    LIB.confirm(t("link.title"), t("zim.linkText", { url: url.slice(0, 300) }), t("link.open")).then(function (yes) {
      if (!yes) return;
      try { var w = window.open(url, "_blank", "noopener,noreferrer"); if (w) w.opener = null; } catch (e) {}
    });
  }

  // ---------- Where to get encyclopedias ----------
  function getMore() {
    var d = LIB.dialog("lb-zim-get", t("zim.getTitle"), "small");
    var b = el("div", "");
    b.appendChild(el("p", "dlg-text", t("zim.getText")));
    b.appendChild(el("p", "hint", t("zim.getHint")));
    var acts = el("div", "dlg-actions wrap");
    acts.appendChild(LIB.textBtn("btn", t("zim.getKiwix"), function () { d.close(); outside(KIWIX); }));
    acts.appendChild(LIB.textBtn("btn primary", t("zim.openFile"), function () { d.close(); add(); }));
    b.appendChild(acts);
    d.appendChild(b);
    d.showModal();
  }

  LIB.zim = { open: getMore, add: add, refresh: refresh, list: function () { return items.slice(); },
              current: function () { return cur ? { id: cur.rec.id, key: cur.key } : null; }, go: function (k) { return go(k, "", true); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", refresh);
  else refresh();
})();
