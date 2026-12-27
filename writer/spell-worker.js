// ============================================================
// orOS Writer — spelling worker
// Loads a Hunspell dictionary only when it is first needed, keeps the
// downloaded files in IndexedDB ("oros-writer-spell") so later visits
// (and offline use) never download them again, and answers checks and
// suggestions off the page's main thread. The dictionaries are NOT in
// the service-worker precache (about 2.3 MB for both).
// LANG-DL (Λ2): another language's dictionary comes with the load
// message ({op:"load", lang, aff:{url,size,sha}, dic:{url,size,sha}}),
// from orOS's own copy (koulaxizis/oros-models spell/, downloaded in
// Settings › Language & search and answered offline by sw.js); each
// file is checked by size and SHA-256 before it is used or kept.
// Messages in:  {op:"load", lang} · {op:"check", id, lang, words[]} ·
//               {op:"suggest", id, lang, word}
// Messages out: {op:"loaded", lang, ok, err?} · {op:"checked", id,
//               lang, bad[]} · {op:"suggested", id, list[]}
// ============================================================
/* global importScripts, WriterSpell */
"use strict";
importScripts("spell.js");

var DICT_VER = "1";   // bump when a dictionary file changes
var BASE = "../vendor/hunspell/";
var FILES = {
  en: { aff: "en_US.aff", dic: "en_US.dic.gz" },
  el: { aff: "el_GR.aff", dic: "el_GR.dic.gz" }
};
var dicts = {};     // lang → WriterSpell.Dictionary
var loading = {};   // lang → Promise

/* ----- IndexedDB cache (files as downloaded) ----- */
var dbP = null;
function db() {
  if (dbP) return dbP;
  dbP = new Promise(function (res) {
    try {
      var rq = indexedDB.open("oros-writer-spell", 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore("files"); };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { res(null); };
      rq.onblocked = function () { res(null); };
    } catch (e) { res(null); }
  });
  return dbP;
}
function idbGet(key) {
  return db().then(function (d) {
    if (!d) return null;
    return new Promise(function (res) {
      try {
        var rq = d.transaction("files", "readonly").objectStore("files").get(key);
        rq.onsuccess = function () { res(rq.result || null); };
        rq.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
  });
}
function idbPut(key, val) {
  return db().then(function (d) {
    if (!d) return;
    return new Promise(function (res) {
      try {
        var tx = d.transaction("files", "readwrite");
        tx.objectStore("files").put(val, key);
        // drop the files of older dictionary versions
        var all = tx.objectStore("files").getAllKeys();
        all.onsuccess = function () {
          (all.result || []).forEach(function (k) {
            if (String(k).split("@")[1] !== DICT_VER) tx.objectStore("files").delete(k);
          });
        };
        tx.oncomplete = function () { res(); };
        tx.onerror = function () { res(); };
      } catch (e) { res(); }
    });
  });
}

function getFile(name) {
  var key = name + "@" + DICT_VER;
  return idbGet(key).then(function (buf) {
    if (buf) return buf;
    return fetch(BASE + name).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.arrayBuffer();
    }).then(function (b) { return idbPut(key, b).then(function () { return b; }); });
  });
}

// .gz → bytes (a server that already unpacked it is fine too)
function gunzip(buf) {
  var u8 = new Uint8Array(buf);
  if (!(u8[0] === 0x1f && u8[1] === 0x8b)) return Promise.resolve(buf);
  return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

function encodingOf(affBuf) {
  var head = new TextDecoder("latin1").decode(new Uint8Array(affBuf).subarray(0, 4096));
  var m = /^SET\s+(\S+)/m.exec(head);
  var set = m ? m[1].toUpperCase() : "UTF-8";
  var mm = /^ISO-?8859-?(\d+)$/.exec(set);
  if (mm) return "iso-8859-" + mm[1];
  if (/^KOI8-?R$/.test(set)) return "koi8-r";
  if (/^(MICROSOFT-)?CP-?1253$/.test(set)) return "windows-1253";
  return "utf-8";
}

var MODELS = "https://koulaxizis.github.io/oros-models/spell/";
var SHA_RE = /^[0-9a-f]{64}$/;
var extra = {};     // lang → { aff, dic } from the load message
function okFile(f) {
  return f && typeof f.url === "string" && f.url.indexOf(MODELS) === 0 && f.url.indexOf("..") === -1 &&
    SHA_RE.test(f.sha || "") && typeof f.size === "number" && f.size > 0;
}
function hex(buf) {
  var b = new Uint8Array(buf), s = "";
  for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
  return s;
}
function getChecked(f) {
  var key = "x:" + f.sha + "@" + DICT_VER;
  return idbGet(key).then(function (buf) {
    if (buf) return buf;
    return fetch(f.url, { credentials: "omit" }).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.arrayBuffer();
    }).then(function (b) {
      if (b.byteLength !== f.size) throw new Error("hash");
      return crypto.subtle.digest("SHA-256", b).then(function (d) {
        if (hex(d) !== f.sha) throw new Error("hash");
        return idbPut(key, b).then(function () { return b; });
      });
    });
  });
}

function load(lang) {
  if (dicts[lang]) return Promise.resolve(dicts[lang]);
  if (loading[lang]) return loading[lang];
  var f = FILES[lang], x = extra[lang];
  if (!f && !x) return Promise.reject(new Error("no dictionary"));
  var files = f ? [getFile(f.aff), getFile(f.dic).then(gunzip)] : [getChecked(x.aff), getChecked(x.dic).then(gunzip)];
  loading[lang] = Promise.all(files).then(function (bufs) {
    var enc = encodingOf(bufs[0]);
    var dec = new TextDecoder(enc);
    dicts[lang] = new WriterSpell.Dictionary(dec.decode(bufs[0]), dec.decode(bufs[1]));
    return dicts[lang];
  });
  loading[lang].catch(function () { delete loading[lang]; });
  return loading[lang];
}

self.onmessage = function (ev) {
  var m = ev.data || {};
  if (m.op === "load") {
    if (!FILES[m.lang] && /^[a-z]{2,3}$/.test(m.lang || "") && okFile(m.aff) && okFile(m.dic)) extra[m.lang] = { aff: m.aff, dic: m.dic };
    load(m.lang).then(function () { self.postMessage({ op: "loaded", lang: m.lang, ok: true }); },
      function (e) { self.postMessage({ op: "loaded", lang: m.lang, ok: false, err: String(e && e.message || e) }); });
  } else if (m.op === "check") {
    load(m.lang).then(function (d) {
      var bad = [];
      (m.words || []).forEach(function (w) { if (!d.spell(w)) bad.push(w); });
      self.postMessage({ op: "checked", id: m.id, lang: m.lang, bad: bad });
    }, function () { self.postMessage({ op: "checked", id: m.id, lang: m.lang, bad: [], failed: true }); });
  } else if (m.op === "suggest") {
    load(m.lang).then(function (d) {
      self.postMessage({ op: "suggested", id: m.id, list: d.suggest(m.word, 6) });
    }, function () { self.postMessage({ op: "suggested", id: m.id, list: [] }); });
  }
};
