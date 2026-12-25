// ============================================================
// orOS Photo Lab — File › Merge photos… (STACK-1, v1.0.0)
// Loaded on first use with stack.js. Two to nine photos of the same
// scene (bracketed exposures or a focus series), aligned to the middle
// one when asked, merged in the Photo Lab worker (stack.js job), and
// opened as a new picture. Each photo is decoded when it is needed
// (twice for exposures), never all at once, and merged at most 12 MP
// (4 MP on a phone).
// ============================================================
(function () {
  "use strict";

  var PL = window.PL, t = PL.t, C = PL.C, SX = window.PhotoLab.stack;
  var MAX = 9, AREA = PL.phone ? 4e6 : 12e6;
  var PIC_RE = /\.(jpe?g|png|webp|gif|bmp|avif|tiff?|heic|heif)$/i;

  function dialogHost() { return PL.io.dialogHost(); }
  function scaled(img, w, h) {
    if (img.w === w && img.h === h) return img;
    var a = PL.view.canvas(img.w, img.h), b = PL.view.canvas(w, h), g = b.getContext("2d");
    a.getContext("2d").putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    g.imageSmoothingQuality = "high";
    g.drawImage(a, 0, 0, w, h);
    var out = { w: w, h: h, data: g.getImageData(0, 0, w, h).data };
    a.width = a.height = b.width = b.height = 0;
    return out;
  }
  function capped(img) {
    if (img.w * img.h <= AREA) return img;
    var k = Math.sqrt(AREA / (img.w * img.h));
    return scaled(img, Math.max(1, Math.round(img.w * k)), Math.max(1, Math.round(img.h * k)));
  }
  function picture(file) {
    if (PL.RAW.isRaw(file.name || "")) {
      if (file.size > PL.io.RAW_MAX) return Promise.reject(new Error("big"));
      return PL.RAW.decode(file, { half: true }).then(function (r) { return capped(PL.io.rawPixels(r)); });
    }
    return PL.io.decode(file).then(function (img) { return capped({ w: img.w, h: img.h, data: img.data }); });
  }
  function job(a) { return PL.job("stack", a); }

  function open() {
    var U = PL.ui, el = PL.el, files = [];
    var mode = U.select([["hdr", t("mg.hdr")], ["focus", t("mg.focus")]], "hdr");
    var al = U.check(t("mg.align"), true);
    var pick = el("button", "btn ghost", t("mg.pick"));
    pick.type = "button";
    var count = U.hint(t("mg.none"));
    count.setAttribute("aria-live", "polite");
    function show() {
      count.textContent = files.length ? t("mg.count", { n: files.length }) + (files.length < 2 || files.length > MAX ? " " + t("mg.none") : "") : t("mg.none");
    }
    function take(list) {
      files = [].slice.call(list || []).filter(function (f) { return PIC_RE.test(f.name || "") || PL.RAW.isRaw(f.name || "") || /^image\//.test(f.type || ""); });
      files.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); });
      show();
    }
    pick.addEventListener("click", function () {
      var dlg = dialogHost();
      if (dlg && typeof dlg.openFiles === "function") {
        dlg.openFiles("image/*," + PL.io.RAW_ACCEPT).then(function (fl) { if (fl) take(fl); });
        return;
      }
      // no orOS dialogs (the page on its own): the browser's picker
      var inp = document.createElement("input");
      inp.type = "file"; inp.multiple = true; inp.accept = "image/*," + PL.io.RAW_ACCEPT;
      inp.addEventListener("change", function () { take(inp.files); });
      inp.click();
    });
    PL.dialog({
      title: t("mg.title"), ok: t("mg.btn"),
      body: [U.field(t("mg.mode"), mode), al, pick, count, U.hint(t("mg.note"))],
      onOk: function () {
        if (files.length < 2 || files.length > MAX) { PL.toast(t("mg.none")); return false; }
        run(files.slice(), mode.value, al.input.checked);
      }
    });
    return { take: take };
  }

  function run(files, mode, doAlign) {
    var n = files.length, mid = Math.floor((n - 1) / 2), W = 0, H = 0, mats = [], loose = 0, small = false;
    PL.busy(true);
    PL.toast(t("mg.working", { n: n }));
    function fit(img) {
      // same shape as the reference (sideways photos are not turned)
      if (Math.abs(img.w / img.h - W / H) > 0.02) throw new Error("shape");
      return scaled(img, W, H);
    }
    var p = picture(files[mid]).then(function (ref) {
      W = ref.w; H = ref.h;
      small = W * H >= AREA * 0.98;
      return job({ cmd: "begin", mode: mode, w: W, h: H }).then(function () {
        return doAlign ? job({ cmd: "ref", img: ref }) : null;
      });
    });
    // first pass: align (and, for exposures, weigh)
    files.forEach(function (f, i) {
      p = p.then(function () { return picture(f); }).then(function (img) {
        img = fit(img);
        var step = doAlign && i !== mid ? job({ cmd: "align", img: img }) : Promise.resolve(null);
        return step.then(function (m) {
          if (doAlign && i !== mid && !SX.sane(m, W, H)) { loose++; m = null; }
          mats[i] = m;
          return job({ cmd: mode === "hdr" ? "weigh" : "add", img: img, m: m });
        });
      });
    });
    if (mode === "hdr") {
      files.forEach(function (f, i) {
        p = p.then(function () { return picture(f); }).then(function (img) { return job({ cmd: "add", img: fit(img), m: mats[i] }); });
      });
    }
    return p.then(function () { return job({ cmd: "end" }); }).then(function (img) {
      PL.busy(false);
      return PL.closeProject(true).then(function () {
        PL.newFromImage(img, t("mg.name"));
        var notes = [t("mg.done", { n: n })];
        if (loose) notes.push(t("mg.loose", { n: loose }));
        if (small) notes.push(t("mg.small", { w: W, h: H }));
        PL.toast(notes.join(" "));
      });
    }, function (e) {
      PL.busy(false);
      job({ cmd: "cancel" }).catch(function () {});
      var m = e && e.message;
      PL.toast(t(m === "shape" ? "mg.shape" : m === "big" ? "msg.tooBig" : m === "decode" ? "msg.notPicture" : "msg.failed"));
    });
  }

  PL.mergeUI = { open: open, run: run };
})();
