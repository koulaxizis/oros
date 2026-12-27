// ============================================================
// orOS Pad — the sealed box that runs code (RUN-1, ΑΥΤ-6).
// Loaded only by pad/run.html, which Pad opens in
// <iframe sandbox="allow-scripts">: the page has no origin of its own
// (opaque), so the code it runs cannot read orOS's storage, cookies,
// IndexedDB, caches or files, cannot open windows, navigate the top
// page, submit forms or show dialogs. The code itself runs in a Worker
// made here, so a loop that never ends can be stopped (terminate) and
// Pad stays responsive. No eval: each piece of code becomes a blob:
// script that the worker loads with importScripts (the page's CSP
// allows blob: scripts, never 'unsafe-eval').
// Pad hands in everything the box needs (the sql.js library and its
// WebAssembly, the CSV tabs and Base tables to query) by postMessage;
// the box answers only its parent, with plain data (strings, numbers,
// arrays). Pad shows the answers with textContent only.
// ============================================================
(function (root) {
  "use strict";

  // ---------- The worker (runs inside the box) ----------
  // Written as a function so it can be tested in Node and turned into
  // the worker's source with toString (not eval: the text goes into a
  // blob: URL that the browser loads as a script).
  function workerMain(self) {
    var MAX_TEXT = 20000, MAX_ROWS = 2000;
    var seq = 0, cur = 0, db = null, SQL = null;

    function post(m) { m.id = m.id || cur; self.postMessage(m); }
    function blobOf(src) { return URL.createObjectURL(new Blob([src], { type: "text/javascript" })); }

    // A value as text, the way a console shows it (depth 3, 100 items).
    function show(v, depth, seen, top) {
      var t = typeof v;
      if (v === null) return "null";
      if (t === "undefined") return "undefined";
      if (t === "string") return top ? v : JSON.stringify(v);
      if (t === "number") return Object.is(v, -0) ? "-0" : String(v);
      if (t === "bigint") return String(v) + "n";
      if (t === "boolean") return String(v);
      if (t === "symbol") return v.toString();
      if (t === "function") return "ƒ " + (v.name || "anonymous") + "()";
      if (v instanceof Error) return (v.name || "Error") + ": " + v.message;
      if (v instanceof Date) return isNaN(v) ? "Invalid Date" : v.toISOString();
      if (v instanceof RegExp) return String(v);
      if (typeof Promise !== "undefined" && v instanceof Promise) return "Promise {…}";
      if (seen.indexOf(v) !== -1) return "[Circular]";
      if (depth > 3) return Array.isArray(v) ? "[…]" : "{…}";
      seen = seen.concat([v]);
      var parts = [], i, n = 0;
      if (Array.isArray(v) || ArrayBuffer.isView(v)) {
        for (i = 0; i < v.length && i < 100; i++) parts.push(show(v[i], depth + 1, seen));
        if (v.length > 100) parts.push("… " + (v.length - 100) + " more");
        var pre = Array.isArray(v) ? "" : (v.constructor && v.constructor.name || "") + "(" + v.length + ") ";
        return pre + "[" + parts.join(", ") + "]";
      }
      if (typeof Map !== "undefined" && v instanceof Map) {
        v.forEach(function (val, k) { if (n++ < 100) parts.push(show(k, depth + 1, seen) + " => " + show(val, depth + 1, seen)); });
        return "Map(" + v.size + ") {" + parts.join(", ") + "}";
      }
      if (typeof Set !== "undefined" && v instanceof Set) {
        v.forEach(function (val) { if (n++ < 100) parts.push(show(val, depth + 1, seen)); });
        return "Set(" + v.size + ") {" + parts.join(", ") + "}";
      }
      var keys;
      try { keys = Object.keys(v); } catch (e) { return "{…}"; }
      for (i = 0; i < keys.length && i < 50; i++) {
        var k = keys[i], val;
        try { val = v[k]; } catch (e) { val = "[unreadable]"; }
        parts.push((/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ": " + show(val, depth + 1, seen));
      }
      if (keys.length > 50) parts.push("… " + (keys.length - 50) + " more");
      var name = v.constructor && v.constructor !== Object && v.constructor.name ? v.constructor.name + " " : "";
      return name + "{" + parts.join(", ") + "}";
    }
    function text(args) {
      var s = Array.prototype.map.call(args, function (a) { return show(a, 0, [], true); }).join(" ");
      return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + " …" : s;
    }
    function cell(v) {
      if (v === null || v === undefined) return null;
      if (typeof v === "number") return v;
      if (v instanceof Uint8Array) return "<" + v.length + " bytes>";
      var s = typeof v === "string" ? v : show(v, 2, [], true);
      return s.length > 2000 ? s.slice(0, 2000) + "…" : s;
    }
    function table(cols, rows) {
      post({ k: "table", cols: cols.map(String), rows: rows.slice(0, MAX_ROWS).map(function (r) { return r.map(cell); }), total: rows.length });
    }

    // console.* goes to Pad.
    var con = {};
    ["log", "info", "debug"].forEach(function (k) { con[k] = function () { post({ k: "out", lvl: "log", text: text(arguments) }); }; });
    con.warn = function () { post({ k: "out", lvl: "warn", text: text(arguments) }); };
    con.error = function () { post({ k: "out", lvl: "error", text: text(arguments) }); };
    con.clear = function () { post({ k: "clear" }); };
    con.table = function (data) {
      if (!data || typeof data !== "object") { con.log(data); return; }
      var rows = Array.isArray(data) ? data : Object.keys(data).map(function (k) { return data[k]; });
      var idx = Array.isArray(data) ? rows.map(function (r, i) { return i; }) : Object.keys(data);
      var cols = [];
      rows.forEach(function (r) { if (r && typeof r === "object") Object.keys(r).forEach(function (k) { if (cols.indexOf(k) === -1 && cols.length < 50) cols.push(k); }); });
      var simple = !cols.length;
      table(["(index)"].concat(simple ? ["Value"] : cols), rows.map(function (r, i) {
        return [idx[i]].concat(simple ? [r] : cols.map(function (k) { return r && typeof r === "object" ? r[k] : undefined; }));
      }));
    };
    con.time = function () {}; con.timeEnd = function () {}; con.group = con.log; con.groupEnd = function () {};
    con.assert = function (ok) { if (!ok) con.error.apply(null, ["Assertion failed:"].concat(Array.prototype.slice.call(arguments, 1))); };
    try { self.console = con; } catch (e) { /* read-only: leave it */ }

    // Where an error happened, in the person's own lines.
    function errText(e, offset, url) {
      if (!e || typeof e !== "object") return "Uncaught " + show(e, 0, [], false);
      var msg = String(e.message || "").replace(/^Failed to execute 'importScripts' on 'WorkerGlobalScope': /, "");
      var s = (e.name || "Error") + ": " + msg, st = String(e.stack || ""), at = url ? st.indexOf(url + ":") : -1;
      if (at !== -1) {
        var m = /^:(\d+):\d+/.exec(st.slice(at + url.length));
        var line = m ? Number(m[1]) - (offset || 0) : 0;
        if (line > 0) s += " (line " + line + ")";
      }
      return s;
    }
    function reportErr(e, offset, url) { post({ k: "out", lvl: "error", text: errText(e, offset, url) }); }
    self.addEventListener("error", function (ev) { ev.preventDefault(); post({ k: "out", lvl: "error", text: "Uncaught " + (ev.message || "error") }); });
    self.addEventListener("unhandledrejection", function (ev) { ev.preventDefault(); post({ k: "out", lvl: "error", text: "Uncaught (in promise) " + errText(ev.reason) }); });

    function finish(t0) { post({ k: "done", ms: Math.round(performance.now() - t0) }); }

    // JavaScript: an expression shows its value, statements just run.
    // State (var, let, const, functions) stays between runs, like a console.
    function runJs(code, t0) {
      var url = null;
      self.__orP = 0; self.__orR = undefined;
      var looksExpr = !/^\s*(var|let|const|function|class|if|for|while|do|switch|try|throw|import|export|async\s+function)\b/.test(code) && !/^\s*\{/.test(code);
      if (looksExpr) {
        url = blobOf("self.__orP=1;self.__orR=(\n" + code + "\n);");
        try {
          importScripts(url);
          URL.revokeObjectURL(url);
          var r = self.__orR;
          if (r && typeof r.then === "function") {
            r.then(function (v) { if (v !== undefined) post({ k: "out", lvl: "result", text: show(v, 0, [], false) }); finish(t0); },
              function (e) { reportErr(e, 1, url); finish(t0); });
            return;
          }
          if (r !== undefined) post({ k: "out", lvl: "result", text: show(r, 0, [], false) });
          finish(t0);
          return;
        } catch (e) {
          URL.revokeObjectURL(url);
          if (self.__orP) { reportErr(e, 1, url); finish(t0); return; }
          // Not an expression: run it as statements below.
        }
      }
      url = blobOf(code);
      try { importScripts(url); } catch (e) { reportErr(e, 0, url); }
      URL.revokeObjectURL(url);
      finish(t0);
    }

    // SQL (sql.js): every statement runs; each SELECT shows a table.
    function q(name) { return '"' + String(name).replace(/"/g, '""') + '"'; }
    function loadTables(tables) {
      (tables || []).forEach(function (tb) {
        db.run("CREATE TABLE " + q(tb.name) + " (" + tb.cols.map(q).join(", ") + ")");
        if (!tb.rows.length) return;
        var st = db.prepare("INSERT INTO " + q(tb.name) + " VALUES (" + tb.cols.map(function () { return "?"; }).join(", ") + ")");
        db.run("BEGIN");
        tb.rows.forEach(function (r) { st.run(tb.cols.map(function (c, i) { return r[i] === undefined ? null : r[i]; })); });
        db.run("COMMIT");
        st.free();
      });
    }
    function runSql(code, t0) {
      try {
        var res = db.exec(code);
        if (!res.length) post({ k: "out", lvl: "result", text: "OK · " + db.getRowsModified() });
        res.forEach(function (r) { table(r.columns, r.values); });
      } catch (e) { post({ k: "out", lvl: "error", text: String(e && e.message || e) }); }
      finish(t0);
    }

    // Python (Pyodide 314 core, the "python" pack of oros-tools): Pad
    // hands in the five files; they are served to Pyodide from memory
    // under a name that is no address (BASE), so Pyodide never reaches a
    // CDN and no other package can arrive. The person's own fetch()
    // still goes out as in JavaScript.
    var PY_BASE = "https://pyodide.invalid/", py = null, pyRun = null;
    function initPy(L, done) {
      var files = {
        "pyodide.asm.wasm": [L.wasm, "application/wasm"],
        "python_stdlib.zip": [L.stdlib, "application/zip"],
        "pyodide-lock.json": [L.lock, "application/json"]
      };
      var realFetch = self.fetch.bind(self);
      self.fetch = function (u, o) {
        var s = String(u && u.url || u);
        if (s.indexOf(PY_BASE) === 0) {
          var f = files[s.slice(PY_BASE.length).split("?")[0]];
          return f ? Promise.resolve(new Response(f[0], { headers: { "Content-Type": f[1] } }))
            : Promise.reject(new Error("Not in the Python pack: " + s.slice(PY_BASE.length)));
        }
        return realFetch(u, o);
      };
      var u1 = blobOf(L.pyjs);
      importScripts(u1);
      URL.revokeObjectURL(u1);
      var u2 = blobOf(L.asm);
      import(u2).then(function (mod) {
        URL.revokeObjectURL(u2);
        return self.loadPyodide({
          indexURL: PY_BASE, packageBaseUrl: PY_BASE, createPyodideModule: mod.default, fullStdLib: false,
          stdout: function (t) { post({ k: "out", lvl: "log", text: t }); },
          stderr: function (t) { post({ k: "out", lvl: "warn", text: t }); }
        });
      }).then(function (P) {
        py = P;
        // The last expression shows its repr, like a notebook.
        P.runPython([
          "from pyodide.code import eval_code_async as __oros_eval",
          "async def __oros_run(src):",
          "    r = await __oros_eval(src, globals(), filename=\"<cell>\")",
          "    return None if r is None else repr(r)"
        ].join("\n"));
        pyRun = P.globals.get("__oros_run");
        done(null);
      }, function (e) { done(e); });
    }
    // A Python error as the person's lines: the traceback from the first
    // frame of their code on (Pyodide's own frames left out).
    function pyErr(e) {
      var s = String(e && e.message || e), at = s.indexOf('  File "<cell>"');
      if (at === -1) return s.trim();
      return "Traceback (most recent call last):\n" + s.slice(at).replace(/\s+$/, "");
    }
    function runPy(code, t0) {
      var p;
      try { p = pyRun(code); } catch (e) { post({ k: "out", lvl: "error", text: pyErr(e) }); finish(t0); return; }
      Promise.resolve(p).then(function (v) {
        if (v != null) post({ k: "out", lvl: "result", text: String(v).length > MAX_TEXT ? String(v).slice(0, MAX_TEXT) + " …" : String(v) });
        finish(t0);
      }, function (e) { post({ k: "out", lvl: "error", text: pyErr(e) }); finish(t0); });
    }

    var lang = "javascript";
    self.onmessage = function (ev) {
      var m = ev.data || {};
      if (m.op === "init") {
        lang = m.lang;
        if (lang === "python") {
          try { initPy(m.libs || {}, function (e) { post(e ? { k: "fail", text: String(e && e.message || e), id: 0 } : { k: "ready", id: 0 }); }); }
          catch (e) { post({ k: "fail", text: String(e && e.message || e), id: 0 }); }
          return;
        }
        if (lang !== "sql") { post({ k: "ready", id: 0 }); return; }
        try {
          var url = blobOf(m.libs.sqljs);
          importScripts(url);
          URL.revokeObjectURL(url);
          self.initSqlJs({ wasmBinary: m.libs.sqlwasm }).then(function (S) {
            SQL = S;
            db = new SQL.Database();
            try { loadTables(m.tables); } catch (e) { post({ k: "out", lvl: "error", text: String(e && e.message || e), id: 0 }); }
            post({ k: "ready", id: 0 });
          }, function (e) { post({ k: "fail", text: String(e && e.message || e), id: 0 }); });
        } catch (e) { post({ k: "fail", text: String(e && e.message || e), id: 0 }); }
        return;
      }
      if (m.op === "run" && typeof m.code === "string") {
        cur = m.id || ++seq;
        var t0 = performance.now();
        if (lang === "sql") runSql(m.code, t0); else if (lang === "python") runPy(m.code, t0); else runJs(m.code, t0);
      }
    };
    return { show: show, errText: errText };
  }

  // ---------- The page side of the box ----------
  function boot(win) {
    var worker = null, initMsg = null;
    function up(m) { win.parent.postMessage(m, "*"); }
    function stop() { if (worker) { worker.terminate(); worker = null; } }
    function start() {
      stop();
      var url = URL.createObjectURL(new Blob(["(" + workerMain.toString() + ")(self);"], { type: "text/javascript" }));
      worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = function (ev) { up(ev.data); };
      worker.onerror = function (ev) { ev.preventDefault(); up({ k: "out", lvl: "error", text: String(ev.message || "error"), id: 0 }); };
      worker.postMessage(initMsg);
    }
    win.addEventListener("message", function (ev) {
      if (ev.source !== win.parent) return;
      var m = ev.data;
      if (!m || typeof m !== "object") return;
      if (m.op === "init" && (m.lang === "javascript" || m.lang === "sql" || m.lang === "python")) { initMsg = m; start(); }
      else if (m.op === "run" && worker && typeof m.code === "string") worker.postMessage({ op: "run", id: m.id, code: m.code });
      else if (m.op === "stop") { stop(); up({ k: "stopped", id: m.id || 0 }); }
    });
    up({ k: "hello" });
  }

  if (typeof module === "object" && module.exports) module.exports = { workerMain: workerMain };
  else if (root.parent && root.parent !== root) boot(root);
})(typeof window !== "undefined" ? window : this);
