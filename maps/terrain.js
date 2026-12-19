// ============================================================
// orOS Maps — terrain.js (contour lines and hill shading, maps
// transit wave T8, v1.0.0)
//
// - Two overlays in the layer switcher, on top of any map, also the
//   offline one: "Hill shading" and "Contour lines" (every fifth line
//   thicker, with its height).
// - Drawn on the device from open elevation tiles (Terrarium encoding,
//   the Mapzen terrain tiles on AWS Open Data; no key, no account).
//   Above zoom 12 the zoom-12 tile is scaled up, so the lines stay
//   smooth at street level.
// - Offline: a downloaded map (offline.js) gets a "Terrain" button
//   that keeps the elevation tiles of its area (zoom 8–12) in the
//   origin private file system, folder "maps-terrain/<id>/". When the
//   map is updated the terrain stays with it; when it is deleted the
//   terrain goes too. Without a connection only kept tiles are drawn.
//
// Which overlays are on is device-local ("oros-maps-terrain"), like
// the map style. Nothing is synced. Only numbers reach the page.
// ============================================================
(function () {
  "use strict";
  var TR = window.OrosMapsTerrain;
  var H = window.__orosMapsHost;
  if (!TR || !H || !H.map || !window.L) return;
  var map = H.map;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");
  var PREFS_KEY = "oros-maps-terrain", DIR = "maps-terrain";
  var SRC = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
  var ATTR = 'Elevation: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen terrain tiles</a> (SRTM, GMTED2010, ETOPO1, EU-DEM © Copernicus and others)';
  var TILE_KB = 110;                       // a Terrarium tile, on average, for the size shown first

  var STR = {
    en: {
      "ter.ov.shade": "Hill shading", "ter.ov.lines": "Contour lines",
      "ter.get": "Terrain · {s}", "ter.getting": "Terrain {p}%", "ter.del": "Remove terrain ({s})",
      "ter.toobig": "This map is too big for terrain", "ter.done": "Terrain kept for {n}", "ter.fail": "Terrain didn't download. Try again later.",
      "ter.offline": "You're offline. Terrain needs a connection to download.", "ter.deleted": "Terrain removed", "ter.m": "{n} m"
    },
    el: {
      "ter.ov.shade": "Σκίαση αναγλύφου", "ter.ov.lines": "Ισοϋψείς",
      "ter.get": "Ανάγλυφο · {s}", "ter.getting": "Ανάγλυφο {p}%", "ter.del": "Αφαίρεση αναγλύφου ({s})",
      "ter.toobig": "Ο χάρτης είναι πολύ μεγάλος για ανάγλυφο", "ter.done": "Το ανάγλυφο κρατήθηκε για: {n}", "ter.fail": "Το ανάγλυφο δεν κατέβηκε. Δοκίμασε ξανά αργότερα.",
      "ter.offline": "Είσαι εκτός σύνδεσης. Το ανάγλυφο θέλει σύνδεση για να κατέβει.", "ter.deleted": "Το ανάγλυφο αφαιρέθηκε", "ter.m": "{n} μ."
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : LANG; }
  function t(k, vars) {
    var s = (STR[LANG] && STR[LANG][k]) || STR.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  function toast(s) { (H.toast || H.localToast || function () {})(s); }
  function online() { return navigator.onLine !== false; }
  function size(n) {
    var mb = n / 1048576;
    return mb >= 1 ? mb.toLocaleString(loc(), { maximumFractionDigits: 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  }

  var prefs = { ov: [] };
  try {
    var p0 = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    if (p0 && Array.isArray(p0.ov)) prefs.ov = p0.ov.filter(function (x) { return x === "shade" || x === "lines"; });
  } catch (e) { prefs.ov = []; }
  function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* view state only */ } }

  // ---------- OPFS: kept terrain ----------
  function supported() {
    return !!(navigator.storage && typeof navigator.storage.getDirectory === "function" &&
              typeof FileSystemFileHandle !== "undefined" && FileSystemFileHandle.prototype &&
              typeof FileSystemFileHandle.prototype.createWritable === "function");
  }
  var rootP = null;
  function rootDir() {
    if (!rootP) rootP = navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle(DIR, { create: true }); });
    return rootP;
  }
  function writeFile(dir, name, data) {
    return dir.getFileHandle(name, { create: true }).then(function (fh) {
      return fh.createWritable().then(function (w) {
        return w.write(data).then(function () { return w.close(); }, function (e) { try { w.abort(); } catch (e2) {} throw e; });
      });
    });
  }
  // kept: dir name → { meta: { owner, bbox, n, bytes, done }, dir }
  var kept = {}, jobs = {};
  function saveMeta(k) { return writeFile(k.dir, "meta.json", JSON.stringify(k.meta)); }
  function loadKept() {
    if (!supported()) return Promise.resolve();
    return rootDir().then(function (root) {
      var all = [], it = root.entries();
      function next() {
        return it.next().then(function (r) {
          if (r.done) return;
          var name = r.value[0], h = r.value[1];
          if (h.kind === "directory") {
            all.push(h.getFileHandle("meta.json").then(function (fh) { return fh.getFile(); }).then(function (f) { return f.text(); })
              .then(function (txt) {
                var m = JSON.parse(txt);
                if (m && typeof m.owner === "string" && Array.isArray(m.bbox)) kept[name] = { meta: m, dir: h, name: name };
              }).catch(function () { /* half-made: removed on the next download */ }));
          }
          return next();
        });
      }
      return next().then(function () { return Promise.all(all); });
    }).catch(function () {});
  }
  function keptFor(owner) {
    for (var k in kept) if (kept[k].meta.owner === owner) return kept[k];
    return null;
  }
  function fromDisk(z, x, y) {
    var name = z + "-" + x + "-" + y + ".png", list = Object.keys(kept);
    var i = 0;
    function tryNext() {
      if (i >= list.length) return Promise.resolve(null);
      var k = kept[list[i++]];
      if (!k || !k.meta.done) return tryNext();
      return k.dir.getFileHandle(name).then(function (fh) { return fh.getFile(); }, function () { return tryNext(); });
    }
    return tryNext();
  }

  // ---------- elevation ----------
  var mem = new Map();                      // "z/x/y" → Promise<Float32Array|null>, most recent last
  var scratch = null;
  function decode(blob) {
    if (!blob || typeof createImageBitmap !== "function") return Promise.resolve(null);
    return createImageBitmap(blob).then(function (bmp) {
      if (!scratch) { scratch = document.createElement("canvas"); scratch.width = scratch.height = 256; }
      var ctx = scratch.getContext("2d", { willReadFrequently: true });
      ctx.clearRect(0, 0, 256, 256);
      ctx.drawImage(bmp, 0, 0, 256, 256);
      if (bmp.close) bmp.close();
      return TR.decodeTerrarium(ctx.getImageData(0, 0, 256, 256).data, 256, 256);
    });
  }
  function fetchNet(z, x, y) {
    var url = TR.demUrl(SRC, z, x, y);
    if (!url || !online()) return Promise.resolve(null);
    return fetch(url, { mode: "cors", credentials: "omit" }).then(function (r) { return r.ok ? r.blob() : null; });
  }
  function demTile(z, x, y) {
    var key = z + "/" + x + "/" + y;
    if (mem.has(key)) { var hit = mem.get(key); mem.delete(key); mem.set(key, hit); return hit; }
    var pr = fromDisk(z, x, y)
      .then(function (f) { return f || fetchNet(z, x, y); })
      .then(decode)
      .catch(function () { return null; })
      .then(function (el) { if (!el) mem.delete(key); return el; });
    mem.set(key, pr);
    if (mem.size > 48) mem.delete(mem.keys().next().value);
    return pr;
  }
  // The elevation grid (256 × 256) under a map tile: its own DEM tile,
  // or above zoom 12 part of the zoom-12 one, scaled up bilinearly.
  function gridFor(z, x, y) {
    var s = TR.sourceOf(z, x, y);
    return demTile(s.z, s.x, s.y).then(function (el) {
      if (!el || s.size === 256) return el;
      var out = new Float32Array(256 * 256), k = s.size / 256;
      for (var j = 0; j < 256; j++) {
        var v = Math.min(255, Math.max(0, s.sy + (j + 0.5) * k - 0.5)), y0 = Math.floor(v), y1 = Math.min(255, y0 + 1), fy = v - y0;
        for (var i = 0; i < 256; i++) {
          var u = Math.min(255, Math.max(0, s.sx + (i + 0.5) * k - 0.5)), x0 = Math.floor(u), x1 = Math.min(255, x0 + 1), fx = u - x0;
          var a = el[y0 * 256 + x0], b = el[y0 * 256 + x1], c = el[y1 * 256 + x0], d = el[y1 * 256 + x1];
          out[j * 256 + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
        }
      }
      return out;
    });
  }

  // ---------- layers ----------
  var Terrain = L.GridLayer.extend({
    createTile: function (c, done) {
      var cv = document.createElement("canvas"), kind = this.options.kind;
      cv.width = cv.height = 256;
      gridFor(c.z, c.x, c.y).then(function (el) {
        if (el) (kind === "shade" ? paintShade : paintLines)(cv, el, c);
        done(null, cv);
      }, function () { done(null, cv); });
      return cv;
    }
  });
  function paintShade(cv, el, c) {
    var ex = c.z <= 9 ? 3 : c.z <= 11 ? 2 : 1.5;
    var a = TR.hillshade(el, 256, 256, TR.metersPerPixel(c.z, c.y), ex);
    var ctx = cv.getContext("2d"), img = ctx.createImageData(256, 256), d = img.data;
    for (var i = 0; i < a.length; i++) { var o = i * 4; d[o] = 34; d[o + 1] = 30; d[o + 2] = 44; d[o + 3] = a[i]; }
    ctx.putImageData(img, 0, 0);
  }
  function paintLines(cv, el, c) {
    var lines = TR.contours(el, 256, 256, TR.intervalFor(c.z));
    if (!lines.length) return;
    var ctx = cv.getContext("2d");
    ctx.lineCap = "round";
    lines.forEach(function (l) {
      ctx.strokeStyle = l.index ? "rgba(122,74,30,0.9)" : "rgba(140,92,48,0.7)";
      ctx.lineWidth = l.index ? 1.5 : 0.75;
      ctx.beginPath();
      for (var i = 0; i < l.segs.length; i += 4) {
        ctx.moveTo(l.segs[i] + 0.5, l.segs[i + 1] + 0.5);
        ctx.lineTo(l.segs[i + 2] + 0.5, l.segs[i + 3] + 0.5);
      }
      ctx.stroke();
    });
    // the height of each index line once per tile, away from the edge
    ctx.font = "600 10px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    lines.forEach(function (l) {
      if (!l.index) return;
      for (var i = Math.floor(l.segs.length / 8) * 4; i < l.segs.length; i += 4) {
        var mx = (l.segs[i] + l.segs[i + 2]) / 2, my = (l.segs[i + 1] + l.segs[i + 3]) / 2;
        if (mx < 24 || mx > 232 || my < 12 || my > 244) continue;
        var s = t("ter.m", { n: Math.round(l.h).toLocaleString(loc()) });
        ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.strokeText(s, mx, my);
        ctx.fillStyle = "rgb(110,64,24)"; ctx.fillText(s, mx, my);
        break;
      }
    });
  }
  var layers = {
    shade: new Terrain({ kind: "shade", opacity: 0.55, zIndex: 3, minZoom: 5, maxZoom: 19, attribution: ATTR }),
    lines: new Terrain({ kind: "lines", opacity: 1, zIndex: 4, minZoom: 11, maxZoom: 19, attribution: ATTR })
  };
  map.on("overlayadd overlayremove", function (e) {
    if (!e.layer || !/^ter-/.test(e.layer.orosId || "")) return;
    prefs.ov = Object.keys(layers).filter(function (id) { return map.hasLayer(layers[id]); });
    savePrefs();
  });

  // ---------- keeping terrain with a downloaded map ----------
  var btns = {};
  function packTiles(m) { return TR.tilesForBox(m.bbox); }
  function label(m) {
    var k = keptFor(m.id), j = jobs[m.id];
    if (j) return t("ter.getting", { p: j.n ? Math.floor(j.i * 100 / j.n) : 0 });
    if (k && k.meta.done) return t("ter.del", { s: size(k.meta.bytes || 0) });
    var tl = packTiles(m);
    return tl ? t("ter.get", { s: "≈ " + size(tl.length * TILE_KB * 1024) }) : t("ter.toobig");
  }
  function paintBtn(id, m) { var b = btns[id]; if (b) { b.textContent = label(m); b.disabled = !!jobs[id] || !packTiles(m); } }
  function packAct(m) {
    if (!supported()) return null;
    var k = keptFor(m.id);
    var b = document.createElement("button");
    b.type = "button";
    b.className = "osm-mini ter-btn" + (k && k.meta.done ? " danger ter-del" : " ter-get");
    btns[m.id] = b;
    paintBtn(m.id, m);
    b.addEventListener("click", function () {
      var kk = keptFor(m.id);
      if (kk && kk.meta.done) removeKept(kk).then(function () { toast(t("ter.deleted")); refreshBtn(m); });
      else getTerrain(m);
    });
    return b;
  }
  function refreshBtn(m) {
    var b = btns[m.id];
    if (!b || !b.isConnected) return;
    var nb = packAct(m);
    if (nb) b.replaceWith(nb);
  }
  function removeKept(k) {
    delete kept[k.name];
    return rootDir().then(function (root) { return root.removeEntry(k.name, { recursive: true }); }).catch(function () {});
  }
  function getTerrain(m) {
    if (jobs[m.id]) return;
    if (!online()) { toast(t("ter.offline")); return; }
    var list = packTiles(m);
    if (!list) { toast(t("ter.toobig")); return; }
    var name = m.id, j = jobs[m.id] = { i: 0, n: list.length, bytes: 0 };
    var old = keptFor(m.id);
    paintBtn(m.id, m);
    (old ? removeKept(old) : Promise.resolve())
      .then(rootDir)
      .then(function (root) { return root.getDirectoryHandle(name, { create: true }); })
      .then(function (dir) {
        var k = { name: name, dir: dir, meta: { owner: m.id, bbox: m.bbox.slice(), n: list.length, bytes: 0, done: false } };
        kept[name] = k;
        var next = 0, failed = 0;
        function worker() {
          if (next >= list.length || failed > 8) return Promise.resolve();
          var z = list[next][0], x = list[next][1], y = list[next][2];
          next++;
          var url = TR.demUrl(SRC, z, x, y);
          return fetch(url, { mode: "cors", credentials: "omit" })
            .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
            .then(function (blob) { j.bytes += blob.size; return writeFile(dir, z + "-" + x + "-" + y + ".png", blob); })
            .then(null, function () { failed++; })
            .then(function () { j.i++; paintBtn(m.id, m); return worker(); });
        }
        return saveMeta(k)
          .then(function () { return Promise.all([worker(), worker(), worker(), worker()]); })
          .then(function () {
            if (failed > 8 || j.bytes === 0) throw new Error("failed");
            k.meta.bytes = j.bytes; k.meta.done = true;
            return saveMeta(k);
          });
      })
      .then(function () {
        delete jobs[m.id];
        mem.clear();
        toast(t("ter.done", { n: m.name || "" }));
        refreshBtn(m);
      }, function () {
        delete jobs[m.id];
        var k = kept[name];
        if (k) removeKept(k);
        toast(t("ter.fail"));
        refreshBtn(m);
      });
  }
  // offline.js: an updated map keeps its terrain; a deleted one takes it along
  var prevMoved = H.packMoved, prevRemoved = H.packRemoved;   // discover.js keeps place details the same way
  H.packMoved = function (from, to) {
    if (prevMoved) prevMoved(from, to);
    var k = keptFor(from);
    if (!k) return;
    k.meta.owner = to;
    saveMeta(k).catch(function () {});
  };
  H.packRemoved = function (id) {
    if (prevRemoved) prevRemoved(id);
    var k = keptFor(id);
    if (k) removeKept(k);
  };
  H.packActs = H.packActs || [];
  H.packActs.push(packAct);

  // ---------- boot ----------
  function boot() {
    if (H.addOverlay) {
      H.addOverlay("ter-shade", layers.shade, t("ter.ov.shade"));
      H.addOverlay("ter-lines", layers.lines, t("ter.ov.lines"));
    }
    prefs.ov.forEach(function (id) { if (layers[id] && !map.hasLayer(layers[id])) layers[id].addTo(map); });
    loadKept().then(function () {
      // a terrain folder left half-made (the page closed mid-download) is removed
      Object.keys(kept).forEach(function (n) { if (!kept[n].meta.done && !jobs[kept[n].meta.owner]) removeKept(kept[n]); });
      if (prefs.ov.length) Object.keys(layers).forEach(function (id) { if (map.hasLayer(layers[id])) layers[id].redraw(); });
    });
  }

  // test hook (harness)
  window.__orosMapsTerrain = {
    layers: layers, t: t, grid: gridFor,
    kept: function () { return Object.keys(kept).map(function (n) { return JSON.parse(JSON.stringify(kept[n].meta)); }); },
    jobs: function () { return JSON.parse(JSON.stringify(jobs)); },
    prefs: function () { return JSON.parse(JSON.stringify(prefs)); }
  };
  boot();
})();
