// ============================================================
// orOS Converter — office.js: the LibreOffice engine window (OFFICE-1, ΑΥΤ-8)
// Chris 2026-12-22: LibreOffice in the browser is an optional pack, on
// computers only. LibreOffice compiled to WebAssembly (npm
// @bentopdf/libreoffice-wasm 2.3.1, MPL-2.0) needs cross-origin isolation
// (SharedArrayBuffer and threads). GitHub Pages cannot send COOP/COEP, so
// sw.js adds them to this page and to ../vendor/libreoffice/ only, and
// this page runs as a window of its own (a frame is isolated only when
// its parent is, and the shell is not). The Converter (anyformat.js)
// opens it and talks to it on the BroadcastChannel "oros-office", on
// this device only:
//   page → all:  { t: "here", state: "loading" | "ready" | "fail", code }
//   client → page: { t: "hello" }   (the page answers "here")
//   client → page: { t: "job", id, name, inExt, to, bytes (ArrayBuffer) }
//   page → client: { t: "done", id, bytes } | { t: "fail", id, code }
// The two big files come from the "office" offline pack (../packs.js:
// downloaded once from oros-models-large, size and SHA-256 checked, kept
// on this device or on the stick); the JavaScript is orOS's own copy in
// ../vendor/libreoffice/. LibreOffice reads only the file it is given:
// it has no disk and no network here, and runs no macros (headless
// conversion through LibreOfficeKit).
// Pure helpers are exported for tests (module.exports).
// ============================================================
(function (root) {
  "use strict";

  var CHANNEL = "oros-office";
  var IDLE_MS = 10 * 60 * 1000;
  var MAX = 64 * 1024 * 1024;
  // Formats LibreOffice is asked to write (its filter names live in the
  // worker): only these leave this page.
  var OUT = { pdf: 1, docx: 1, odt: 1, xlsx: 1, ods: 1, pptx: 1, odp: 1 };
  var IN = { doc: 1, docx: 1, odt: 1, fodt: 1, rtf: 1, xls: 1, xlsx: 1, ods: 1, fods: 1, ppt: 1, pptx: 1, odp: 1, fodp: 1 };

  // A job as it arrived on the channel → a clean job, or null.
  function cleanJob(m) {
    if (!m || m.t !== "job" || typeof m.id !== "string" || !/^[a-z0-9-]{4,64}$/.test(m.id)) return null;
    var inExt = String(m.inExt || "").toLowerCase(), to = String(m.to || "").toLowerCase();
    if (!IN[inExt] || !OUT[to] || !(m.bytes instanceof ArrayBuffer)) return null;
    if (!m.bytes.byteLength || m.bytes.byteLength > MAX) return null;
    var name = typeof m.name === "string" ? m.name.slice(0, 200) : "";
    return { id: m.id, inExt: inExt, to: to, bytes: m.bytes, name: name };
  }
  // The pack's two big files among the pack's planned files.
  function bigFiles(files) {
    var out = { wasm: "", data: "" };
    (files || []).forEach(function (f) {
      if (/\/libreoffice\/assets\/soffice\.wasm\.gz$/.test(f.url)) out.wasm = f.url;
      if (/\/libreoffice\/assets\/soffice\.data\.gz$/.test(f.url)) out.data = f.url;
    });
    return out.wasm && out.data ? out : null;
  }

  var api = { CHANNEL: CHANNEL, OUT: OUT, IN: IN, MAX: MAX, cleanJob: cleanJob, bigFiles: bigFiles };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  // ---- Browser ----
  var doc = root.document;
  var STRINGS = {
    en: {
      "office.title": "Exact layout (LibreOffice)",
      "office.starting": "Starting…",
      "office.isolating": "Getting this window ready…",
      "office.download": "Downloading LibreOffice once ({mb} MB)…",
      "office.loading": "Starting LibreOffice…",
      "office.ready": "Ready.",
      "office.working": "Converting {name}…",
      "office.idle": "Ready. Nothing to do.",
      "office.done": "Done: {name}",
      "office.failed": "Could not convert: {name}",
      "office.err.isolation": "This browser cannot give this window what LibreOffice needs. Open orOS in Chrome, Edge or Firefox on a computer, with orOS's service worker on.",
      "office.err.load": "LibreOffice could not be downloaded or started. Check the internet connection and try again.",
      "office.err.hash": "The downloaded LibreOffice did not match its checksum and was not kept. Try again later.",
      "office.hint": "This window turns files into PDF or other office formats with LibreOffice, on this computer. Nothing leaves it. Keep it open while the Converter works; it closes by itself when it has had nothing to do for 10 minutes.",
      "office.close": "Close"
    },
    el: {
      "office.title": "Ακριβής διάταξη (LibreOffice)",
      "office.starting": "Ξεκινά…",
      "office.isolating": "Ετοιμάζεται αυτό το παράθυρο…",
      "office.download": "Λήψη του LibreOffice μία φορά ({mb} MB)…",
      "office.loading": "Ξεκινά το LibreOffice…",
      "office.ready": "Έτοιμο.",
      "office.working": "Μετατροπή: {name}…",
      "office.idle": "Έτοιμο. Τίποτα για να γίνει.",
      "office.done": "Έγινε: {name}",
      "office.failed": "Δεν μετατράπηκε: {name}",
      "office.err.isolation": "Αυτός ο browser δεν μπορεί να δώσει σε αυτό το παράθυρο ό,τι χρειάζεται το LibreOffice. Άνοιξε το orOS στο Chrome, στο Edge ή στο Firefox σε υπολογιστή, με ενεργό τον service worker του orOS.",
      "office.err.load": "Το LibreOffice δεν κατέβηκε ή δεν ξεκίνησε. Έλεγξε τη σύνδεση στο internet και δοκίμασε ξανά.",
      "office.err.hash": "Το LibreOffice που κατέβηκε δεν ταίριαξε με το άθροισμα ελέγχου του και δεν κρατήθηκε. Δοκίμασε ξανά αργότερα.",
      "office.hint": "Αυτό το παράθυρο μετατρέπει αρχεία σε PDF ή σε άλλες μορφές γραφείου με το LibreOffice, σε αυτόν τον υπολογιστή. Τίποτα δεν φεύγει από εδώ. Άφησέ το ανοιχτό όσο δουλεύει ο Μετατροπέας· κλείνει μόνο του όταν μείνει 10 λεπτά χωρίς δουλειά.",
      "office.close": "Κλείσιμο"
    }
  };
  var LANG = "en";
  try { LANG = root.orosI18n ? root.orosI18n.lang() : (localStorage.getItem("oros-lang") === "el" ? "el" : "en"); } catch (e) {}
  if (root.orosI18n) root.orosI18n.table(STRINGS, "converter", LANG);
  function t(k, p) {
    var s = (STRINGS[LANG] && STRINGS[LANG][k]) || STRINGS.en[k] || k;
    return p ? s.replace(/\{(\w+)\}/g, function (m, x) { return p[x] != null ? String(p[x]) : m; }) : s;
  }
  doc.documentElement.lang = LANG;
  Array.prototype.forEach.call(doc.querySelectorAll("[data-i18n]"), function (n) { n.textContent = t(n.getAttribute("data-i18n")); });

  var stateEl = doc.getElementById("state"), bar = doc.getElementById("bar"), list = doc.getElementById("jobs");
  function say(k, p) { stateEl.textContent = t(k, p); }
  function line(k, p) {
    var li = doc.createElement("li");
    li.textContent = t(k, p);
    list.insertBefore(li, list.firstChild);
    while (list.children.length > 20) list.removeChild(list.lastChild);
  }
  doc.getElementById("close").addEventListener("click", function () { root.close(); });

  var bc = typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL) : null;
  var state = "loading", failCode = "";
  function here() { if (bc) bc.postMessage({ t: "here", state: state, code: failCode }); }
  function fail(code) {
    state = "fail"; failCode = code;
    bar.hidden = true;
    say("office.err." + (code === "isolation" || code === "hash" ? code : "load"));
    here();
  }

  // 1. Cross-origin isolation: sw.js adds the headers, so the page must
  // be loaded through it. A first load without it reloads once.
  var RELOAD = "oros-office-reload";
  if (!root.crossOriginIsolated) {
    var sw = root.navigator.serviceWorker, tried = false;
    try { tried = sessionStorage.getItem(RELOAD) === "1"; } catch (e) {}
    if (sw && !tried) {
      say("office.isolating");
      try { sessionStorage.setItem(RELOAD, "1"); } catch (e) {}
      if (sw.controller) { root.location.reload(); return; }
      sw.addEventListener("controllerchange", function () { root.location.reload(); });
      setTimeout(function () { fail("isolation"); }, 10000);
      return;
    }
    fail("isolation");
    return;
  }
  try { sessionStorage.removeItem(RELOAD); } catch (e) {}

  // 2. The pack (downloaded once), then the engine.
  var ver = (root.orosI18n && root.orosI18n.ver) || "";
  var lo = new URL("../vendor/libreoffice/", root.location.href).href;
  var q = ver ? "?v=" + encodeURIComponent(ver) : "";
  var worker = null, seq = 0, waiting = {};
  var queue = [], busy = false, idleTimer = 0;
  function idle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { if (!busy && !queue.length) root.close(); }, IDLE_MS);
  }

  function engine() {
    var P = root.OrosPacks;
    if (!P) return Promise.reject(new Error("load"));
    return P.load().then(function (d) {
      var pack = (d.packs || []).filter(function (p) { return p.id === "office"; })[0];
      if (!pack) throw new Error("load");
      return P.files(pack).then(function (files) {
        var big = bigFiles(files);
        if (!big) throw new Error("load");
        return P.held(files).then(function (have) {
          var todo = files.filter(function (f) { return !have.has(f.url); });
          var need = todo.reduce(function (n, f) { return n + f.size; }, 0), got = 0;
          if (!todo.length) return big;
          say("office.download", { mb: Math.max(1, Math.round(need / 1e6)) });
          bar.hidden = false; bar.value = 0;
          var kept = P.kept();
          if (kept.indexOf("office") === -1) { kept.push("office"); P.setKept(kept); }
          return P.get(files, { onBytes: function (n) { got += n; bar.value = Math.min(1, got / Math.max(1, need)); } }).then(function () { return big; });
        });
      });
    }).then(function (big) {
      bar.hidden = true;
      say("office.loading");
      return Promise.all([unpacked(big.wasm, "application/wasm"), unpacked(big.data, "application/octet-stream")]);
    }).then(function (urls) {
      var big = { wasm: urls[0], data: urls[1] };
      return new Promise(function (ok, no) {
        worker = new Worker(lo + "browser.worker.global.js" + q);
        worker.onmessage = function (e) {
          var m = e.data || {};
          if (m.type === "progress") return;
          var job = waiting[m.id];
          if (!job) return;
          delete waiting[m.id];
          if (m.type === "error") job.no(new Error("failed"));
          else job.ok(m);
        };
        worker.onerror = function () { no(new Error("load")); };
        var id = ++seq;
        waiting[id] = { ok: function (m) { m.type === "ready" ? ok() : no(new Error("load")); }, no: no };
        worker.postMessage({ type: "init", id: id, sofficeJs: lo + "soffice.js" + q, sofficeWorkerJs: lo + "soffice.worker.js" + q,
                             sofficeWasm: big.wasm, sofficeData: big.data });
      });
    });
  }

  // The pack keeps the two files gzip as published (GitHub Pages sends
  // no Content-Encoding); they are unpacked here into this page's memory
  // and handed to LibreOffice as blob: addresses with their real type.
  function unpacked(url, type) {
    return root.fetch(url, { credentials: "omit" }).then(function (r) {
      if (!r.ok || !r.body || typeof root.DecompressionStream !== "function") throw new Error("load");
      return new Response(r.body.pipeThrough(new root.DecompressionStream("gzip")), { headers: { "Content-Type": type } }).blob();
    }).then(function (b) { return URL.createObjectURL(b); });
  }

  function run(job) {
    return new Promise(function (ok, no) {
      var id = ++seq;
      waiting[id] = { ok: ok, no: no };
      var bytes = new Uint8Array(job.bytes);
      worker.postMessage({ type: "convert", id: id, inputData: bytes, inputExt: job.inExt, outputFormat: job.to }, [bytes.buffer]);
    });
  }
  function next() {
    if (busy || state !== "ready" || !queue.length) return;
    busy = true;
    var job = queue.shift();
    say("office.working", { name: job.name || job.inExt });
    run(job).then(function (m) {
      var data = m.data instanceof Uint8Array ? m.data : m.data && m.data.buffer ? new Uint8Array(m.data.buffer) : null;
      if (!data || !data.byteLength) throw new Error("failed");
      var out = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer;
      bc.postMessage({ t: "done", id: job.id, bytes: out }, [out]);
      line("office.done", { name: job.name || job.inExt });
    }).then(null, function () {
      bc.postMessage({ t: "fail", id: job.id, code: "failed" });
      line("office.failed", { name: job.name || job.inExt });
    }).then(function () {
      busy = false;
      say(queue.length ? "office.ready" : "office.idle");
      idle();
      next();
    });
  }

  if (!bc) { fail("isolation"); return; }
  bc.onmessage = function (e) {
    var m = e.data || {};
    if (m.t === "hello") { here(); return; }
    var job = cleanJob(m);
    if (!job) { if (m && m.t === "job" && typeof m.id === "string") bc.postMessage({ t: "fail", id: m.id, code: "unsupported" }); return; }
    if (state === "fail") { bc.postMessage({ t: "fail", id: job.id, code: failCode || "load" }); return; }
    queue.push(job);
    clearTimeout(idleTimer);
    next();
  };
  here();
  engine().then(function () {
    state = "ready";
    say("office.idle");
    here();
    idle();
    next();
  }, function (e) {
    var c = e && (e.code || e.message);
    fail(c === "hash" ? "hash" : "load");
    queue.splice(0).forEach(function (j) { bc.postMessage({ t: "fail", id: j.id, code: failCode }); });
  });
})(typeof window !== "undefined" ? window : this);
