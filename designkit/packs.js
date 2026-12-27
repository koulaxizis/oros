// ============================================================
// orOS designkit — packs.js: graphics packs downloaded when wanted
// (Atelier wave 1 of the Canva-level plan, Chris 2026-12-22)
// Icon sets and emoji that are too big to ship inside orOS live in
// our own mirror koulaxizis/oros-models assets/ (GitHub Pages), made
// by its assets/make.js from the upstream releases (MIT / ISC). A pack
// is downloaded only when the person opens it, checked by size and
// SHA-256 against the table below (a changed mirror is refused), and
// kept in this device's IndexedDB "oros-packs" (never synced, never in
// the service worker's caches), so it works offline afterwards.
// Designs never point at a pack: a placed icon carries its own outline
// (item ext.ip), an emoji becomes ordinary shapes, so a design opens
// on any device and in every export without the pack.
//   PACKS              the catalog (id → file, size, sha, count, kind,
//                      set, name, lic, by, url, ver)
//   SETS               display order of the sets and their packs
//   get(id)            Promise pack ({ v, id, kind, vb, mode, sw,
//                      cats, items }); memory, then IndexedDB, then
//                      the mirror
//   loaded(id)         the pack if already in memory, else null
//   has(id)            Promise boolean (on this device)
//   remove(id)         Promise
//   stored()           Promise { id: bytes }
//   search(pack, q, o) pure: items matching every word of q (o.syn(word)
//                      → more words, o.cat category index, o.limit)
//   normIcon(ip)       pure: a placed icon's ext.ip checked ({ v, f, p })
//                      or null
//   iconExt(pack, it)  pure: the ext.ip of a mono pack item
//   fold(s)            pure: lower case, no accents, final ς → σ
// Exposes window.orosDK.packs (browser) or module.exports (Node tests).
// ============================================================
(function (root) {
  "use strict";

  var MIRROR = "https://koulaxizis.github.io/oros-models/assets/";
  var DB_NAME = "oros-packs", STORE = "p";

  // Written by designkit/make-packs.js from koulaxizis/oros-models
  // assets/index.json; never edit by hand.
  // PACKS-BEGIN
  var PACKS = {
    "tabler-line": { file: "tabler-line.json", size: 1479168, sha: "6a94ef193e0e63c8290d505d6cd76adb0ad9d0aa5eb0bc2d4648aa6252ce8e1d", count: 5321, kind: "mono", set: "tabler", name: "Tabler Icons outline", lic: "MIT", by: "Paweł Kuna", url: "https://tabler.io/icons", ver: "3.61.0", e5: { file: "tabler-line.e5", size: 2043264, sha: "658778af5de282117d76251198fbc7b31983aed6772b29b5edc7e9f21cefddbc" } },
    "tabler-solid": { file: "tabler-solid.json", size: 708921, sha: "3c5284a084fbb30f0e212985bb27f92a63340fa23db788e715565e329900ff9e", count: 1341, kind: "mono", set: "tabler", name: "Tabler Icons filled", lic: "MIT", by: "Paweł Kuna", url: "https://tabler.io/icons", ver: "3.61.0", e5: { file: "tabler-solid.e5", size: 514944, sha: "5558efa7ae529703e3afe0560a93e85353ba8e3407c9992774f7429315409c2a" } },
    "phosphor-regular": { file: "phosphor-regular.json", size: 703881, sha: "ac980ae3ffb5981c7734f429472267abe3f2c74c71d18ee6c6554a05f3aa6bc6", count: 1434, kind: "mono", set: "phosphor", name: "Phosphor Icons regular", lic: "MIT", by: "Phosphor Icons (Helena Zhang, Tobias Fried)", url: "https://phosphoricons.com", ver: "2.1.1", e5: { file: "phosphor-regular.e5", size: 550656, sha: "54e0685bbbf2b8c8a47b11ba1c9ba9d31ad6188ae19112101179a2bd17601d13" } },
    "phosphor-bold": { file: "phosphor-bold.json", size: 700590, sha: "fc7903987f1f6bd7b0e190451331b8e83e145c09f796f7d44241ebc695de6c34", count: 1434, kind: "mono", set: "phosphor", name: "Phosphor Icons bold", lic: "MIT", by: "Phosphor Icons (Helena Zhang, Tobias Fried)", url: "https://phosphoricons.com", ver: "2.1.1", e5: { file: "phosphor-bold.e5", size: 550656, sha: "0aca22f1d4dff93042cefe3a967b62fc19a8f8e889cf9faddf31b7c6a88f8b08" } },
    "phosphor-fill": { file: "phosphor-fill.json", size: 630878, sha: "da9440ae9fc0168043ca62cf59cbc48d37cc31db397a06dbb70fe7e8d7b0b8a1", count: 1434, kind: "mono", set: "phosphor", name: "Phosphor Icons fill", lic: "MIT", by: "Phosphor Icons (Helena Zhang, Tobias Fried)", url: "https://phosphoricons.com", ver: "2.1.1", e5: { file: "phosphor-fill.e5", size: 550656, sha: "629a952d9b4e1b2b1e5aa563304007ea3121dad5c727c442e992f21af025262b" } },
    "phosphor-light": { file: "phosphor-light.json", size: 747799, sha: "32643d3a074ea8039131eb8a4f573471696ff5f6db2c7ec1814ccd02baedb62f", count: 1434, kind: "mono", set: "phosphor", name: "Phosphor Icons light", lic: "MIT", by: "Phosphor Icons (Helena Zhang, Tobias Fried)", url: "https://phosphoricons.com", ver: "2.1.1", e5: { file: "phosphor-light.e5", size: 550656, sha: "7dee337907ddcc53d84228d1ab6c8d343cbab7ee1f49cc69c688ce01a236387c" } },
    "phosphor-thin": { file: "phosphor-thin.json", size: 747712, sha: "5d686b65cbbb1bc1fcf1630688406856641aa2bef39d831551490583f3024d75", count: 1434, kind: "mono", set: "phosphor", name: "Phosphor Icons thin", lic: "MIT", by: "Phosphor Icons (Helena Zhang, Tobias Fried)", url: "https://phosphoricons.com", ver: "2.1.1", e5: { file: "phosphor-thin.e5", size: 550656, sha: "c59bd35817f78e3dbae05258017b4413d7ea30383298d4fdeaf26029194086f9" } },
    "lucide": { file: "lucide.json", size: 711003, sha: "24aa7dd96c1cdf4befeb3b6ecab89efe15def847dea14a8c2f65af5fd81b5e60", count: 2196, kind: "mono", set: "lucide", name: "Lucide", lic: "ISC", by: "Lucide Contributors", url: "https://lucide.dev", ver: "1.94.0", e5: { file: "lucide.e5", size: 843264, sha: "0970b31593d8c3cbec14ce4138f5ec4125412187b696817a9c1d3015a1cab14e" } },
    "fluent-flat": { file: "fluent-flat.json", size: 5531760, sha: "a46cd59770f6852567d17bdbbc604b4a03c2911b30c0dc47b7281eab06cbf242", count: 1586, kind: "color", set: "fluent", name: "Fluent Emoji Flat", lic: "MIT", by: "Microsoft Corporation", url: "https://github.com/microsoft/fluentui-emoji", ver: "1ffb34c752ec", e5: { file: "fluent-flat.e5", size: 609024, sha: "b3e5047ee2994d3861faf993c1766ed6f6683ff2dbccf8711df9f1b80625e094" } },
    "fluent-mono": { file: "fluent-mono.json", size: 6042850, sha: "92b2a4b9b1871cb4de6111692fa27d1c2adc97f2737e0a0974b314563b2fe1e1", count: 1514, kind: "color", set: "fluent", name: "Fluent Emoji High Contrast", lic: "MIT", by: "Microsoft Corporation", url: "https://github.com/microsoft/fluentui-emoji", ver: "1ffb34c752ec", e5: { file: "fluent-mono.e5", size: 581376, sha: "7b6eace21851fd848dc8b268edabb81810fd401aeb397d006bb222cf7ebbfcfd" } }
  };
  // PACKS-END

  // The sets in the order the panel shows them; a set's first pack is
  // the one it opens with.
  var SETS = [
    { id: "tabler", kind: "mono", packs: ["tabler-line", "tabler-solid"] },
    { id: "phosphor", kind: "mono", packs: ["phosphor-regular", "phosphor-bold", "phosphor-fill", "phosphor-light", "phosphor-thin"] },
    { id: "lucide", kind: "mono", packs: ["lucide"] },
    { id: "fluent", kind: "color", packs: ["fluent-flat", "fluent-mono"] }
  ];

  // ---------- pure ----------
  function fold(s) {
    return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u03c2/g, "\u03c3");
  }
  var D_OK = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/;
  var VBS = [24, 32, 256];
  // { v: box size, f: 1 filled / 0 stroked, p: [path d] }
  function normIcon(ip) {
    if (!ip || typeof ip !== "object" || Array.isArray(ip)) return null;
    var v = Number(ip.v);
    if (VBS.indexOf(v) < 0 || !Array.isArray(ip.p) || !ip.p.length || ip.p.length > 60) return null;
    var total = 0, p = [];
    for (var i = 0; i < ip.p.length; i++) {
      var d = ip.p[i];
      if (typeof d !== "string" || !d || d.length > 3900 || !D_OK.test(d)) return null;
      total += d.length;
      p.push(d);
    }
    if (total > 7000) return null;
    return { f: ip.f ? 1 : 0, p: p, v: v };
  }
  function iconExt(pack, item) {
    if (!pack || pack.kind !== "mono" || !item || !Array.isArray(item[3])) return null;
    return normIcon({ v: pack.vb, f: pack.mode === "f" ? 1 : 0, p: item[3] });
  }
  function search(pack, q, o) {
    o = o || {};
    var items = pack && Array.isArray(pack.items) ? pack.items : [];
    var cat = typeof o.cat === "number" && o.cat >= 0 ? o.cat : -1;
    var ws = fold(q).split(/[\s,]+/).filter(Boolean).slice(0, 8);
    // each word: itself, or any word it stands for (Greek → English)
    var alts = ws.map(function (w) {
      var a = [w];
      if (o.syn) (o.syn(w) || []).forEach(function (x) { x = fold(x); if (x && a.indexOf(x) < 0) a.push(x); });
      return a;
    });
    var out = [], limit = o.limit || 100000;
    for (var i = 0; i < items.length && out.length < limit; i++) {
      var it = items[i];
      if (cat >= 0 && it[1] !== cat) continue;
      if (!alts.length) { out.push(it); continue; }
      var hay = " " + it[0].replace(/-/g, " ") + " " + it[2] + " ";
      var ok = alts.every(function (a) {
        return a.some(function (w) { return hay.indexOf(" " + w) >= 0; });
      });
      if (ok) out.push(it);
    }
    // whole-word and name matches first
    if (alts.length) {
      var first = alts[0];
      out.sort(function (x, y) { return rank(y, first) - rank(x, first) || x[0].length - y[0].length; });
    }
    return out;
  }
  function rank(it, alt) {
    var name = " " + it[0].replace(/-/g, " ") + " ";
    for (var i = 0; i < alt.length; i++) {
      if (it[0] === alt[i]) return 3;
      if (name.indexOf(" " + alt[i] + " ") >= 0) return 2;
    }
    return 0;
  }
  // a pack read from the mirror or the store: the shape this file expects
  function checkPack(p, id) {
    if (!p || p.v !== 1 || p.id !== id || (p.kind !== "mono" && p.kind !== "color") || !Array.isArray(p.items) || !Array.isArray(p.cats)) return null;
    return p;
  }

  // ---------- the store (browser) ----------
  var mem = {}, dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    dbp.then(null, function () { dbp = null; });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction(STORE, mode), st = t.objectStore(STORE), r = fn(st);
        t.oncomplete = function () { resolve(r && "result" in r ? r.result : undefined); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error); };
      });
    });
  }
  function hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
  }
  function sha(bytes) { return root.crypto.subtle.digest("SHA-256", bytes).then(hex); }

  function has(id) {
    if (mem[id]) return Promise.resolve(true);
    return tx("readonly", function (st) { return st.getKey(id); }).then(function (k) { return k !== undefined; }, function () { return false; });
  }
  var loading = {};
  function get(id) {
    var P = PACKS[id];
    if (!P) return Promise.reject(new Error("pack"));
    if (mem[id]) return Promise.resolve(mem[id]);
    if (loading[id]) return loading[id];
    loading[id] = tx("readonly", function (st) { return st.get(id); }).then(null, function () { return null; }).then(function (rec) {
      if (rec && rec.sha === P.sha && typeof rec.text === "string") return rec.text;
      return fetch(MIRROR + P.file, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error("net");
        return r.arrayBuffer();
      }).then(function (buf) {
        if (buf.byteLength !== P.size) throw new Error("size");
        return sha(buf).then(function (h) {
          if (h !== P.sha) throw new Error("sha");
          var text = new TextDecoder("utf-8").decode(buf);
          return tx("readwrite", function (st) { return st.put({ sha: P.sha, size: P.size, text: text, at: Date.now() }, id); })
            .then(function () { return text; }, function () { return text; });      // a full store: used this time only
        });
      });
    }).then(function (text) {
      var p = checkPack(JSON.parse(text), id);
      if (!p) throw new Error("pack");
      mem[id] = p;
      delete loading[id];
      return p;
    }, function (e) { delete loading[id]; throw e; });
    return loading[id];
  }
  // Search-by-meaning vectors of a pack (Atelier, atelier/meaning.js):
  // P.e5 = { file, size, sha } on the mirror, 384 signed bytes an item
  // in item order (oros-models assets/make-e5.js). Fetched only when
  // the person searches by meaning in that pack, checked like the pack,
  // kept next to it ("<id>.e5"); null when the pack has none.
  var vecMem = {}, vecLoading = {};
  function vectors(id) {
    var P = PACKS[id], E = P && P.e5;
    if (!E) return Promise.resolve(null);
    if (vecMem[id]) return Promise.resolve(vecMem[id]);
    if (vecLoading[id]) return vecLoading[id];
    var key = id + ".e5";
    vecLoading[id] = tx("readonly", function (st) { return st.get(key); }).then(null, function () { return null; }).then(function (rec) {
      if (rec && rec.sha === E.sha && rec.buf instanceof ArrayBuffer && rec.buf.byteLength === E.size) return rec.buf;
      return fetch(MIRROR + E.file, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error("net");
        return r.arrayBuffer();
      }).then(function (buf) {
        if (buf.byteLength !== E.size || E.size !== P.count * 384) throw new Error("size");
        return sha(buf).then(function (h) {
          if (h !== E.sha) throw new Error("sha");
          return tx("readwrite", function (st) { return st.put({ sha: E.sha, buf: buf, at: Date.now() }, key); })
            .then(function () { return buf; }, function () { return buf; });
        });
      });
    }).then(function (buf) {
      vecMem[id] = new Int8Array(buf);
      delete vecLoading[id];
      return vecMem[id];
    }, function (e) { delete vecLoading[id]; throw e; });
    return vecLoading[id];
  }
  // the pack when it is already in memory (no waiting), else null
  function loaded(id) { return mem[id] || null; }
  function remove(id) {
    delete mem[id]; delete vecMem[id];
    return tx("readwrite", function (st) { st.delete(id + ".e5"); return st.delete(id); });
  }
  function stored() {
    return tx("readonly", function (st) { return st.getAllKeys(); }).then(function (keys) {
      var out = {};
      (keys || []).forEach(function (k) { if (PACKS[k]) out[k] = PACKS[k].size; });
      return out;
    }, function () { return {}; });
  }

  var api = {
    MIRROR: MIRROR, PACKS: PACKS, SETS: SETS,
    get: get, loaded: loaded, has: has, remove: remove, stored: stored, vectors: vectors,
    search: search, normIcon: normIcon, iconExt: iconExt, fold: fold, checkPack: checkPack
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { root.orosDK = root.orosDK || {}; root.orosDK.packs = api; }
})(typeof window !== "undefined" ? window : this);
