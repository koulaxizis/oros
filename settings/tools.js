// ============================================================
// orOS Settings › System › Tools (settings/tools.js, TOOLS-1)
// ΑΥΤ-1 (Chris 2026-12-21): one page that says which tools orOS has
// and where they live: built into orOS, on orOS's own servers
// (downloaded once, when an app first needs one), or a program on this
// computer (an extra, through orOS Bridge). The list is ../tools.json,
// the same one Help › Tools is drawn from.
// Loaded by settings/settings.js only when System first opens (Settings
// size budget). Owns no setting: it reads tools.json, and only when the
// person asks, asks orOS Bridge (localtools.js) which programs this
// computer has and installs one of them. Nothing from tools.json or the
// bridge is inserted as HTML: textContent only. Strings used only here
// are added to SettingsCore's tables on load (a pack language: its i18n/<code> pack).
// ============================================================
(function () {
  "use strict";

  var STR = {
    en: {
      "tl.intro": "Every tool orOS works with and where it lives. Everything works by hand in the apps; the Assistant and Claude use the same tools.",
      "tl.help": "What each tool does and which apps use it",
      "tl.byhand": "Everything by hand: the button for each Assistant job",
      "tl.web": "Built into orOS",
      "tl.web.hint": "Part of orOS itself: here in the browser, in installed orOS, orOS Portable, orOS USB and the Android apps, also without internet.",
      "tl.hosted": "On orOS's own servers",
      "tl.hosted.hint": "Too big for every visit: an app downloads one the first time it needs it, from orOS's own copies, and keeps it on this device. The app that uses it shows what is kept and can remove it.",
      "tl.local": "Programs on this computer (extras)",
      "tl.local.hint": "Only for jobs a browser cannot do as well. orOS reaches them through orOS Bridge, for a fixed list of jobs, and works the same without them.",
      "tl.count": "{n} tools",
      "tl.mb": "{n} MB",
      "tl.look": "Look for orOS Bridge",
      "tl.looking": "Looking for orOS Bridge on this computer…",
      "tl.nobridge": "orOS Bridge is not running on this computer. It comes with installed orOS, orOS Portable and orOS USB; on its own it is on the download page.",
      "tl.download": "Download page",
      "tl.old": "This orOS Bridge is too old for programs. Update it to 0.18.0 or newer.",
      "tl.pair": "Pair this browser with orOS Bridge",
      "tl.pair.hint": "orOS Bridge shows a 6-digit code. Type it here.",
      "tl.pair.code": "Code",
      "tl.pair.send": "Pair",
      "tl.pair.fail": "That code did not work. Try again.",
      "tl.found": "Installed{v}",
      "tl.missing": "Not installed",
      "tl.install": "Install",
      "tl.installing": "Installing…",
      "tl.installFail": "Could not install it. The program's own page says how to install it by hand.",
      "tl.later": "Install it from the Software Center or its own page.",
      "tl.guide": "Guide",
      "tl.again": "Look again",
      "tl.fail": "Could not read the list of tools. Check the connection and open System again."
    },
    el: {
      "tl.intro": "Κάθε εργαλείο με το οποίο δουλεύει το orOS και πού βρίσκεται. Όλα γίνονται με το χέρι στις εφαρμογές· ο Βοηθός και το Claude χρησιμοποιούν τα ίδια εργαλεία.",
      "tl.help": "Τι κάνει κάθε εργαλείο και ποιες εφαρμογές το χρησιμοποιούν",
      "tl.byhand": "Όλα με το χέρι: το κουμπί για κάθε δουλειά του Βοηθού",
      "tl.web": "Ενσωματωμένα στο orOS",
      "tl.web.hint": "Μέρος του ίδιου του orOS: εδώ στον browser, στο εγκατεστημένο orOS, στο orOS Portable, στο orOS USB και στις εφαρμογές Android, και χωρίς internet.",
      "tl.hosted": "Στους διακομιστές του orOS",
      "tl.hosted.hint": "Πολύ μεγάλα για κάθε επίσκεψη: μια εφαρμογή κατεβάζει ένα την πρώτη φορά που το χρειάζεται, από τα αντίγραφα του orOS, και το κρατά σε αυτή τη συσκευή. Η εφαρμογή που το χρησιμοποιεί δείχνει τι κρατιέται και μπορεί να το σβήσει.",
      "tl.local": "Προγράμματα σε αυτόν τον υπολογιστή (έξτρα)",
      "tl.local.hint": "Μόνο για δουλειές που ο browser δεν κάνει το ίδιο καλά. Το orOS τα φτάνει μέσω του orOS Bridge, για μια κλειστή λίστα εργασιών, και δουλεύει το ίδιο και χωρίς αυτά.",
      "tl.count": "{n} εργαλεία",
      "tl.mb": "{n} MB",
      "tl.look": "Αναζήτηση του orOS Bridge",
      "tl.looking": "Ψάχνω το orOS Bridge σε αυτόν τον υπολογιστή…",
      "tl.nobridge": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή. Έρχεται με το εγκατεστημένο orOS, το orOS Portable και το orOS USB· μόνο του είναι στη σελίδα λήψης.",
      "tl.download": "Σελίδα λήψης",
      "tl.old": "Αυτό το orOS Bridge είναι πολύ παλιό για προγράμματα. Ενημέρωσέ το στην 0.18.0 ή νεότερη.",
      "tl.pair": "Σύνδεση αυτού του browser με το orOS Bridge",
      "tl.pair.hint": "Το orOS Bridge δείχνει έναν 6ψήφιο κωδικό. Γράψ' τον εδώ.",
      "tl.pair.code": "Κωδικός",
      "tl.pair.send": "Σύνδεση",
      "tl.pair.fail": "Ο κωδικός δεν δούλεψε. Δοκίμασε ξανά.",
      "tl.found": "Εγκατεστημένο{v}",
      "tl.missing": "Δεν είναι εγκατεστημένο",
      "tl.install": "Εγκατάσταση",
      "tl.installing": "Εγκατάσταση…",
      "tl.installFail": "Η εγκατάσταση δεν έγινε. Η σελίδα του προγράμματος λέει πώς εγκαθίσταται με το χέρι.",
      "tl.later": "Εγκατέστησέ το από το Software Center ή από τη σελίδα του.",
      "tl.guide": "Οδηγός",
      "tl.again": "Ξανά αναζήτηση",
      "tl.fail": "Η λίστα των εργαλείων δεν διαβάστηκε. Έλεγξε τη σύνδεση και άνοιξε ξανά το Σύστημα."
    }
  };
  var C0 = window.SettingsCore;
  if (C0 && C0.STRINGS) {
    ["en", "el"].forEach(function (l) {
      Object.keys(STR[l]).forEach(function (k) { if (!(k in C0.STRINGS[l])) C0.STRINGS[l][k] = STR[l][k]; });
    });
  }

  var ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
  var HTTPS_RE = /^https:\/\/[^\s"'<>\\]+$/;
  var DOWNLOAD = "https://useoros.online/download/";

  // Module state (memory only): the list, and what the bridge said.
  var list = null, listing = null, listFailed = false;
  var bridge = { state: "", tools: null, cl: null, installing: "", msg: "", code: "" };

  function loadList() {
    if (list || listing) return listing || Promise.resolve(list);
    var v = window.orosI18n && window.orosI18n.ver;
    listing = fetch("../tools.json" + (v ? "?v=" + encodeURIComponent(v) : "")).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      list = j && Array.isArray(j.tools) ? j.tools.filter(function (x) { return x && ID_RE.test(x.id); }) : [];
      return list;
    });
    listing.catch(function () { listFailed = true; listing = null; });
    return listing;
  }

  var LT = null;
  function loadLocalTools(ctx) {
    if (window.OrosLocalTools) return Promise.resolve(window.OrosLocalTools);
    if (LT) return LT;
    LT = ctx.loadScript("../localtools.js").then(function () { return window.OrosLocalTools; });
    LT.catch(function () { LT = null; });
    return LT;
  }

  function pick(o, lang) {
    if (!o || typeof o !== "object") return "";
    return String(o[lang] || o.en || "");
  }

  function look(ctx) {
    bridge.state = "looking"; bridge.msg = "";
    ctx.render();
    loadLocalTools(ctx).then(function (L) {
      if (!bridge.cl) bridge.cl = L.client(window.WebSocket, window.localStorage);
      return bridge.cl.connect();
    }).then(function (r) {
      if (r !== "ok") { bridge.state = r; ctx.render(); return; }
      return bridge.cl.tools().then(function (m) { bridge.tools = m; bridge.state = "ok"; ctx.render(); });
    }).then(null, function () { bridge.state = "nobridge"; ctx.render(); });
  }

  function pair(ctx) {
    var code = String(bridge.code || "").replace(/\D/g, "").slice(0, 6);
    bridge.msg = "";
    (code.length === 6 ? bridge.cl.sendCode(code) : bridge.cl.pair()).then(function () {
      if (code.length === 6) { bridge.code = ""; look(ctx); } else { bridge.state = "code"; ctx.render(); }
    }, function () { bridge.msg = "tl.pair.fail"; ctx.render(); });
  }

  function install(ctx, id) {
    bridge.installing = id; bridge.msg = "";
    ctx.render();
    var off = bridge.cl.on(function (m) {
      if (m.tool !== id || m.event !== "toolDone") return;
      off();
      bridge.installing = "";
      if (!m.ok) bridge.msg = "tl.installFail";
      look(ctx);
    });
    bridge.cl.install(id).then(null, function () { off(); bridge.installing = ""; bridge.msg = "tl.installFail"; ctx.render(); });
  }

  // One tier as a folded list: name, size, what it does.
  function tier(host, ctx, name, items, open) {
    var t = ctx.t, el = ctx.el;
    var c = ctx.card(t("tl." + name));
    c.setAttribute("data-k", "tools-" + name);
    c.appendChild(el("p", "hint", t("tl." + name + ".hint")));
    var d = el("details", "tl-list");
    if (open) d.open = true;
    d.appendChild(el("summary", null, t("tl.count", { n: items.length })));
    var ul = el("ul");
    items.forEach(function (x) {
      var li = el("li");
      li.appendChild(el("strong", null, String(x.name || x.id)));
      if (typeof x.mb === "number" && x.mb >= 1 && name !== "web") li.appendChild(document.createTextNode(" · " + t("tl.mb", { n: Math.round(x.mb) })));
      var w = pick(x.what, ctx.LANG);
      if (w) li.appendChild(el("div", "hint", w));
      ul.appendChild(li);
    });
    d.appendChild(ul);
    c.appendChild(d);
    host.appendChild(c);
    return c;
  }

  function localCard(host, ctx, items) {
    var t = ctx.t, el = ctx.el;
    var c = tier(host, ctx, "local", [], false);
    var d = c.querySelector("details");
    if (d) d.parentNode.removeChild(d);
    var st = bridge.state;
    if (!st || st === "nobridge" || st === "old") {
      if (st) c.appendChild(el("p", "hint", t(st === "old" ? "tl.old" : "tl.nobridge")));
      var a = el("a", "btn", t("tl.download"));
      a.href = DOWNLOAD; a.target = "_blank"; a.rel = "noopener noreferrer";
      c.appendChild(ctx.actions(ctx.button(t(st ? "tl.again" : "tl.look"), "tools-look", function () { look(ctx); }), st === "nobridge" ? a : null));
    } else if (st === "looking") {
      c.appendChild(el("p", "hint", t("tl.looking")));
    } else if (st === "pair" || st === "code") {
      c.appendChild(el("p", "hint", t(st === "code" ? "tl.pair.hint" : "tl.pair")));
      if (st === "code") {
        var inp = el("input", "dav-input");
        inp.id = "f-tools-code"; inp.inputMode = "numeric"; inp.maxLength = 6; inp.autocomplete = "off";
        inp.value = bridge.code;
        inp.addEventListener("input", function () { bridge.code = inp.value; });
        c.appendChild(ctx.row(t("tl.pair.code"), inp, { forId: "f-tools-code" }));
      }
      c.appendChild(ctx.actions(ctx.button(t("tl.pair.send"), "tools-pair", function () { pair(ctx); })));
    } else if (st === "ok") {
      items.forEach(function (x) {
        var b = bridge.tools && bridge.tools[x.id];
        var ctl = null, hint;
        if (b && b.found) hint = t("tl.found", { v: b.version ? " · " + b.version : "" });
        else if (bridge.installing === x.id) hint = t("tl.installing");
        else {
          hint = t("tl.missing");
          if (b && (b.install === "bridge" || b.install === "system")) {
            ctl = ctx.button(t("tl.install"), "tools-install-" + x.id, function () { install(ctx, x.id); });
            if (bridge.installing) ctl.disabled = true;
          } else hint += ". " + t("tl.later");
        }
        var r = ctx.row(String(x.name || x.id), ctl, { hint: hint + " " + pick(x.gap, ctx.LANG) });
        var links = el("div", "hint");
        if (ID_RE.test(x.guide || "")) {
          var g = el("a", null, t("tl.guide"));
          g.href = "#";
          g.addEventListener("click", function (e) { e.preventDefault(); ctx.openHelpTopic(x.guide); });
          links.appendChild(g);
        }
        if (HTTPS_RE.test(x.home || "")) {
          if (links.childNodes.length) links.appendChild(document.createTextNode(" · "));
          var h = el("a", null, x.home.replace(/^https:\/\//, "").replace(/\/$/, ""));
          h.href = x.home; h.target = "_blank"; h.rel = "noopener noreferrer";
          links.appendChild(h);
        }
        if (links.childNodes.length) r.appendChild(links);
        c.appendChild(r);
      });
      c.appendChild(ctx.actions(ctx.button(t("tl.again"), "tools-look", function () { look(ctx); })));
    }
    if (bridge.msg) {
      var m = el("p", "hint", t(bridge.msg));
      m.setAttribute("role", "status");
      c.appendChild(m);
    }
  }

  function draw(host, ctx) {
    var t = ctx.t, el = ctx.el;
    var top = ctx.card(null);
    top.appendChild(el("p", "hint", t("tl.intro")));
    top.appendChild(ctx.linkRow(t("tl.help"), "tools-help", function () { ctx.openHelpTopic("tools"); }));
    top.appendChild(ctx.linkRow(t("tl.byhand"), "tools-byhand", function () { ctx.openHelpTopic("byhand"); }));
    host.appendChild(top);
    if (!list) {
      var wait = el("p", "hint", t(listFailed ? "tl.fail" : "tl.loading"));
      host.appendChild(wait);
      loadList().then(function () { if (host.isConnected) ctx.render(); }, function () { wait.textContent = t("tl.fail"); });
      return;
    }
    var by = { web: [], hosted: [], local: [] };
    list.forEach(function (x) { if (by[x.tier]) by[x.tier].push(x); });
    tier(host, ctx, "web", by.web, false);
    tier(host, ctx, "hosted", by.hosted, false);
    localCard(host, ctx, by.local);
  }

  window.SettingsTools = { draw: draw, STRINGS: STR };
})();
