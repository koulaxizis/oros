// ============================================================
// orOS Maps — panoramax.js (maps wave E8, v1.0.0)
//
// Street photos to Panoramax with the user's own account
// (panoramax-core.js has the API and the rules):
//   - "Photo for Panoramax" in a place's view takes one photo; after the
//     upload the place gets panoramax=<picture> as a waiting change.
//   - "Photo walk" takes a photo every few metres while you walk (camera
//     + GPS, nothing leaves the device until you upload).
//   - Photos wait in OPFS "maps-pnx/<id>.jpg" with a device-local list
//     (localStorage "oros-maps-pnx-queue"); the instance and the token are
//     device-local too ("oros-maps-pnx"), never synced.
// Text from the instance goes on the page with textContent only.
// ============================================================
(function () {
  "use strict";
  var X = window.OrosMapsPanoramax;
  var H = window.__orosMapsHost;
  if (!X || !H || !H.map) return;
  var map = H.map;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");
  var PREF_KEY = "oros-maps-pnx", QUEUE_KEY = "oros-maps-pnx-queue", DIR = "maps-pnx";

  var STR = {
    en: {
      "pnx.title": "Street photos (Panoramax)",
      "pnx.hint": "Panoramax is a free, open alternative to street-view photos. Photos go up under your own account; Panoramax blurs faces and number plates. A photo taken for a place also adds panoramax= to it.",
      "pnx.inst": "Panoramax server", "pnx.inst.bad": "That is not a server address (https://…).",
      "pnx.acc.none": "Not connected.", "pnx.connect": "Connect my account",
      "pnx.acc.wait": "Log in on the page that opened (on panoramax.openstreetmap.fr with your OpenStreetMap account), then come back.",
      "pnx.reopen": "Open the login again", "pnx.check": "I have logged in",
      "pnx.acc.ok": "Connected as {n}.", "pnx.acc.ok0": "Connected.", "pnx.disconnect": "Disconnect",
      "pnx.acc.notyet": "Not connected yet: finish the login on the page that opened.",
      "pnx.acc.fail": "Could not reach the Panoramax server.",
      "pnx.take": "Take a photo", "pnx.walk": "Photo walk", "pnx.walk.stop": "Stop the walk",
      "pnx.walk.on": "Walking: a photo every {m} m ({n} so far). Hold the phone up, facing the way.",
      "pnx.walk.step": "Every", "pnx.walk.nocam": "The camera could not start.",
      "pnx.nogps": "No position: turn on location and try again.",
      "pnx.queue": "Waiting to upload: {n} photos ({s})", "pnx.queue0": "No photos waiting.",
      "pnx.for": "For {n}", "pnx.del": "Delete",
      "pnx.up": "Upload {n} photos", "pnx.up.busy": "Uploading {i} of {n}…",
      "pnx.up.done": "{n} photos uploaded to Panoramax.", "pnx.up.some": "{n} photos uploaded, {f} could not go (kept here).",
      "pnx.up.signin": "Connect your Panoramax account first.", "pnx.up.offline": "You're offline. The photos wait here.",
      "pnx.kept": "Photo kept for upload", "pnx.big": "The photo is bigger than 20 MB.", "pnx.full": "{n} photos are waiting: upload them before you take more.",
      "pnx.noopfs": "This browser cannot keep photos for later: upload them before you close Maps.",
      "pnx.close": "Close", "pnx.back": "Back to places"
    },
    el: {
      "pnx.title": "Φωτογραφίες δρόμου (Panoramax)",
      "pnx.hint": "Το Panoramax είναι μια δωρεάν, ανοιχτή εναλλακτική για φωτογραφίες δρόμου. Οι φωτογραφίες ανεβαίνουν με τον δικό σου λογαριασμό· το Panoramax θολώνει πρόσωπα και πινακίδες. Μια φωτογραφία για ένα μέρος του προσθέτει και το panoramax=.",
      "pnx.inst": "Διακομιστής Panoramax", "pnx.inst.bad": "Δεν είναι διεύθυνση διακομιστή (https://…).",
      "pnx.acc.none": "Δεν έχεις συνδεθεί.", "pnx.connect": "Σύνδεση του λογαριασμού μου",
      "pnx.acc.wait": "Συνδέσου στη σελίδα που άνοιξε (στο panoramax.openstreetmap.fr με τον λογαριασμό σου στο OpenStreetMap) και γύρνα εδώ.",
      "pnx.reopen": "Άνοιξε ξανά τη σύνδεση", "pnx.check": "Συνδέθηκα",
      "pnx.acc.ok": "Σύνδεση ως {n}.", "pnx.acc.ok0": "Ο λογαριασμός συνδέθηκε.", "pnx.disconnect": "Αποσύνδεση",
      "pnx.acc.notyet": "Δεν έχει συνδεθεί ακόμα: ολοκλήρωσε τη σύνδεση στη σελίδα που άνοιξε.",
      "pnx.acc.fail": "Δεν βρέθηκε ο διακομιστής Panoramax.",
      "pnx.take": "Βγάλε φωτογραφία", "pnx.walk": "Φωτογραφική βόλτα", "pnx.walk.stop": "Τέλος βόλτας",
      "pnx.walk.on": "Βόλτα: μία φωτογραφία κάθε {m} μ. ({n} ως τώρα). Κράτα το κινητό όρθιο, προς τα εμπρός.",
      "pnx.walk.step": "Κάθε", "pnx.walk.nocam": "Η κάμερα δεν ξεκίνησε.",
      "pnx.nogps": "Δεν υπάρχει θέση: άνοιξε την τοποθεσία και ξαναδοκίμασε.",
      "pnx.queue": "Περιμένουν ανέβασμα: {n} φωτογραφίες ({s})", "pnx.queue0": "Δεν περιμένει καμία φωτογραφία.",
      "pnx.for": "Για {n}", "pnx.del": "Διαγραφή",
      "pnx.up": "Ανέβασμα {n} φωτογραφιών", "pnx.up.busy": "Ανεβαίνει {i} από {n}…",
      "pnx.up.done": "Ανέβηκαν {n} φωτογραφίες στο Panoramax.", "pnx.up.some": "Ανέβηκαν {n} φωτογραφίες, {f} δεν ανέβηκαν (κρατιούνται εδώ).",
      "pnx.up.signin": "Σύνδεσε πρώτα τον λογαριασμό σου στο Panoramax.", "pnx.up.offline": "Δεν έχεις σύνδεση. Οι φωτογραφίες περιμένουν εδώ.",
      "pnx.kept": "Η φωτογραφία κρατήθηκε για ανέβασμα", "pnx.big": "Η φωτογραφία είναι πάνω από 20 MB.", "pnx.full": "Περιμένουν {n} φωτογραφίες: ανέβασέ τες πριν βγάλεις κι άλλες.",
      "pnx.noopfs": "Αυτός ο browser δεν μπορεί να κρατήσει φωτογραφίες για αργότερα: ανέβασέ τες πριν κλείσεις τους Χάρτες.",
      "pnx.close": "Κλείσιμο", "pnx.back": "Πίσω στα μέρη"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function t(k, vars) {
    k = "pnx." + k;
    var s = (STR[LANG] && STR[LANG][k]) || STR.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(label, cls, fn) {
    var b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function toast(s) { (H.toast || H.localToast || function () {})(s); }
  function online() { return navigator.onLine !== false; }
  function newId() {
    var a = new Uint8Array(10);
    (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; });
    return Array.prototype.map.call(a, function (b) { return (b % 36).toString(36); }).join("") + Date.now().toString(36);
  }
  function fmtBytes(n) { var mb = n / 1048576; return mb >= 1 ? mb.toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }

  // ---------- device-local state ----------
  var prefs = X.normPrefs(null), queue = { list: [] };
  try { prefs = X.normPrefs(JSON.parse(localStorage.getItem(PREF_KEY) || "null")); } catch (e) {}
  try { queue = X.normQueue(JSON.parse(localStorage.getItem(QUEUE_KEY) || "null")); } catch (e) {}
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} }
  function saveQueue() { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(X.normQueue(queue))); } catch (e) {} }
  var who = "";

  // ---------- photo files (OPFS, else memory for this session) ----------
  var mem = {};
  function opfsOk() {
    return !!(navigator.storage && typeof navigator.storage.getDirectory === "function" &&
              typeof FileSystemFileHandle !== "undefined" && FileSystemFileHandle.prototype &&
              typeof FileSystemFileHandle.prototype.createWritable === "function");
  }
  var rootP = null;
  function dir() {
    if (!rootP) rootP = navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle(DIR, { create: true }); });
    return rootP;
  }
  function putFile(id, blob) {
    if (!opfsOk()) { mem[id] = blob; return Promise.resolve(); }
    return dir().then(function (d) { return d.getFileHandle(id + ".jpg", { create: true }); })
      .then(function (h) { return h.createWritable(); })
      .then(function (w) { return w.write(blob).then(function () { return w.close(); }); });
  }
  function getFile(id) {
    if (mem[id]) return Promise.resolve(mem[id]);
    if (!opfsOk()) return Promise.reject(new Error("gone"));
    return dir().then(function (d) { return d.getFileHandle(id + ".jpg"); }).then(function (h) { return h.getFile(); });
  }
  function delFile(id) {
    delete mem[id];
    if (!opfsOk()) return Promise.resolve();
    return dir().then(function (d) { return d.removeEntry(id + ".jpg"); }).catch(function () {});
  }

  // ---------- account (Panoramax token, as its command-line tool) ----------
  function req(method, path, body, auth, extra) {
    var o = { method: method, headers: {} };
    if (auth && prefs.tok) o.headers.Authorization = "Bearer " + prefs.tok.jwt;
    if (body !== undefined && !(body instanceof FormData)) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    else if (body) o.body = body;
    if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
    return fetch(X.api(prefs.inst, path), o).then(function (r) {
      return r.text().then(function (txt) {
        var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
        if (!r.ok) { var err = new Error(String(r.status)); err.status = r.status; err.json = j; throw err; }
        return j;
      });
    });
  }
  var claimWin = null;
  function connect() {
    if (!online()) { toast(t("up.offline")); return; }
    // open the window now (a click), point it to the claim link after
    try { claimWin = window.open("about:blank", "_blank"); } catch (e) { claimWin = null; }
    req("POST", "/auth/tokens/generate?description=" + encodeURIComponent("orOS Maps"), undefined, false).then(function (j) {
      var g = X.parseGenerate(j, prefs.inst);
      if (!g) throw new Error("token");
      prefs.tok = { id: g.id, jwt: g.jwt, ok: false, inst: prefs.inst, claim: g.claim };
      prefs = X.normPrefs(prefs); savePrefs();
      openClaim();
      render();
    }).catch(function () { if (claimWin) try { claimWin.close(); } catch (e) {} toast(t("acc.fail")); });
  }
  function openClaim() {
    var u = prefs.tok && prefs.tok.claim;
    if (!u) return;
    if (claimWin && !claimWin.closed) { try { claimWin.location.href = u; claimWin = null; return; } catch (e) {} }
    window.open(u, "_blank", "noopener");
  }
  function check(quiet) {
    if (!prefs.tok) return Promise.resolve(false);
    return req("GET", "/users/me", undefined, true, { redirect: "error" }).then(function (j) {
      if (!j || typeof j !== "object" || !(j.id || j.name)) throw new Error("me");
      prefs.tok.ok = true; savePrefs();
      who = typeof j.name === "string" ? j.name.slice(0, 80) : "";
      render();
      return true;
    }, function () {
      if (!quiet) toast(t("acc.notyet"));
      render();
      return false;
    });
  }
  function disconnect() {
    var tok = prefs.tok;
    prefs.tok = null; who = ""; savePrefs(); render();
    if (tok && tok.ok) {
      // forget it on the server too (best effort)
      fetch(X.api(prefs.inst, "/users/me/tokens/" + tok.id), { method: "DELETE", headers: { Authorization: "Bearer " + tok.jwt } }).catch(function () {});
    }
  }

  // ---------- taking photos ----------
  function position(fallback) {
    return new Promise(function (res) {
      if (!navigator.geolocation) return res(fallback || null);
      navigator.geolocation.getCurrentPosition(function (p) {
        var c = p.coords;
        if (fallback && c.accuracy > 50) return res(fallback);
        res({ lat: c.latitude, lon: c.longitude, acc: c.accuracy });
      }, function () { res(fallback || null); }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 });
    });
  }
  // A JPEG of the picked file (other formats are redrawn as JPEG).
  function asJpeg(file) {
    if (/^image\/jpe?g$/i.test(file.type) || /\.jpe?g$/i.test(file.name || "")) return Promise.resolve(file);
    if (typeof createImageBitmap !== "function") return Promise.reject(new Error("format"));
    return createImageBitmap(file).then(function (bm) {
      var c = document.createElement("canvas");
      c.width = bm.width; c.height = bm.height;
      c.getContext("2d").drawImage(bm, 0, 0);
      return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error("jpeg")); }, "image/jpeg", 0.92); });
    });
  }
  function keep(blob, pos, at, key, name) {
    if (blob.size > X.LIM.bytes) { toast(t("big")); return Promise.resolve(false); }
    if (queue.list.length >= X.LIM.queue) { toast(t("full", { n: X.LIM.queue })); stopWalk(); return Promise.resolve(false); }
    var item = X.normItem({ id: newId(), at: at || Date.now(), lat: pos.lat, lon: pos.lon, acc: pos.acc, bytes: blob.size, key: key, name: name });
    if (!item) return Promise.resolve(false);
    return putFile(item.id, blob).then(function () {
      queue.list.push(item); queue = X.normQueue(queue); saveQueue();
      render();
      return true;
    });
  }
  var picker = null, pickFor = null;
  function pick(forPlace) {
    pickFor = forPlace || null;
    if (!picker) {
      picker = el("input", "pnx-file");
      picker.type = "file"; picker.accept = "image/jpeg,image/*"; picker.setAttribute("capture", "environment");
      picker.hidden = true;
      picker.addEventListener("change", function () {
        var f = picker.files && picker.files[0], forP = pickFor;
        picker.value = "";
        if (!f) return;
        var at = f.lastModified || Date.now();
        Promise.all([asJpeg(f), position(forP ? { lat: forP.lat, lon: forP.lon } : null)]).then(function (r) {
          if (!r[1]) { toast(t("nogps")); return; }
          return keep(r[0], r[1], at, forP && forP.key, forP && forP.name).then(function (okk) { if (okk) toast(t("kept")); });
        }).catch(function () { toast(t("walk.nocam")); });
      });
      document.body.appendChild(picker);
    }
    picker.click();
  }

  // Photo walk: camera stream + GPS; a frame every `step` metres.
  var walk = null;
  function startWalk() {
    if (walk) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !navigator.geolocation) { toast(t("walk.nocam")); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 2048 }, height: { ideal: 1536 } }, audio: false }).then(function (stream) {
      var v = el("video", "pnx-video");
      v.muted = true; v.setAttribute("playsinline", ""); v.srcObject = stream;
      v.play().catch(function () {});
      walk = { stream: stream, video: v, last: null, n: 0, busy: false, watch: null };
      walk.watch = navigator.geolocation.watchPosition(function (p) {
        var pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
        if (!walk || walk.busy || !X.due(walk.last, pos, prefs.step) || !v.videoWidth) return;
        walk.busy = true;
        var c = document.createElement("canvas");
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext("2d").drawImage(v, 0, 0);
        c.toBlob(function (b) {
          if (!walk) return;
          if (!b) { walk.busy = false; return; }
          keep(b, pos, Date.now()).then(function (okk) { if (walk) { walk.busy = false; if (okk) { walk.last = pos; walk.n++; render(); } } });
        }, "image/jpeg", 0.9);
      }, function () { toast(t("nogps")); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
      render();
    }, function () { toast(t("walk.nocam")); });
  }
  function stopWalk() {
    if (!walk) return;
    try { walk.stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
    if (walk.watch !== null) navigator.geolocation.clearWatch(walk.watch);
    walk = null;
    render();
  }

  // ---------- upload ----------
  var busy = null;   // { i, n }
  function upload() {
    if (busy) return;
    if (!online()) { toast(t("up.offline")); return; }
    if (!prefs.tok || !prefs.tok.ok) { toast(t("up.signin")); return; }
    var list = queue.list.slice();
    if (!list.length) return;
    busy = { i: 0, n: list.length }; render();
    var done = 0, failed = 0, sid = "";
    var title = "orOS Maps " + new Date().toISOString().slice(0, 10);
    req("POST", "/upload_sets", X.uploadSetBody(title, list.length), true).then(function (j) {
      sid = X.uploadSetId(j);
      if (!sid) throw new Error("set");
      return list.reduce(function (p, x) {
        return p.then(function () {
          busy.i++; render();
          return getFile(x.id).then(function (blob) {
            var fd = new FormData(), ff = X.fileFields(x);
            Object.keys(ff).forEach(function (k) { fd.append(k, ff[k]); });
            fd.append("file", blob, x.id + ".jpg");
            return req("POST", "/upload_sets/" + sid + "/files", fd, true);
          }).then(function (r) {
            var pic = X.pictureId(r);
            done++;
            if (x.key && pic) linkPlace(x.key, pic);
            return forget(x.id);
          }, function (e) {
            if (e && e.status === 409) { done++; return forget(x.id); }   // already on Panoramax
            failed++;
            if (e && e.status === 401) throw e;
          });
        });
      }, Promise.resolve()).then(function () {
        return req("POST", "/upload_sets/" + sid + "/complete", undefined, true).catch(function () {});
      });
    }).catch(function (e) {
      if (e && e.status === 401 && prefs.tok) { prefs.tok.ok = false; savePrefs(); }
    }).then(function () {
      busy = null;
      failed = queue.list.length;
      toast(failed ? t("up.some", { n: done, f: failed }) : t("up.done", { n: done }));
      render();
    });
  }
  function forget(id) {
    queue.list = queue.list.filter(function (x) { return x.id !== id; });
    saveQueue();
    return delFile(id);
  }
  function linkPlace(key, pic) {
    var P = window.__orosMapsPoi;
    if (!P || !P.tagPlace || !P.view) return;
    var v = P.view()[key];
    var add = X.placeTag(v ? v.tags : {}, pic);
    if (add) P.tagPlace(key, add);
  }

  // ---------- the sheet ----------
  var sheet = null, open = false, instVal = null;
  function setH() {
    var h = 0;
    document.querySelectorAll(".osm-sheet").forEach(function (s) { if (!s.hidden) h = Math.max(h, s.offsetHeight); });
    document.body.style.setProperty("--osm-h", h + "px");
  }
  window.addEventListener("oros-maps-mode", function (e) { if (open && e.detail !== "pnx") setMode(false); });
  function setMode(on) {
    if (on && !open) { try { window.dispatchEvent(new CustomEvent("oros-maps-mode", { detail: "pnx" })); } catch (e) {} }
    open = !!on;
    sheet.hidden = !open;
    document.body.classList.toggle("osm-mode", open || document.querySelectorAll(".osm-sheet:not([hidden])").length > 0);
    if (!open) { stopWalk(); sheet.textContent = ""; }
    else { render(); if (prefs.tok && !who) check(true); }
    setH();
  }
  function render() {
    if (!open) return;
    var focus = document.activeElement && sheet.contains(document.activeElement) ? document.activeElement.className : "";
    sheet.textContent = "";
    var h = el("header", "");
    var P = window.__orosMapsPoi;
    if (P) {
      var bk = button("‹", "osm-iconbtn scrib-back", function () { setMode(false); P.setMode(true); });
      bk.setAttribute("aria-label", t("back")); bk.title = t("back");
      h.appendChild(bk);
    }
    h.appendChild(el("h3", "", t("title")));
    var c = button("", "osm-iconbtn osm-close", function () { setMode(false); });
    c.setAttribute("aria-label", t("close")); c.title = t("close");
    c.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    h.appendChild(c);
    sheet.appendChild(h);
    var body = el("div", "osm-body");
    body.appendChild(el("p", "osm-small", t("hint")));
    // account
    var acc = el("div", "pnx-acc");
    var lab = el("label", "osm-lab", t("inst"));
    var inp = el("input", "osm-in pnx-inst");
    inp.type = "url"; inp.value = instVal !== null ? instVal : prefs.inst; inp.disabled = !!prefs.tok; inp.spellcheck = false;
    inp.addEventListener("input", function () { instVal = inp.value; });
    inp.addEventListener("change", function () {
      var n = X.normInstance(inp.value);
      if (!n) { toast(t("inst.bad")); return; }
      prefs.inst = n; instVal = null; prefs = X.normPrefs(prefs); savePrefs(); render();
    });
    lab.appendChild(inp);
    acc.appendChild(lab);
    var row = el("div", "osm-actions");
    if (!prefs.tok) {
      acc.appendChild(el("p", "osm-hint pnx-state", t("acc.none")));
      row.appendChild(button(t("connect"), "osm-btn primary pnx-connect", connect));
    } else if (!prefs.tok.ok) {
      acc.appendChild(el("p", "osm-hint pnx-state", t("acc.wait")));
      row.appendChild(button(t("check"), "osm-btn primary pnx-check", function () { check(false); }));
      row.appendChild(button(t("reopen"), "osm-btn pnx-reopen", openClaim));
      row.appendChild(button(t("disconnect"), "osm-btn pnx-disc", disconnect));
    } else {
      acc.appendChild(el("p", "osm-hint pnx-state pnx-ok", who ? t("acc.ok", { n: who }) : t("acc.ok0")));
      row.appendChild(button(t("disconnect"), "osm-btn pnx-disc", disconnect));
    }
    acc.appendChild(row);
    body.appendChild(acc);
    // taking photos
    var tr = el("div", "osm-actions");
    tr.appendChild(button(t("take"), "osm-btn pnx-take", function () { pick(null); }));
    tr.appendChild(button(walk ? t("walk.stop") : t("walk"), "osm-btn pnx-walk" + (walk ? " primary" : ""), function () { if (walk) stopWalk(); else startWalk(); }));
    body.appendChild(tr);
    var sl = el("label", "osm-lab pnx-step", t("walk.step"));
    var sel = el("select", "osm-in pnx-step-sel");
    X.STEPS.forEach(function (m) { var o = el("option", "", m + " m"); o.value = String(m); o.selected = m === prefs.step; sel.appendChild(o); });
    sel.addEventListener("change", function () { prefs.step = +sel.value; prefs = X.normPrefs(prefs); savePrefs(); });
    sl.appendChild(sel);
    body.appendChild(sl);
    if (walk) {
      body.appendChild(el("p", "osm-hint pnx-walking", t("walk.on", { m: prefs.step, n: walk.n })));
      body.appendChild(walk.video);
    }
    if (!opfsOk()) body.appendChild(el("p", "osm-small", t("noopfs")));
    // queue
    var bytes = queue.list.reduce(function (a, x) { return a + x.bytes; }, 0);
    body.appendChild(el("p", "osm-hint pnx-count", queue.list.length ? t("queue", { n: queue.list.length, s: fmtBytes(bytes) }) : t("queue0")));
    if (queue.list.length) {
      var ul = el("ul", "osm-list pnx-list");
      queue.list.slice(-30).reverse().forEach(function (x) {
        var li = el("li", "osm-row");
        var b = el("div", "osm-row-body");
        b.appendChild(el("div", "osm-row-t", x.name ? t("for", { n: x.name }) : new Date(x.at).toLocaleTimeString(window.orosI18n ? window.orosI18n.locale(LANG) : LANG, { hour: "2-digit", minute: "2-digit" })));
        b.appendChild(el("div", "osm-row-s", fmtBytes(x.bytes)));
        li.appendChild(b);
        li.appendChild(button(t("del"), "osm-mini danger pnx-del", function () { forget(x.id).then(render); }));
        ul.appendChild(li);
      });
      body.appendChild(ul);
      var up = button(busy ? t("up.busy", { i: busy.i, n: busy.n }) : t("up", { n: queue.list.length }), "osm-btn primary pnx-up", upload);
      up.disabled = !!busy;
      body.appendChild(up);
    }
    sheet.appendChild(body);
    if (focus) { var f2 = sheet.querySelector("." + focus.split(" ").join(".")); if (f2) f2.focus(); }
    setH();
  }

  function boot() {
    sheet = el("aside", "osm-sheet pnx-sheet");
    sheet.id = "pnx-panel";
    sheet.setAttribute("aria-label", t("title"));
    sheet.hidden = true;
    document.body.appendChild(sheet);
    try { new ResizeObserver(setH).observe(sheet); } catch (e) {}
    // photos whose file is gone (another browser profile cleared OPFS) leave the list
    if (opfsOk() && queue.list.length) {
      dir().then(function (d) {
        return Promise.all(queue.list.map(function (x) { return d.getFileHandle(x.id + ".jpg").then(function () { return null; }, function () { return x.id; }); }));
      }).then(function (gone) {
        gone = gone.filter(Boolean);
        if (gone.length) { queue.list = queue.list.filter(function (x) { return gone.indexOf(x.id) < 0; }); saveQueue(); render(); }
      }).catch(function () {});
    }
  }

  window.__orosMapsPnx = {
    setMode: setMode, isOpen: function () { return open; },
    // one photo for a place (from poi.js); opens the sheet so the queue shows
    photoFor: function (key, name, lat, lon) { setMode(true); pick({ key: key, name: name, lat: lat, lon: lon }); },
    queue: function () { return X.normQueue(queue).list; },
    prefs: function () { var p = X.normPrefs(prefs); if (p.tok) p.tok = { id: p.tok.id, ok: p.tok.ok }; return p; },
    upload: upload, check: check,
    // tests: keep a JPEG blob as if taken at pos
    keep: function (blob, pos, key, name) { return keep(blob, pos, Date.now(), key, name); }
  };
  boot();
})();
