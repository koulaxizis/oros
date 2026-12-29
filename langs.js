// ============================================================
// orOS — langs.js: languages for your texts (LANG-DL, wave Λ1)
// ------------------------------------------------------------
// Chris 2026-12-22/24: orOS speaks English and Greek; everything that
// works on text (translation, reading voices, and from the next waves
// spell checking, text recognition, keyboards and emoji names) is
// there for many more languages, the same way for each, downloaded only
// when the person asks (Settings › Language & search › Languages for
// your texts, the USB Software Center later). English and Greek are
// always there and never listed.
//
// The catalogue is koulaxizis/oros-models languages/index.json (written
// by its languages/make.js; never by hand). Online it is read fresh;
// a copy is kept in the "oros-packs" cache under a key no app asks
// for, so the list still shows offline. Nothing in it runs: codes,
// ids, paths and hashes are checked against strict patterns and the
// rest is shown as text only.
//
// Each part downloads through the code that already owns it, so the
// apps see it at once and every file is checked by SHA-256 as before:
//   translate → translate/engine.js (OrosTranslate.install/remove)
//   voice     → voicekit/voicekit.js (OrosVoice.download/forget),
//               only voices voicekit knows
//   files     → packs.js (the "oros-packs" cache that sw.js answers
//               from), for parts that are plain files (Λ2 on)
// Nothing downloads by itself: not from the browser's language, not
// on start. Which languages this device chose is kept on this device
// only (localStorage "oros-langs", never synced).
//
//   parse(json) → [{ code, name: { en, el }, own, parts }]     (pure)
//   label(lang, ui) → "Italiano · Ιταλικά"                     (pure)
//   matches(lang, q) → bool (any name or the code)              (pure)
//   bytes(lang, parts?) → the download size                     (pure)
//   filesOf(lang, part) → [{ url, size, sha }] of a plain-file part (pure)
//   PARTS → the parts this build knows, in the order shown
// Browser only (window.OrosLangs):
//   load() → Promise<[languages]> (fresh, else the kept copy)
//   status(lang) → Promise<{ <part>: { have, bytes } }>
//   add(lang, parts, { ui, progress(f), cancelled() }) → Promise
//   remove(lang, parts) → Promise
//   mine() → { <code>: [parts] } chosen on this device
//   ready(part) → Promise<[languages]> whose part this device chose
//   chosen(part) → [codes] whose part this device chose (no catalogue
//               read: the shell asks this at start, Λ3)
//   json(lang, part) → Promise<[data]> the part's files read back from
//               this device (the "oros-packs" cache, else the address
//               sw.js answers), each checked by size and SHA-256, then
//               JSON.parse (data only: keyboards and emoji names, Λ3)
// UMD: window.OrosLangs or module.exports (tests/langs.test.js).
// ============================================================
(function (root) {
  "use strict";

  var CATALOG = "https://koulaxizis.github.io/oros-models/languages/index.json";
  var MODELS = "https://koulaxizis.github.io/oros-models/";
  var PARTS = ["spell", "ocr", "voice", "keyboard", "emoji", "translate"];
  var CODE_RE = /^[a-z]{2,3}$/;
  var PAIR_RE = /^[a-z]{2,3}-[a-z]{2,3}$/;
  var ID_RE = /^[a-z0-9][a-z0-9._-]{0,60}$/;
  var PATH_RE = /^[A-Za-z0-9._\/-]{1,200}$/;
  var SHA_RE = /^[0-9a-f]{64}$/;
  var TEXT_MAX = 200;

  function str(v) { return typeof v === "string" ? v.slice(0, TEXT_MAX) : ""; }
  function num(n) { return typeof n === "number" && isFinite(n) && n > 0 && n < 4e9 ? Math.round(n) : 0; }
  function okPath(p) { return PATH_RE.test(p) && p.split("/").indexOf("..") === -1 && p[0] !== "/"; }
  function meta(src, part) { part.licence = str(src.licence); part.source = str(src.source); return part; }

  // One part, checked; null when nothing in it is usable.
  function partOf(kind, src, code) {
    if (!src || typeof src !== "object") return null;
    if (kind === "translate") {
      var pairs = (Array.isArray(src.pairs) ? src.pairs : []).filter(function (p) {
        return typeof p === "string" && PAIR_RE.test(p) && p.split("-").indexOf(code) !== -1;
      });
      return pairs.length ? meta(src, { pairs: pairs, bytes: num(src.bytes) }) : null;
    }
    if (kind === "voice") {
      var voices = (Array.isArray(src.voices) ? src.voices : []).filter(function (v) {
        return v && typeof v.id === "string" && ID_RE.test(v.id);
      }).map(function (v) { return { id: v.id, name: str(v.name) || v.id, bytes: num(v.bytes), licence: str(v.licence), source: str(v.source) }; });
      if (!voices.length) return null;
      var b = 0;
      voices.forEach(function (v) { b += v.bytes; });
      return { voices: voices, bytes: b, licence: voices[0].licence, source: voices[0].source };
    }
    // Plain files kept in oros-models (Λ2 on: dictionaries, OCR models, …)
    var files = (Array.isArray(src.files) ? src.files : []).filter(function (f) {
      return f && typeof f.p === "string" && okPath(f.p) && num(f.size) && SHA_RE.test(f.sha || "");
    }).map(function (f) { return { p: f.p, size: num(f.size), sha: f.sha }; });
    if (!files.length) return null;
    var n = 0;
    files.forEach(function (f) { n += f.size; });
    var out = meta(src, { files: files, bytes: n });
    if (kind === "ocr" && typeof src.tess === "string" && /^[a-z]{3}(_[a-z]{3,4})?$/.test(src.tess)) out.tess = src.tess;
    if (kind === "keyboard") out.typing = src.typing !== false;     // false: the on-screen keyboard only
    return out;
  }

  function parse(json) {
    var list = json && Array.isArray(json.languages) ? json.languages : [];
    var seen = {}, out = [];
    list.forEach(function (l) {
      if (!l || typeof l.code !== "string" || !CODE_RE.test(l.code) || seen[l.code]) return;
      if (l.code === "en" || l.code === "el") return;          // always in orOS
      var parts = {}, any = false, src = l.parts && typeof l.parts === "object" ? l.parts : {};
      PARTS.forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(src, k)) return;
        var p = partOf(k, src[k], l.code);
        if (p) { parts[k] = p; any = true; }
      });
      if (!any) return;
      seen[l.code] = 1;
      var nm = l.name && typeof l.name === "object" ? l.name : {};
      out.push({ code: l.code, name: { en: str(nm.en) || l.code, el: str(nm.el) || str(nm.en) || l.code }, own: str(l.own), parts: parts });
    });
    return out;
  }

  function label(lang, ui) {
    var mine = (ui === "el" ? lang.name.el : lang.name.en) || lang.code;
    return lang.own && lang.own !== mine ? lang.own + " · " + mine : mine;
  }
  function fold(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function matches(lang, q) {
    q = fold(q).trim();
    if (!q) return true;
    return [lang.code, lang.own, lang.name.en, lang.name.el].some(function (s) { return fold(s).indexOf(q) !== -1; });
  }
  function bytes(lang, parts) {
    var n = 0;
    (parts || Object.keys(lang.parts)).forEach(function (k) { if (lang.parts[k]) n += lang.parts[k].bytes || 0; });
    return n;
  }

  // The files of a plain-file part as packs.js wants them.
  function filesOf(lang, part) {
    var p = lang.parts[part];
    return p && p.files ? p.files.map(function (f) { return { url: MODELS + f.p, size: f.size, sha: f.sha }; }) : [];
  }

  var api = { CATALOG: CATALOG, MODELS: MODELS, PARTS: PARTS, parse: parse, label: label, matches: matches, bytes: bytes, filesOf: filesOf };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  // ---- Browser ----
  var here = (function () {
    try { var s = root.document && root.document.currentScript; if (s && s.src) return new URL("./", s.src).href; } catch (e) {}
    return new URL("../", root.location.href).href;
  })();
  var COPY = here + "packs-index/languages.json", CACHE = "oros-packs";
  function err(code) { var e = new Error(code); e.code = code; return e; }

  var listP = null;
  api.load = function () {
    if (listP) return listP;
    listP = root.fetch(CATALOG, { cache: "no-cache", credentials: "omit" }).then(function (r) {
      if (!r.ok) throw err("download");
      return r.json();
    }).then(function (j) {
      if (root.caches) root.caches.open(CACHE).then(function (c) {
        return c.put(COPY, new Response(JSON.stringify(j), { headers: { "Content-Type": "application/json" } }));
      }).then(null, function () {});
      return parse(j);
    }, function () {
      if (!root.caches) throw err("download");
      return root.caches.open(CACHE).then(function (c) { return c.match(COPY); }).then(function (r) {
        if (!r) throw err("download");
        return r.json().then(parse);
      });
    });
    listP.catch(function () { listP = null; });
    return listP;
  };

  // The engines that own each part, loaded on first use.
  var scripts = {};
  function script(path, name) {
    if (root[name]) return Promise.resolve(root[name]);
    if (scripts[path]) return scripts[path];
    scripts[path] = new Promise(function (ok, no) {
      var v = root.orosI18n && root.orosI18n.ver, s = root.document.createElement("script");
      s.src = here + path + (v ? "?v=" + encodeURIComponent(v) : "");
      s.onload = function () { root[name] ? ok(root[name]) : no(err("load")); };
      s.onerror = function () { no(err("load")); };
      root.document.head.appendChild(s);
    });
    scripts[path].catch(function () { delete scripts[path]; });
    return scripts[path];
  }
  function TR() { return script("translate/engine.js", "OrosTranslate"); }
  function VO() { return script("voicekit/voicekit.js", "OrosVoice"); }
  function PK() { return script("packs.js", "OrosPacks"); }
  function packFiles(part) {
    return part.files.map(function (f) { return { url: MODELS + f.p, size: f.size, sha: f.sha }; });
  }
  // The languages whose part is on this device by the person's choice
  // (apps ask this: Writer's dictionaries, Scanner's text recognition).
  api.ready = function (part) {
    var m = api.mine();
    return api.load().then(function (list) {
      return list.filter(function (l) { return l.parts[part] && m[l.code] && m[l.code].indexOf(part) !== -1; });
    });
  };
  api.chosen = function (part) {
    var m = api.mine();
    return Object.keys(m).filter(function (c) { return m[c].indexOf(part) !== -1; }).sort();
  };
  function hexOf(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
  }
  function readOne(f) {
    var url = MODELS + f.p;
    var kept = root.caches ? root.caches.open(CACHE).then(function (c) { return c.match(url); }).then(null, function () { return null; }) : Promise.resolve(null);
    return kept.then(function (r) {
      return r || root.fetch(url, { credentials: "omit" }).then(function (x) { if (!x.ok) throw err("fetch"); return x; });
    }).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
      if (buf.byteLength !== f.size) throw err("size");
      return root.crypto.subtle.digest("SHA-256", buf).then(function (h) {
        if (hexOf(h) !== f.sha) throw err("sha");
        return JSON.parse(new TextDecoder().decode(buf));
      });
    });
  }
  api.json = function (lang, part) {
    var p = lang && lang.parts[part];
    if (!p || !p.files) return Promise.reject(err("part"));
    return Promise.all(p.files.map(readOne));
  };
  function knownVoices(V, part) { return part.voices.filter(function (v) { return Object.prototype.hasOwnProperty.call(V.VOICES, v.id); }); }

  // What of a language is on this device.
  api.status = function (lang) {
    var out = {}, jobs = [];
    Object.keys(lang.parts).forEach(function (k) {
      var part = lang.parts[k], s = out[k] = { have: false, bytes: part.bytes };
      if (k === "translate") jobs.push(TR().then(function (T) {
        return T.installed().then(function (l) {
          var got = l.map(function (x) { return x.pair; });
          s.have = part.pairs.every(function (p) { return got.indexOf(p) !== -1; });
        });
      }).then(null, function () {}));
      else if (k === "voice") jobs.push(VO().then(function (V) {
        var vs = knownVoices(V, part);
        if (!vs.length) { s.none = true; return; }
        return Promise.all(vs.map(function (v) { return V.ready(v.id); })).then(function (r) { s.have = r.every(Boolean); });
      }).then(null, function () {}));
      else jobs.push(PK().then(function (P) {
        var files = packFiles(part);
        return P.held(files).then(function (set) { s.have = files.every(function (f) { return set.has(f.url); }); });
      }).then(null, function () {}));
    });
    return Promise.all(jobs).then(function () { return out; });
  };

  // This device's choice (never synced).
  var KEY = "oros-langs";
  api.mine = function () {
    try {
      var v = JSON.parse(root.localStorage.getItem(KEY) || "{}"), out = {};
      if (!v || typeof v !== "object" || Array.isArray(v)) return {};
      Object.keys(v).forEach(function (c) {
        if (CODE_RE.test(c) && Array.isArray(v[c])) out[c] = v[c].filter(function (k) { return PARTS.indexOf(k) !== -1; });
      });
      return out;
    } catch (e) { return {}; }
  };
  function setMine(code, parts, on) {
    var m = api.mine(), cur = m[code] || [];
    parts.forEach(function (k) {
      var i = cur.indexOf(k);
      if (on && i === -1) cur.push(k);
      if (!on && i !== -1) cur.splice(i, 1);
    });
    if (cur.length) m[code] = cur; else delete m[code];
    try {
      if (Object.keys(m).length) root.localStorage.setItem(KEY, JSON.stringify(m)); else root.localStorage.removeItem(KEY);
    } catch (e) {}
    // Λ5: orOS USB's System extension listens (the browser's spell-check
    // dictionaries follow); from Settings in its frame the top page hears
    // the storage event as well. No details travel with it.
    try { root.document.dispatchEvent(new root.CustomEvent("oros-langs-changed")); } catch (e) {}
  }

  // One part after the other, so the progress is honest; a part that
  // arrived stays even when a later one fails or is stopped.
  api.add = function (lang, parts, opts) {
    opts = opts || {};
    var progress = opts.progress || function () {}, cancelled = opts.cancelled || function () { return false; };
    var todo = (parts || Object.keys(lang.parts)).filter(function (k) { return lang.parts[k]; });
    var total = Math.max(1, bytes(lang, todo)), before = 0;
    return todo.reduce(function (chain, k) {
      return chain.then(function () {
        if (cancelled()) throw err("cancelled");
        var part = lang.parts[k], w = (part.bytes || 0) / total, base = before;
        function step(f) { progress(Math.min(0.99, base + w * Math.max(0, Math.min(1, f || 0)))); }
        var job;
        if (k === "translate") {
          // Through English, as Firefox does; for Greek users the Greek
          // legs come too, so Greek ↔ this language works offline.
          var to = opts.ui === "el" ? "el" : "en";
          job = TR().then(function (T) {
            return T.install(lang.code, to, { progress: function (f) { step(f / 2); }, cancelled: cancelled }).then(function () {
              return T.install(to, lang.code, { progress: function (f) { step(0.5 + f / 2); }, cancelled: cancelled });
            });
          });
        } else if (k === "voice") {
          job = VO().then(function (V) {
            var vs = knownVoices(V, part), ac = typeof AbortController === "function" ? new AbortController() : null;
            var tick = ac ? setInterval(function () { if (cancelled()) ac.abort(); }, 300) : 0;
            return vs.reduce(function (c, v, i) {
              return c.then(function () {
                return V.download(v.id, function (f) { step((i + f) / vs.length); }, ac && ac.signal);
              });
            }, Promise.resolve()).then(function () { clearInterval(tick); }, function (e) {
              clearInterval(tick);
              throw cancelled() ? err("cancelled") : e;
            });
          });
        } else {
          job = PK().then(function (P) {
            var files = packFiles(part), sum = Math.max(1, files.reduce(function (n, f) { return n + f.size; }, 0)), got = 0;
            return P.get(files, { onBytes: function (n) { got += n; step(got / sum); }, cancelled: cancelled });
          });
        }
        return job.then(function () { setMine(lang.code, [k], true); before += w; });
      });
    }, Promise.resolve()).then(function () { progress(1); }, function (e) {
      var c = e && e.code;
      throw err(c === "cancelled" || c === "hash" || c === "quota" ? c : e && e.message === "sha" ? "hash" : "download");
    });
  };

  // Removes the parts' files. The Greek–English translation legs stay
  // (other languages and Text Tools use them).
  api.remove = function (lang, parts) {
    var m = api.mine();
    var todo = (parts || Object.keys(lang.parts)).filter(function (k) { return lang.parts[k]; });
    return todo.reduce(function (chain, k) {
      var part = lang.parts[k];
      return chain.then(function () {
        if (k === "translate") return TR().then(function (T) {
          return T.installed().then(function (l) {
            var got = l.map(function (x) { return x.pair; });
            return part.pairs.filter(function (p) { return got.indexOf(p) !== -1; }).reduce(function (c, p) {
              return c.then(function () { return T.remove(p); });
            }, Promise.resolve());
          });
        });
        if (k === "voice") return VO().then(function (V) { return V.forget(knownVoices(V, part).map(function (v) { return v.id; })); });
        // files other chosen languages share (English and Greek OCR) stay
        return api.load().then(function (list) {
          var keep = [];
          list.forEach(function (o) {
            if (o.code !== lang.code && o.parts[k] && o.parts[k].files && m[o.code] && m[o.code].indexOf(k) !== -1) keep = keep.concat(packFiles(o.parts[k]));
          });
          return PK().then(function (P) { return P.drop(packFiles(part), keep); });
        });
      }).then(function () { setMine(lang.code, [k], false); });
    }, Promise.resolve());
  };

  root.OrosLangs = api;
})(typeof self !== "undefined" ? self : this);
