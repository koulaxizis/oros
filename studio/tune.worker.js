// ============================================================
// orOS Studio — tune.worker.js (STUDIO-DAW D7)
// The heavy part of tuning (studio/tunedsp.js), off the page:
// Messages in:  { type: "analyse", id, chans: [Float32Array], sr, a, b }
//               { type: "render", id, chans: [Float32Array], sr, a, b, eds }
//               { type: "key", id, mono, sr }
// Messages out: { type: "track", id, tr, notes } | { type: "done", id, chans }
//               | { type: "key", id, key, chroma } | { type: "error", id, msg }
// A render analyses the same stretch again (the same code gives the same
// notes), so the page never has to send the curve back.
// ============================================================
/* global importScripts */
"use strict";
importScripts("tunedsp.js");
var T = self.StudioTuneDsp;

function monoOf(ch) { return ch.length > 1 ? ch[0].map(function (v, i) { return 0.5 * (v + ch[1][i]); }) : ch[0]; }

self.onmessage = function (ev) {
  var m = ev.data || {};
  try {
    if (m.type === "analyse") {
      var tr = T.yin(monoOf(m.chans), m.sr, m.a, m.b);
      self.postMessage({ type: "track", id: m.id, tr: tr, notes: T.notesOf(tr) });
    } else if (m.type === "render") {
      var t2 = T.yin(monoOf(m.chans), m.sr, m.a, m.b), sh = T.shifts(t2, T.notesOf(t2), m.eds || []);
      var out = T.psola(m.chans, m.sr, t2, sh, m.a, m.b);
      self.postMessage({ type: "done", id: m.id, chans: out }, out.map(function (c) { return c.buffer; }));
    } else if (m.type === "key") {
      var ch = T.chroma(m.mono, m.sr);
      self.postMessage({ type: "key", id: m.id, key: T.keyOf(ch), chroma: ch });
    }
  } catch (e) {
    self.postMessage({ type: "error", id: m.id, msg: String((e && e.message) || e).slice(0, 200) });
  }
};
