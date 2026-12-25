// ============================================================
// orOS Photo Lab — Lens correction dialog (LENS-1, v1.0.0)
// Loaded on first use with lens.js, ../files/photos-core.js (EXIF) and
// ../modelfetch.js. Builds the body of Filter › Lens correction…:
// the camera and lens read from the opened file's EXIF, the matching
// Lensfun profile (or one the person picks), the profile's strengths
// and manual sliders. panels.js owns the dialog and its preview.
//
// The profiles (oros-models-large lensfun/lensfun.json, 1 MB, Lensfun
// database CC BY-SA 3.0) are downloaded the first time, checked by
// size and SHA-256 (modelfetch.js) and kept in IndexedDB
// "oros-photolab-lens" under that SHA-256. Without them the manual
// sliders still work. Nothing about the picture leaves the device.
//
// A lens picked for a camera whose pictures do not name the lens is
// remembered (prefs.lensFor, this device only).
// ============================================================
(function () {
  "use strict";

  var PL = window.PL, t = PL.t, st = PL.st, LX = window.PhotoLab.lens;
  var DB_FILE = {
    url: "https://koulaxizis.github.io/oros-models-large/lensfun/lensfun.json",
    size: 1033325,
    sha: "9a30153410425348066e6e21bcb6f214eed043dc517dd30d7406138b7497bcc5"
  };
  var IDB = "oros-photolab-lens", MAX_LIST = 50, REMEMBER = 40;

  function idb(mode, fn) {
    return new Promise(function (ok, fail) {
      var rq;
      try { rq = indexedDB.open(IDB, 1); } catch (e) { fail(e); return; }
      rq.onupgradeneeded = function () { rq.result.createObjectStore("f"); };
      rq.onerror = function () { fail(rq.error); };
      rq.onsuccess = function () {
        var db = rq.result, tx = db.transaction("f", mode), r = fn(tx.objectStore("f"));
        tx.oncomplete = function () { db.close(); ok(r && "result" in r ? r.result : undefined); };
        tx.onerror = tx.onabort = function () { db.close(); fail(tx.error); };
      };
    });
  }
  function cached() {
    return idb("readonly", function (s) { return s.get("lensfun"); }).then(function (v) {
      return v && v.sha === DB_FILE.sha && typeof v.text === "string" ? v.text : null;
    }, function () { return null; });
  }
  var dbP = null;
  function loadDB(onDownload) {
    if (PL.lensDB) return Promise.resolve(PL.lensDB);
    if (!dbP) {
      dbP = cached().then(function (txt) {
        if (txt) return txt;
        if (onDownload) onDownload();
        return window.OrosModelFetch.get(DB_FILE, {}).then(function (blob) { return blob.text(); }).then(function (text) {
          return idb("readwrite", function (s) { s.put({ sha: DB_FILE.sha, text: text }, "lensfun"); }).then(function () { return text; }, function () { return text; });
        });
      }).then(function (text) {
        var db = JSON.parse(text);
        if (!db || db.v !== 1 || !Array.isArray(db.lenses) || !Array.isArray(db.cams)) throw new Error("db");
        PL.lensDB = db;
        return db;
      });
      dbP.catch(function () { dbP = null; });
    }
    return dbP;
  }
  // The EXIF of the file the picture was opened from (its first 256 KB).
  function exifOf() {
    var f = st.lensSrc, C = window.OrosPhotosCore;
    if (!f || typeof f.slice !== "function" || !C) return Promise.resolve(null);
    return f.slice(0, 262144).arrayBuffer().then(function (b) { return C.readExif(new Uint8Array(b)); }, function () { return null; });
  }

  function remembered() {
    var m = PL.prefs.lensFor;
    return m && typeof m === "object" && !Array.isArray(m) ? m : {};
  }
  function remember(camKey, L) {
    if (!camKey) return;
    var m = remembered(), keys = Object.keys(m);
    delete m[camKey];
    if (L) m[camKey] = String(L.m + "|" + L.n).slice(0, 200);
    keys = Object.keys(m);
    while (keys.length > REMEMBER) { delete m[keys.shift()]; }
    PL.prefs.lensFor = m;
    PL.savePrefs();
  }
  function byKey(db, key) {
    if (!key) return null;
    for (var i = 0; i < db.lenses.length; i++) if (db.lenses[i].m + "|" + db.lenses[i].n === key) return db.lenses[i];
    return null;
  }
  function round(v) { return Math.round(v * 10) / 10; }
  function sizeText(n) { return (n / 1048576).toFixed(1) + " MB"; }

  // p: the dialog's parameters (changed here); preview(): redraw.
  function build(p, preview) {
    var U = PL.ui, el = PL.el;
    p.prof = null; p.crop = 1; p.dAmt = 100; p.vAmt = 100; p.tca = true;
    p.md = 0; p.mv = 0; p.mr = 0; p.mb = 0; p.fill = true;
    var S = { db: null, cam: null, exif: null, lens: null, list: [], camKey: "" };

    var info = U.hint(""), status = U.hint("");
    info.className = "hint lf-info";
    status.className = "hint small lf-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    var q = U.textIn("", 80);
    q.placeholder = t("lf.search"); q.setAttribute("aria-label", t("lf.search"));
    q.disabled = true;
    var pick = el("select", "lf-pick");
    pick.setAttribute("aria-label", t("lf.lens"));
    pick.disabled = true;
    var focal = U.numIn("", 1, 2000, 0.1), ap = U.numIn("", 0.7, 64, 0.1);
    var lensBox = el("div", "lf-lens");
    lensBox.appendChild(U.field(t("lf.lens"), q));
    lensBox.appendChild(pick);
    var nums = el("div", "row2");
    nums.appendChild(U.field(t("lf.focal"), focal));
    nums.appendChild(U.field(t("lf.aperture"), ap));
    lensBox.appendChild(nums);

    var profBox = el("div", "lf-prof");
    profBox.hidden = true;
    var dR = U.range(t("lf.dist"), 100, 0, 200, function (x) { p.dAmt = x; preview(); });
    var cC = U.check(t("lf.tca"), true);
    cC.input.addEventListener("change", function () { p.tca = cC.input.checked; preview(); });
    var vR = U.range(t("lf.vig"), 100, 0, 200, function (x) { p.vAmt = x; preview(); });
    profBox.appendChild(dR); profBox.appendChild(cC); profBox.appendChild(vR);

    var man = el("div", "lf-man");
    man.appendChild(el("h3", "lf-h", t("lf.manual")));
    [["md", "lf.mDist"], ["mv", "lf.mVig"], ["mr", "lf.mRed"], ["mb", "lf.mBlue"]].forEach(function (s) {
      man.appendChild(U.range(t(s[1]), 0, -100, 100, function (x) { p[s[0]] = x; preview(); }));
    });
    var fill = U.check(t("lf.fill"), true);
    fill.input.addEventListener("change", function () { p.fill = fill.input.checked; preview(); });

    function recompute() {
      p.prof = S.lens ? LX.profile(S.lens, +focal.value, +ap.value) : null;
      p.crop = LX.imageCrop(S.exif, S.cam, S.lens);
      profBox.hidden = !p.prof;
      preview();
    }
    function fillPick(list, chosen) {
      S.list = list.slice(0, MAX_LIST);
      pick.textContent = "";
      var none = el("option", "", t("lf.none")); none.value = ""; pick.appendChild(none);
      S.list.forEach(function (L, i) {
        var o = el("option", "", LX.name(L) + (L.c && Math.abs(L.c - 1) > 0.05 ? " (×" + L.c + ")" : ""));
        o.value = String(i);
        pick.appendChild(o);
      });
      if (list.length > MAX_LIST) {
        var more = el("option", "", t("lf.more", { n: list.length - MAX_LIST })); more.disabled = true; more.value = "more";
        pick.appendChild(more);
      }
      var at = chosen ? S.list.indexOf(chosen) : -1;
      if (chosen && at < 0) {
        S.list.unshift(chosen);
        return fillPick(S.list, chosen);
      }
      pick.value = at >= 0 ? String(at) : "";
    }
    function setLens(L, why) {
      S.lens = L || null;
      if (S.lens) {
        var fs = LX.focals(S.lens);
        if (!(+focal.value > 0) && fs.length) focal.value = String(fs[0]);
        status.textContent = t(why === "pick" ? "lf.pick" : "lf.found", { lens: LX.name(S.lens) });
      }
      recompute();
    }
    var qTimer = null;
    q.addEventListener("input", function () {
      clearTimeout(qTimer);
      qTimer = setTimeout(function () {
        if (!S.db) return;
        var v = q.value.trim();
        fillPick(v ? LX.search(S.db, v, S.cam, MAX_LIST + 1) : starting(), S.lens);
      }, 150);
    });
    pick.addEventListener("change", function () {
      if (pick.value === "more") return;
      var L = pick.value === "" ? null : S.list[+pick.value];
      setLens(L, "pick");
      if (!L) status.textContent = "";
      if (!(S.exif && S.exif.lens)) remember(S.camKey, L);
    });
    [focal, ap].forEach(function (i) { i.addEventListener("change", recompute); });
    var matches = [];
    function starting() { return matches.length ? matches.map(function (m) { return m.lens; }) : LX.forMount(S.db, S.cam); }

    exifOf().then(function (ex) {
      S.exif = ex;
      if (ex && (ex.make || ex.model)) {
        var cam = ((ex.model || "").indexOf(ex.make || "") === 0 ? "" : (ex.make || "") + " ") + (ex.model || "");
        info.textContent = t("lf.camera", { camera: cam.trim(), lens: ex.lens || t("lf.noLensName") });
        S.camKey = (ex.make || "") + "|" + (ex.model || "");
      } else info.textContent = t("lf.noExif");
      if (ex && ex.focal > 0) focal.value = String(round(ex.focal));
      if (ex && ex.fnum > 0) ap.value = String(round(ex.fnum));
      return loadDB(function () { status.textContent = t("lf.loading", { size: sizeText(DB_FILE.size) }); });
    }).then(function (db) {
      S.db = db;
      q.disabled = false; pick.disabled = false;
      status.textContent = "";
      var ex = S.exif;
      S.cam = ex ? LX.findCamera(db, ex.make, ex.model) : null;
      matches = ex && ex.lens ? LX.findLenses(db, S.cam, ex.lensMake, ex.lens) : [];
      var L = matches.length ? matches[0].lens : (ex && ex.lens ? null : byKey(db, remembered()[S.camKey]));
      fillPick(starting(), L);
      if (L) setLens(L, matches.length ? "found" : "pick");
      else if (ex && (ex.lens || S.cam)) status.textContent = t("lf.notFound");
    }, function () {
      status.textContent = t("lf.offline");
    });

    return [info, status, lensBox, profBox, man, fill, U.hint(t("lf.note"))];
  }

  PL.lensUI = { build: build, DB_FILE: DB_FILE };
})();
