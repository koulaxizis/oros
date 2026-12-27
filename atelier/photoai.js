// ============================================================
// orOS Atelier — photoai.js: Enlarge with AI and the photo's
// description (PAI-1, the Canva-level plan wave 5, part B4)
// Three more picture tools in the AI tab and in Check the design, all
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
//   - Grab text: Tesseract.js (Greek and English, Scanner & PDF's
//     vendored copy) reads the words of the picture; each paragraph
//     becomes a text element over it, where it was, in its colour.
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

  // ---------- Grab text (pure) ----------
  // Tesseract's result (blocks › paragraphs › lines › words, pixels of
  // the picture it read, k × the photo's own pixels) → paragraphs
  // { t, x0, y0, x1, y1, lh } in the photo's own pixels; words it is
  // less sure of (confidence under 50) are noise and stay out.
  var MIN_CONF = 50, MAX_PARAS = 40;
  function clean(s) { return String(s == null ? "" : s).normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim(); }
  function parasFrom(data, k) {
    k = k > 0 ? k : 1;
    var out = [];
    function flush(g) {
      if (!g || !g.lines.length || out.length >= MAX_PARAS) return;
      g.hs.sort(function (a, b) { return a - b; });
      out.push({ t: g.lines.join("\n"), x0: g.box.x0 / k, y0: g.box.y0 / k, x1: g.box.x1 / k, y1: g.box.y1 / k, lh: g.hs[Math.floor(g.hs.length / 2)] / k });
    }
    (data && data.blocks || []).forEach(function (bl) {
      (bl && bl.paragraphs || []).forEach(function (pa) {
        var g = null;
        (pa && pa.lines || []).forEach(function (ln) {
          var ws = (ln && ln.words || []).filter(function (w) { return w && w.bbox && +w.confidence >= MIN_CONF && clean(w.text); });
          if (!ws.length) return;
          var h = Math.max.apply(null, ws.map(function (w) { return w.bbox.y1 - w.bbox.y0; }));
          // a line of another size (a title over its subtitle) starts a text of its own
          var last = g && g.hs[g.hs.length - 1];
          if (g && (h > last * 1.35 || last > h * 1.35)) { flush(g); g = null; }
          if (!g) g = { lines: [], hs: [], box: null };
          g.lines.push(ws.map(function (w) { return clean(w.text); }).join(" "));
          g.hs.push(h);
          ws.forEach(function (w) {
            var b = w.bbox, x = g.box;
            g.box = x ? { x0: Math.min(x.x0, b.x0), y0: Math.min(x.y0, b.y0), x1: Math.max(x.x1, b.x1), y1: Math.max(x.y1, b.y1) } : { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
          });
        });
        flush(g);
      });
    });
    return out;
  }
  // A paragraph found in a photo element → a text element's place on
  // the page: the picture's rect in its frame (designkit render
  // imageRect), not turned photos (null), clipped to the frame.
  function placeIn(it, para) {
    if (it.rot) return null;
    var iw = it.iw || 1, ih = it.ih || 1, r;
    if (it.fit === "custom") r = { x: it.ix || 0, y: it.iy || 0, w: iw * (it.isc || 1), h: ih * (it.ext && it.ext.iscy > 0 ? it.ext.iscy : (it.isc || 1)) };
    else {
      var sc = it.fit === "fit" ? Math.min(it.w / iw, it.h / ih) : Math.max(it.w / iw, it.h / ih);
      r = { x: (it.w - iw * sc) / 2, y: (it.h - ih * sc) / 2, w: iw * sc, h: ih * sc };
    }
    var sx = r.w / iw, sy = r.h / ih;
    var x0 = Math.max(0, r.x + para.x0 * sx), y0 = Math.max(0, r.y + para.y0 * sy), x1 = Math.min(it.w, r.x + para.x1 * sx), y1 = Math.min(it.h, r.y + para.y1 * sy);
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    // a word's box is about 1.1 em high (accents and tails); a text
    // element's first line starts about 0.15 em above its letters
    var size = Math.max(4, Math.round(para.lh * sy * 0.9 * 10) / 10);
    return { x: it.x + x0, y: Math.max(it.y, it.y + y0 - size * 0.15), w: Math.max(x1 - x0, size * 2) * 1.08, size: size };
  }

  var pure = { fit: fit, altOf: altOf, cleanAlt: cleanAlt, parasFrom: parasFrom, placeIn: placeIn, LIMIT: LIMIT, PHONE_LIMIT: PHONE_LIMIT };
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
      "pa.saved": "Description saved", "pa.cleared": "Description removed", "pa.has": "Has a description",
      "pa.grab": "Grab text", "pa.grabRun": "Reading the text in the picture… {p}%",
      "pa.grabNone": "No text was found in this picture.", "pa.grabDone": "{n} texts you can edit were added over the picture",
      "pa.grabDone1": "1 text you can edit was added over the picture", "pa.grabTurned": "Turn the photo straight first.",
      "pa.grabFail": "The text could not be read: {why}"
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
      "pa.saved": "Η περιγραφή αποθηκεύτηκε", "pa.cleared": "Η περιγραφή αφαιρέθηκε", "pa.has": "Έχει περιγραφή",
      "pa.grab": "Πάρε το κείμενο", "pa.grabRun": "Διαβάζω το κείμενο της εικόνας… {p}%",
      "pa.grabNone": "Δεν βρέθηκε κείμενο σε αυτή την εικόνα.", "pa.grabDone": "Μπήκαν πάνω από την εικόνα {n} κείμενα που αλλάζεις",
      "pa.grabDone1": "Μπήκε πάνω από την εικόνα 1 κείμενο που αλλάζεις", "pa.grabTurned": "Ίσιωσε πρώτα τη φωτογραφία.",
      "pa.grabFail": "Το κείμενο δεν διαβάστηκε: {why}"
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

  // one photo's picture, enlarged k times (2 or 4) → the new asset
  // { id, w, h } (null when it is at the size limit already); the
  // caller puts it in the design. status(phase "get"|"run", percent).
  // Also the Assistant's and orOS Gate's command enlarge (assist.js).
  function enlargeOne(it, want, signal, status) {
    status = status || function () {};
    var CUT = root.AtelierCutout, limit = phone() ? PHONE_LIMIT : LIMIT, src = null, U = null, S = null;
    if (!CUT) return Promise.reject(new Error("cutout"));
    return script("../photolab/upscale.js").then(function () {
      U = root.PhotoLab && root.PhotoLab.upscale; S = spec(CUT, U);
      return A.load(it.a);
    }).then(function (pic) {
      if (!pic) throw new Error(t("ai.noPic"));
      src = pixels(pic);
      if (!fit(src.w, src.h, want, limit)) return null;
      return CUT.filesOf(S, MODEL_MB, function (p) { status("get", Math.round(p * 100)); }, signal).then(function (files) {
        status("run", 0);
        return worker(files);
      }).then(function (w) {
        var k = fit(src.w, src.h, want, limit);
        return runIn(w, { w: src.w, h: src.h, data: src.data }, k.k, function (done, total) { status("run", Math.round(done / total * 100)); }, signal);
      }).then(function (img) {
        return toBlob(img, src.alpha).then(function (blob) {
          var nm = (it.nm || "picture").replace(/\.[a-z0-9]+$/i, "") + "-x" + want + (src.alpha ? ".png" : ".jpg");
          return A.importFile(new File([blob], nm, { type: blob.type }));
        });
      }).then(function (r) { AT.noteUpload(r.id); return r; });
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
          enlargeOne(it, want, ctl.signal, function (ph, p) {
            if (ph === "get" && !have) stat.textContent = t("pa.get", { p: p });
            if (ph === "run") { have = true; stat.textContent = t("pa.run", { p: p }); }
          }).then(function (r) {
            if (!r) throw new Error(t("pa.max"));
            return r;
          }).then(function (r) {
            if (ctl.signal.aborted) return;
            close();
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

  // ---------- Grab text ----------
  // Tesseract.js with Greek and English (vendor/tesseract, Scanner &
  // PDF's copy and its cached language data, about 7 MB the first
  // time, from orOS's own site): the words of the picture become text
  // elements over it, in the picture's own colour, one undo step. The
  // picture itself stays as it is (Magic eraser takes the old words
  // away if wanted).
  var OCR = "../vendor/tesseract/", ocrW = null;
  function ocrWorker(onPct) {
    if (ocrW) return Promise.resolve(ocrW);
    var base = new URL(OCR, location.href).href;
    return script(OCR + "tesseract.min.js").then(function () {
      return root.Tesseract.createWorker(["ell", "eng"], 1, {
        workerPath: base + "worker.min.js", corePath: base + "tesseract-core-lstm.js", langPath: base.replace(/\/$/, ""),
        workerBlobURL: false, cachePath: "oros-scanpdf-ocr",
        logger: function (m) { if (m && typeof m.progress === "number" && onPct.f) onPct.f(Math.round(m.progress * 100)); }
      });
    }).then(function (w) { ocrW = w; return w; });
  }
  // the colour of the words in a box of the picture: the pixels
  // furthest from the box's usual brightness
  function inkOf(cx, b) {
    var x = Math.max(0, Math.floor(b.x0)), y = Math.max(0, Math.floor(b.y0)), w = Math.max(1, Math.ceil(b.x1 - b.x0)), h = Math.max(1, Math.ceil(b.y1 - b.y0));
    var d;
    try { d = cx.getImageData(x, y, w, h).data; } catch (e) { return "#000000"; }
    var L = [], i;
    for (i = 0; i < d.length; i += 4) L.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    var sorted = L.slice().sort(function (a, b2) { return a - b2; }), med = sorted[Math.floor(sorted.length / 2)];
    var far = L.map(function (l, j) { return [Math.abs(l - med), j]; }).sort(function (a, b2) { return b2[0] - a[0]; }).slice(0, Math.max(1, Math.floor(L.length * 0.12)));
    var r = 0, g = 0, bl = 0;
    far.forEach(function (f) { var j = f[1] * 4; r += d[j]; g += d[j + 1]; bl += d[j + 2]; });
    function hx(v) { v = Math.round(v / far.length); return (v < 16 ? "0" : "") + v.toString(16); }
    return "#" + hx(r) + hx(g) + hx(bl);
  }
  function grabText(id) {
    var it = photoOf(id);
    if (!it) { AT.toast(t("ai.cutHint")); return; }
    if (it.rot) { AT.toast(t("pa.grabTurned")); return; }
    var dlg = AT.$("dlg"), stopped = false, pct = { f: null };
    AT.openDialog(t("pa.grab"), function (body, close) {
      var stat = el("p", "hint ai-stat", t("pa.grabRun", { p: 0 })); stat.setAttribute("role", "status");
      body.appendChild(stat);
      var act = el("div", "dlg-actions"), c = el("button", "btn", t("btn.cancel")); c.type = "button";
      c.addEventListener("click", close);
      act.appendChild(c); body.appendChild(act);
      pct.f = function (p) { if (!stopped) stat.textContent = t("pa.grabRun", { p: p }); };
      var cv = null, k = 1;
      A.load(it.a).then(function (pic) {
        if (!pic) throw new Error(t("ai.noPic"));
        var w = pic.naturalWidth || pic.width, h = pic.naturalHeight || pic.height;
        k = Math.min(2, 2480 / Math.max(w, h));
        cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
        var cx = cv.getContext("2d", { willReadFrequently: true });
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(pic, 0, 0, cv.width, cv.height);
        return ocrWorker(pct);
      }).then(function (w) {
        if (stopped) return null;
        return w.recognize(cv, {}, { text: true, blocks: true });
      }).then(function (res) {
        if (stopped || !res) return;
        var paras = parasFrom(res.data, k), cx = cv.getContext("2d", { willReadFrequently: true });
        var specs = paras.map(function (pa) {
          var at = placeIn(it, pa);
          if (!at) return null;
          return { k: "text", tx: pa.t, size: at.size, x: at.x, y: at.y, w: at.w, fc: inkOf(cx, { x0: pa.x0 * k, y0: pa.y0 * k, x1: pa.x1 * k, y1: pa.y1 * k }), font: "sans" };
        }).filter(Boolean);
        cv.width = cv.height = 0;
        if (!specs.length) { stat.textContent = t("pa.grabNone"); return; }
        var ids = [];
        AT.op(function (d, nw) {
          var top = d.items.filter(function (x) { return x.pg === it.pg; }).reduce(function (m, x) { return Math.max(m, x.z); }, it.z);
          specs.forEach(function (sp, i) { sp.z = top + 1 + i; var n = root.AtelierAX.addItem(d, it.pg, sp, nw); if (n) ids.push(n.id); });
        });
        close();
        if (ids.length && AT.ed.pg === it.pg) AT.ed.select(ids);
        AT.toast(ids.length === 1 ? t("pa.grabDone1") : t("pa.grabDone", { n: ids.length }), t("btn.undo"), AT.undo);
      }).catch(function (e) {
        if (!stopped) stat.textContent = t("pa.grabFail", { why: why(e) });
      });
    }, true);
    dlg.addEventListener("close", function () { stopped = true; pct.f = null; }, { once: true });
  }

  AT.photoAI = { enlarge: enlarge, enlargeOne: enlargeOne, altBox: altBox, saveAlt: saveAlt, grabText: grabText };
})(typeof window !== "undefined" ? window : this);
