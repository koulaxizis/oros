// ============================================================
// orOS Transfer — Nearby (ΑΥΤ-7 wave 2, Chris 2026-12-21): files to and
// from phones and computers on the same network that run LocalSend or
// orOS, with no internet and no account, through orOS Bridge 0.19.0+
// (koulaxizis/oros-bridge, DESIGN decision 26: LocalSend v2).
// ------------------------------------------------------------
// Runs in the SHELL window (index.html loads it; it connects only
// when the person turned Nearby on, device-local "oros-nearby" {on},
// or when Transfer asks). One WebSocket to ws://127.0.0.1:47621 with
// the pairing token Studio, Scan PDF and Automations already share
// ("oros-studio-bridge").
//   - Receiving: the bridge asks every paired page about each transfer
//     that comes in (nearbyAsk). The shell shows the question in a card
//     of its own (who, how many files, how big; Accept / Decline). No
//     answer here is no answer at all: the bridge says no after 60 s.
//     What is accepted is read from the bridge (nearbyRead, 4 MB
//     blocks) and written to the orOS disk under
//     /internal/Transfers/<date time>/ (as Transfer's own receive); a
//     file bigger than MAX_DISK stays only on that computer
//     (Downloads/orOS Nearby), and the card says so.
//   - Sending: Transfer hands a list of { name, size, type, blob() };
//     the bridge asks the device (prepare-upload), and the accepted
//     files go up in ORN1 blocks, one block at a time (nearbyPut).
// Names from the network are text only (textContent); paths are made
// safe with OrosTransferCore.cleanPath. Nothing here is synced.
// Pure parts (Node tests): cleanDevice, cleanAsk, cleanReceived,
// orn1, parseOrf1, retryMs. UMD: window.OrosNearby / module.exports;
// the shell side is window.orosNearby.
// ============================================================
(function (root) {
  "use strict";

  var PORT = 47621, TOKEN_KEY = "oros-studio-bridge", PREF_KEY = "oros-nearby";
  var CHUNK = 4 * 1048576, SEND_CHUNK = 1048576, MAX_DISK = 200 * 1048576;
  var ID_RE = /^[0-9a-f]{16}$/, ASK_RE = /^[0-9a-f]{16}$/;
  var TYPES = ["mobile", "desktop", "web", "headless", "server"];

  function text(s, n) { return typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, n) : ""; }
  function num(n) { return typeof n === "number" && isFinite(n) && n >= 0 ? Math.floor(n) : 0; }

  // A device the bridge listed, made safe (or null).
  function cleanDevice(d) {
    if (!d || typeof d !== "object" || typeof d.id !== "string" || !ID_RE.test(d.id)) return null;
    var alias = text(d.alias, 64);
    if (!alias) return null;
    return { id: d.id, alias: alias, model: text(d.model, 64), type: TYPES.indexOf(d.type) >= 0 ? d.type : "desktop",
             secure: d.secure === true, seen: num(d.seen) };
  }
  // A nearbyAsk event, made safe (or null).
  function cleanAsk(e) {
    if (!e || typeof e.ask !== "string" || !ASK_RE.test(e.ask)) return null;
    var from = e.from && typeof e.from === "object" ? e.from : {};
    var files = (Array.isArray(e.files) ? e.files : []).slice(0, 200).map(function (f) {
      return { name: text(f && f.name, 1000), size: num(f && f.size) };
    }).filter(function (f) { return f.name; });
    return { ask: e.ask, alias: text(from.alias, 64) || "?", model: text(from.model, 64),
             type: TYPES.indexOf(from.type) >= 0 ? from.type : "desktop",
             files: files, count: Math.max(num(e.count), files.length), total: num(e.total) };
  }
  // A received file the bridge listed (or null).
  function cleanReceived(f) {
    if (!f || typeof f.key !== "string" || !ID_RE.test(f.key)) return null;
    var name = text(f.name, 2000);
    if (!name) return null;
    return { key: f.key, name: name, from: text(f.from, 64), size: num(f.size), at: num(f.at) };
  }
  // "ORN1" | u32 send | u32 file | u32 offset | bytes
  function orn1(send, file, offset, bytes) {
    var b = new Uint8Array(16 + bytes.length);
    b.set([79, 82, 78, 49]);
    var dv = new DataView(b.buffer);
    dv.setUint32(4, send >>> 0, true);
    dv.setUint32(8, file >>> 0, true);
    dv.setUint32(12, offset >>> 0, true);
    b.set(bytes, 16);
    return b.buffer;
  }
  // "ORF1" | u32 offset | u32 length | bytes → { offset, data } or null
  function parseOrf1(buf) {
    if (!buf || buf.byteLength < 12) return null;
    var u8 = new Uint8Array(buf);
    if (u8[0] !== 79 || u8[1] !== 82 || u8[2] !== 70 || u8[3] !== 49) return null;
    var dv = new DataView(buf), n = dv.getUint32(8, true);
    if (u8.length !== 12 + n) return null;
    return { offset: dv.getUint32(4, true), data: u8.subarray(12) };
  }
  function retryMs(n) { return Math.min(300000, 15000 * Math.pow(2, Math.max(0, Math.min(n, 5)))); }

  var STR = {
    en: {
      "nb.ask": "{who} wants to send you {what}",
      "nb.one": "1 file", "nb.many": "{n} files",
      "nb.more": "and {n} more",
      "nb.accept": "Accept", "nb.decline": "Decline",
      "nb.coming": "Receiving from {who}: {got} of {n}",
      "nb.done": "{n} files from {who} are in Files › {folder}",
      "nb.done1": "1 file from {who} is in Files › {folder}",
      "nb.big": "{n} too big for the orOS disk stayed on this computer in Downloads › orOS Nearby",
      "nb.stopped": "{who} stopped sending",
      "nb.late": "No answer in time: {who} was told no",
      "nb.fail": "{n} did not arrive whole",
      "nb.title": "Files nearby"
    },
    el: {
      "nb.ask": "{who} θέλει να σου στείλει {what}",
      "nb.one": "1 αρχείο", "nb.many": "{n} αρχεία",
      "nb.more": "και {n} ακόμη",
      "nb.accept": "Αποδοχή", "nb.decline": "Απόρριψη",
      "nb.coming": "Λήψη από {who}: {got} από {n}",
      "nb.done": "{n} αρχεία από {who} είναι στα Αρχεία › {folder}",
      "nb.done1": "1 αρχείο από {who} είναι στα Αρχεία › {folder}",
      "nb.big": "{n} πολύ μεγάλα για τον δίσκο του orOS έμειναν σε αυτόν τον υπολογιστή, στις Λήψεις › orOS Nearby",
      "nb.stopped": "{who} σταμάτησε την αποστολή",
      "nb.late": "Δεν απάντησες εγκαίρως: {who} πήρε αρνητική απάντηση",
      "nb.fail": "{n} δεν έφτασαν ολόκληρα",
      "nb.title": "Αρχεία από κοντά"
    }
  };

  var api = {
    PORT: PORT, TOKEN_KEY: TOKEN_KEY, PREF_KEY: PREF_KEY, MAX_DISK: MAX_DISK, STR: STR,
    cleanDevice: cleanDevice, cleanAsk: cleanAsk, cleanReceived: cleanReceived, orn1: orn1, parseOrf1: parseOrf1, retryMs: retryMs
  };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.OrosNearby = api;
  if (root.orosNearby || !root.document) return;    // loaded twice, or not in a page

  // ---------- the shell side ----------
  var doc = root.document, ls = root.localStorage;
  function get(k, d) { try { var v = JSON.parse(ls.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
  function put(k, v) { try { ls.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function token() { try { return ls.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; } }
  function keepToken(t) { try { if (t) ls.setItem(TOKEN_KEY, t); else ls.removeItem(TOKEN_KEY); } catch (e) {} }
  function isOn() { var p = get(PREF_KEY, null); return !!(p && p.on); }
  function err(code) { var e = new Error(code); e.code = code; return e; }

  var LANG = "en", S0 = STR.en;
  function setLang() {
    var I = root.orosI18n;
    LANG = I ? I.lang() : (root.orosLang === "el" ? "el" : "en");
    if (LANG === "el" || LANG === "en") { S0 = STR[LANG]; return; }
    if (I) I.ensure(LANG, "transfer", function () { S0 = I.table(STR, "transfer", LANG); });
  }
  function t(k, p) {
    var s = S0[k] || STR.en[k] || k;
    if (p) Object.keys(p).forEach(function (x) { s = s.split("{" + x + "}").join(String(p[x])); });
    return s;
  }
  function fmtSize(n) {
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0;
    while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
    var v = i ? n.toFixed(n < 10 ? 1 : 0) : String(n);
    return (LANG === "en" ? v : v.replace(".", ",")) + " " + u[i];
  }

  // Transfer's core (cleanPath, freeName), loaded once when needed.
  var coreLoad = null;
  function core() {
    if (root.OrosTransferCore) return Promise.resolve(root.OrosTransferCore);
    if (!coreLoad) {
      coreLoad = new Promise(function (res, rej) {
        var s = doc.createElement("script");
        var v = (doc.querySelector('script[src*="transfer/nearby.js"]') || {}).src || "";
        var m = /[?&]v=([^&#]+)/.exec(v);
        s.src = "transfer/core.js" + (m ? "?v=" + m[1] : "");
        s.onload = function () { root.OrosTransferCore ? res(root.OrosTransferCore) : rej(err("core")); };
        s.onerror = function () { coreLoad = null; rej(err("core")); };
        doc.head.appendChild(s);
      });
    }
    return coreLoad;
  }

  // ---- the connection ----
  var ws = null, hello = null, authed = false, next = 1, waits = {}, lastBlock = null;
  var status = "off", tries = 0, timer = null, listeners = [], bridgeState = "";
  var devices = [], received = [];
  function emit(what, data) { listeners.forEach(function (f) { try { f(what, data); } catch (e) {} }); }
  function setStatus(s) { if (s !== status) { status = s; emit("status", s); } }
  function drop() {
    ws = null; hello = null; authed = false; lastBlock = null;
    Object.keys(waits).forEach(function (k) { waits[k].rej(err("closed")); });
    waits = {};
  }
  function cmd(o, ms) {
    if (!ws || ws.readyState !== 1) return Promise.reject(err("closed"));
    var id = next++;
    return new Promise(function (res, rej) {
      waits[id] = { res: res, rej: rej };
      ws.send(JSON.stringify(Object.assign({ id: id }, o)));
      setTimeout(function () { if (waits[id]) { delete waits[id]; rej(err("timeout")); } }, ms || 10000);
    });
  }
  function onMessage(m) {
    if (typeof m.data !== "string") { lastBlock = m.data; return; }
    var j;
    try { j = JSON.parse(m.data); } catch (e) { return; }
    if (!j || typeof j !== "object") return;
    if (j.event === "hello") { hello = j; return; }
    if (j.event) { if (authed) onEvent(j); return; }
    var w = waits[j.id];
    if (!w) return;
    delete waits[j.id];
    if (j.ok) w.res(j); else w.rej(err(String(j.code || j.error || "error")));
  }
  // → "ok" | "pair" | "old"; rejects "nobridge"
  function connect() {
    if (ws && ws.readyState === 1 && authed) return Promise.resolve("ok");
    if (ws && ws.readyState === 1 && hello) return Promise.resolve(hello.nearby !== true ? "old" : token() ? auth() : "pair");
    return new Promise(function (res, rej) {
      var s, done = false;
      try { s = new root.WebSocket("ws://127.0.0.1:" + PORT + "/"); } catch (e) { rej(err("nobridge")); return; }
      s.binaryType = "arraybuffer";
      var tm = setTimeout(function () { if (!done) { done = true; try { s.close(); } catch (e) {} rej(err("nobridge")); } }, 3000);
      s.onopen = function () { ws = s; };
      s.onmessage = function (m) {
        onMessage(m);
        if (!done && hello) { done = true; clearTimeout(tm); res(); }
      };
      s.onerror = function () { if (!done) { done = true; clearTimeout(tm); rej(err("nobridge")); } };
      s.onclose = function () {
        if (ws === s) { drop(); setStatus(isOn() ? "nobridge" : "off"); later(); }
        if (!done) { done = true; clearTimeout(tm); rej(err("nobridge")); }
      };
    }).then(function () {
      if (!hello || hello.nearby !== true) return "old";
      return token() ? auth() : "pair";
    });
  }
  function auth() {
    return cmd({ op: "auth", token: token() }, 5000).then(function () { authed = true; return "ok"; },
      function () { keepToken(""); return "pair"; });
  }
  function later() {
    if (timer || !isOn()) return;
    timer = setTimeout(function () { timer = null; run(); }, retryMs(tries++));
  }
  // Connects; with Nearby on, also makes sure the bridge listens.
  function run() {
    return connect().then(function (st) {
      if (st !== "ok") { setStatus(st); return st; }
      tries = 0;
      return cmd({ op: "nearby" }, 10000).then(function (j) {
        takeState(j);
        if (isOn() && j.state === "off") return cmd({ op: "nearbySet", on: true }, 10000).then(takeState, function (e) {
          bridgeState = e.code === "busy" ? "busy" : bridgeState;
        });
      }).then(function () { setStatus(bridgeState === "busy" ? "busy" : "ok"); return status; },
        function () { setStatus("ok"); return "ok"; });
    }, function () { setStatus("nobridge"); later(); return "nobridge"; });
  }
  function takeState(j) {
    if (!j) return;
    if (typeof j.state === "string") bridgeState = j.state;
    if (Array.isArray(j.devices)) devices = j.devices.map(cleanDevice).filter(Boolean);
    if (Array.isArray(j.received)) received = j.received.map(cleanReceived).filter(Boolean);
    if (typeof j.alias === "string") info.alias = text(j.alias, 80);
    emit("state", null);
  }
  var info = { alias: "" };

  // ---- receiving ----
  var asks = {};   // ask → { a: cleanAsk, card, accepted, folder, got, big, bad, files: [] }
  function onEvent(j) {
    if (j.event === "nearbyAsk") { var a = cleanAsk(j); if (a) askCard(a); return; }
    if (j.event === "nearbyFile") { fileCame(j.ask, cleanReceived(j.file)); return; }
    if (j.event === "nearbyProgress") { var p = asks[j.ask]; if (p && p.accepted) emit("progress", { ask: j.ask, name: text(j.name, 1000), received: num(j.received), size: num(j.size) }); return; }
    if (j.event === "nearbyDone") { var d = asks[j.ask]; if (d) { d.bad = num(j.failed); d.ended = true; finish(d); } return; }
    if (j.event === "nearbyCancelled") { cancelled(j.ask, j.reason); return; }
    if (/^nearbySend|^nearbyPut$|^nearbySent$/.test(j.event)) { sendEvent(j); return; }
  }

  // A card of its own at the bottom of the screen: palette colours, text only.
  var host = null;
  function cards() {
    if (host && host.isConnected) return host;
    host = doc.createElement("div");
    host.id = "oros-nearby-cards";
    host.style.cssText = "position:fixed;right:12px;bottom:72px;z-index:2147483000;display:flex;flex-direction:column;gap:8px;max-width:min(380px,calc(100vw - 24px))";
    doc.body.appendChild(host);
    return host;
  }
  function card() {
    var c = doc.createElement("div");
    c.setAttribute("role", "alertdialog");
    c.style.cssText = "background:var(--panel-bg,#1d1b17);color:var(--text,#eee);border:1px solid var(--accent,#d4af37);border-radius:12px;padding:12px 14px;box-shadow:0 6px 18px rgba(0,0,0,.35);font:14px/1.4 system-ui,sans-serif";
    cards().appendChild(c);
    return c;
  }
  function line(c, s, dim) {
    var p = doc.createElement("div");
    p.textContent = s;
    if (dim) p.style.cssText = "opacity:.75;font-size:13px;margin-top:4px;overflow-wrap:anywhere";
    c.appendChild(p);
    return p;
  }
  function button(c, label, main, fn) {
    var b = doc.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "min-height:40px;padding:6px 14px;border-radius:8px;cursor:pointer;font:inherit;" +
      (main ? "background:var(--accent,#d4af37);color:var(--accent-ink,#111);border:0" : "background:transparent;color:inherit;border:1px solid var(--border,#555)");
    b.addEventListener("click", fn);
    c.appendChild(b);
    return b;
  }
  function closeLater(c, ms) { setTimeout(function () { if (c.parentNode) c.parentNode.removeChild(c); }, ms); }

  function askCard(a) {
    setLang();
    var x = asks[a.ask] = { a: a, accepted: false, got: 0, big: 0, bad: 0, folder: "", files: [], q: Promise.resolve() };
    var c = x.card = card();
    c.setAttribute("aria-label", t("nb.title"));
    var what = a.count === 1 ? t("nb.one") : t("nb.many", { n: a.count });
    var head = line(c, t("nb.ask", { who: a.alias, what: what + " · " + fmtSize(a.total) }));
    head.style.fontWeight = "600";
    var names = a.files.slice(0, 3).map(function (f) { return f.name; }).join(", ");
    if (a.count > 3) names += " " + t("nb.more", { n: a.count - 3 });
    if (names) line(c, names, true);
    var row = doc.createElement("div");
    row.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:10px";
    c.appendChild(row);
    var yes = button(row, t("nb.accept"), true, function () { answer(x, true); });
    button(row, t("nb.decline"), false, function () { answer(x, false); });
    try { yes.focus({ preventScroll: true }); } catch (e) {}
    x.timer = setTimeout(function () { if (!x.answered) { x.answered = true; cardText(x, t("nb.late", { who: a.alias })); closeLater(c, 6000); } }, 62000);
  }
  function cardText(x, s) {
    var c = x.card;
    if (!c) return;
    c.textContent = "";
    line(c, s);
  }
  function answer(x, yes) {
    if (x.answered) return;
    x.answered = true;
    clearTimeout(x.timer);
    x.accepted = yes;
    var go = yes ? folderFor().then(function (f) { x.folder = f; }) : Promise.resolve();
    go.then(function () { return cmd({ op: "nearbyAnswer", ask: x.a.ask, accept: yes }, 10000); }).then(function () {
      if (!yes) { closeLater(x.card, 0); delete asks[x.a.ask]; return; }
      cardText(x, t("nb.coming", { who: x.a.alias, got: 0, n: x.a.count }));
    }, function () { closeLater(x.card, 0); delete asks[x.a.ask]; });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function folderFor() {
    var fs = root.orosFS, d = new Date();
    var base = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + "." + pad(d.getMinutes());
    if (!fs) return Promise.resolve("/internal/Transfers/" + base);
    return Promise.all([core(), fs.ls("/internal/Transfers").catch(function () { return []; })]).then(function (r) {
      var names = {};
      (r[1] || []).forEach(function (e) { names[String(e.name).toLowerCase()] = true; });
      return "/internal/Transfers/" + r[0].freeName(base, function (n) { return !!names[n.toLowerCase()]; });
    }, function () { return "/internal/Transfers/" + base; });
  }
  // One file came: read it from the bridge and put it on the orOS disk, one after another.
  function fileCame(ask, f) {
    if (!f) return;
    received.unshift(f);
    received = received.slice(0, 100);
    emit("received", f);
    var x = asks[ask];
    if (!x || !x.accepted) return;
    x.q = x.q.then(function () {
      if (f.size > MAX_DISK) { x.big++; return; }
      return core().then(function (C) {
        var rel = C.cleanPath(f.name);
        if (!rel) { x.bad++; return; }
        return readAll(f).then(function (blob) {
          var fs = root.orosFS;
          var path = x.folder + "/" + rel;
          return fs.stat(path).then(function () {
            var dot = rel.lastIndexOf("/"), dir = dot >= 0 ? rel.slice(0, dot + 1) : "", leaf = rel.slice(dir.length);
            return fs.ls(x.folder + (dir ? "/" + dir.slice(0, -1) : "")).then(function (list) {
              var taken = {};
              (list || []).forEach(function (e) { taken[String(e.name).toLowerCase()] = true; });
              return x.folder + "/" + dir + C.freeName(leaf, function (n) { return !!taken[n.toLowerCase()]; });
            });
          }, function () { return path; }).then(function (p) { return fs.write(p, blob); });
        });
      });
    }).then(function () {
      x.got++;
      cardText(x, t("nb.coming", { who: x.a.alias, got: x.got, n: x.a.count }));
    }, function () { x.bad++; }).then(function () { if (x.ended) finish(x); });
  }
  function readAll(f) {
    var parts = [], off = 0;
    function step() {
      lastBlock = null;
      return cmd({ op: "nearbyRead", key: f.key, offset: off, length: CHUNK }, 60000).then(function (j) {
        var b = parseOrf1(lastBlock);
        if (!b || b.offset !== off) throw err("unreadable");
        parts.push(b.data.slice());
        off += b.data.length;
        if (off >= j.size || !b.data.length) return;
        return step();
      });
    }
    return step().then(function () { return new root.Blob(parts); });
  }
  function finish(x) {
    if (x.finished) return;
    x.q.then(function () {
      if (x.finished) return;
      x.finished = true;
      var folder = x.folder.replace(/^\/internal\//, "");
      var s = x.got === 1 ? t("nb.done1", { who: x.a.alias, folder: folder }) : t("nb.done", { n: x.got, who: x.a.alias, folder: folder });
      if (x.big) s += ". " + t("nb.big", { n: x.big });
      if (x.bad) s += ". " + t("nb.fail", { n: x.bad });
      cardText(x, s);
      closeLater(x.card, 12000);
      emit("done", { ask: x.a.ask, got: x.got, folder: x.folder });
      delete asks[x.a.ask];
    });
  }
  function cancelled(ask, reason) {
    var x = asks[ask];
    if (!x) return;
    clearTimeout(x.timer);
    x.answered = true;
    cardText(x, reason === "timeout" ? t("nb.late", { who: x.a.alias }) : t("nb.stopped", { who: x.a.alias }));
    closeLater(x.card, 6000);
    delete asks[ask];
  }

  // ---- sending ----
  var sends = {};   // send → { res, rej, state, acceptedResolve, put: {file: fn}, sent, failed, onProgress }
  function sendEvent(j) {
    var s = sends[j.send];
    if (!s) return;
    if (j.event === "nearbySendState") {
      if (j.state === "accepted") s.accepted(Array.isArray(j.files) ? j.files.filter(function (i) { return typeof i === "number"; }) : []);
      else { delete sends[j.send]; s.res({ state: String(j.state || "failed"), code: j.code ? String(j.code) : "", sent: [], failed: [] }); }
      return;
    }
    if (j.event === "nearbyPut") { var w = s.wait; s.wait = null; if (w) w.res(num(j.received)); return; }
    if (j.event === "nearbySent") {
      var w2 = s.wait; s.wait = null;
      if (!j.ok) { s.failedNow = String(j.code || "other"); if (w2) w2.rej(err(s.failedNow)); }
      return;
    }
    if (j.event === "nearbySendDone") {
      delete sends[j.send];
      if (s.wait) { var w3 = s.wait; s.wait = null; w3.rej(err("done")); }
      s.res({ state: "done", code: "", sent: (j.sent || []).filter(function (i) { return typeof i === "number"; }),
              failed: (j.failed || []).map(function (f) { return { file: num(f && f.file), code: text(f && f.code, 20) }; }) });
    }
  }
  // items: [{ name, size, type, blob: () → Promise<Blob> }]; onProgress({ file, sent, total })
  function send(device, items, o) {
    o = o || {};
    if (typeof device !== "string" || !ID_RE.test(device)) return Promise.reject(err("notfound"));
    var list = (items || []).slice(0, 1000);
    if (!list.length) return Promise.reject(err("bad"));
    var total = list.reduce(function (a, f) { return a + num(f.size); }, 0), done = 0;
    return run().then(function (st) {
      if (st !== "ok") throw err(st);
      var files = list.map(function (f) { return { name: String(f.name || "file"), size: num(f.size), type: text(f.type, 100) }; });
      var q = { op: "nearbySend", device: device, files: files };
      if (o.pin) q.pin = String(o.pin);
      return cmd(q, 10000);
    }).then(function (j) {
      var id = j.send;
      return new Promise(function (res, rej) {
        var s = sends[id] = { res: res, rej: rej, wait: null };
        if (o.onStart) try { o.onStart(id); } catch (e) {}
        s.accepted = function (idx) {
          if (o.onAccepted) try { o.onAccepted(idx); } catch (e) {}
          var chain = Promise.resolve();
          idx.forEach(function (i) {
            chain = chain.then(function () { return list[i].blob(); }).then(function (blob) {
              var off = 0;
              function step() {
                var end = Math.min(blob.size, off + SEND_CHUNK);
                return blob.slice(off, end).arrayBuffer().then(function (ab) {
                  return new Promise(function (r2, j2) {
                    s.wait = { res: r2, rej: j2 };
                    ws.send(orn1(id, i, off, new Uint8Array(ab)));
                  });
                }).then(function () {
                  done += end - off;
                  off = end;
                  if (o.onProgress) try { o.onProgress({ file: i, sent: done, total: total }); } catch (e) {}
                  if (off < blob.size) return step();
                });
              }
              return step();
            }).catch(function (e) { if (e && e.code === "done") throw e; });   // a failed file: the bridge says nearbySent, the next one goes
          });
          chain.catch(function () {});
        };
      });
    });
  }

  setLang();
  root.orosNearby = {
    on: isOn,
    status: function () { return status; },
    bridgeState: function () { return bridgeState; },
    alias: function () { return info.alias; },
    // Visible to devices nearby: the device-local choice and the bridge's port
    setOn: function (on) {
      put(PREF_KEY, { on: !!on });
      if (!on) {
        if (timer) { clearTimeout(timer); timer = null; }
        if (!ws || !authed) { setStatus("off"); return Promise.resolve("off"); }
        return cmd({ op: "nearbySet", on: false }, 10000).then(takeState, function () {}).then(function () { return "off"; });
      }
      tries = 0;
      return run();
    },
    connect: run,
    onChange: function (f) { listeners.push(f); return function () { listeners = listeners.filter(function (x) { return x !== f; }); }; },
    pair: function () { return connect().then(function () { return cmd({ op: "pair" }, 5000); }); },
    sendCode: function (code) {
      return cmd({ op: "pair", code: String(code || "").replace(/\D/g, "").slice(0, 6) }, 5000).then(function (j) {
        keepToken(j.token); authed = true; return run();
      });
    },
    devices: function (full) {
      return run().then(function (st) {
        if (st !== "ok") throw err(st);
        return cmd({ op: "nearbyDevices", full: !!full }, 10000);
      }).then(function (j) { takeState(j); return devices.slice(); });
    },
    known: function () { return devices.slice(); },
    received: function () { return received.slice(); },
    send: send,
    cancel: function (id) { return cmd({ op: "nearbyCancel", send: id }, 10000); }
  };
  if (isOn()) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", function () { run(); });
    else run();
  }
})(typeof window !== "undefined" ? window : this);
