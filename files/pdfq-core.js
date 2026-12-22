// ============================================================
// orOS Files — pdfq-core.js: the qpdf jobs of Files (PDF-Q, Chris
// 2026-12-21, image tools study proposal 7)
// ------------------------------------------------------------
// «Check PDF» runs `qpdf --check` and «Make PDF smaller» rewrites the
// file with qpdf (vendor/qpdf, WebAssembly, in pdfq-worker.js). This
// file holds the fixed argument lists (nothing a person or a page
// types ever reaches qpdf) and reads qpdf's answers. Pure: Node tests
// run it, also with the real qpdf.
//   args(job, level) → [...]       job "check" | "pages" | "smaller"; level "lossless" | "pictures"
//   readCheck(lines, code) → { state: "ok" | "warn" | "bad" | "locked", version, encrypted, linearized, problems: [text] }
//   outName(name) → "Report (small).pdf"
// ============================================================
(function (root) {
  "use strict";

  var IN = "/in.pdf", OUT = "/out.pdf";
  var LEVELS = ["lossless", "pictures"];
  function args(job, level) {
    if (job === "check") return ["--check", IN];
    if (job === "pages") return ["--show-npages", IN];
    if (job !== "smaller") return null;
    var a = ["--object-streams=generate", "--compress-streams=y", "--recompress-flate", "--compression-level=9",
      "--remove-unreferenced-resources=yes", "--no-original-object-ids"];
    if (level === "pictures") a.push("--optimize-images", "--jpeg-quality=75", "--oi-min-width=64", "--oi-min-height=64");
    return a.concat(["--warning-exit-0", IN, OUT]);
  }
  function readCheck(lines, code) {
    var out = { state: "ok", version: "", encrypted: false, linearized: false, problems: [] };
    (lines || []).forEach(function (l) {
      l = String(l).replace(/^(this\.program|qpdf|[^\s:]+\.js):\s*/, "").trim();
      var m;
      if (!l || /^checking /.test(l)) return;
      if ((m = /^PDF Version: (\S+)/.exec(l))) { out.version = m[1]; return; }
      if (/^File is not encrypted/.test(l)) return;
      if (/^File is encrypted|^R = |^P = |^User password|^extract|^print|^modify|^Supplied password/.test(l)) { out.encrypted = true; return; }
      if (/^File is not linearized/.test(l)) return;
      if (/^File is linearized/.test(l)) { out.linearized = true; return; }
      if (/^No syntax or stream encoding errors found|^errors that qpdf cannot detect/.test(l)) return;
      if (/invalid password/i.test(l)) { out.state = "locked"; return; }
      // anything else qpdf says is a problem it found (the worker's file name taken out)
      out.problems.push(l.replace(/^(WARNING:\s*)?\/(in|out)\.pdf\b:?\s*/, "$1").slice(0, 300));
    });
    if (out.state !== "locked") out.state = code === 0 ? "ok" : code === 3 ? "warn" : "bad";
    if (out.state === "ok" && out.problems.length) out.state = "warn";
    out.problems = out.problems.slice(0, 40);
    return out;
  }
  function outName(name) {
    var n = String(name || "document.pdf"), dot = n.lastIndexOf(".");
    return (dot > 0 ? n.slice(0, dot) : n) + " (small).pdf";
  }
  var api = { IN: IN, OUT: OUT, LEVELS: LEVELS, args: args, readCheck: readCheck, outName: outName };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.orosPdfQ = api;
})(typeof self !== "undefined" ? self : this);
