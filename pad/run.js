// ============================================================
// orOS Pad — Run (RUN-1, ΑΥΤ-6 wave 1): a JavaScript console and SQL
// on your tables, in the side panel.
// Loaded by pad/app.js the first time Run… opens (after pad/devui.js,
// whose side panel it uses). The code runs in pad/run.html, opened in
// <iframe sandbox="allow-scripts">: no origin of its own, so it cannot
// read orOS's storage, IndexedDB, caches, cookies or files (see
// pad/runner.js). Nothing runs until the person presses Run or Enter;
// opening a file never runs it.
// SQL is sql.js (SQLite, MIT, vendor/sqljs, precached): Pad reads the
// sql.js files itself and hands them in, with a copy of the CSV/TSV tabs
// and the Base tables as tables. The box changes only its own copy:
// a file or Base never changes from here.
// Every answer from the box is shown with textContent; only messages
// whose source is that frame are read.
// ============================================================
(function (root) {
  "use strict";

  // ---------- Pure helpers (tested in Node) ----------
  // CSV/TSV: quotes, "" inside quotes, new lines inside quotes, CRLF.
  function guessDelim(text, name) {
    if (/\.tsv$/i.test(name || "")) return "\t";
    var first = String(text).split(/\r?\n/, 1)[0] || "";
    var best = ",", n = -1;
    [",", ";", "\t", "|"].forEach(function (d) {
      var c = first.split(d).length - 1;
      if (c > n) { n = c; best = d; }
    });
    return best;
  }
  function parseCsv(text, delim) {
    var rows = [], row = [], f = "", q = false, i = 0, s = String(text), c;
    if (s.charCodeAt(0) === 0xfeff) i = 1;
    for (; i < s.length; i++) {
      c = s.charAt(i);
      if (q) {
        if (c === '"') { if (s.charAt(i + 1) === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"' && f === "") q = true;
      else if (c === delim) { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && s.charAt(i + 1) === "\n") i++;
        row.push(f); f = "";
        rows.push(row); row = [];
      } else f += c;
    }
    if (f !== "" || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || r[0] !== ""; });
  }
  // A cell as SQLite gets it: a plain number stays a number (so SUM and
  // < work), everything else stays text exactly as written.
  var NUM = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
  function cellValue(s) {
    if (s === "") return null;
    if (NUM.test(s) && s.length < 17) return Number(s);
    return s;
  }
  // A table or column name: letters (any script), digits and _; never empty,
  // never starting with a digit, unique (case-insensitively, like SQLite).
  function sqlName(name, used, fallback) {
    var n = String(name || "").replace(/\.[^.]*$/, "").normalize("NFC").replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 60);
    if (!n) n = fallback || "t";
    if (/^\p{N}/u.test(n)) n = "t_" + n;
    var base = n, k = 2;
    while (used[n.toLowerCase()]) n = base + "_" + k++;
    used[n.toLowerCase()] = 1;
    return n;
  }
  var MAX_CELLS = 2000000;
  function csvTable(name, text, used) {
    var rows = parseCsv(text, guessDelim(text, name));
    if (!rows.length) return null;
    var cu = {}, cols = rows[0].map(function (h, i) { return sqlName(h, cu, "c" + (i + 1)); });
    var width = cols.length;
    rows.slice(1).forEach(function (r) { while (r.length > width) { cols.push(sqlName("", cu, "c" + (width + 1))); width++; } });
    var body = rows.slice(1, 1 + Math.floor(MAX_CELLS / Math.max(1, width))).map(function (r) {
      var out = [];
      for (var i = 0; i < width; i++) out.push(cellValue(r[i] === undefined ? "" : r[i]));
      return out;
    });
    return { name: sqlName(name, used, "csv"), cols: cols, rows: body };
  }
  // Base (base/core.js as C, the stored data d): one table per Base
  // table, named base_table. Numbers stay numbers, a check is 1 or 0,
  // the rest is the text Base shows.
  function baseTables(C, d, used) {
    if (!C || !d || !Array.isArray(d.bases)) return [];
    d = C.normalize(d);
    var ix = C.index(d), out = [];
    d.bases.forEach(function (b) {
      (ix.baseTables[b.id] || []).forEach(function (tb) {
        var fs = (ix.tbFields[tb.id] || []).filter(function (f) { return f.type !== "file"; }).slice(0, 200);
        var cu = {}, cols = fs.map(function (f) { return sqlName(f.name, cu, "f"); });
        var rows = (ix.tbRecs[tb.id] || []).map(function (r) {
          return fs.map(function (f) {
            var v;
            try { v = C.value(ix, r, f); } catch (e) { v = null; }
            if (typeof v === "number" && isFinite(v)) return v;
            if (typeof v === "boolean") return v ? 1 : 0;
            if (v === undefined || v === null || v === "") return null;
            var s;
            try { s = C.text(ix, r, f); } catch (e) { s = ""; }
            return s === "" ? null : s;
          });
        });
        out.push({ name: sqlName(b.name + "_" + tb.name, used, "base"), cols: cols, rows: rows });
      });
    });
    return out;
  }
  // A result table as CSV (Excel-safe quoting).
  function toCsv(cols, rows) {
    function q(v) {
      if (v === null || v === undefined) return "";
      var s = String(v);
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    return [cols].concat(rows).map(function (r) { return r.map(q).join(","); }).join("\r\n") + "\r\n";
  }
  var LANGS_RUN = { javascript: "javascript", jsx: null, typescript: null, sql: "sql" };
  function runLangOf(tabLang) { return Object.prototype.hasOwnProperty.call(LANGS_RUN, tabLang) ? LANGS_RUN[tabLang] : null; }

  var PURE = { guessDelim: guessDelim, parseCsv: parseCsv, cellValue: cellValue, sqlName: sqlName, csvTable: csvTable, baseTables: baseTables, toCsv: toCsv, runLangOf: runLangOf };
  if (typeof module === "object" && module.exports) { module.exports = PURE; return; }

  // ---------- Strings ----------
  var STR = {
    en: {
      "run.pick": "Run",
      "run.js": "JavaScript console",
      "run.jsSub": "Runs this tab, or what you type below it",
      "run.sql": "SQL on your tables",
      "run.sqlSub": "Your CSV tabs and Base tables, as SQLite tables",
      "run.title": "Run · {lang}",
      "run.note": "It runs in a sealed box: it cannot see your orOS data, files or passwords. Nothing stays after you close the panel.",
      "run.tables": "Tables: {list}",
      "run.noTables": "No tables yet: open a CSV file in Pad or make a table in Base. You can also CREATE TABLE here.",
      "run.copyOnly": "The tables are copies: your files and Base do not change.",
      "run.runTab": "Run the tab",
      "run.runSel": "Run the selection",
      "run.stop": "Stop",
      "run.clear": "Clear",
      "run.copy": "Copy all",
      "run.inJs": "JavaScript: Enter runs it, Shift+Enter makes a new line",
      "run.inSql": "SQL: Enter runs it, Shift+Enter makes a new line",
      "run.out": "Output",
      "run.start": "Starting…",
      "run.ready": "Ready.",
      "run.stopped": "Stopped. The next run starts fresh.",
      "run.fail": "The box could not start ({why}).",
      "run.ms": "Done in {ms} ms",
      "run.rows": "{n} rows",
      "run.row1": "1 row",
      "run.rowsOf": "The first {shown} of {n} rows",
      "run.toTab": "Open as CSV tab",
      "run.empty": "Nothing to run.",
      "run.busy": "Still running: Stop ends it.",
      "run.trimmed": "Older lines were removed to keep the panel fast."
    },
    el: {
      "run.pick": "Εκτέλεση",
      "run.js": "Κονσόλα JavaScript",
      "run.jsSub": "Εκτελεί την καρτέλα ή ό,τι γράψεις από κάτω",
      "run.sql": "SQL στους πίνακές σου",
      "run.sqlSub": "Οι καρτέλες CSV και οι πίνακες του Base, ως πίνακες SQLite",
      "run.title": "Εκτέλεση · {lang}",
      "run.note": "Τρέχει σε σφραγισμένο κουτί: δεν βλέπει τα δεδομένα, τα αρχεία ή τους κωδικούς σου στο orOS. Τίποτα δεν μένει όταν κλείσεις το πλαίσιο.",
      "run.tables": "Πίνακες: {list}",
      "run.noTables": "Δεν υπάρχουν πίνακες ακόμα: άνοιξε ένα αρχείο CSV στο Pad ή φτιάξε πίνακα στο Base. Μπορείς και να γράψεις CREATE TABLE εδώ.",
      "run.copyOnly": "Οι πίνακες είναι αντίγραφα: τα αρχεία σου και το Base δεν αλλάζουν.",
      "run.runTab": "Εκτέλεση καρτέλας",
      "run.runSel": "Εκτέλεση επιλογής",
      "run.stop": "Διακοπή",
      "run.clear": "Καθαρισμός",
      "run.copy": "Αντιγραφή όλων",
      "run.inJs": "JavaScript: το Enter το εκτελεί, το Shift+Enter αλλάζει γραμμή",
      "run.inSql": "SQL: το Enter το εκτελεί, το Shift+Enter αλλάζει γραμμή",
      "run.out": "Αποτελέσματα",
      "run.start": "Ξεκινά…",
      "run.ready": "Έτοιμο.",
      "run.stopped": "Σταμάτησε. Η επόμενη εκτέλεση ξεκινά από την αρχή.",
      "run.fail": "Το κουτί δεν ξεκίνησε ({why}).",
      "run.ms": "Έτοιμο σε {ms} ms",
      "run.rows": "{n} γραμμές",
      "run.row1": "1 γραμμή",
      "run.rowsOf": "Οι πρώτες {shown} από {n} γραμμές",
      "run.toTab": "Άνοιγμα ως καρτέλα CSV",
      "run.empty": "Δεν υπάρχει κάτι για εκτέλεση.",
      "run.busy": "Τρέχει ακόμα: η Διακοπή το σταματά.",
      "run.trimmed": "Οι παλιότερες γραμμές αφαιρέθηκαν για να μένει γρήγορο το πλαίσιο."
    }
  };

  var MAX_LINES = 3000;

  // H: what app.js shares; U: pad/devui.js (its side panel).
  root.PadRun = function (H, U) {
    var LANG = H.lang;
    if (root.orosI18n) { try { root.orosI18n.table(STR, "pad", LANG); } catch (e) { /* English then */ } }
    function t(k, vars) {
      var s = (STR[LANG] && STR[LANG][k]) || STR.en[k];
      if (s === undefined) return H.t(k, vars);
      if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
      return s;
    }
    var el = H.el, button = H.button;

    // ----- the box -----
    var frame = null, frameP = null, lang = null, busy = 0, seq = 0, out = null, onReady = null, libs = null, status = null, lines = 0;
    function box() {
      if (frameP) return frameP;
      frameP = new Promise(function (resolve) {
        frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.setAttribute("aria-hidden", "true");
        frame.setAttribute("tabindex", "-1");
        frame.title = "";
        frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
        var hello = function (ev) {
          if (!frame || ev.source !== frame.contentWindow || !ev.data || ev.data.k !== "hello") return;
          resolve(true);
        };
        root.addEventListener("message", hello);
        frame.src = "run.html" + (H.v ? "?v=" + H.v : "");
        document.body.appendChild(frame);
      });
      return frameP;
    }
    function send(m) { if (frame && frame.contentWindow) frame.contentWindow.postMessage(m, "*"); }
    function closeBox() {
      if (frame) { frame.remove(); frame = null; }
      frameP = null; lang = null; busy = 0; out = null; status = null; onReady = null;
    }

    function fetchLibs() {
      if (libs) return Promise.resolve(libs);
      var v = H.v ? "?v=" + H.v : "";
      return Promise.all([
        fetch("../vendor/sqljs/sql-wasm.js" + v).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); }),
        fetch("../vendor/sqljs/sql-wasm.wasm" + v).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
      ]).then(function (a) { libs = { sqljs: a[0], sqlwasm: a[1] }; return libs; });
    }
    // Python (NOTEBOOK-1): the "python" pack of ../packs.json (Pyodide 314
    // core from koulaxizis/oros-tools, kept in "oros-packs" after its size
    // and SHA-256 were checked). pyState() says whether it is here and its
    // size; pyLibs(onBytes) fetches what is missing (only after the person
    // said yes) and reads the five files for the box.
    var packsP = null, pyP = null, pyFilesP = null;
    function packsApi() {
      if (root.OrosPacks) return Promise.resolve(root.OrosPacks);
      if (!packsP) packsP = U.loadScript("../packs.js", function () { return root.OrosPacks; }).then(function (P) { if (!P) throw new Error("packs"); return P; });
      packsP.catch(function () { packsP = null; });
      return packsP;
    }
    function pyFiles() {
      if (!pyFilesP) pyFilesP = packsApi().then(function (P) {
        return P.load().then(function (d) {
          var pack = (d.packs || []).filter(function (x) { return x.id === "python"; })[0];
          if (!pack) throw new Error("no python pack");
          return P.files(pack).then(function (files) { if (files.length !== 5) throw new Error("python pack"); return { P: P, files: files }; });
        });
      });
      pyFilesP.catch(function () { pyFilesP = null; });
      return pyFilesP;
    }
    function pyState() {
      return pyFiles().then(function (x) {
        return x.P.held(x.files).then(function (set) {
          var total = 0, have = 0;
          x.files.forEach(function (f) { total += f.size; if (set.has(f.url)) have += f.size; });
          return { have: have === total, total: total, missing: total - have };
        });
      });
    }
    function pyLibs(onBytes) {
      if (pyP) return pyP;
      pyP = pyFiles().then(function (x) {
        return x.P.get(x.files, { onBytes: onBytes || function () {} }).then(function () {
          var kept = x.P.kept();
          if (kept.indexOf("python") === -1) { kept.push("python"); x.P.setKept(kept); }
          function file(name, text) {
            var f = x.files.filter(function (q) { return q.url.slice(-name.length - 1) === "/" + name; })[0];
            if (!f) return Promise.reject(new Error(name));
            // From the packs' cache itself (the service worker answers the
            // same address from it too, but may not control this page yet).
            var c = root.caches ? root.caches.open("oros-packs").then(function (k) { return k.match(f.url); }, function () { return null; }) : Promise.resolve(null);
            return c.then(function (hit) { return hit || fetch(f.url); }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return text ? r.text() : r.arrayBuffer(); });
          }
          return Promise.all([file("pyodide.js", true), file("pyodide.asm.mjs", true), file("pyodide.asm.wasm"), file("python_stdlib.zip"), file("pyodide-lock.json", true)]);
        }).then(function (a) { return { pyjs: a[0], asm: a[1], wasm: a[2], stdlib: a[3], lock: a[4] }; });
      });
      pyP.catch(function () { pyP = null; });
      return pyP;
    }
    function prepFor(l, onBytes) {
      if (l === "sql") return Promise.all([fetchLibs(), gatherTables()]).then(function (p) { return [{ sqljs: p[0].sqljs, sqlwasm: p[0].sqlwasm.slice(0) }, p[1]]; });
      if (l === "python") return pyLibs(onBytes).then(function (L) { return [L, []]; });
      return Promise.resolve([null, []]);
    }

    var baseP = null;
    function baseCore() {
      if (root.OrosBaseCore) return Promise.resolve(root.OrosBaseCore);
      if (!baseP) baseP = U.loadScript("../base/core.js", function () { return root.OrosBaseCore; });
      return baseP;
    }
    function gatherTables() {
      var used = {}, list = [];
      H.tabs().forEach(function (tb) {
        if (!/\.(csv|tsv)$/i.test(tb.name || "")) return;
        var x = csvTable(tb.name, tb.text(), used);
        if (x) list.push(x);
      });
      var data = null;
      try { data = JSON.parse(localStorage.getItem("oros-base-data") || "null"); } catch (e) { data = null; }
      if (!data) return Promise.resolve(list);
      return baseCore().then(function (C) {
        try { return list.concat(baseTables(C, data, used)); } catch (e) { return list; }
      });
    }

    function start(l) {
      lang = l;
      setStatus(t("run.start"));
      var prep = l === "sql" ? Promise.all([fetchLibs(), gatherTables()]) : Promise.resolve([null, []]);
      return Promise.all([box(), prep]).then(function (a) {
        var p = a[1];
        return new Promise(function (resolve) {
          onReady = function (ok, why) {
            onReady = null;
            setStatus(ok ? t("run.ready") : t("run.fail", { why: why || "?" }));
            resolve({ ok: ok, tables: p[1] });
          };
          send({ op: "init", lang: l, libs: p[0] ? { sqljs: p[0].sqljs, sqlwasm: p[0].sqlwasm.slice(0) } : null, tables: p[1] });
        });
      }, function (e) {
        setStatus(t("run.fail", { why: String(e && e.message || e) }));
        return { ok: false, tables: [] };
      });
    }

    root.addEventListener("message", function (ev) {
      if (!frame || ev.source !== frame.contentWindow) return;
      var m = ev.data;
      if (!m || typeof m !== "object" || typeof m.k !== "string") return;
      if (m.k === "ready") { if (onReady) onReady(true); return; }
      if (m.k === "fail") { if (onReady) onReady(false, String(m.text || "")); return; }
      if (m.k === "stopped") { busy = 0; paintBusy(); setStatus(t("run.stopped")); return; }
      if (!out) return;
      if (m.k === "out") line(String(m.lvl || "log"), String(m.text == null ? "" : m.text));
      else if (m.k === "table") showTable(m);
      else if (m.k === "clear") clearOut();
      else if (m.k === "done") {
        if (busy && m.id === busy) { busy = 0; paintBusy(); }
        setStatus(t("run.ms", { ms: Number(m.ms) || 0 }));
      }
    });

    // ----- the panel -----
    var runBtn = null, stopBtn = null, input = null, hist = [], hpos = 0;
    function setStatus(s) { if (status) status.textContent = s; }
    function paintBusy() { if (stopBtn) stopBtn.disabled = !busy; }
    // Each line weighs 1, a table 1 per 20 rows; past MAX_LINES the oldest go.
    function add(node, w) {
      node.__w = w;
      out.appendChild(node);
      lines += w;
      if (lines > MAX_LINES) {
        while (lines > MAX_LINES * 0.8 && out.firstChild) { lines -= out.firstChild.__w || 0; out.removeChild(out.firstChild); }
        if (!out.querySelector(".rn-trim")) out.insertBefore(el("div", "rn-line rn-trim", t("run.trimmed")), out.firstChild);
      }
      out.scrollTop = out.scrollHeight;
    }
    function line(lvl, text) {
      var cls = { log: "", warn: " rn-warn", error: " rn-err", result: " rn-res", echo: " rn-echo" }[lvl];
      add(el("div", "rn-line" + (cls === undefined ? "" : cls), text), 1);
    }
    function clearOut() { if (out) { out.textContent = ""; lines = 0; } }
    function showTable(m) {
      var cols = Array.isArray(m.cols) ? m.cols.map(String) : [];
      var rows = Array.isArray(m.rows) ? m.rows : [];
      var total = Number(m.total) || rows.length, sql = lang === "sql";
      var wrap = el("div", "rn-tw");
      var tbl = el("table", "rn-tb"), thead = el("thead"), tr = el("tr");
      cols.forEach(function (c) { tr.appendChild(el("th", "", c)); });
      thead.appendChild(tr); tbl.appendChild(thead);
      var tb = el("tbody");
      rows.forEach(function (r) {
        var row = el("tr");
        (Array.isArray(r) ? r : []).forEach(function (v) {
          var td = el("td", v === null ? "rn-null" : (typeof v === "number" ? "rn-num" : ""), v === null ? (sql ? "NULL" : "") : String(v));
          row.appendChild(td);
        });
        tb.appendChild(row);
      });
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
      var foot = el("div", "rn-foot");
      foot.appendChild(el("span", "", total > rows.length ? t("run.rowsOf", { shown: rows.length, n: total }) : (total === 1 ? t("run.row1") : t("run.rows", { n: total }))));
      foot.appendChild(button(t("run.toTab"), "chip sm", function () {
        H.activate(H.addTab({ name: "result.csv", text: toCsv(cols, rows), dirty: true }));
      }));
      wrap.appendChild(foot);
      add(wrap, 1 + Math.ceil(rows.length / 20));
    }
    function allText() {
      var parts = [];
      [].forEach.call(out.childNodes, function (n) {
        if (n.classList && n.classList.contains("rn-tw")) {
          var tbl = n.querySelector("table");
          parts.push([].map.call(tbl.querySelectorAll("tr"), function (r) { return [].map.call(r.children, function (c) { return c.textContent; }).join("\t"); }).join("\n"));
        } else parts.push(n.textContent);
      });
      return parts.join("\n");
    }

    function exec(code, echo) {
      if (!out) return;
      if (!String(code).trim()) { H.toast(t("run.empty")); return; }
      if (busy) { H.toast(t("run.busy")); return; }
      if (echo) line("echo", (lang === "sql" ? "sql> " : "> ") + code);
      var go = function () {
        busy = ++seq; paintBusy();
        send({ op: "run", id: busy, code: String(code) });
      };
      if (!frame || !lang) start(lang || "javascript").then(function (r) { if (r.ok) go(); });
      else go();
    }
    function stop() {
      if (!busy) return;
      send({ op: "stop", id: busy });
      // The next run makes a new worker with the same tables.
      var l = lang;
      lang = null;
      start(l);
    }

    function codeOfTab() {
      var v = H.view();
      if (!v) return "";
      var r = v.state.selection.main;
      return r.empty ? v.state.doc.toString() : v.state.sliceDoc(r.from, r.to);
    }

    function openPanel(l, runNow) {
      var title = t("run.title", { lang: l === "sql" ? "SQL" : "JavaScript" });
      U.showDev(title, function (body) {
        var acts = el("div", "dv-acts");
        runBtn = button(t(H.view() && !H.view().state.selection.main.empty ? "run.runSel" : "run.runTab"), "chip pri", function () { exec(codeOfTab(), false); });
        stopBtn = button(t("run.stop"), "chip", stop);
        acts.appendChild(runBtn);
        acts.appendChild(stopBtn);
        acts.appendChild(button(t("run.clear"), "chip", clearOut));
        acts.appendChild(button(t("run.copy"), "chip", function () { U.copyText(allText()); }));
        body.appendChild(acts);
        U.devNote(body, t("run.note"));
        var tablesNote = el("p", "dv-note rn-tables");
        body.appendChild(tablesNote);
        status = el("p", "dv-note rn-status");
        status.setAttribute("role", "status");
        body.appendChild(status);
        out = el("div", "rn-out");
        out.setAttribute("role", "log");
        out.setAttribute("aria-label", t("run.out"));
        out.tabIndex = 0;
        lines = 0;
        body.appendChild(out);
        input = el("textarea", "rn-in");
        input.rows = 2;
        input.spellcheck = false;
        input.setAttribute("autocapitalize", "off");
        input.setAttribute("autocomplete", "off");
        input.placeholder = t(l === "sql" ? "run.inSql" : "run.inJs");
        input.setAttribute("aria-label", input.placeholder);
        input.addEventListener("keydown", function (e) {
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            var c = input.value;
            if (!c.trim()) return;
            hist.push(c); if (hist.length > 100) hist.shift(); hpos = hist.length;
            input.value = "";
            exec(c, true);
          } else if (e.key === "ArrowUp" && input.selectionStart === 0 && input.selectionEnd === 0 && hpos > 0) {
            e.preventDefault(); input.value = hist[--hpos];
          } else if (e.key === "ArrowDown" && input.selectionStart === input.value.length && hpos < hist.length) {
            e.preventDefault(); hpos++; input.value = hpos < hist.length ? hist[hpos] : "";
          }
        });
        body.appendChild(input);
        paintBusy();
        start(l).then(function (r) {
          if (l === "sql") {
            if (r.tables && r.tables.length) {
              tablesNote.textContent = t("run.tables", { list: r.tables.map(function (x) { return x.name; }).join(", ") }) + " " + t("run.copyOnly");
            } else tablesNote.textContent = t("run.noTables");
          } else tablesNote.remove();
          if (r.ok && runNow) exec(codeOfTab(), false);
        });
        setTimeout(function () { if (input) input.focus(); }, 0);
      }, function () { closeBox(); runBtn = stopBtn = input = null; });
    }

    // Run… : the tab's own language when Pad can run it, else the choice.
    function runMenu() {
      var A = H.active(), l = A ? runLangOf(A.lang) : null;
      if (l) { openPanel(l, false); return; }
      if (A && /\.(csv|tsv)$/i.test(A.name || "")) { openPanel("sql", false); return; }
      H.choose(t("run.pick"), [
        { value: "javascript", label: t("run.js"), sub: t("run.jsSub") },
        { value: "sql", label: t("run.sql"), sub: t("run.sqlSub") }
      ]).then(function (v) { if (v) openPanel(v, false); });
    }
    // Ctrl+Shift+Enter and the toolbar button: run the tab now.
    function runNow() {
      var A = H.active(), l = A ? runLangOf(A.lang) : null;
      if (!l) { runMenu(); return; }
      if (out && lang === l) { exec(codeOfTab(), false); return; }
      openPanel(l, true);
    }
    // A box of its own for a notebook (NOTEBOOK-1): the same sealed
    // run.html, one per notebook, so a notebook's variables and tables
    // never mix with the side panel's. run(code, onMsg) resolves when the
    // code is done (or stopped) with what it said; stop() ends the
    // worker and starts a fresh one; close() removes the box.
    function kernel(l, kopts) {
      kopts = kopts || {};
      var f = null, ready = null, waiting = null, kseq = 0, kbusy = 0, tables = [];
      function ksend(m) { if (f && f.contentWindow) f.contentWindow.postMessage(m, "*"); }
      function onMsg(ev) {
        if (!f || ev.source !== f.contentWindow) return;
        var m = ev.data;
        if (!m || typeof m !== "object" || typeof m.k !== "string") return;
        if (m.k === "hello") { if (waiting && waiting.hello) waiting.hello(); return; }
        if (m.k === "ready" || m.k === "fail") { if (waiting && waiting.init) waiting.init(m.k === "ready", String(m.text || "")); return; }
        if (!kbusy || !waiting || !waiting.run) return;
        if (m.k === "stopped" || (m.k === "done" && m.id === kbusy)) {
          var w = waiting.run;
          kbusy = 0; waiting.run = null;
          w.done(m.k === "stopped" ? { stopped: true } : { ms: Number(m.ms) || 0 });
          return;
        }
        if (m.k === "out" || m.k === "table" || m.k === "clear") w0(m);
      }
      function w0(m) { if (waiting && waiting.run) { waiting.run.msgs.push(m); if (waiting.run.cb) waiting.run.cb(m); } }
      root.addEventListener("message", onMsg);
      function init() {
        ready = prepFor(l, kopts.onBytes).then(function (p) {
          tables = p[1] || [];
          return new Promise(function (resolve) {
            waiting = waiting || {};
            var go = function () {
              waiting.init = function (ok, why) { waiting.init = null; resolve({ ok: ok, why: why, tables: tables }); };
              ksend({ op: "init", lang: l, libs: p[0], tables: tables });
            };
            if (f) { go(); return; }
            waiting.hello = function () { waiting.hello = null; go(); };
            f = document.createElement("iframe");
            f.setAttribute("sandbox", "allow-scripts");
            f.setAttribute("aria-hidden", "true");
            f.setAttribute("tabindex", "-1");
            f.title = "";
            f.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
            f.src = "run.html" + (H.v ? "?v=" + H.v : "");
            document.body.appendChild(f);
          });
        }, function (e) { return { ok: false, why: String(e && e.message || e), tables: [] }; });
        return ready;
      }
      init();
      return {
        lang: l,
        ready: function () { return ready; },
        run: function (code, cb) {
          return ready.then(function (r) {
            if (!r.ok) return { fail: r.why || "?", msgs: [] };
            if (kbusy) return { busy: true, msgs: [] };
            return new Promise(function (resolve) {
              kbusy = ++kseq;
              var job = { msgs: [], cb: cb, done: function (res) { res.msgs = job.msgs; resolve(res); } };
              waiting.run = job;
              ksend({ op: "run", id: kbusy, code: String(code) });
            });
          });
        },
        busy: function () { return !!kbusy; },
        stop: function () {
          if (!kbusy) return;
          ksend({ op: "stop", id: kbusy });
          init();
        },
        close: function () {
          root.removeEventListener("message", onMsg);
          if (f) f.remove();
          f = null; waiting = null; kbusy = 0;
        }
      };
    }
    return { runMenu: runMenu, runNow: runNow, kernel: kernel, pyState: pyState };
  };
})(typeof window !== "undefined" ? window : this);
