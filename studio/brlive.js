// ============================================================
// orOS Studio — brlive.js (STUDIO-DAW D8)
// A plugin of this computer (VST3, CLAP) live in a track's chain,
// through orOS Bridge: Studio renders ahead ("look-ahead in the
// browser", Chris 2026-12-06). The track's sound up to the slot is
// rendered on the page (StudioLive host.input: clips, take effects and
// the effects above the slot, or the notes for an instrument), sent to
// the bridge a block at a time a little before it is heard, and what
// comes back plays into the rest of the chain (host.place). So the
// chain keeps its order, and a change in the plugin's window is heard
// about LEAD seconds later. Export renders the same way, whole
// (renderRange).
//   window.StudioBrLive(host) → { sig, prime, start, pump, stop, renderRange,
//     window, state, saveAll, closeAll, active }
// host: bridge() → StudioBridge (connected), tracks(), input(tr, k, a, b, sr) →
// Promise<[L, R]>, notes(tr) → [[on, off, pitch, velocity]] (seconds),
// place(tid, chans, when, sr), readState(u) / writeState(u, b64) → Promise,
// ver() (changes when the song changes), toast(text), t(key, vars).
// ============================================================
(function (root) {
  "use strict";

  var BLOCK = 2048;          // frames a render (about 43 ms at 48 kHz)
  var LEAD = 0.3;            // seconds rendered ahead of the sound
  var FLIGHT = 4;            // blocks in flight a plugin
  var WIN = 8;               // seconds of the track's input rendered at a time
  var PRE = 1;               // seconds before a window, so the effects above the slot have their tails

  function StudioBrLive(host) {
    var handles = {};        // slot u → { h, sr, p, latency, instrument, opening }
    var streams = {};        // track id → stream (while playing)
    var gen = 0;

    // the tracks with a live slot: [{ tr, k, x }]
    function slots() {
      var out = [];
      host.tracks().forEach(function (tr) {
        var b = root.StudioCore.bridgeSlot(tr.fx);
        if (b) out.push({ tr: tr, k: b.k, x: b.x });
      });
      return out;
    }
    // what decides the live graph: which tracks have which plugin where
    function sig() { return slots().map(function (s) { return s.tr.id + ":" + s.k + ":" + s.x.u + ":" + s.x.br.p; }).join("|"); }

    // one open plugin per slot and rate, with the slot's saved sound
    function handle(x, sr) {
      var BR = host.bridge(), cur = handles[x.u];
      if (!BR) return Promise.reject(new Error("bridge"));
      if (cur && cur.p === x.br.p && cur.sr === sr) return cur.opening || Promise.resolve(cur);
      if (cur && cur.h) { BR.close(cur.h); }
      var rec = { p: x.br.p, sr: sr, h: 0, latency: 0, instrument: x.br.i === 1, dirty: false };
      handles[x.u] = rec;
      rec.opening = BR.open(x.br.p, sr, BLOCK).then(function (j) {
        rec.h = j.h; rec.latency = j.latency | 0; rec.instrument = j.instrument === true || x.br.i === 1;
        return host.readState(x.u).then(function (b64) { return b64 ? BR.setState(rec.h, b64) : null; }).then(null, function () {});
      }).then(function () { rec.opening = null; return rec; }, function (e) { if (handles[x.u] === rec) delete handles[x.u]; throw e; });
      return rec.opening;
    }

    // ---------- the input: windows of the track's sound up to the slot ----------
    function inputSource(s, sr) {
      var wins = {}, ver = host.ver(), notes = null;
      function win(w) {
        if (host.ver() !== ver) { wins = {}; notes = null; ver = host.ver(); }
        if (!wins[w]) {
          wins[w] = host.input(s.tr, s.k, w * WIN, (w + 1) * WIN, sr).then(function (ch) { wins[w] = ch; return ch; },
            function (e) { delete wins[w]; throw e; });
        }
        return Promise.resolve(wins[w]);
      }
      // [L, R] for project time t, n frames (silence past what there is)
      function audio(t, n) {
        var out = [new Float32Array(n), new Float32Array(n)], parts = [], f = 0;
        while (f < n) {
          var at = t + f / sr, w = Math.floor(at / WIN + 1e-9), w0 = Math.round((at - w * WIN) * sr), m = Math.min(n - f, Math.round(WIN * sr) - w0);
          if (m <= 0) { w++; w0 = 0; m = Math.min(n - f, Math.round(WIN * sr)); }
          parts.push({ w: w, w0: w0, f: f, m: m });
          f += m;
        }
        var last = parts[parts.length - 1];
        if (last) win(last.w + 1).then(null, function () {});      // the next window, before it is needed
        return Promise.all(parts.map(function (q) {
          return win(q.w).then(function (ch) {
            for (var c = 0; c < 2; c++) { var src = ch[c] || ch[0]; if (src) out[c].set(src.subarray(q.w0, Math.min(src.length, q.w0 + q.m)), q.f); }
          });
        })).then(function () { return out; });
      }
      // the notes from t for n frames as MIDI events of a block
      function events(t, n, first) {
        if (!notes || host.ver() !== ver) { notes = host.notes(s.tr); ver = host.ver(); }
        var t1 = t + n / sr, ev = first ? [] : [[0, 0xB0, 123, 0]];   // all notes off where the song jumps
        notes.forEach(function (q) {
          if (q[0] >= t && q[0] < t1) ev.push([Math.min(n - 1, Math.round((q[0] - t) * sr)), 0x90, q[2], q[3]]);
          if (q[1] >= t && q[1] < t1) ev.push([Math.min(n - 1, Math.round((q[1] - t) * sr)), 0x80, q[2], 0]);
        });
        return ev.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      }
      return { audio: audio, events: events, warm: function (t) { return win(Math.floor(t / WIN + 1e-9)); } };
    }

    // ---------- playing: a stream per live slot ----------
    // segs: the song's passes as stream frames → project time and audio clock
    function newStream(s, rec, sr, from) {
      return { s: s, rec: rec, sr: sr, src: inputSource(s, sr), segs: [], next: 0, flight: 0, outQ: [], failed: false,
               firstFrom: from, lost: 0 };
    }
    // Opens the plugins and renders the first LEAD seconds from `from`
    // (the first pass ends at `to`: a loop's end, or the song's; loop: more
    // passes follow, so nothing is rendered past the passes known).
    function prime(from, sr, to, loop) {
      var my = ++gen, list = slots();
      stopStreams();
      if (!list.length) return Promise.resolve(true);
      var BR = host.bridge();
      if (!BR) return Promise.reject(new Error("bridge"));
      return Promise.all(list.map(function (s) {
        return handle(s.x, sr).then(function (rec) {
          return BR.reset(rec.h).then(function () {
            var st = newStream(s, rec, sr, from);
            st.loop = !!loop;
            st.segs.push({ s0: 0, s1: to > from ? Math.round((to - from) * sr) : undefined, from: from, start: null });
            return st.src.warm(from).then(function () { return st; });
          });
        });
      })).then(function (list2) {
        if (my !== gen) return false;
        streams = {};
        list2.forEach(function (st) { streams[st.s.tr.id] = st; });
        return Promise.all(list2.map(function (st) { return fill(st, my, Math.ceil(LEAD * sr)); })).then(function () { return my === gen; });
      });
    }
    // stream frame f → { seg, t: project time } (null past the known passes: silence)
    function segOf(st, f) {
      for (var i = st.segs.length - 1; i >= 0; i--) {
        var g = st.segs[i];
        if (f >= g.s0) return g.s1 !== undefined && f >= g.s1 ? null : { g: g, t: g.from + (f - g.s0) / st.sr, first: i === 0 };
      }
      return null;
    }
    // sends blocks until `upTo` stream frames are asked for
    function fill(st, my, upTo) {
      var BR = host.bridge(), wait = [];
      var g = st.segs[st.segs.length - 1], cap = st.loop && g && g.s1 !== undefined ? g.s1 : Infinity;
      while (!st.failed && st.flight < FLIGHT && st.next < upTo + st.rec.latency && st.next + BLOCK <= cap) {
        wait.push(sendBlock(st, BR, my));
      }
      return Promise.all(wait);
    }
    function sendBlock(st, BR, my) {
      var f0 = st.next, n = BLOCK;
      st.next += n; st.flight++;
      // the block may cross the end of a pass: each part from its own place
      var parts = [], f = 0;
      while (f < n) {
        var p = segOf(st, f0 + f), m = n - f;
        if (p && p.g.s1 !== undefined) m = Math.min(m, p.g.s1 - (f0 + f));
        else if (!p) {
          var nx = st.segs.filter(function (g) { return g.s0 > f0 + f; })[0];
          if (nx) m = Math.min(m, nx.s0 - (f0 + f));
        }
        parts.push({ p: p, f: f, m: Math.max(1, m) });
        f += Math.max(1, m);
      }
      var ins = st.rec.instrument ? Promise.resolve([]) : Promise.all(parts.map(function (q) {
        return q.p ? st.src.audio(q.p.t, q.m) : Promise.resolve([new Float32Array(q.m), new Float32Array(q.m)]);
      })).then(function (chunks) {
        var out = [new Float32Array(n), new Float32Array(n)];
        chunks.forEach(function (ch, i) { out[0].set(ch[0], parts[i].f); out[1].set(ch[1], parts[i].f); });
        return out;
      });
      var ev = [];
      if (st.rec.instrument) parts.forEach(function (q) {
        if (!q.p) return;
        var starts = Math.abs(q.p.t - q.p.g.from) * st.sr < 1;
        st.src.events(q.p.t, q.m, !starts || q.p.first).forEach(function (e) { ev.push([e[0] + q.f, e[1], e[2], e[3]]); });
      });
      return ins.then(function (chans) { return BR.render(st.rec.h, chans, n, ev); }).then(function (out) {
        st.flight--;
        if (my !== gen) return;
        st.outQ.push({ s: f0 - st.rec.latency, chans: out });
      }, function () {
        st.flight--;
        if (my !== gen || st.failed) return;
        st.failed = true;
        host.toast(host.t("bl.failed", { name: st.s.x.br.n }));
      });
    }
    // the passes as they come (play() and each loop round)
    function addPass(st, ps) {
      if (ps.blSeen && ps.blSeen[st.s.tr.id]) return;
      ps.blSeen = ps.blSeen || {};
      ps.blSeen[st.s.tr.id] = true;
      var g = st.segs[st.segs.length - 1], len = Math.round((ps.to - ps.from) * st.sr);
      if (g && g.start === null) { g.start = ps.start; g.from = ps.from; g.s1 = g.s0 + len; return; }   // the pass prime() rendered for
      var s0 = g ? g.s1 : 0;
      st.segs.push({ s0: s0, s1: s0 + len, from: ps.from, start: ps.start });
    }
    // The playing passes (studio.js tick): what came back is scheduled,
    // what will be needed is asked for.
    function pump(a, passes) {
      var my = gen;
      Object.keys(streams).forEach(function (tid) {
        var st = streams[tid];
        passes.forEach(function (ps) { addPass(st, ps); });
        // stream frame heard at the audio clock's now
        var nowF = 0;
        st.segs.forEach(function (g) { if (g.start !== null && a.currentTime >= g.start) nowF = g.s0 + Math.round((a.currentTime - g.start) * st.sr); });
        fill(st, my, nowF + Math.ceil(LEAD * st.sr));
        while (st.outQ.length) {
          var o = st.outQ.shift();
          placeOut(st, a, o);
        }
      });
    }
    function placeOut(st, a, o) {
      var n = o.chans[0] ? o.chans[0].length : 0, f = 0;
      while (f < n) {
        var sf = o.s + f;
        if (sf < 0) { f = -o.s; continue; }
        var p = segOf(st, sf), m = n - f;
        if (!p) {                                        // past the passes: the tail after the song's end
          var lg = st.segs[st.segs.length - 1];
          if (!lg || lg.start === null || lg.s1 === undefined || sf < lg.s1) return;
          p = { g: lg, t: lg.from + (sf - lg.s0) / st.sr };
        } else if (p.g.s1 !== undefined) m = Math.min(m, p.g.s1 - sf);
        var when = p.g.start + (sf - p.g.s0) / st.sr;
        if (when > a.currentTime - 0.002) host.place(st.s.tr.id, o.chans.map(function (c) { return c.subarray(f, f + m); }), when, st.sr);
        else st.lost += m;
        f += m;
      }
    }
    function stopStreams() { streams = {}; }
    function stop() { gen++; stopStreams(); return saveAll(); }

    // ---------- Export: the whole range through each live slot ----------
    // → Promise<{ track id: [L, R] over r at rate }>. A slot whose plugin
    // fails (it does not open, stops answering) is left out and named to
    // onFail(name): its track renders without it, the other slots still go.
    // want(track) false = a track that is not heard in this render (muted,
    // or left out of a stem): its plugin is not run at all.
    function renderRange(r, rate, onFail, want) {
      var list = slots().filter(function (s) { return typeof want !== "function" || want(s.tr); }), BR = host.bridge(), out = {};
      if (!list.length) return Promise.resolve(out);
      if (!BR) return Promise.reject(new Error("bridge"));
      var len = Math.ceil((r.b - r.a) * rate);
      return list.reduce(function (pr, s) {
        return pr.then(function () {
          var live = handles[s.x.u];
          // the live plugin's sound (its window may have changed it), on a plugin opened at the export's rate
          return (live && live.h ? BR.state(live.h) : host.readState(s.x.u)).then(null, function () { return ""; }).then(function (b64) {
            return BR.open(s.x.br.p, rate, BLOCK).then(function (j) {
              var h = j.h, lat = j.latency | 0, inst = j.instrument === true || s.x.br.i === 1;
              return (b64 ? BR.setState(h, b64) : Promise.resolve()).then(function () { return BR.reset(h); }).then(function () {
                if (inst) return [[], host.notes(s.tr).reduce(function (ev, q) {
                  if (q[0] >= r.a && q[0] < r.b) ev.push([Math.round((q[0] - r.a) * rate), 0x90, q[2], q[3]]);
                  if (q[1] > r.a && q[1] < r.b) ev.push([Math.round((q[1] - r.a) * rate), 0x80, q[2], 0]);
                  return ev;
                }, [])];
                return host.input(s.tr, s.k, r.a, r.b, rate).then(function (ch) { return [ch, []]; });
              }).then(function (io) {
                return BR.renderAll(h, io[0], io[1], len, lat, 8192);
              }).then(function (outs) {
                BR.close(h);
                out[s.tr.id] = outs.length ? [outs[0], outs[1] || outs[0]] : null;
              }, function (e) { BR.close(h); throw e; });
            });
          }).then(null, function () {
            delete out[s.tr.id];
            if (typeof onFail === "function") onFail(s.x.br.n || "");
          });
        });
      }, Promise.resolve()).then(function () { return out; });
    }

    // ---------- the plugin's window and its saved sound ----------
    function openWindow(x, sr) {
      var BR = host.bridge();
      return handle(x, sr).then(function (rec) { rec.dirty = true; return BR.editor(rec.h); });
    }
    // saves the sound of every open plugin whose window was opened
    function saveAll() {
      var BR = host.bridge();
      if (!BR) return Promise.resolve();
      return Promise.all(Object.keys(handles).map(function (u) {
        var rec = handles[u];
        if (!rec.h || !rec.dirty) return null;
        return BR.state(rec.h).then(function (b64) { rec.dirty = false; return b64 ? host.writeState(u, b64) : null; }, function () {});
      })).then(function () {});
    }
    function closeAll(keep) {
      var BR = host.bridge();
      return saveAll().then(function () {
        Object.keys(handles).forEach(function (u) {
          if (keep && keep[u]) return;
          if (BR && handles[u].h) BR.close(handles[u].h);
          delete handles[u];
        });
      });
    }
    function lost() { var n = 0; Object.keys(streams).forEach(function (k) { n += streams[k].lost; }); return n; }

    return { slots: slots, sig: sig, prime: prime, pump: pump, stop: stop, renderRange: renderRange,
             openWindow: openWindow, saveAll: saveAll, closeAll: closeAll, active: function (tid) { return !!streams[tid]; },
             lost: lost, LEAD: LEAD, BLOCK: BLOCK };
  }
  root.StudioBrLive = StudioBrLive;
  if (typeof module !== "undefined" && module.exports) module.exports = StudioBrLive;
})(typeof window !== "undefined" ? window : globalThis);
