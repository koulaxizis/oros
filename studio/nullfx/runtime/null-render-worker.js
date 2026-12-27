// Web Worker for offline renders of NULL JSFX effects (MIT License): the other side of
// NULLRender.Worker in runtime/null-render.js. Messages:
//   { type: "load", req, base, ids }  loads eel-rt.js, null-fx.js, null-render.js and fx/<id>.js
//   { type: "render", req, job }      NULLRender.render(job); answers { type: "done", req, result }
// with the output buffers moved, not copied, or { type: "error", req, message }.
/* global importScripts, NULLRender */
(function () {
  "use strict";
  var core = false, have = {};
  self.onmessage = function (e) {
    var m = e.data || {};
    try {
      if (m.type === "load") {
        var base = String(m.base || "");
        if (!core) { importScripts(base + "runtime/eel-rt.js", base + "runtime/null-fx.js", base + "runtime/null-render.js"); core = true; }
        (m.ids || []).forEach(function (id) {
          if (!/^[a-z0-9_]+$/.test(id)) throw new Error("bad effect id " + id);
          if (!have[id]) { importScripts(base + "fx/" + id + ".js"); have[id] = true; }
        });
        self.postMessage({ type: "done", req: m.req, result: true });
      } else if (m.type === "render") {
        if (!core) throw new Error("load before render");
        var r = NULLRender.render(m.job || {});
        self.postMessage({ type: "done", req: m.req, result: r }, [r.outputs[0].buffer, r.outputs[1].buffer]);
      }
    } catch (err) {
      self.postMessage({ type: "error", req: m.req, message: String(err && err.message || err) });
    }
  };
})();
