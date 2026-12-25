// ============================================================
// orOS Studio — effects (v1.0.0)
// NULL JSFX effects (https://nulljsfx.tech, MIT) on the tracks and the
// master: the chains, their audio and the Effects dialog.
//   - nullfx/: the web version of NULL JSFX, copied from the null-jsfx
//     repository (web/runtime + web/fx). Each effect is a static file
//     translated ahead of time from its JSFX; nothing is evaluated.
//     .github/workflows/sync-nullfx.yml opens a PR when null-jsfx
//     changes (weekly or on demand); never edit these files by hand.
//   - Audio: one AudioWorklet node per chain, Studio's own processor
//     "studio-fx-chain" (fxchain.worklet.js: the same messages as NULL
//     JSFX's null-fx-chain, plus key inputs for sidechain effects and
//     AudioParams that carry automation); live chains stay alive between
//     plays so a reorder or a slider move does not reset them. Export
//     builds its own in the offline context.
//   - Sidechain: an effect with key pins (Sidechain Ducker) can listen to
//     another track (item.sc); studio.js connects that track's sound.
//     Since STUDIO-DAW E3 any effect can: the key's level moves one of
//     its sliders (item.km, the key follower), and an effect can run
//     beside the one before it (item.pl, parallel: same input, added).
//   - Latency: effects that look ahead (limiters, convolution) delay
//     their track; the other tracks are delayed by the difference, and
//     the playhead, takes and export allow for the total.
//   - Interface: effects with a GFX interface draw it on a canvas (a
//     copy of the effect runs @init/@slider on the page, the worklet
//     sends the meters); every slider is also a plain control.
//   - Instruments (NULL Drum Machine, index.json "instruments"): an
//     instrument track can be played by one instead of a built-in
//     sound. It is the first item of the track's chain (it makes the
//     sound the effects after it change) and gets the track's notes as
//     MIDI on the audio clock; its own state (the drawn pattern, the
//     plugin's @serialize) is kept in the item as .st. Keys and
//     auditions play it through a preview chain on the keyboard's bus.
// Loaded before studio.js; window.StudioFX(host) returns the API.
// ============================================================
(function () {
  "use strict";

  var BASE = "nullfx/";
  var PEEK_MS = 33;
  var MAX_OUTS = 16;                          // output pins of an instrument (fxchain.worklet.js has the same)

  window.StudioFX = function (host) {
    var C = host.C, t = host.t, el = host.el, setLabel = host.setLabel;
    var catalog = null, catalogP = null;      // index.json: { effects: [...] }
    var instCat = [];                         // index.json: { instruments: [...] }
    var pv = null;                            // preview chain { key, ctx, chain, items, out }
    var pageP = {};                           // id -> Promise (script on the page)
    var latCache = {};                        // key -> samples
    var fileBufs = {};                        // path -> AudioBuffer | Promise
    var live = {};                            // chain key -> { chain, ctx, uids }
    var openKey = "", expanded = {}, picking = false, query = "";
    var views = {};                           // slot u -> { view, canvas, busy, last }
    var raf = 0;

    // ---------- Catalog and files ----------
    function loadCatalog() {
      if (catalog) return Promise.resolve(catalog);
      if (!catalogP) {
        catalogP = fetch(BASE + "fx/index.json?v=" + host.version).then(function (r) {
          if (!r.ok) throw new Error("index");
          return r.json();
        }).then(function (j) {
          // stereo effects, and those with a stereo key input (Sidechain Ducker)
          // MIDI effects (category "MIDI") sit above the instrument and change its notes
          catalog = (j.effects || []).concat(j.midi || []).filter(function (e) { return C.FX_ID_RE.test(e.id) && (e.ins <= 2 || e.ins === 4) && e.outs === 2; });
          // instruments: stereo, or stereo pairs (NULL Drum Machine 3.0: main + 3 group
          // pairs); the chain processor mixes the pairs into one
          instCat = (j.instruments || []).filter(function (e) { return C.FX_ID_RE.test(e.id) && e.ins === 0 && e.outs >= 2 && e.outs <= MAX_OUTS && e.outs % 2 === 0; });
          return catalog;
        }, function (e) { catalogP = null; throw e; });
      }
      return catalogP;
    }
    function info(id) {
      if (!catalog) return null;
      for (var i = 0; i < catalog.length; i++) if (catalog[i].id === id) return catalog[i];
      for (var k = 0; k < instCat.length; k++) if (instCat[k].id === id) return instCat[k];
      return null;
    }
    function isInstrument(id) { return instCat.some(function (e) { return e.id === id; }); }
    // the chain's instrument (its first item), else null
    function isMidiFx(id) { var e = info(id); return !!e && e.category === "MIDI"; }
    // a chain is MIDI effects, then the instrument, then audio effects: 0, 1, 2
    function rank(x) { return isMidiFx(x.id) ? 0 : isInstrument(x.id) || (x.br && x.br.i === 1) ? 1 : 2; }
    // the chain's instrument (its first item after the MIDI effects), else null
    function instrumentOf(items) {
      var list = items || [];
      for (var i = 0; i < list.length; i++) if (!isMidiFx(list[i].id)) return isInstrument(list[i].id) ? list[i] : null;
      return null;
    }
    // the MIDI effects of a chain (they play the instrument's notes first)
    function midiOf(items) { return (items || []).filter(function (x) { return isMidiFx(x.id); }); }
    // the chain with instrument `id` after its MIDI effects (null: without one); null when it has no room
    function withInstrument(items, id) {
      var midiFx = midiOf(items), rest = (items || []).filter(function (x) { return !isInstrument(x.id) && !isMidiFx(x.id); });
      if (!id) return midiFx.concat(rest);
      if (midiFx.length + rest.length >= C.MAX_FX) return null;
      var old = instrumentOf(items);
      return midiFx.concat([old && old.id === id ? old : { u: C.newId("f", Math.random), id: id, on: true, s: {} }], rest);
    }
    // can item i move by d (-1 up, +1 down)? Only within its own group; the instrument stays put
    function movable(items, i, d) {
      var j = i + d;
      if (!items || i < 0 || j < 0 || j >= items.length) return false;
      var r = rank(items[i]);
      return r !== 1 && r === rank(items[j]);
    }
    function fxMeta(id) { return window.NULLFX && window.NULLFX[id] || null; }
    // the effect's script on the page (for its interface and latency)
    function needPage(id) {
      if (!C.FX_ID_RE.test(id)) return Promise.reject(new Error("id"));
      if (fxMeta(id)) return Promise.resolve(fxMeta(id));
      if (!pageP[id]) {
        pageP[id] = new Promise(function (res, rej) {
          var s = document.createElement("script");
          s.src = BASE + "fx/" + id + ".js?v=" + host.version;
          s.onload = function () { if (fxMeta(id)) res(fxMeta(id)); else rej(new Error("fx")); };
          s.onerror = function () { delete pageP[id]; rej(new Error("fx")); };
          document.head.appendChild(s);
        });
      }
      return pageP[id];
    }
    // Effect files are not precached (sw.js keeps each one the first time
    // it loads, across releases): while online, fetch the effects the
    // projects use, one at a time, so they work offline later, also
    // projects synced from another device. Once per id per session.
    var kept = {}, keepQ = [], keeping = false;
    function keepOffline(ids) {
      var sw = navigator.serviceWorker;
      if (!sw || !sw.controller || navigator.onLine === false) return;
      (ids || []).forEach(function (id) {
        if (!kept[id] && info(id)) { kept[id] = true; keepQ.push(id); }
      });
      if (keeping) return;
      keeping = true;
      (function next() {
        var id = keepQ.shift();
        if (!id) { keeping = false; return; }
        fetch(BASE + "fx/" + id + ".js", { priority: "low" }).then(function (r) { return r.ok ? r.blob() : null; })
          .catch(function () { delete kept[id]; }).then(next);
      })();
    }
    function known(item) { return !!info(item.id); }
    // an effect with a key input (its extra pins)
    function hasKey(id) { var e = info(id); return !!(e && e.ins > 2); }
    function active(items) { return (items || []).filter(function (x) { return x.on && known(x); }); }

    // An audio file of a file slider (Convolution's IR), decoded once.
    // P4: a NULL Sample Keys set (.txt map) instead: { set, map, key, audio }
    function fileBuf(path) {
      var b = fileBufs[path];
      if (b && !b.then) return Promise.resolve(b);
      if (b) return b;
      var fs = host.fsApi();
      if (!fs) return Promise.resolve(null);
      if (/\.txt$/i.test(path)) {
        fileBufs[path] = keysSet(fs, path).then(function (set) {
          if (set) fileBufs[path] = set; else delete fileBufs[path];
          return set;
        }, function () { delete fileBufs[path]; return null; });
        return fileBufs[path];
      }
      fileBufs[path] = Promise.resolve(fs.readBlob(path)).then(function (blob) {
        if (!blob) return null;
        return blob.arrayBuffer().then(host.decode);
      }).then(function (buf) {
        if (buf) fileBufs[path] = buf; else delete fileBufs[path];
        return buf;
      }, function () { delete fileBufs[path]; return null; });
      return fileBufs[path];
    }

    // STUDIO-NULL-PARITY P4: a Sample Keys set on the disk, as the web
    // runtime opens it: the map's numbers for file_open(slider13) and its
    // audio at the file's own rate under the path the map names
    // ("null_jsfx_keys/studio/audio/<id>.wav"), found beside the map as
    // the plugin finds it (C.keysAudioFor)
    function keysSet(fs, path) {
      var NN = window.NULLFXNode;
      if (!NN || !NN.decodeFile) return Promise.resolve(null);
      return Promise.resolve(fs.readBlob(path)).then(function (blob) {
        if (!blob) return null;
        return blob.arrayBuffer().then(function (ab) { return NN.decodeFile(path, ab); }).then(function (map) {
          var rel = C.keysMapAudio(map.data), ap = rel ? C.keysAudioFor(path, rel) : null;
          if (!ap) return null;
          return Promise.resolve(fs.readBlob(ap)).then(function (ab2) {
            if (!ab2) return null;
            return ab2.arrayBuffer().then(function (bytes) { return NN.decodeFile(ap, bytes); })
              .then(function (audio) { return { set: true, map: map, key: "null_jsfx_keys/" + rel, audio: audio }; });
          });
        });
      });
    }
    function fileCopy(f) { return { channels: f.channels, srate: f.srate, data: new Float64Array(f.data) }; }

    // ---------- Loading into an audio context ----------
    // Everything a set of chains needs: page scripts (latency), worklet
    // modules and files. Resolves when all are there.
    function prepare(ctx, chains) {
      var ids = {}, paths = {};
      chains.forEach(function (items) {
        active(items).forEach(function (x) {
          ids[x.id] = true;
          Object.keys(x.f || {}).forEach(function (k) { paths[x.f[k]] = true; });
        });
      });
      var list = Object.keys(ids);
      if (!list.length) return Promise.resolve();
      var NN = window.NULLFXNode;
      if (!NN || !ctx.audioWorklet) return Promise.reject(new Error("noworklet"));
      return Promise.all([NN.load(ctx, BASE, list).then(function () { return ownProc(ctx); })]
        .concat(list.map(needPage))
        .concat(Object.keys(paths).map(fileBuf)));
    }
    // Studio's chain processor, once per context (after the runtime)
    var procs = typeof WeakMap !== "undefined" ? new WeakMap() : null;
    function ownProc(ctx) {
      var p = procs && procs.get(ctx);
      if (!p) {
        p = ctx.audioWorklet.addModule("fxchain.worklet.js?v=" + host.version);
        if (procs) procs.set(ctx, p);
      }
      return p;
    }
    var readyIds = typeof WeakMap !== "undefined" ? new WeakMap() : null;
    function needs(chains) { return chains.some(function (items) { return (items || []).some(function (x) { return x.on; }); }); }
    function isReady(ctx, chains) {
      if (!catalog) return !needs(chains);
      var have = readyIds && readyIds.get(ctx);
      return chains.every(function (items) {
        return active(items).every(function (x) { return have && have[x.id] && fxMeta(x.id); });
      });
    }
    function markReady(ctx, chains) {
      if (!readyIds) return;
      var have = readyIds.get(ctx) || {};
      chains.forEach(function (items) { active(items).forEach(function (x) { have[x.id] = true; }); });
      readyIds.set(ctx, have);
    }
    function ensure(ctx, chains) {
      if (isReady(ctx, chains)) return Promise.resolve(true);
      return loadCatalog().then(function () { return prepare(ctx, chains); }).then(function () { markReady(ctx, chains); return true; });
    }
    // only what the page needs (latency before an export is set up)
    function preparePage(chains) {
      return loadCatalog().then(function () {
        var ids = {};
        chains.forEach(function (items) { active(items).forEach(function (x) { ids[x.id] = true; }); });
        return Promise.all(Object.keys(ids).map(needPage));
      });
    }

    // ---------- Latency ----------
    function latencyOf(item, sr) {
      var FX = fxMeta(item.id);
      if (!FX || !item.on) return 0;
      var key = item.id + "|" + sr + "|" + JSON.stringify(item.s || {});
      if (latCache[key] != null) return latCache[key];
      var d = 0;
      try {
        var e = new window.NULLFXHost.Effect(FX, window.NULLRT, { srate: sr, sliders: sliders(FX, item, false) });
        e.inst.slider();
        d = Math.max(0, Math.round(e.pdc()));
      } catch (err) { d = 0; }
      latCache[key] = d;
      return d;
    }
    // STUDIO-DAW E3: parallel groups add their slowest branch
    function chainLatency(items, sr) {
      return C.groupLatency(items || [], canPar, function (x) { return known(x) ? latencyOf(x, sr) : 0; });
    }
    // can this slot run beside another (pl)? Audio effects only
    function canPar(x) { return x.id !== C.BRIDGE_FX && !isInstrument(x.id) && !isMidiFx(x.id); }
    // the group of each slot (index in the chain -> group number)
    function groupOf(items) {
      var g = {};
      C.fxGroups(items || [], canPar).forEach(function (list, n) { list.forEach(function (k) { g[items[k].u] = n; }); });
      return g;
    }

    // slider values for an instance; file sliders start at 0 (no file)
    // so that handing the file over later changes the value and reloads
    function sliders(FX, item, withFiles) {
      var out = {};
      FX.sliders.forEach(function (sl) {
        if (sl.path) out[sl.i] = withFiles && item.f && item.f[sl.i] ? C.fxValue(item, sl) : 0;
        else out[sl.i] = C.fxValue(item, sl);
      });
      return out;
    }
    // key: the input (1..8) a sidechain effect listens on, 0 for none
    // (an effect with key pins, or any effect whose slider follows the key: km)
    // par: runs beside the slot before it (both in the same group, E3)
    function chainList(items) {
      var n = 0, g = groupOf(items), prev = null, p = host.proj(), tf = p && p.tu ? C.tuningFiles(p.tu) : null;
      return active(items).map(function (x) {
        var FX = fxMeta(x.id), sl = FX && x.km ? FX.sliders.filter(function (q) { return q.i === x.km.i && !q.path; })[0] : null;
        var it = { uid: x.u, id: x.id, sliders: sliders(FX || { sliders: [] }, x, false), bypass: false,
                   key: x.sc && (hasKey(x.id) || sl) ? ++n : 0, mix: x.wd != null ? x.wd / 100 : 1 };
        if (x.st) it.state = x.st;
        // TUN-SONG: an instrument with User tunings opens the song's Scala texts
        if (tf && C.tuningSlider(FX)) it.files = tf;
        if (prev && g[prev.u] === g[x.u]) it.par = true;
        if (sl && it.key) it.km = { i: sl.i, d: x.km.d, a: x.km.a, r: x.km.r, min: sl.min, max: sl.max, inc: sl.inc || 0 };
        prev = x;
        return it;
      });
    }
    // The key inputs of a chain: [{ sc: track id, input }]
    function keyInputs(items) {
      return chainList(items).filter(function (x) { return x.key; }).map(function (x) {
        return { sc: active(items).filter(function (y) { return y.u === x.uid; })[0].sc, input: x.key };
      });
    }
    // Automation lanes of this chain's sliders, each on its own AudioParam:
    // [{ k (param a<k>), lane, map: { k, uid, i, inc, min, max } }]
    function autoParams(items, lanes) {
      var out = [], on = {};
      active(items).forEach(function (x) { on[x.u] = x; });
      (lanes || []).forEach(function (l) {
        var f = C.laneFx(l.k);
        if (!f || l.on === false || !l.p.length || !on[f.u] || out.length >= 16) return;
        var FX = fxMeta(on[f.u].id), sl = FX ? FX.sliders.filter(function (q) { return q.i === f.i && !q.path; })[0] : null;
        if (!sl) return;
        out.push({ k: out.length, lane: l, sl: sl, map: { k: out.length, uid: f.u, i: f.i, inc: sl.inc || 0, min: sl.min, max: sl.max } });
      });
      return out;
    }
    // A chain node on Studio's processor; the same object NULLFXNode.Chain makes.
    // extra (an export): { midi: [[at, status, d1, d2]], times: [{ at, playing, position, ... }] }
    function makeChain(ctx, list, auto, extra) {
      var NN = window.NULLFXNode, ch = Object.create(NN.Chain.prototype);
      ch.ctx = ctx;
      ch.node = new AudioWorkletNode(ctx, "studio-fx-chain", {
        numberOfInputs: 1 + KEY_INPUTS, numberOfOutputs: 1, outputChannelCount: [2],
        channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers",
        processorOptions: { chain: list, auto: auto, midi: extra && extra.midi || null, times: extra && extra.times || null }
      });
      ch.pdc = 0; ch.waiting = {}; ch.req = 0;
      ch.onpdc = null; ch.onerror = null; ch.onmissing = null; ch.onsliders = null; ch.onstate = null; ch.onperf = null;
      ch.node.port.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "pdc") { ch.pdc = m.samples; if (ch.onpdc) ch.onpdc(m.samples); }
        else if (m.type === "live") { var w = ch.waiting[m.req]; if (w) { delete ch.waiting[m.req]; w(m); } }
        else if (m.type === "error") { if (ch.onerror) ch.onerror(m); }
        else if (m.type === "missing") { if (ch.onmissing) ch.onmissing(m); }
        else if (m.type === "sliders") { if (ch.onsliders) ch.onsliders(m); }
        else if (m.type === "state") { if (ch.onstate) ch.onstate(m); }
        else if (m.type === "perf") { if (ch.onperf) ch.onperf(m); }
      };
      return ch;
    }
    var KEY_INPUTS = 8;
    // PERF-1: while the meter is open every live chain times its blocks and
    // reports to perfCb(key, { n, sum, max, over, budget }); closed, nothing runs
    var perfCb = null;
    function perfWire(key, rec) {
      if (!perfCb) return;
      rec.chain.onperf = function (m) { if (perfCb) perfCb(key, m); };
      try { rec.chain.node.port.postMessage({ type: "perf", on: true }); } catch (e) { /* gone */ }
    }
    function perf(cb) {
      perfCb = typeof cb === "function" ? cb : null;
      Object.keys(live).forEach(function (k) {
        var rec = live[k];
        if (perfCb) perfWire(k, rec);
        else { rec.chain.onperf = null; try { rec.chain.node.port.postMessage({ type: "perf", on: false }); } catch (e) { /* gone */ } }
      });
    }
    function sendFiles(chain, items) {
      active(items).forEach(function (x) {
        var FX = fxMeta(x.id);
        if (!FX) return;
        FX.sliders.forEach(function (sl) {
          var path = sl.path && x.f && x.f[sl.i];
          if (!path) return;
          var b = fileBufs[path];
          if (!b || b.then) return;
          if (b.set) {
            // copies: setFiles hands its buffers over to the audio thread
            var files = {};
            files["slider" + sl.i] = fileCopy(b.map);
            files[b.key] = fileCopy(b.audio);
            chain.setSlider(x.u, sl.i, C.fxValue(x, sl) || 1);
            chain.setFiles(x.u, files);
          } else chain.setFile(x.u, sl.i, C.fxValue(x, sl) || 1, b);
        });
      });
    }
    function sendStates(chain, items) {
      active(items).forEach(function (x) { if (x.st) chain.setState(x.u, x.st); });
    }
    function sendSliders(chain, items) {
      active(items).forEach(function (x) {
        var FX = fxMeta(x.id);
        if (!FX) return;
        FX.sliders.forEach(function (sl) { if (!sl.path) chain.setSlider(x.u, sl.i, C.fxValue(x, sl)); });
      });
    }

    // ---------- Graph ----------
    // Puts the chain of `key` in front of `target`; returns the node to
    // feed, or null when the chain has nothing to do (or is not loaded).
    // lanes: the track's automation (the chain's sliders follow theirs)
    // extra: the MIDI and transport of an export (makeChain)
    function insert(ctx, key, items, target, offline, lanes, extra) {
      if (!active(items).length || !isReady(ctx, [items])) return null;
      var rec = offline ? null : live[key], ap = autoParams(items, lanes), map = ap.map(function (x) { return x.map; });
      if (rec && rec.ctx !== ctx) { rec.chain.disconnect(); rec = null; }
      if (!rec) {
        var ch;
        try { ch = makeChain(ctx, chainList(items), map, offline ? extra : null); } catch (e) { return null; }
        ch.onerror = function (m) { host.showToast(t("fx.failed", { name: nameOf(m.id) })); };
        if (!offline) ch.onsliders = function (m) { fromAudio(key, m.uid, m.v, ch); };
        if (!offline) ch.onstate = function (m) { stateFromAudio(key, m.uid, m.data, ch); };
        rec = { chain: ch, ctx: ctx, files: "" };
        if (!offline) { live[key] = rec; perfWire(key, rec); }
      } else {
        rec.chain.setChain(chainList(items));
      }
      sendSliders(rec.chain, items);
      if (!offline) sendStates(rec.chain, items);
      rec.chain.send({ type: "auto", map: map });
      var fk = JSON.stringify(active(items).map(function (x) { return [x.u, x.f || null, x.s]; }));
      if (rec.files !== fk) { rec.files = fk; sendFiles(rec.chain, items); }
      try { rec.chain.node.disconnect(); } catch (e) { /* first use */ }
      rec.chain.node.connect(target);
      return rec.chain.node;
    }
    // transport: @init runs again at each start, as in REAPER
    function setTime(tm) {
      Object.keys(live).forEach(function (k) { live[k].chain.setTime(tm); });
    }
    // the transport of one chain at a time on the audio clock (a play start, a loop jump)
    function setTimeAt(key, at, tm) { var rec = live[key]; if (rec) rec.chain.setTimeAt(at, tm); }
    // MIDI for the instrument of a chain: [[at, status, d1, d2], ...]
    function midi(key, ev) { var rec = live[key]; if (rec && ev.length) rec.chain.midi(ev); }

    // ---------- Preview: the keys and auditions on an instrument ----------
    // One chain with only the instrument of track `key`, on `out` (the
    // keyboard's bus), heard whether or not the song plays. Resolves
    // with true when it can play.
    function preview(ctx, key, out) {
      var items = chainOf(key), x = instrumentOf(items);
      if (!x || !x.on) return Promise.resolve(false);
      var one = midiOf(items).concat([x]), sig = one.map(function (y) { return y.u + y.id + (y.on ? 1 : 0); }).join();
      if (pv && pv.key === key && pv.ctx === ctx && pv.id === x.id && pv.sig === sig) {
        if (pv.out !== out) { try { pv.chain.node.disconnect(); } catch (e) {} pv.chain.node.connect(out); pv.out = out; }
        return Promise.resolve(true);
      }
      dropPreview();
      return ensure(ctx, [one]).then(function () {
        if (pv && pv.key === key && pv.id === x.id && pv.sig === sig) return true;
        var ch;
        try { ch = makeChain(ctx, chainList(one), []); } catch (e) { return false; }
        ch.onsliders = function (m) { fromAudio(key, m.uid, m.v, ch); };
        ch.onstate = function (m) { stateFromAudio(key, m.uid, m.data, ch); };
        sendSliders(ch, one);
        ch.node.connect(out);
        pv = { key: key, ctx: ctx, chain: ch, id: x.id, u: x.u, us: one.map(function (y) { return y.u; }), sig: sig, out: out };
        return true;
      }, function () { return false; });
    }
    // is effect u of track key in the preview chain (the instrument or one of its MIDI effects)?
    function inPreview(key, u) { return !!(pv && pv.key === key && pv.us.indexOf(u) >= 0); }
    function previewMidi(key, ev) { if (pv && pv.key === key) pv.chain.midi(ev); }
    function dropPreview() { if (pv) { pv.chain.disconnect(); pv = null; } }
    function disconnect() {
      Object.keys(live).forEach(function (k) { try { live[k].chain.node.disconnect(); } catch (e) { /* not connected */ } });
    }
    // drop the chains of tracks that are gone (or of another project)
    function prune(keys) {
      Object.keys(live).forEach(function (k) {
        if (keys.indexOf(k) < 0) { live[k].chain.disconnect(); delete live[k]; }
      });
    }
    // sliders an effect moved itself (an Assisted effect's Learn result):
    // saved with the track as one undo step, shown, and sent to the other
    // chain of the track (the live chain or the preview), not back to `from`
    function fromAudio(key, u, vals, from) {
      var x = chainOf(key).filter(function (y) { return y.u === u; })[0], FX = x && fxMeta(x.id);
      if (!FX || !vals) return;
      var got = [];
      FX.sliders.forEach(function (sl) {
        var v = vals[sl.i];
        if (sl.path || typeof v !== "number" || !isFinite(v) || C.fxValue(x, sl) === v) return;
        got.push([sl.i, v]);
      });
      if (!got.length) return;
      update(key, u, function (n) { got.forEach(function (g) { n.s[String(g[0])] = g[1]; }); }, host.burst("fxa" + u, { live: true }));
      var rec = live[key], vw = views[u];
      got.forEach(function (g) {
        if (rec && rec.chain !== from) rec.chain.setSlider(u, g[0], g[1]);
        if (inPreview(key, u) && pv.chain !== from) pv.chain.setSlider(u, g[0], g[1]);
        if (vw) vw.view.setSlider(g[0], g[1]);
        refreshControl(u, g[0]);
      });
    }
    // P2 (STUDIO-NULL-PARITY, NULL Bible B27): what an effect with @serialize
    // learnt from the audio (Noise Reduction's profile, Room Tone's room)
    // is kept in the item as .st, like an interface's drawn pattern, so it
    // is saved with the song and goes to REAPER; only a real change is saved
    function stateFromAudio(key, u, data, from) {
      var x = chainOf(key).filter(function (y) { return y.u === u; })[0], FX = x && fxMeta(x.id);
      if (!FX || !FX.serialize || !data || !data.length) return;
      var st = Array.prototype.slice.call(data).map(function (v) { return typeof v === "number" && isFinite(v) ? v : 0; });
      if (x.st && JSON.stringify(x.st) === JSON.stringify(st)) return;
      update(key, u, function (n) { n.st = st; }, host.burst("fxst" + u, { live: true }));
      var rec = live[key];
      if (rec && rec.chain !== from) rec.chain.setState(u, st);
      if (inPreview(key, u) && pv.chain !== from) pv.chain.setState(u, st);
    }
    // a slider moved while playing
    function liveSlider(key, u, i, v) {
      var rec = live[key];
      if (rec) rec.chain.setSlider(u, i, v);
      if (inPreview(key, u)) pv.chain.setSlider(u, i, v);
    }
    // an instrument's own state changed (its interface, undo, another device)
    function liveState(key, u, st) {
      var rec = live[key];
      if (rec) rec.chain.setState(u, st);
      if (inPreview(key, u)) pv.chain.setState(u, st);
    }

    // ---------- Edits ----------
    // key: "master", a track id or "k" + a clip id (its take FX, STUDIO-DAW D6)
    function clipOf(key) { return /^kc/.test(key) ? C.find(host.data(), "clips", key.slice(1)) : null; }
    function maxOf(key) { return /^kc/.test(key) ? C.MAX_TAKE_FX : C.MAX_FX; }
    function chainOf(key) {
      if (key === "master") { var p = host.proj(); return p ? p.fx : []; }
      if (/^kc/.test(key)) { var c = clipOf(key); return c && c.fx ? c.fx : []; }
      var tr = C.find(host.data(), "tracks", key);
      return tr ? tr.fx : [];
    }
    function nameOf(id) { var e = info(id); return e ? e.name : id; }
    function keyName(key) {
      if (key === "master") return t("f.master");
      if (/^kc/.test(key)) { var c = clipOf(key); return c && host.clipName ? host.clipName(c) : ""; }
      var tr = C.find(host.data(), "tracks", key);
      return tr ? tr.name : "";
    }
    function setChain(key, items, opts) { host.setFx(key, C.normFx(items), opts); }
    function update(key, u, fn, opts) {
      setChain(key, chainOf(key).map(function (x) {
        if (x.u !== u) return x;
        var n = { u: x.u, id: x.id, on: x.on, s: Object.assign({}, x.s) };
        if (x.f) n.f = Object.assign({}, x.f);
        if (x.sc) n.sc = x.sc;
        if (x.st) n.st = x.st.slice();
        if (x.wd != null) n.wd = x.wd;
        if (x.b) { n.b = Object.assign({}, x.b); if (x.ab) n.ab = x.ab; }
        if (x.br) n.br = Object.assign({}, x.br);     // D8
        if (x.pl) n.pl = x.pl;                        // E3
        if (x.km) n.km = Object.assign({}, x.km);
        fn(n);
        return n;
      }), opts);
    }
    // key: a track id or "master"; also used by the remote (remote.js)
    function addTo(key, id) {
      var items = chainOf(key);
      if (items.length >= maxOf(key)) { host.showToast(t("fx.max", { n: maxOf(key) })); return ""; }
      var u = C.newId("f", Math.random), it = { u: u, id: id, on: true, s: host.keyParams ? host.keyParams(id) : {} };   // D7: on the project's key
      if (isMidiFx(id)) {                     // after the other MIDI effects, above the instrument
        var at = midiOf(items).length;
        setChain(key, items.slice(0, at).concat([it], items.slice(at)));
      } else setChain(key, items.concat([it]));
      return u;
    }
    function removeFrom(key, u) {
      if (!chainOf(key).some(function (x) { return x.u === u; })) return;
      setChain(key, chainOf(key).filter(function (x) { return x.u !== u; }));
      dropView(u);
      host.undoToast(t("fx.removed"));
      render();
    }
    function moveIn(key, u, d) {
      var items = chainOf(key).slice(), i = -1;
      items.forEach(function (x, k) { if (x.u === u) i = k; });
      var j = i + d;
      if (!movable(items, i, d)) return false;   // MIDI effects, the instrument, audio effects keep their order
      var tmp = items[i]; items[i] = items[j]; items[j] = tmp;
      setChain(key, items);
      render();
      return true;
    }
    function addFx(id) {
      picking = false; query = "";
      var u = addTo(openKey, id);
      if (u) { expanded = {}; expanded[u] = true; }
      render();
    }
    function removeFx(u) { removeFrom(openKey, u); }
    function moveFx(u, d) {
      if (!moveIn(openKey, u, d)) return;
      var b = document.querySelector('#fx-list [data-u="' + u + '"] .fx-' + (d < 0 ? "up" : "down"));
      if (b && !b.disabled) b.focus();
    }
    function toggleFx(u) {
      update(openKey, u, function (n) { n.on = !n.on; });
      render();
      var b = document.querySelector('#fx-list [data-u="' + u + '"] .fx-pw');
      if (b) b.focus();
    }
    function setSlider(key, u, i, v, fromView) {
      if (!chainOf(key).some(function (x) { return x.u === u; })) return;
      update(key, u, function (n) { n.s[String(i)] = v; }, host.burst("fx" + u + "." + i, { live: true }));
      liveSlider(key, u, i, v);
      touched = { key: key, u: u, i: i };
      if (host.touched) host.touched(key, u, i, v);
      showLane();
      var vw = views[u];
      if (vw && !fromView) vw.view.setSlider(i, v);
      if (!fromView) refreshValue(u, i);
      else refreshControl(u, i);
    }
    // a file for a file slider: kept on the orOS disk next to the project's audio
    function pickFile(key, u, sl) {
      var fs = host.fsApi();
      if (!fs) { host.showToast(t("toast.noDisk")); return; }
      host.pickFiles("audio/*,.wav,.flac,.ogg,.mp3,.m4a", false).then(function (files) {
        var f = files && files[0];
        if (!f) return;
        if (f.size > 20 * 1024 * 1024) { host.showToast(t("toast.tooBig20", { name: f.name })); return; }
        return f.arrayBuffer().then(host.decode).then(function (buf) {
          var path = C.fxFilePath(C.newId("s", Math.random), f.name, C.extOf(f.name, f.type));
          return Promise.resolve(fs.writeBlob(path, f)).then(function () {
            fileBufs[path] = buf;
            var cur = chainOf(key).filter(function (x) { return x.u === u; })[0];
            var v = (cur ? Math.abs(C.fxValue(cur, sl)) : 0) % 1000 + 1;
            update(key, u, function (n) {
              n.f = Object.assign({}, n.f || {}); n.f[String(sl.i)] = path;
              n.s[String(sl.i)] = v;
              // Convolution: picking a file means using it
              FXsrcFile(n, sl);
            });
            var rec = live[key];
            if (rec) { rec.files = ""; sendFiles(rec.chain, chainOf(key)); }
            render();
          });
        }, function () { host.showToast(t("toast.badFile", { name: f.name })); });
      });
    }
    // an enum slider whose last choice names the file ("IR File") switches to it
    function FXsrcFile(n, fileSl) {
      var FX = fxMeta(n.id);
      if (!FX) return;
      FX.sliders.forEach(function (sl) {
        if (sl.enums && sl.i !== fileSl.i && /file/i.test(sl.enums[sl.enums.length - 1] || "")) n.s[String(sl.i)] = sl.max;
      });
    }

    // ---------- Dialog ----------
    function open(key) {
      openKey = key;
      picking = false; query = "";
      $("fx-dlg").setAttribute("data-key", key);
      var ok = function () {
        var ids = chainOf(key).map(function (x) { return x.id; }).filter(function (id) { return info(id); });
        return Promise.all(ids.map(function (id) { return needPage(id).catch(function () { return null; }); }));
      };
      render();
      host.showDlg("fx-dlg");
      loadCatalog().then(ok).then(function () { if (openKey === key) render(); }, function () {
        if (openKey === key) { $("fx-status").textContent = t("fx.noCatalog"); }
      });
      startLoop();
    }
    function close() {
      Object.keys(views).forEach(dropView);
      openKey = "";
      cancelAnimationFrame(raf); raf = 0;
    }
    function $(id) { return document.getElementById(id); }

    function render() {
      if (!openKey) return;
      var key = openKey, items = chainOf(key);
      if (key !== "master" && !(/^kc/.test(key) ? clipOf(key) : C.find(host.data(), "tracks", key))) { host.hideDlg("fx-dlg"); return; }
      $("fx-title").textContent = t("fx.title", { name: keyName(key) });
      var list = $("fx-list");
      // keep canvases that stay (their views keep state)
      var keepCanvas = {};
      Object.keys(views).forEach(function (u) { keepCanvas[u] = views[u].canvas; });
      list.innerHTML = "";
      var seen = {};
      items.forEach(function (x, k) {
        seen[x.u] = true;
        list.appendChild(slotEl(key, x, k, items.length, keepCanvas[x.u]));
      });
      Object.keys(views).forEach(function (u) { if (!seen[u] || !expanded[u]) dropView(u); });
      $("fx-empty").hidden = items.length > 0;
      var add = $("fx-add");
      add.disabled = items.length >= maxOf(key) || !catalog;
      add.setAttribute("aria-expanded", picking ? "true" : "false");
      $("fx-status").textContent = items.length >= maxOf(key) ? t("fx.max", { n: maxOf(key) }) : "";
      renderPicker();
      chainBar();
    }

    // D8: a plugin of this computer through orOS Bridge: its name, its window
    function brSlotEl(key, x, k) {
      var li = el("li", "fx-slot fx-br" + (x.on ? "" : " off"));
      li.setAttribute("data-u", x.u);
      var head = el("div", "fx-head"), all = chainOf(key);
      var pw = el("button", "fx-pw" + (x.on ? " on" : ""));
      pw.type = "button";
      pw.setAttribute("aria-pressed", x.on ? "true" : "false");
      setLabel(pw, t("fx.on") + ": " + x.br.n);
      pw.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 3v8"/><path d="M6.3 7.5a8 8 0 1 0 11.4 0"/></svg>';
      pw.addEventListener("click", function () { toggleFx(x.u); });
      head.appendChild(pw);
      var nm = el("span", "fx-name");
      nm.appendChild(el("span", "fx-label", x.br.n));
      nm.appendChild(el("span", "fx-cat", t("fx.brCat")));
      head.appendChild(nm);
      var win = el("button", "chip small fx-brwin", t("fx.brWin"));
      win.type = "button";
      setLabel(win, t("fx.brWin") + ": " + x.br.n);
      win.addEventListener("click", function () { if (host.brWindow) host.brWindow(key, x.u); });
      head.appendChild(win);
      head.appendChild(iconBtn("fx-up", "M6 15l6-6 6 6", t("btn.up") + ": " + x.br.n, !movable(all, k, -1), function () { moveFx(x.u, -1); }));
      head.appendChild(iconBtn("fx-down", "M6 9l6 6 6-6", t("btn.down") + ": " + x.br.n, !movable(all, k, 1), function () { moveFx(x.u, 1); }));
      head.appendChild(iconBtn("fx-del", "M6 6l12 12M18 6L6 18", t("fx.remove") + ": " + x.br.n, false, function () { removeFx(x.u); }));
      li.appendChild(head);
      var st = host.brState ? host.brState(key, x.u) : "";
      if (st) li.appendChild(el("p", "hint small fx-brst", st));
      return li;
    }
    function slotEl(key, x, k, n, canvas) {
      if (x.id === C.BRIDGE_FX && x.br) return brSlotEl(key, x, k);
      var e = info(x.id), FX = fxMeta(x.id), isOpen = !!expanded[x.u];
      var all = chainOf(key), parOk = k > 0 && canPar(x) && canPar(all[k - 1]);
      var li = el("li", "fx-slot" + (x.on ? "" : " off") + (e ? "" : " unknown") + (parOk && x.pl ? " par" : ""));
      li.setAttribute("data-u", x.u);
      var head = el("div", "fx-head");
      var pw = el("button", "fx-pw" + (x.on ? " on" : ""));
      pw.type = "button";
      pw.setAttribute("aria-pressed", x.on ? "true" : "false");
      setLabel(pw, t("fx.on") + ": " + nameOf(x.id));
      pw.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 3v8"/><path d="M6.3 7.5a8 8 0 1 0 11.4 0"/></svg>';
      pw.addEventListener("click", function () { toggleFx(x.u); });
      head.appendChild(pw);
      var nm = el("button", "fx-name");
      nm.type = "button";
      nm.setAttribute("aria-expanded", isOpen ? "true" : "false");
      nm.appendChild(el("span", "fx-label", e ? e.name : t("fx.unknown", { id: x.id })));
      if (e) nm.appendChild(el("span", "fx-cat", catName(e.category)));
      nm.addEventListener("click", function () {
        expanded[x.u] = !expanded[x.u];
        render();
        var f = document.querySelector('#fx-list [data-u="' + x.u + '"] .fx-name');
        if (f) f.focus();
      });
      head.appendChild(nm);
      if (parOk) head.appendChild(parBtn(key, x));
      head.appendChild(iconBtn("fx-up", "M6 15l6-6 6 6", t("btn.up") + ": " + nameOf(x.id), !movable(all, k, -1), function () { moveFx(x.u, -1); }));
      head.appendChild(iconBtn("fx-down", "M6 9l6 6 6-6", t("btn.down") + ": " + nameOf(x.id), !movable(all, k, 1), function () { moveFx(x.u, 1); }));
      head.appendChild(iconBtn("fx-del", "M6 6l12 12M18 6L6 18", t("fx.remove") + ": " + nameOf(x.id), false, function () { removeFx(x.u); }));
      li.appendChild(head);
      if (!isOpen) return li;
      var body = el("div", "fx-body");
      if (!e) { body.appendChild(el("p", "hint small", t("fx.unknownHint"))); li.appendChild(body); return li; }
      if (!FX) {
        body.appendChild(el("p", "hint small", t("clip.loading")));
        needPage(x.id).then(function () { if (openKey === key) render(); }, function () {});
        li.appendChild(body);
        return li;
      }
      if (e.ins > 2 || canPar(x)) body.appendChild(keyEl(key, x, FX, e.ins > 2));
      if (!isInstrument(x.id) && !isMidiFx(x.id)) body.appendChild(mixEl(key, x, FX));
      if (FX.gfx) {
        var cv = canvas || el("canvas", "fx-gfx");
        cv.style.aspectRatio = FX.gfx.w + " / " + FX.gfx.h;
        cv.setAttribute("role", "img");
        setLabel(cv, t("fx.gfx", { name: e.name }));
        body.appendChild(cv);
        ensureView(key, x, FX, cv);
      }
      var ctl = el("details", "fx-ctl");
      ctl.open = !FX.gfx;
      ctl.appendChild(el("summary", "", t("fx.controls")));
      FX.sliders.forEach(function (sl) { ctl.appendChild(sliderEl(key, x, sl)); });
      body.appendChild(ctl);
      li.appendChild(body);
      return li;
    }
    // STUDIO-DAW D3: wet/dry mix, A/B compare, the delay it adds
    function mixEl(key, x, FX) {
      var row = el("div", "fx-row fx-mix"), id = "fx-" + x.u + "-wd", lab = el("label", "field");
      lab.htmlFor = id;
      var wd = x.wd != null ? x.wd : 100, out = el("output", "", wd + " %");
      lab.appendChild(el("span", "", t("fx.mix") + " "));
      lab.appendChild(out);
      row.appendChild(lab);
      var r = el("input", "");
      r.type = "range"; r.min = "0"; r.max = "100"; r.step = "1"; r.value = String(wd); r.id = id;
      r.addEventListener("input", function () {
        var v = parseInt(r.value, 10);
        out.textContent = v + " %";
        update(key, x.u, function (n) { if (v >= 100) delete n.wd; else n.wd = v; }, host.burst("fxwd" + x.u, { live: true }));
        var rec = live[key];
        if (rec) rec.chain.send({ type: "mix", uid: x.u, v: v / 100 });
      });
      row.appendChild(r);
      var ab = el("button", "chip small fx-ab" + (x.ab ? " on" : ""), x.ab ? t("fx.abB") : t("fx.abA"));
      ab.type = "button";
      ab.setAttribute("aria-pressed", x.ab ? "true" : "false");
      setLabel(ab, t("fx.ab"));
      ab.addEventListener("click", function () { swapAB(key, x.u); });
      row.appendChild(ab);
      var sr = (host.audio() && host.audio().sampleRate) || 48000, lat = latencyOf(x, sr);
      if (lat > 0) row.appendChild(el("span", "hint small fx-lat", t("fx.latency", { n: host.numTxt(lat * 1000 / sr, 1) })));
      return row;
    }
    // A/B: the settings that play and the other ones trade places
    // (the first press keeps a copy of the current ones as the other)
    function swapAB(key, u) {
      var it = chainOf(key).filter(function (y) { return y.u === u; })[0], meta = it && fxMeta(it.id);
      update(key, u, function (n) {
        // every slider written out, so A and B are whole settings (defaults included)
        if (meta) meta.sliders.forEach(function (sl) { if (!sl.path && n.s[String(sl.i)] === undefined) n.s[String(sl.i)] = C.fxValue(it, sl); });
        var other = n.b ? Object.assign({}, n.b) : Object.assign({}, n.s);
        n.b = Object.assign({}, n.s);
        n.s = other;
        if (n.ab) delete n.ab; else n.ab = 1;
      });
      var x = chainOf(key).filter(function (y) { return y.u === u; })[0], rec = live[key];
      if (x && rec) sendSliders(rec.chain, [x]);
      if (x && views[u]) { var FX = fxMeta(x.id); if (FX) FX.sliders.forEach(function (sl) { if (!sl.path) views[u].view.setSlider(sl.i, C.fxValue(x, sl)); }); }
      render();
    }
    // STUDIO-DAW E3: parallel with the effect before it
    function parBtn(key, x) {
      var b = el("button", "chip small fx-par" + (x.pl ? " on" : ""), "∥");
      b.type = "button";
      b.setAttribute("aria-pressed", x.pl ? "true" : "false");
      setLabel(b, t("fx.par") + ": " + nameOf(x.id));
      b.title = t("fx.parHint");
      b.addEventListener("click", function () {
        update(key, x.u, function (n) { if (n.pl) delete n.pl; else n.pl = 1; });
        render();
        var f = document.querySelector('#fx-list [data-u="' + x.u + '"] .fx-par'); if (f) f.focus();
      });
      return b;
    }
    // Sidechain: which track this effect listens to. Tracks that already
    // listen to this one (directly or through others) are left out: a loop.
    // pins: the effect has key pins of its own; any effect can also have
    // one slider follow the key's level (E3)
    function keyEl(key, x, FX, pins) {
      var id = "fx-" + x.u + "-key", row = el("div", "fx-row fx-key"), lab = el("label", "field");
      lab.htmlFor = id;
      lab.appendChild(el("span", "", t("fx.key")));
      row.appendChild(lab);
      var sel = el("select", ""), none = el("option", "", t("fx.keyNone"));
      sel.id = id; none.value = ""; sel.appendChild(none);
      var trs = C.tracksOf(host.data(), host.proj() ? host.proj().id : "");
      trs.forEach(function (tr) {
        if (key !== "master" && (tr.id === key || C.keyLoops(trs, key, tr.id))) return;
        var o = el("option", "", tr.name || t("track.default", { n: "" }));
        o.value = tr.id;
        sel.appendChild(o);
      });
      sel.value = x.sc || "";
      if (sel.value !== (x.sc || "")) sel.value = "";
      sel.addEventListener("change", function () {
        var v = sel.value;
        update(key, x.u, function (n) { if (v) n.sc = v; else delete n.sc; });
        render();
        var f = $(id); if (f) f.focus();
      });
      row.appendChild(sel);
      row.appendChild(el("p", "hint small", t("fx.keyHint")));
      if (x.sc && sel.value) row.appendChild(followEl(key, x, FX, pins));
      return row;
    }
    // the key follower: which slider, how far (depth), how fast (attack, release)
    function followEl(key, x, FX, pins) {
      var box = el("div", "fx-follow"), id = "fx-" + x.u + "-km", lab = el("label", "field");
      lab.htmlFor = id;
      lab.appendChild(el("span", "", t(pins ? "fx.kmAlso" : "fx.km")));
      box.appendChild(lab);
      var sel = el("select", ""), none = el("option", "", t("fx.kmNone"));
      sel.id = id; none.value = ""; sel.appendChild(none);
      FX.sliders.forEach(function (sl) {
        if (sl.path) return;
        var o = el("option", "", sl.name || String(sl.i));
        o.value = String(sl.i);
        sel.appendChild(o);
      });
      var km = x.km || null;
      sel.value = km ? String(km.i) : "";
      if (sel.value !== (km ? String(km.i) : "")) sel.value = "";
      sel.addEventListener("change", function () {
        var v = parseInt(sel.value, 10);
        update(key, x.u, function (n) {
          if (v > 0) n.km = Object.assign({ d: -50, a: C.KM_ATTACK, r: C.KM_RELEASE }, n.km || {}, { i: v });
          else delete n.km;
        });
        render();
        var f = $(id); if (f) f.focus();
      });
      box.appendChild(sel);
      if (!pins && !km) box.appendChild(el("p", "hint small", t("fx.kmHint")));
      if (!km || !sel.value) return box;
      [["d", -100, 100, 1, "fx.kmDepth", " %"], ["a", 0, 500, 1, "fx.kmAttack", " ms"], ["r", 1, 5000, 1, "fx.kmRelease", " ms"]].forEach(function (q) {
        var rid = id + "-" + q[0], line = el("div", "fx-km-row"), rl = el("label", "field");
        rl.htmlFor = rid;
        var out = el("output", "", km[q[0]] + q[5]);
        rl.appendChild(el("span", "", t(q[4]) + " "));
        rl.appendChild(out);
        var r = el("input", "");
        r.type = "range"; r.min = String(q[1]); r.max = String(q[2]); r.step = String(q[3]); r.value = String(km[q[0]]); r.id = rid;
        r.addEventListener("input", function () {
          var v = parseInt(r.value, 10);
          if (q[0] === "d" && v === 0) v = r.valueAsNumber >= 0 ? 1 : -1;       // 0 would turn it off
          out.textContent = v + q[5];
          update(key, x.u, function (n) { if (n.km) n.km[q[0]] = v; }, host.burst("fxkm" + x.u + q[0], { live: true }));
          var rec = live[key];
          if (rec) rec.chain.setChain(chainList(chainOf(key)));        // heard at once, while it plays
        });
        line.appendChild(rl);
        line.appendChild(r);
        box.appendChild(line);
      });
      return box;
    }
    function iconBtn(cls, path, label, disabled, fn) {
      var b = el("button", "icon-btn small " + cls);
      b.type = "button";
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
      setLabel(b, label);
      b.disabled = disabled;
      b.addEventListener("click", fn);
      return b;
    }
    function catName(c) {
      return c === "One Slider" ? t("fx.cat1") : c === "Essentials" ? t("fx.cat2") : c === "Advanced" ? t("fx.cat3") : c === "Assisted" ? t("fx.catAssist") : c === "MIDI" ? t("fx.catMidi") : c === "Instruments" ? t("fx.catInst") : c;
    }
    function decimals(sl) {
      if (sl.inc >= 1 || !(sl.inc > 0)) return sl.inc > 0 ? 0 : 2;
      var s = String(sl.inc), i = s.indexOf(".");
      return i < 0 ? 0 : Math.min(4, s.length - i - 1);
    }
    function valueText(sl, v) {
      if (sl.enums) return sl.enums[Math.round(v - sl.min)] != null ? sl.enums[Math.round(v - sl.min)] : String(v);
      return host.numTxt(v, decimals(sl));
    }
    function sliderEl(key, x, sl) {
      var v = C.fxValue(x, sl), id = "fx-" + x.u + "-" + sl.i, row = el("div", "fx-row");
      row.setAttribute("data-i", String(sl.i));
      var lab = el("label", "field");
      lab.htmlFor = id;
      lab.appendChild(el("span", "", sl.name || ("Slider " + sl.i)));
      if (sl.path) {
        var fname = x.f && x.f[sl.i] ? x.f[sl.i].replace(/^.*\//, "") : t("fx.noFile");
        lab.appendChild(el("output", "", fname));
        row.appendChild(lab);
        // P4: a Sample Keys set comes from the track's sound (its instrument), not from a file picked here
        if (/null_jsfx_keys/.test(sl.path)) return row;
        var b = el("button", "chip", t("fx.chooseFile"));
        b.type = "button"; b.id = id;
        b.addEventListener("click", function () { pickFile(key, x.u, sl); });
        row.appendChild(b);
        return row;
      }
      var out = el("output", "", valueText(sl, v));
      lab.appendChild(out);
      row.appendChild(lab);
      if (sl.enums) {
        var sel = el("select", "");
        sel.id = id;
        sl.enums.forEach(function (name, k) { var o = el("option", "", name); o.value = String(sl.min + k); sel.appendChild(o); });
        sel.value = String(Math.round(v));
        sel.addEventListener("change", function () { setSlider(key, x.u, sl.i, parseFloat(sel.value)); });
        row.appendChild(sel);
        if (C.tuningSlider(fxMeta(x.id)) === sl) row.appendChild(tuningEl(sl, v));    // TUN-SONG
      } else {
        var r = el("input", "");
        r.type = "range"; r.id = id; r.min = "0"; r.max = String(C.POS_STEPS); r.step = "1";
        r.value = String(Math.round(C.sliderToPos(sl, v) * C.POS_STEPS));
        r.setAttribute("aria-valuetext", valueText(sl, v));
        r.addEventListener("input", function () {
          setSlider(key, x.u, sl.i, C.sliderFromPos(sl, parseInt(r.value, 10) / C.POS_STEPS));
        });
        r.addEventListener("dblclick", function () { setSlider(key, x.u, sl.i, sl.def); refreshControl(x.u, sl.i); });
        row.appendChild(r);
      }
      return row;
    }
    // TUN-SONG: Tuning on User 1-8 plays the song's Scala file of that slot
    // (project.tu, core.js scalaParse; REAPER: Data/null_jsfx_tuning)
    function tuningEl(sl, v) {
      var box = el("div", "fx-tun"), slot = C.tuningSlot(sl, v);
      box.setAttribute("data-slot", String(slot));
      box.hidden = !slot;
      if (!slot) return box;
      var p = host.proj(), txt = p && p.tu ? p.tu[String(slot)] : null, r = txt ? C.scalaParse(txt) : null;
      box.appendChild(el("output", "", r && r.ok ? t("fx.tunHas", { n: slot, name: r.desc || ("User " + slot) }) : t("fx.tunNone", { n: slot })));
      var b = el("button", "chip", t("fx.tunLoad"));
      b.type = "button";
      b.addEventListener("click", function () { pickTuning(slot); });
      box.appendChild(b);
      if (txt) {
        var d = el("button", "chip", t("fx.tunDrop"));
        d.type = "button";
        d.addEventListener("click", function () { setTuning(slot, null); });
        box.appendChild(d);
      }
      return box;
    }
    function setTuning(slot, text) {
      var p = host.proj();
      if (!p || !host.setTunings) return;
      var tu = Object.assign({}, p.tu || {});
      if (text) tu[String(slot)] = text; else delete tu[String(slot)];
      host.setTunings(Object.keys(tu).length ? tu : null);
      // the chains playing now take the new texts (the instruments run @init again)
      Object.keys(live).forEach(function (k) { try { live[k].chain.setChain(chainList(chainOf(k))); } catch (e) { /* gone */ } });
      if (pv) {
        var its = chainOf(pv.key), ins = instrumentOf(its);
        if (ins) try { pv.chain.setChain(chainList(midiOf(its).concat([ins]))); } catch (e) { /* gone */ }
      }
      render();
    }
    function pickTuning(slot) {
      host.pickFiles(".scl,.txt,text/plain", false).then(function (files) {
        var f = files && files[0];
        if (!f) return;
        if (f.size > 64 * 1024) { host.showToast(t("fx.tunBad", { name: f.name })); return; }
        return f.text().then(function (txt) {
          var r = C.scalaParse(txt);
          if (!r.ok) { host.showToast(t(r.why === "notes" ? "fx.tun12" : "fx.tunBad", { name: f.name })); return; }
          setTuning(slot, r.text);
          host.showToast(t("fx.tunSet", { n: slot, name: r.desc || f.name }));
        });
      }).catch(function () { host.showToast(t("fx.tunBad", { name: "" })); });
    }
    function rowOf(u, i) { return document.querySelector('#fx-list [data-u="' + u + '"] .fx-row[data-i="' + i + '"]'); }
    function itemOf(u) { return chainOf(openKey).filter(function (x) { return x.u === u; })[0]; }
    function slOf(u, i) {
      var x = itemOf(u), FX = x && fxMeta(x.id);
      return FX ? FX.sliders.filter(function (s) { return s.i === i; })[0] : null;
    }
    // the text next to a control (the control itself is moving)
    function refreshValue(u, i) {
      if (!openKey) return;
      var row = rowOf(u, i), sl = slOf(u, i), x = itemOf(u);
      if (!row || !sl || !x) return;
      var v = C.fxValue(x, sl), out = row.querySelector("output"), r = row.querySelector("input[type=range]");
      if (out) out.textContent = valueText(sl, v);
      if (r) r.setAttribute("aria-valuetext", valueText(sl, v));
      var tb = row.querySelector(".fx-tun");
      if (tb && String(C.tuningSlot(sl, v)) !== tb.getAttribute("data-slot")) {
        row.replaceChild(tuningEl(sl, v), tb);
        // moved on the plugin's own panel to a User slot the song has no file for: say where it goes
        var ns = C.tuningSlot(sl, v), pj = host.proj();
        if (ns && !(pj && pj.tu && pj.tu[String(ns)])) host.showToast(t("fx.tunNone", { n: ns }) + " " + t("fx.tunWhere"));
      }
    }
    // the interface moved a slider: move its control too
    function refreshControl(u, i) {
      if (!openKey) return;
      var row = rowOf(u, i), sl = slOf(u, i), x = itemOf(u);
      if (!row || !sl || !x) return;
      var v = C.fxValue(x, sl), r = row.querySelector("input[type=range]"), s = row.querySelector("select");
      if (r && document.activeElement !== r) r.value = String(Math.round(C.sliderToPos(sl, v) * C.POS_STEPS));
      if (s) s.value = String(Math.round(v));
      refreshValue(u, i);
    }

    // ---------- Picker ----------
    function renderPicker() {
      var box = $("fx-pick");
      box.hidden = !picking;
      if (!picking) return;
      var host2 = $("fx-cats");
      host2.innerHTML = "";
      if (!catalog) { host2.appendChild(el("p", "hint small", t("clip.loading"))); return; }
      var q = query.trim().toLowerCase(), any = false;
      // MIDI effects only where there is an instrument to play
      cats(instrumentOf(chainOf(openKey))).forEach(function (cat) {
        var list = catalog.filter(function (e) {
          return e.category === cat && (!q || (e.name + " " + (e.tags || "")).toLowerCase().indexOf(q) >= 0);
        });
        if (!list.length) return;
        any = true;
        host2.appendChild(el("h3", "", catName(cat)));
        var ul = el("ul", "fx-picks");
        list.forEach(function (e) {
          var li = el("li", ""), b = el("button", "chip", e.name);
          b.type = "button";
          if (e.gfx) b.classList.add("has-gfx");
          setLabel(b, t("fx.add") + ": " + e.name);
          b.addEventListener("click", function () { addFx(e.id); });
          li.appendChild(b); ul.appendChild(li);
        });
        host2.appendChild(ul);
      });
      if (!any) host2.appendChild(el("p", "hint small", t("fx.none")));
    }
    function cats(withInst) { return ["One Slider", "Essentials", "Advanced", "Assisted"].concat(withInst ? ["MIDI"] : []); }
    function togglePicker() {
      picking = !picking;
      render();
      if (picking) { var s = $("fx-search"); s.value = query; s.focus(); }
    }

    // ---------- Interfaces (GFX) ----------
    function ensureView(key, x, FX, canvas) {
      var vw = views[x.u];
      if (vw && vw.canvas === canvas && vw.id === x.id) {
        // undo, redo or another device may have moved sliders
        FX.sliders.forEach(function (sl) {
          var v = C.fxValue(x, sl);
          if (!sl.path && vw.view.fx.inst.getSlider(sl.i) !== v) vw.view.setSlider(sl.i, v);
        });
        if (x.st && JSON.stringify(x.st) !== vw.view.lastState) vw.view.setState(x.st);
        return;
      }
      if (vw) dropView(x.u);
      var a = host.audio(), sr = a ? a.sampleRate : 48000;
      var view;
      try {
        view = new window.NULLGfx.View(FX, canvas, {
          srate: sr, sliders: sliders(FX, x, false), state: x.st || null,
          onSlider: function (i, v) { setSlider(key, x.u, i, v, true); }
        });
      } catch (e) { return; }
      views[x.u] = { view: view, canvas: canvas, id: x.id, key: key, busy: false, last: 0 };
    }
    // what an interface shares with its audio in REAPER: variables it sets
    // for the audio (a voice to hear) and the plugin's own state (a drawn
    // pattern, saved with the track and sent to the audio)
    function shared(vw, u) {
      var pk = vw.view.takePokes ? vw.view.takePokes() : null;
      if (pk) {
        var rec = live[vw.key];
        if (rec && host.isPlaying()) rec.chain.setVars(u, pk);
        else {
          var a = host.audio();
          if (a) preview(a, vw.key, host.previewOut(a)).then(function (ok) { if (ok && pv) pv.chain.setVars(u, pk); });
        }
      }
      var st = vw.view.takeState ? vw.view.takeState() : null;
      if (st) {
        update(vw.key, u, function (n) { n.st = st; }, host.burst("fxst" + u, { live: true }));
        liveState(vw.key, u, st);
      }
    }
    function dropView(u) {
      var vw = views[u];
      if (!vw) return;
      try { vw.view.destroy(); } catch (e) { /* gone */ }
      delete views[u];
    }
    function startLoop() {
      if (raf) return;
      var frame = function () {
        raf = 0;
        if (!openKey) return;
        var now = Date.now();
        Object.keys(views).forEach(function (u) {
          var vw = views[u], rec = live[vw.key];
          if (rec && host.isPlaying() && !vw.busy && now - vw.last >= PEEK_MS) {
            vw.busy = true; vw.last = now;
            rec.chain.peek(u).then(function (m) { vw.busy = false; if (views[u] === vw) vw.view.setLive(m); });
          }
          try { vw.view.draw(); } catch (e) { /* a drawing error must not stop the others */ }
          shared(vw, u);
        });
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }

    // ---------- Chains (STUDIO-DAW D3/D4) ----------
    var touched = null, CLIP_KEY = "oros-studio-fxclip";
    // the last slider moved in this window: one click makes its lane (tracks only)
    function showLane() {
      var b = $("fx-lane");
      if (!b) return;
      var x = touched && touched.key === openKey && /^t/.test(openKey) ? chainOf(openKey).filter(function (y) { return y.u === touched.u; })[0] : null;
      var FX = x && fxMeta(x.id), sl = FX && FX.sliders.filter(function (q) { return q.i === touched.i; })[0];
      b.hidden = !sl;
      if (sl) b.textContent = t("fx.lane", { name: nameOf(x.id) + ": " + (sl.name || "Slider " + sl.i) });
    }
    // items of another chain made fit for `key`: fresh slots, no instrument where none can play
    function fitChain(key, items) {
      var list = C.normFx(items.map(function (x) { return Object.assign({}, x, { u: C.newId("f", Math.random) }); }), maxOf(key));
      if (key === "master" || /^kc/.test(key)) list = list.filter(function (x) { return !isInstrument(x.id) && !isMidiFx(x.id); });
      list.forEach(function (x) { delete x.sc; });
      return list;
    }
    function bypassAll() {
      var items = chainOf(openKey), any = items.some(function (x) { return x.on; });
      setChain(openKey, items.map(function (x) { return Object.assign({}, x, { on: !any }); }));
      render();
    }
    function copyChain() {
      var items = chainOf(openKey);
      if (!items.length) { host.showToast(t("fx.emptyChain")); return; }
      try { localStorage.setItem(CLIP_KEY, JSON.stringify(items)); } catch (e) {}
      host.showToast(t("fx.copied", { n: items.length }));
      render();
    }
    function clipChain() { try { var v = JSON.parse(localStorage.getItem(CLIP_KEY) || "null"); return Array.isArray(v) ? v : null; } catch (e) { return null; } }
    function useChain(items, name) {
      var list = fitChain(openKey, items);
      if (!list.length) { host.showToast(t("fx.emptyChain")); return; }
      setChain(openKey, list);
      host.undoToast(t("fx.pasted", { name: name || keyName(openKey) }));
      render();
    }
    function saveChain() {
      var items = chainOf(openKey);
      if (!items.length) { host.showToast(t("fx.emptyChain")); return; }
      var name = keyName(openKey) || "chain";
      var body = JSON.stringify({ format: "orosfxchain", v: 1, name: name, fx: items.map(function (x) { var y = Object.assign({}, x); delete y.u; delete y.sc; delete y.f; return y; }) }, null, 1);
      host.saveFile(new Blob([body], { type: "application/json" }), name + ".orosfxchain", "application/json", t("fx.chainFile"), ".orosfxchain");
    }
    function loadChain() {
      var key = openKey;
      host.pickFiles(".orosfxchain,application/json", false).then(function (files) {
        var f = files && files[0];
        if (!f) return;
        if (f.size > 1024 * 1024) { host.showToast(t("fx.badChain")); return; }
        return f.text().then(function (txt) {
          var j = null;
          try { j = JSON.parse(txt); } catch (e) {}
          if (!j || j.format !== "orosfxchain" || !Array.isArray(j.fx)) { host.showToast(t("fx.badChain")); return; }
          if (openKey !== key) return;
          useChain(j.fx.map(function (x) { return Object.assign({}, x, { u: "fload000" }); }), typeof j.name === "string" ? j.name.slice(0, 80) : "");
        });
      }, function () {});
    }
    function chainBar() {
      var items = chainOf(openKey), cp = clipChain();
      $("fx-allbp").textContent = items.some(function (x) { return x.on; }) ? t("fx.allOff") : t("fx.allOn");
      $("fx-allbp").disabled = !items.length;
      $("fx-copy").disabled = !items.length;
      $("fx-save").disabled = !items.length;
      $("fx-paste").disabled = !(cp && cp.length);
      showLane();
    }

    function wire() {
      $("fx-allbp").addEventListener("click", bypassAll);
      $("fx-copy").addEventListener("click", copyChain);
      $("fx-paste").addEventListener("click", function () { var cp = clipChain(); if (cp) useChain(cp, ""); });
      $("fx-save").addEventListener("click", saveChain);
      $("fx-load").addEventListener("click", loadChain);
      $("fx-lane").addEventListener("click", function () {
        if (!touched || touched.key !== openKey) return;
        host.armLane(touched.key, touched.u, touched.i);
      });
      $("fx-close").addEventListener("click", function () { host.hideDlg("fx-dlg"); });
      $("fx-dlg").addEventListener("close", close);
      $("fx-add").addEventListener("click", togglePicker);
      $("fx-search").addEventListener("input", function () { query = $("fx-search").value; renderPicker(); });
      $("fx-search").addEventListener("keydown", function (e) { if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); query = ""; $("fx-search").value = ""; renderPicker(); } });
    }

    return {
      wire: wire, open: open, render: render, loadCatalog: loadCatalog, keepOffline: keepOffline,
      ensure: ensure, preparePage: preparePage, isReady: isReady, insert: insert, setTime: setTime, disconnect: disconnect, prune: prune,
      chainLatency: chainLatency, active: active, nameOf: nameOf, isOpen: function () { return !!openKey; }, perf: perf,
      setTimeAt: setTimeAt, midi: midi, preview: preview, previewMidi: previewMidi, dropPreview: dropPreview,
      instruments: function () { return instCat; }, isInstrument: isInstrument, instrumentOf: instrumentOf, withInstrument: withInstrument,
      isMidiFx: isMidiFx, movable: movable, cats: cats, addTo: addTo, maxOf: maxOf,
      keyInputs: keyInputs, autoParams: autoParams, hasKey: hasKey,
      // automatable sliders of a chain: [{ k: lane key, u, sl, name }] (loads what it needs, then onReady)
      params: function (items, onReady) {
        var out = [], wait = [];
        (items || []).forEach(function (x) {
          if (!known(x)) return;
          var FX = fxMeta(x.id);
          if (!FX) { wait.push(needPage(x.id)); return; }
          FX.sliders.forEach(function (sl) {
            if (!sl.path) out.push({ k: C.fxLaneKey(x.u, sl.i), u: x.u, sl: sl, name: nameOf(x.id) + ": " + (sl.name || ("Slider " + sl.i)) });
          });
        });
        if (wait.length && onReady) Promise.all(wait).then(onReady, function () {});
        return out;
      },
      // for the remote (remote.js): the same edits the dialog makes, by chain key
      catalog: function () { return catalog; }, meta: needPage, fxMeta: fxMeta, chainOf: chainOf, catName: catName, valueText: valueText,
      setSlider: function (key, u, i, v) { setSlider(key, u, i, v, false); }, addTo: function (key, id) { var u = addTo(key, id); render(); return u; },
      removeFrom: removeFrom, moveIn: moveIn,
      peek: function (key, u) { var rec = live[key]; return rec && host.isPlaying() ? rec.chain.peek(u) : Promise.resolve(null); },
      count: function (items) { return (items || []).filter(function (x) { return x.on; }).length; }
    };
  };
})();
