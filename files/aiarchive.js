// ============================================================
// orOS Files — aiarchive.js (AI-DATA, plan «orOS offline and without
// AI» wave 2, Chris 2026-12-31; pure logic, v1.0.0)
// Turns the data export of an AI service into plain text files the
// person keeps in Files (and finds with the search), with or without
// AI and without the Assistant:
//   - Claude    Settings › Privacy › Export data (ZIP): conversations.json,
//               projects.json (name, description, prompt_template,
//               docs [{ filename, content }]), memories.json
//               (conversations_memory, project_memories { uuid: text });
//               Settings › Memory › Export (ZIP of Markdown files).
//   - ChatGPT   Settings › Data controls › Export data (ZIP):
//               conversations.json.
//   - Gemini    Google Takeout › My Activity › Gemini Apps:
//               MyActivity.json (or .html) [{ header, title, time,
//               products, safeHtmlItem: [{ html }] }].
//   - Any .md or .txt file in the ZIP is kept as it is.
// Everything is DATA: nothing is run; HTML becomes plain text here
// (tags dropped, entities decoded), never markup.
// The conversations are read by assistant/import.js (parseJson), the
// same reader as the Assistant's own import.
// build(src, Imp) → Promise<{ source, files: [{ rel, text }], stats }>
//   src = { names: [path in the ZIP], text(name) → Promise<string> }
//   Imp = OrosAssistantImport (assistant/import.js)
// UMD: window.OrosAIArchive in the browser, module.exports in Node.
// ============================================================
(function (root) {
  "use strict";

  var MAX_FILES = 6000;                 // files written from one export
  var MAX_JSON = 80 * 1024 * 1024;      // one JSON file read
  var MAX_DOC = 4 * 1024 * 1024;        // one project document or kept file
  var NAME_MAX = 80;

  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function str(v) { return typeof v === "string" ? v : ""; }
  function base(n) { return String(n).split("/").pop(); }
  function json(t) { try { return JSON.parse(t); } catch (e) { return null; } }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(ms) {
    if (!ms) return "";
    var d = new Date(ms);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function hm(ms) { var d = new Date(ms); return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()); }
  function when(v) {
    if (typeof v === "number" && isFinite(v) && v > 0) return Math.round(v > 1e11 ? v : v * 1000);
    if (typeof v === "string" && v) { var t = Date.parse(v); if (isFinite(t)) return t; }
    return 0;
  }
  // A safe file or folder name: no path parts, no characters Windows
  // or Android refuse, no leading dot, at most NAME_MAX characters.
  function safeName(s, fallback) {
    var n = String(s || "").replace(/\.\.+[\\/]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\s+/g, " ").trim().replace(/^[.\s-]+/, "").replace(/[.\s]+$/, "");
    if (n.length > NAME_MAX) n = n.slice(0, NAME_MAX).trim();
    if (!n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = fallback || "untitled";
    return n;
  }
  // HTML → plain text (Gemini's answers): block ends become new lines,
  // every tag goes, the usual entities are decoded. Never markup.
  var ENT = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
  function htmlText(h) {
    var s = String(h || "")
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr|pre|blockquote|table|ul|ol)\s*>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]*>/g, "");
    s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, e) {
      if (e[0] === "#") {
        var c = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return c > 0 && c < 0x110000 && !(c >= 0xd800 && c < 0xe000) ? String.fromCodePoint(c) : "";
      }
      var k = e.toLowerCase();
      return Object.prototype.hasOwnProperty.call(ENT, k) ? ENT[k] : m;
    });
    return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  var WHO = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" };

  // One conversation (assistant/import.js conv) as Markdown.
  function convText(c, src, L) {
    var head = "# " + (c.title || L.untitled) + "\n\n" + WHO[src] +
      (c.from ? " · " + ymd(c.from) + (c.to && ymd(c.to) !== ymd(c.from) ? " – " + ymd(c.to) : "") : "") + "\n";
    var body = c.msgs.map(function (m) {
      return "\n## " + (m.r === "user" ? L.you : WHO[src]) + "\n\n" + m.text + "\n";
    }).join("");
    return head + body;
  }

  function Out() {
    var files = [], used = {}, over = false;
    return {
      files: files,
      over: function () { return over; },
      // rel = folder parts + a file name; the same path twice gets " (2)"
      add: function (parts, name, ext, text) {
        if (files.length >= MAX_FILES) { over = true; return false; }
        var dir = parts.map(function (p) { return safeName(p, "folder"); }).join("/");
        var stem = safeName(name, "untitled"), rel, k = 1;
        do {
          rel = (dir ? dir + "/" : "") + stem + (k > 1 ? " (" + k + ")" : "") + ext;
          k++;
        } while (used[rel.toLowerCase()]);
        used[rel.toLowerCase()] = 1;
        files.push({ rel: rel, text: String(text) });
        return true;
      }
    };
  }

  // A document's name → [stem, extension]: a text extension stays,
  // anything else is saved as .txt (it is text, never run).
  function docName(name) {
    var m = /^(.+?)\.([a-z0-9]{1,8})$/i.exec(name || "");
    if (m && /^(md|txt|csv|tsv|json|yaml|yml|py|sql|tex|rst|org)$/i.test(m[2])) return [m[1], "." + m[2].toLowerCase()];
    return [name, ".txt"];
  }

  // L = { untitled, you, memory, instructions, projectMemory } (the app's words)
  function build(src, Imp, L) {
    L = L || {};
    L.untitled = L.untitled || "Untitled";
    L.you = L.you || "You";
    L.memory = L.memory || "Memory";
    L.instructions = L.instructions || "Instructions";
    var out = Out();
    var stats = { convs: 0, projects: 0, docs: 0, memory: 0, gemini: 0, kept: 0, skipped: 0 };
    var srcs = {};
    var names = (src && Array.isArray(src.names) ? src.names : []).filter(function (n) { return typeof n === "string" && !/\/$/.test(n); });
    function pick(rx) {
      var hit = null;
      names.forEach(function (n) { if (rx.test(n) && (!hit || n.length < hit.length)) hit = n; });
      return hit;
    }
    function read(n) {
      return Promise.resolve(src.text(n, MAX_JSON)).then(function (t) { return typeof t === "string" ? t : ""; }, function () { return ""; });
    }
    var used = {};
    var chain = Promise.resolve();
    var projNames = {};

    // 1. conversations.json (Claude or ChatGPT)
    var convN = pick(/(^|\/)conversations\.json$/i);
    if (convN && Imp && typeof Imp.parseJson === "function") {
      used[convN] = 1;
      chain = chain.then(function () { return read(convN); }).then(function (t) {
        var v = json(t);
        var res = v === null ? { error: "bad" } : Imp.parseJson(v);
        if (res.error) { stats.skipped++; return; }
        srcs[res.source] = 1;
        stats.skipped += res.skipped || 0;
        res.convs.slice().sort(function (a, b) { return (a.from || 0) - (b.from || 0); }).forEach(function (c) {
          var name = (c.from ? ymd(c.from) + " " : "") + (c.title || L.untitled);
          if (out.add(["Conversations"], name, ".md", convText(c, res.source, L))) stats.convs++;
        });
      });
    }

    // 2. Claude projects.json: instructions and documents per project
    var projN = pick(/(^|\/)projects\.json$/i);
    if (projN) {
      used[projN] = 1;
      chain = chain.then(function () { return read(projN); }).then(function (t) {
        var v = json(t);
        if (isObj(v) && Array.isArray(v.projects)) v = v.projects;
        if (!Array.isArray(v)) return;
        srcs.claude = 1;
        v.forEach(function (p) {
          if (!isObj(p)) return;
          var pname = safeName(str(p.name), "Project");
          if (p.uuid) projNames[String(p.uuid)] = pname;
          var lines = ["# " + (str(p.name) || pname)];
          var when0 = when(p.created_at);
          if (when0) lines.push("", "Claude · " + ymd(when0));
          if (str(p.description).trim()) lines.push("", str(p.description).trim());
          if (str(p.prompt_template).trim()) lines.push("", "## " + L.instructions, "", str(p.prompt_template).trim());
          out.add(["Projects", pname], "README", ".md", lines.join("\n") + "\n");
          stats.projects++;
          (Array.isArray(p.docs) ? p.docs : []).forEach(function (d) {
            if (!isObj(d)) return;
            var c = str(d.content);
            if (!c) return;
            if (c.length > MAX_DOC) { c = c.slice(0, MAX_DOC); stats.skipped++; }
            var fn = str(d.filename) || L.untitled;
            var dn = docName(fn);
            if (out.add(["Projects", pname], dn[0], dn[1], c)) stats.docs++;
          });
        });
      });
    }

    // 3. Claude memories.json
    var memN = pick(/(^|\/)memories\.json$/i);
    if (memN) {
      used[memN] = 1;
      chain = chain.then(function () { return read(memN); }).then(function (t) {
        var v = json(t);
        var list = Array.isArray(v) ? v : isObj(v) ? [v] : [];
        list.forEach(function (m) {
          if (!isObj(m)) return;
          srcs.claude = 1;
          var cm = str(m.conversations_memory).trim();
          if (cm && out.add(["Memory"], L.memory, ".md", "# " + L.memory + "\n\n" + cm + "\n")) stats.memory++;
          var pm = isObj(m.project_memories) ? m.project_memories : {};
          Object.keys(pm).forEach(function (id) {
            var txt = str(pm[id]).trim();
            if (!txt) return;
            var pname = projNames[id] || safeName(id, "Project");
            if (out.add(["Projects", pname], L.memory, ".md", "# " + L.memory + "\n\n" + txt + "\n")) stats.memory++;
          });
        });
      });
    }

    // 4. Gemini (Google Takeout, My Activity): the JSON, else the HTML
    var gemJ = names.filter(function (n) { return /(^|\/)MyActivity\.json$/i.test(n); });
    var gemH = names.filter(function (n) { return /(^|\/)MyActivity\.html?$/i.test(n) && /gemini|bard/i.test(n); });
    gemJ.forEach(function (n) {
      used[n] = 1;
      chain = chain.then(function () { return read(n); }).then(function (t) {
        var v = json(t);
        if (!Array.isArray(v)) return;
        var byMonth = {};
        v.forEach(function (e) {
          if (!isObj(e)) return;
          // Gemini's own entries; in a folder named for Gemini (Takeout
          // names it in the account's language) also those that say no product
          var prods = Array.isArray(e.products) ? e.products.join(" ") : "";
          if (!/gemini|bard/i.test(str(e.header) + " " + prods) && !(prods === "" && /gemini|bard/i.test(n))) return;
          var ms = when(e.time);
          var q = str(e.title).trim().replace(/^Prompted\s+/, "");
          var a = (Array.isArray(e.safeHtmlItem) ? e.safeHtmlItem : []).map(function (x) { return isObj(x) ? htmlText(x.html) : ""; })
            .filter(Boolean).join("\n\n");
          if (!q && !a) return;
          var k = ms ? ymd(ms).slice(0, 7) : "undated";
          (byMonth[k] = byMonth[k] || []).push({ ms: ms, q: q, a: a });
        });
        Object.keys(byMonth).sort().forEach(function (k) {
          var rows = byMonth[k].sort(function (x, y) { return x.ms - y.ms; });
          var txt = "# Gemini · " + k + "\n" + rows.map(function (r) {
            return "\n## " + (r.ms ? ymd(r.ms) + " " + hm(r.ms) : "") + "\n\n" + (r.q ? "**" + r.q.replace(/\*/g, "\\*") + "**\n\n" : "") + (r.a ? r.a + "\n" : "");
          }).join("");
          if (out.add(["Gemini"], k, ".md", txt)) { stats.gemini += rows.length; srcs.gemini = 1; }
        });
      });
    });
    if (!gemJ.length) gemH.forEach(function (n) {
      used[n] = 1;
      chain = chain.then(function () { return read(n); }).then(function (t) {
        var txt = htmlText(t);
        if (txt && out.add(["Gemini"], "My Activity", ".md", "# Gemini\n\n" + txt + "\n")) { stats.gemini++; srcs.gemini = 1; }
      });
    });

    // 5. Markdown and text files in the export (Claude's memory export, notes)
    names.forEach(function (n) {
      if (used[n] || !/\.(md|txt)$/i.test(n)) return;
      chain = chain.then(function () { return read(n); }).then(function (t) {
        if (!t) return;
        if (t.length > MAX_DOC) { t = t.slice(0, MAX_DOC); stats.skipped++; }
        var parts = n.split("/").slice(0, -1).filter(function (p) { return p && p !== "." && p !== ".."; });
        var nm = base(n).replace(/\.(md|txt)$/i, ""), ext = /\.md$/i.test(n) ? ".md" : ".txt";
        if (out.add(["Files"].concat(parts), nm, ext, t)) stats.kept++;
      });
    });

    return chain.then(function () {
      var s = Object.keys(srcs);
      return { source: s.length === 1 ? s[0] : s.length ? "mixed" : "", files: out.files, stats: stats, over: out.over() };
    });
  }

  var API = { build: build, htmlText: htmlText, safeName: safeName, MAX_FILES: MAX_FILES };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.OrosAIArchive = API;
})(typeof self !== "undefined" ? self : this);
