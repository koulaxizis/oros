// orOS Files — pdfq-worker.js: runs qpdf (vendor/qpdf) off the page
// (PDF-Q, image tools study proposal 7). One fresh qpdf per job; the
// argument lists come only from pdfq-core.js. Message in:
// { id, job: "check" | "smaller", level, bytes: ArrayBuffer }; out:
// { id, ok, check?: {…}, pages?, bytes?: ArrayBuffer, error? }.
/* global importScripts, Module, orosPdfQ */
"use strict";
importScripts("pdfq-core.js", "../vendor/qpdf/qpdf.js");
var factory = typeof Module === "function" ? Module : self.Module;
// This qpdf build writes to console.log / console.error, bound when it
// starts: they are swapped for a list while it starts.
function run(argv, input) {
  var lines = [], log = console.log, err = console.error, made;
  console.log = function (s) { lines.push(String(s)); };
  console.error = console.log;
  try {
    made = factory({ noInitialRun: true, locateFile: function (p) { return "../vendor/qpdf/" + p; } });
  } finally { console.log = log; console.error = err; }
  return made.then(function (q) {
    q.FS.writeFile(orosPdfQ.IN, new Uint8Array(input));
    var code = 0;
    try { code = q.callMain(argv); } catch (e) { code = e && typeof e.status === "number" ? e.status : 2; }
    var out = null;
    try { out = q.FS.readFile(orosPdfQ.OUT); } catch (e) { out = null; }
    return { code: code, lines: lines, out: out };
  });
}
self.onmessage = function (ev) {
  var m = ev.data || {}, id = m.id;
  var job = m.job === "smaller" ? "smaller" : "check";
  var argv = orosPdfQ.args(job, orosPdfQ.LEVELS.indexOf(m.level) >= 0 ? m.level : "lossless");
  run(argv, m.bytes).then(function (r) {
    if (job === "check") {
      var c = orosPdfQ.readCheck(r.lines, r.code);
      if (c.state === "locked" || c.state === "bad") { self.postMessage({ id: id, ok: true, check: c }); return; }
      return run(orosPdfQ.args("pages"), m.bytes).then(function (p) {
        var n = parseInt((p.lines[0] || "").trim(), 10);
        self.postMessage({ id: id, ok: true, check: c, pages: n > 0 ? n : 0 });
      });
    }
    if (!r.out || r.code === 2) {
      var why = orosPdfQ.readCheck(r.lines, r.code);
      self.postMessage({ id: id, ok: false, error: why.state === "locked" ? "locked" : "fail" });
      return;
    }
    var buf = r.out.buffer.slice(r.out.byteOffset, r.out.byteOffset + r.out.byteLength);
    self.postMessage({ id: id, ok: true, bytes: buf }, [buf]);
  }).catch(function () { self.postMessage({ id: id, ok: false, error: "fail" }); });
};
