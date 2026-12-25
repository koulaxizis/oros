// ============================================================
// orOS Atelier — photoai.js: Enlarge with AI and the photo's
// description (PAI-1, the Canva-level plan wave 5, part B4)
// Two more picture tools in the AI tab and in Check the design, both
// on this device, nothing is uploaded:
//   - Enlarge with AI (2× or 4×): Photo Lab's Real-ESRGAN general x4v3
//     (BSD-3-Clause, ../photolab/upscale.js and its worker
//     ../photolab/upscale-worker.js) in the ONNX Runtime Web that
//     Remove background already keeps (atelier/cutout.js, IndexedDB
//     "oros-atelier-ai"), so Photo Lab and Atelier download it once.
//     The photo keeps its place and size on the page; its picture
//     becomes the sharper, larger one (a new asset), one undo step. A
//     print photo under 150 dpi (Check the design) offers it.
//   - Description (alt text): written by the person, or suggested by
//     Florence-2 through ../caption/ui.js (the flow Photos, Writer and
//     Layout share: it asks before the one-time download, and a
//     suggestion is only put in the box for the person to check). The
//     text is the photo's ext.alt; Download › Web page reads it out
//     (role img, aria-label) instead of hiding the picture.
// The pure part (sizes) is unit-tested; the rest needs a browser.
// ============================================================
(function (root) {
  "use strict";

  var LIMIT = 8192, PHONE_LIMIT = 4096, ALT_MAX = 1000, MODEL_MB = 21;

  // the factor a w × h picture can get on this device (limit: the long
  // side); want 2 or 4 → { k, w, h } | null (cannot grow 5 % or more)
  function fit(w, h, want, limit) {
    var k = Math.min(want, (limit || LIMIT) / Math.max(w, h));
    if (!(k >= 1.05)) return null;
    k = Math.round(k * 100) / 100;
    return { k: k, w: Math.round(w * k), h: Math.round(h * k) };
  }
  function altOf(it) { return it && it.ext && typeof it.ext.alt === "string" ? it.ext.alt : ""; }
  // the description as stored: one line, at most ALT_MAX characters
  function cleanAlt(s) { return String(s || "").replace(/\s+/g, " ").trim().slice(0, ALT_MAX); }

  var pure = { fit: fit, altOf: altOf, cleanAlt: cleanAlt, LIMIT: LIMIT, PHONE_LIMIT: PHONE_LIMIT };
  if (typeof module !== "undefined" && module.exports) { module.exports = pure; return; }
  root.AtelierPhotoAI = pure;

  var AT = root.AT;
  if (!AT) return;
  var t = AT.t, el = AT.el, M = AT.M, A = AT.A;
  var STR = {
    en: {
      "pa.big": "Enlarge with AI", "pa.bigHint": "Makes the picture 2 or 4 times larger and sharper, on this device. It keeps its place and size on the page: it prints sharper.",
      "pa.now": "Now {w} × {h} pixels", "pa.dpi": "{d} dpi as placed", "pa.x2": "2 ×", "pa.x4": "4 ×",
      "pa.to": "Becomes {w} × {h} pixels", "pa.max": "This picture is already as large as this device allows.",
      "pa.need": "The first time, about {mb} MB downloads once (shared with Photo Lab).",
      "pa.go": "Enlarge", "pa.get": "Downloading… {p}%", "pa.run": "Enlarging… {p}%",
      "pa.done": "Enlarged to {w} × {h}", "pa.fail": "Could not enlarge: {why}",
      "pa.alt": "Description (alt text)", "pa.altHint": "What the picture shows, for people who cannot see it (screen readers) and for the web page export.",
      "pa.altPh": "e.g. a child flying a kite on a hill", "pa.altAuto": "Suggest on this device", "pa.save": "Save",
      "pa.saved": "Description saved", "pa.cleared": "Description removed", "pa.has": "Has a description"
    },
    el: {
      "pa.big": "Μεγέθυνση με AI", "pa.bigHint": "Κάνει την εικόνα 2 ή 4 φορές μεγαλύτερη και πιο καθαρή, σε αυτή τη συσκευή. Μένει στη θέση και στο μέγεθός της στη σελίδα: τυπώνεται πιο καθαρά.",
      "pa.now": "Τώρα {w} × {h} pixels", "pa.dpi": "{d} dpi όπως έχει μπει", "pa.x2": "2 ×", "pa.x4": "4 ×",
      "pa.to": "Γίνεται {w} × {h} pixels", "pa.max": "Η εικόνα είναι ήδη όσο μεγάλη επιτρέπει αυτή η συσκευή.",
      "pa.need": "Την πρώτη φορά κατεβαίνουν μία φορά περίπου {mb} MB (κοινά με το Photo Lab).",
      "pa.go": "Μεγέθυνση", "pa.get": "Λήψη… {p}%", "pa.run": "Μεγεθύνω… {p}%",
      "pa.done": "Μεγεθύνθηκε σε {w} × {h}", "pa.fail": "Η μεγέθυνση δεν έγινε: {why}",
      "pa.alt": "Περιγραφή (εναλλακτικό κείμενο)", "pa.altHint": "Τι δείχνει η εικόνα, για όσους δεν τη βλέπουν (αναγνώστες οθόνης) και για την εξαγωγή ιστοσελίδας.",
      "pa.altPh": "π.χ. ένα παιδί πετάει χαρταετό σε έναν λόφο", "pa.altAuto": "Πρόταση από τη συσκευή", "pa.save": "Αποθήκευση",
      "pa.saved": "Η περιγραφή αποθηκεύτηκε", "pa.cleared": "Η περιγραφή αφαιρέθηκε", "pa.has": "Έχει περιγραφή"
    }
  };
  AT.addStrings(STR);

  function ver() {
    var m = ((document.querySelector('script[src*="core.js?v="]') || {}).src || "").match(/[?&]v=([^&#]+)/);
    return m ? "?v=" + m[1] : "";
  }
  var scripts = {};
  function script(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = src + ver();
        s.onload = ok; s.onerror = function () { fail(new Error("load")); };
        document.head.appendChild(s);
      });
      scripts[src].catch(function () { delete scripts[src]; });
    }
    return scripts[src];
  }
  function phone() { return root.matchMedia && root.matchMedia("(max-width: 760px)").matches; }
  function photoOf(id) {
    var it = AT.doc && M.find(AT.doc.items, id);
    return it && it.ax && it.ax.k === "photo" && it.a && !it.ax.vid ? it : null;
  }
  function why(e) { return String(e && e.message || e || "").slice(0, 120); }

  // ---------- Enlarge with AI ----------
  // the files: the runtime (cutout.js, without its own model) and the model
  function spec(CUT, U) {
    var s = CUT.list(CUT.FILES, CUT.FILES_VER);
    delete s.model;
    s.esrgan = { url: U.MODEL.url, v: U.MODEL.v, sha: U.MODEL.sha };
    return s;
  }
  var urls = null;
  function worker(f) {
    if (!urls) urls = {
      js: URL.createObjectURL(new Blob([f.js], { type: "text/javascript" })),
      mjs: URL.createObjectURL(new Blob([f.mjs], { type: "text/javascript" })),
      wasm: URL.createObjectURL(new Blob([f.wasm], { type: "application/wasm" }))
    };
    return f.esrgan.arrayBuffer().then(function (buf) {
      return new Promise(function (ok, fail) {
        var w;
        try { w = new Worker("../photolab/upscale-worker.js" + ver()); } catch (e) { fail(e); return; }
        w.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); fail(new Error("worker")); };
        w.onmessage = function (ev) { if ((ev.data || {}).op === "ready") ok(w); else if ((ev.data || {}).op === "error") fail(new Error(ev.data.e)); };
        w.postMessage({ op: "init", js: urls.js, mjs: urls.mjs, wasm: urls.wasm, gpu: false, model: buf }, [buf]);
      });
    });
  }
  function runIn(w, img, k, onTile, signal) {
    return new Promise(function (ok, fail) {
      if (signal) signal.addEventListener("abort", function () { try { w.terminate(); } catch (e) {} fail(new Error("cancel")); }, { once: true });
      w.onmessage = function (ev) {
        var m = ev.data || {};
        if (m.op === "tile" && onTile) onTile(m.done, m.total);
        else if (m.op === "done") { try { w.terminate(); } catch (e) {} ok(m.img); }
        else if (m.op === "error") { try { w.terminate(); } catch (e) {} fail(new Error(m.e)); }
      };
      w.postMessage({ op: "run", img: img, k: k, dn: 0.5 }, [img.data.buffer]);
    });
  }
  function pixels(pic) {
    var w = pic.naturalWidth || pic.width, h = pic.naturalHeight || pic.height;
    var cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    var cx = cv.getContext("2d");
    cx.drawImage(pic, 0, 0);
    var d = cx.getImageData(0, 0, w, h);
    return { w: w, h: h, data: d.data, alpha: hasAlpha(d.data) };
  }
  function hasAlpha(d) { for (var i = 3; i < d.length; i += 16) if (d[i] < 250) return true; return false; }
  function toBlob(img, alpha) {
    var cv = document.createElement("canvas"); cv.width = img.w; cv.height = img.h;
    cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer), img.w, img.h), 0, 0);
    return new Promise(function (ok, fail) {
      cv.toBlob(function (b) { if (b) ok(b); else fail(new Error("image")); }, alpha ? "image/png" : "image/jpeg", 0.92);
    });
  }

  function enlarge(id) {
    var it = photoOf(id);
    if (!it) { AT.toast(t("ai.cutHint")); return; }
    var CUT = root.AtelierCutout, ctl = new AbortController(), dlg = AT.$("dlg");
    Promise.all([script("../photolab/upscale.js")]).then(function () {
      var U = root.PhotoLab && root.PhotoLab.upscale, S = spec(CUT, U);
      return CUT.readyOf(S).then(function (have) { open(U, S, have); });
    }).catch(function (e) { AT.toast(t("pa.fail", { why: why(e) })); });
    function open(U, S, have) {
      var limit = phone() ? PHONE_LIMIT : LIMIT, want = 2, busy = false;
      AT.openDialog(t("pa.big"), function (body, close) {
        body.appendChild(el("p", "hint", t("pa.bigHint")));
        var now = el("p", "hint", t("pa.now", { w: it.iw, h: it.ih }));
        var C = root.AtelierCheck, d = C && AT.isPrint && AT.isPrint(AT.doc) ? C.ppi(it) : 0;
        if (d) now.textContent += " · " + t("pa.dpi", { d: d });
        body.appendChild(now);
        var seg = el("div", "seg"), to = el("p", "hint");
        [2, 4].forEach(function (k) {
          var b = el("button", "seg-btn" + (k === want ? " on" : ""), t("pa.x" + k)); b.type = "button";
          b.addEventListener("click", function () { if (busy) return; want = k; seg.querySelectorAll(".seg-btn").forEach(function (x) { x.classList.toggle("on", x === b); }); show(); });
          seg.appendChild(b);
        });
        body.appendChild(seg);
        body.appendChild(to);
        if (!have) body.appendChild(el("p", "hint", t("pa.need", { mb: MODEL_MB })));
        var stat = el("p", "hint ai-stat"); stat.setAttribute("role", "status");
        body.appendChild(stat);
        var act = el("div", "dlg-actions");
        var c = el("button", "btn", t("btn.cancel")); c.type = "button";
        var go = el("button", "btn primary", t("pa.go")); go.type = "button";
        c.addEventListener("click", close);
        act.appendChild(c); act.appendChild(go);
        body.appendChild(act);
        function show() {
          var f = fit(it.iw, it.ih, want, limit);
          to.textContent = f ? t("pa.to", { w: f.w, h: f.h }) : t("pa.max");
          go.disabled = !f || busy;
        }
        show();
        go.addEventListener("click", function () {
          var f = fit(it.iw, it.ih, want, limit);
          if (!f || busy) return;
          busy = true; go.disabled = true;
          stat.textContent = have ? t("pa.run", { p: 0 }) : t("pa.get", { p: 0 });
          var src = null;
          A.load(it.a).then(function (pic) {
            if (!pic) throw new Error(t("ai.noPic"));
            src = pixels(pic);
            return CUT.filesOf(S, MODEL_MB, function (p) { if (!have) stat.textContent = t("pa.get", { p: Math.round(p * 100) }); }, ctl.signal);
          }).then(function (files) {
            have = true;
            stat.textContent = t("pa.run", { p: 0 });
            return worker(files);
          }).then(function (w) {
            var k = fit(src.w, src.h, want, limit);
            if (!k) throw new Error(t("pa.max"));
            return runIn(w, { w: src.w, h: src.h, data: src.data }, k.k, function (done, total) {
              stat.textContent = t("pa.run", { p: Math.round(done / total * 100) });
            }, ctl.signal);
          }).then(function (img) {
            return toBlob(img, src.alpha).then(function (blob) {
              var nm = (it.nm || "picture").replace(/\.[a-z0-9]+$/i, "") + "-x" + want + (src.alpha ? ".png" : ".jpg");
              return A.importFile(new File([blob], nm, { type: blob.type }));
            });
          }).then(function (r) {
            if (ctl.signal.aborted) return;
            close();
            AT.noteUpload(r.id);
            AT.editItems([id], function (x) { x.a = r.id; x.iw = r.w; x.ih = r.h; });
            AT.toast(t("pa.done", { w: r.w, h: r.h }), t("btn.undo"), AT.undo);
            AT.renderDrawer();
          }, function (e) {
            if (ctl.signal.aborted) return;
            busy = false; show();
            stat.textContent = t("pa.fail", { why: e && e.message === "nofs" ? t("img.nofs") : why(e) });
          });
        });
      }, true);
      dlg.addEventListener("close", function () { ctl.abort(); }, { once: true });
    }
  }

  // ---------- The description ----------
  var capP = null;
  function captionUi() {
    if (root.OrosCaptionUI) return Promise.resolve(root.OrosCaptionUI);
    if (!capP) capP = script("../caption/ui.js").then(function () {
      if (!root.OrosCaptionUI) throw new Error("load");
      return root.OrosCaptionUI;
    });
    capP.catch(function () { capP = null; });
    return capP;
  }
  function askYes(text, okText, noText) {
    return new Promise(function (resolve) {
      var yes = false;
      AT.openDialog(t("pa.altAuto"), function (body, close) {
        body.appendChild(el("p", "", text));
        var act = el("div", "dlg-actions");
        var n = el("button", "btn", noText); n.type = "button"; n.addEventListener("click", close);
        var y = el("button", "btn primary", okText); y.type = "button"; y.addEventListener("click", function () { yes = true; close(); });
        act.appendChild(n); act.appendChild(y);
        body.appendChild(act);
        AT.$("dlg").addEventListener("close", function () { resolve(yes); }, { once: true });
      });
    });
  }
  function saveAlt(id, v) {
    v = cleanAlt(v);
    var done = AT.editItems([id], function (x) {
      if (altOf(x) === v) return false;
      x.ext = Object.assign({}, x.ext || {});
      if (v) x.ext.alt = v; else delete x.ext.alt;
      if (!Object.keys(x.ext).length) delete x.ext;
    });
    if (done) AT.toast(v ? t("pa.saved") : t("pa.cleared"), t("btn.undo"), AT.undo);
    return done;
  }
  // the panel part: a box under the photo tools of the AI tab
  function altBox(body, it) {
    var s = el("div", "pn-sec pa-alt");
    s.appendChild(el("div", "pn-h", t("pa.alt")));
    s.appendChild(el("p", "hint", t("pa.altHint")));
    var ta = el("textarea", "inp ai-ta"); ta.rows = 2; ta.maxLength = ALT_MAX; ta.placeholder = t("pa.altPh"); ta.value = altOf(it);
    ta.setAttribute("aria-label", t("pa.alt"));
    s.appendChild(ta);
    var note = el("p", "hint"); note.setAttribute("role", "status");
    var row = el("div", "ch-row");
    var save = el("button", "btn primary small", t("pa.save")); save.type = "button";
    save.addEventListener("click", function () { saveAlt(it.id, ta.value); });
    row.appendChild(save);
    if (root.Worker && root.indexedDB) {
      var sg = el("button", "btn small", t("pa.altAuto")); sg.type = "button";
      sg.addEventListener("click", function () {
        sg.disabled = true;
        var ui = null;
        captionUi().then(function (u) { ui = u; return A.blob(it.a); }).then(function (blob) {
          if (!blob) { var e = new Error("image"); e.code = "image"; throw e; }
          return ui.suggest(blob, { lang: AT.LANG, task: "short", confirm: askYes,
            status: function (x) { note.textContent = x; }, cancelled: function () { return !note.isConnected; } });
        }).then(function (r) {
          sg.disabled = false;
          if (!r) { note.textContent = ""; return; }
          if (!ta.isConnected) return;
          ta.value = r.text; note.textContent = r.note; ta.focus();
        }, function (e) {
          sg.disabled = false;
          note.textContent = ui ? ui.failText(e, AT.LANG) : why(e);
        });
      });
      row.appendChild(sg);
    }
    s.appendChild(row);
    s.appendChild(note);
    body.appendChild(s);
  }

  AT.photoAI = { enlarge: enlarge, altBox: altBox, saveAlt: saveAlt };
})(typeof window !== "undefined" ? window : this);
