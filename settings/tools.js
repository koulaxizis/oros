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
// computer has and installs one of them. Without internet (PACKS-1):
// ../packs.js keeps the offline packs only on a tap. Nothing from tools.json or the
// bridge is inserted as HTML: textContent only. Strings used only here
// are added to SettingsCore's tables on load (a pack language: its i18n/<code> pack).
// ============================================================
(function () {
  "use strict";

  var STR = {
    en: {
      "tl.off": "Without internet",
      "tl.off.hint": "Keep what the apps download on first use on this device now, so they work with no internet from the first day. Each pack is downloaded once, checked file by file, and kept across updates.",
      "tl.off.all": "Download everything ({mb} MB)",
      "tl.off.get": "Download",
      "tl.off.drop": "Remove",
      "tl.off.cancel": "Stop",
      "tl.off.kept": "Kept on this device",
      "tl.off.part": "Partly kept ({p}%)",
      "tl.off.none": "Not kept",
      "tl.off.size": "{mb} MB",
      "tl.off.busy": "Downloading {name}: {done} of {total} MB",
      "tl.off.used": "Kept for use without internet: {have} of {total} MB.",
      "tl.off.room": "This device has about {free} MB free for orOS, and this needs {need} MB. Free some space or download one pack at a time.",
      "tl.off.sticky": "The browser keeps these files for good.",
      "tl.off.stick": "They are kept once in this orOS's own folder (on the stick), for every user and browser profile.",
      "tl.off.loose": "The browser may clear these files when the device runs low on space; orOS asked it to keep them.",
      "tl.off.fail.download": "A file could not be downloaded. Check the connection and try again: what arrived is kept.",
      "tl.off.fail.hash": "A file did not arrive whole, so it was not kept. Try again.",
      "tl.off.fail.quota": "The device ran out of space. Free some space and try again: what arrived is kept.",
      "tl.off.fail.cancelled": "Stopped. What arrived is kept; Download goes on from there.",
      "tl.off.fail.load": "The list of packs could not be read. Check the connection and open this page again.",
      "tl.off.check": "Check without internet",
      "tl.off.checkHead": "With no internet now:",
      "tl.off.yes": "{name}: works",
      "tl.off.no": "{name}: needs internet (download the pack)",
      "tl.off.sw": "orOS itself opens with no internet on this device.",
      "tl.off.nosw": "orOS itself is not stored for offline use yet on this device: open it once more with internet, then check again.",
      "tl.off.llm": "The Assistant's model on this device (WebLLM, about 1 GB) is downloaded in Assistant › Settings.",
      "tl.off.llmOpen": "Open the Assistant",
      "tl.intro": "Every tool orOS works with and where it lives. Everything works by hand in the apps; the Assistant and Claude use the same tools.",
      "tl.help": "What each tool does and which apps use it",
      "tl.byhand": "Everything by hand: the button for each Assistant job",
      "tl.web": "Built into orOS",
      "tl.web.hint": "Part of orOS itself: here in the browser, in installed orOS, orOS Portable, orOS USB and the Android apps, also without internet.",
      "tl.hosted": "On orOS's own servers",
      "tl.hosted.hint": "Too big for every visit: an app downloads one the first time it needs it, from orOS's own copies, and keeps it on this device. The app that uses it shows what is kept and can remove it.",
      "tl.local": "Programs on this computer (extras)",
      "tl.extra": "Programs you use by themselves (extras)",
      "tl.extra.hint": "Install them from the Software Center on orOS USB or Windows, and open them yourself. Each has a guide in Help › Tools.",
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
      "tl.off": "Χωρίς internet",
      "tl.off.hint": "Κράτα τώρα σε αυτή τη συσκευή ό,τι κατεβάζουν οι εφαρμογές την πρώτη φορά, ώστε να δουλεύουν χωρίς internet από την πρώτη μέρα. Κάθε πακέτο κατεβαίνει μία φορά, ελέγχεται αρχείο προς αρχείο και μένει και μετά τις ενημερώσεις.",
      "tl.off.all": "Κατέβασε τα πάντα ({mb} MB)",
      "tl.off.get": "Λήψη",
      "tl.off.drop": "Αφαίρεση",
      "tl.off.cancel": "Διακοπή",
      "tl.off.kept": "Υπάρχει σε αυτή τη συσκευή",
      "tl.off.part": "Υπάρχει εν μέρει ({p}%)",
      "tl.off.none": "Δεν υπάρχει",
      "tl.off.size": "{mb} MB",
      "tl.off.busy": "Λήψη: {name}, {done} από {total} MB",
      "tl.off.used": "Για χρήση χωρίς internet: {have} από {total} MB.",
      "tl.off.room": "Η συσκευή έχει περίπου {free} MB ελεύθερα για το orOS και αυτό θέλει {need} MB. Ελευθέρωσε χώρο ή κατέβασε ένα πακέτο τη φορά.",
      "tl.off.sticky": "Ο browser κρατά αυτά τα αρχεία μόνιμα.",
      "tl.off.stick": "Φυλάγονται μία φορά στον φάκελο αυτού του orOS (στο stick), για κάθε χρήστη και κάθε προφίλ browser.",
      "tl.off.loose": "Ο browser μπορεί να σβήσει αυτά τα αρχεία αν γεμίσει η συσκευή· το orOS του ζήτησε να τα κρατήσει.",
      "tl.off.fail.download": "Ένα αρχείο δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά: ό,τι ήρθε μένει.",
      "tl.off.fail.hash": "Ένα αρχείο δεν ήρθε ολόκληρο, οπότε δεν κρατήθηκε. Δοκίμασε ξανά.",
      "tl.off.fail.quota": "Η συσκευή γέμισε. Ελευθέρωσε χώρο και δοκίμασε ξανά: ό,τι ήρθε μένει.",
      "tl.off.fail.cancelled": "Σταμάτησε. Ό,τι ήρθε μένει· η Λήψη συνεχίζει από εκεί.",
      "tl.off.fail.load": "Η λίστα των πακέτων δεν διαβάστηκε. Έλεγξε τη σύνδεση και άνοιξε ξανά αυτή τη σελίδα.",
      "tl.off.check": "Έλεγχος χωρίς internet",
      "tl.off.checkHead": "Χωρίς internet αυτή τη στιγμή:",
      "tl.off.yes": "{name}: δουλεύει",
      "tl.off.no": "{name}: θέλει internet (κατέβασε το πακέτο)",
      "tl.off.sw": "Το ίδιο το orOS ανοίγει χωρίς internet σε αυτή τη συσκευή.",
      "tl.off.nosw": "Το ίδιο το orOS δεν έχει αποθηκευτεί ακόμη για χρήση χωρίς internet σε αυτή τη συσκευή: άνοιξέ το άλλη μία φορά με internet και έλεγξε ξανά.",
      "tl.off.llm": "Το μοντέλο του Βοηθού πάνω στη συσκευή (WebLLM, περίπου 1 GB) κατεβαίνει στον Βοηθό › Ρυθμίσεις.",
      "tl.off.llmOpen": "Άνοιξε τον Βοηθό",
      "tl.intro": "Κάθε εργαλείο με το οποίο δουλεύει το orOS και πού βρίσκεται. Όλα γίνονται με το χέρι στις εφαρμογές· ο Βοηθός και το Claude χρησιμοποιούν τα ίδια εργαλεία.",
      "tl.help": "Τι κάνει κάθε εργαλείο και ποιες εφαρμογές το χρησιμοποιούν",
      "tl.byhand": "Όλα με το χέρι: το κουμπί για κάθε δουλειά του Βοηθού",
      "tl.web": "Ενσωματωμένα στο orOS",
      "tl.web.hint": "Μέρος του ίδιου του orOS: εδώ στον browser, στο εγκατεστημένο orOS, στο orOS Portable, στο orOS USB και στις εφαρμογές Android, και χωρίς internet.",
      "tl.hosted": "Στους διακομιστές του orOS",
      "tl.hosted.hint": "Πολύ μεγάλα για κάθε επίσκεψη: μια εφαρμογή κατεβάζει ένα την πρώτη φορά που το χρειάζεται, από τα αντίγραφα του orOS, και το κρατά σε αυτή τη συσκευή. Η εφαρμογή που το χρησιμοποιεί δείχνει τι κρατιέται και μπορεί να το σβήσει.",
      "tl.local": "Προγράμματα σε αυτόν τον υπολογιστή (έξτρα)",
      "tl.extra": "Προγράμματα που χρησιμοποιείς μόνα τους (έξτρα)",
      "tl.extra.hint": "Τα εγκαθιστάς από το Software Center στο orOS USB ή στα Windows και τα ανοίγεις μόνος σου. Το καθένα έχει οδηγό στη Βοήθεια › Εργαλεία.",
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

  // ---- Without internet (PACKS-1, ΑΥΤ-2): ../packs.js ----
  var off = { P: null, loading: false, failed: false, defs: null, files: {}, held: null, busy: "", done: 0, total: 0,
              stop: false, msg: "", sticky: null, est: null, check: false };
  function mb(n) { return Math.max(1, Math.round(n / 1e6)); }
  function offLoad(ctx) {
    if (off.P || off.loading) return;
    off.loading = true;
    ctx.loadScript("../packs.js").then(function () {
      var P = window.OrosPacks;
      return P.load().then(function (d) {
        return Promise.all(d.packs.map(P.files)).then(function (lists) {
          // OFFICE-1: a pack for computers only is not offered on phones and tablets.
          var computer = false;
          try {
            var mem = navigator.deviceMemory;
            computer = window.matchMedia("(hover: hover) and (pointer: fine)").matches && !(typeof mem === "number" && mem < 4);
          } catch (e) {}
          off.defs = d.packs.filter(function (p) { return p && ID_RE.test(p.id || "") && (!p.computers || computer); });
          d.packs.forEach(function (p, i) { off.files[p.id] = lists[i]; });
          return P.syncStick().then(null, function () {}).then(function () {
            return Promise.all([P.held(P.all(lists)), P.persisted(), P.estimate(), P.stick()]);
          });
        }).then(function (r) { off.held = r[0]; off.sticky = r[1]; off.est = r[2]; off.onStick = r[3]; off.P = P; });
      });
    }).then(null, function () { off.failed = true; }).then(function () { off.loading = false; ctx.render(); });
  }
  function offAll() { return off.P.all(off.defs.map(function (p) { return off.files[p.id]; })); }
  function offGet(ctx, ids) {
    var P = off.P, files = P.all(ids.map(function (id) { return off.files[id]; }));
    var todo = files.filter(function (f) { return !off.held.has(f.url); });
    var need = todo.reduce(function (n, f) { return n + f.size; }, 0);
    off.msg = "";
    if (off.est && off.est.quota && off.est.quota - off.est.usage < need * 1.1) {
      off.msg = t2(ctx, "tl.off.room", { free: mb(Math.max(0, off.est.quota - off.est.usage)), need: mb(need) });
      ctx.render(); return;
    }
    off.busy = ids.length > 1 ? "all" : ids[0]; off.done = 0; off.total = need; off.stop = false;
    var kept = P.kept();
    ids.forEach(function (id) { if (kept.indexOf(id) === -1) kept.push(id); });
    P.setKept(kept);
    ctx.render();
    P.persist().then(function (p) { off.sticky = p; });
    P.get(files, {
      onBytes: function (n) { off.done += n; var b = document.querySelector("[data-k=tools-off-progress]"); if (b) { b.value = off.done; b.setAttribute("aria-valuetext", mb(off.done) + " MB"); } },
      cancelled: function () { return off.stop; }
    }).then(null, function (e) {
      var c = e && e.code;
      off.msg = ctx.t(c === "hash" ? "tl.off.fail.hash" : c === "quota" ? "tl.off.fail.quota" : c === "cancelled" ? "tl.off.fail.cancelled" : "tl.off.fail.download");
    }).then(function () {
      return Promise.all([P.held(offAll()), P.estimate()]).then(function (r) { off.held = r[0]; off.est = r[1]; });
    }).then(function () { off.busy = ""; ctx.render(); }, function () { off.busy = ""; ctx.render(); });
  }
  function offDrop(ctx, id) {
    var P = off.P, kept = P.kept().filter(function (k) { return k !== id; });
    P.setKept(kept);
    var keep = P.all(kept.map(function (k) { return off.files[k] || []; }));
    P.drop(off.files[id] || [], keep).then(function () {
      return Promise.all([P.held(offAll()), P.estimate()]);
    }).then(function (r) { off.held = r[0]; off.est = r[1]; ctx.render(); });
  }
  function t2(ctx, k, v) { return ctx.t(k, v); }
  function offCard(host, ctx) {
    var t = ctx.t, el = ctx.el;
    var c = ctx.card(t("tl.off"));
    c.setAttribute("data-k", "tools-off");
    c.appendChild(el("p", "hint", t("tl.off.hint")));
    host.appendChild(c);
    if (!off.P) {
      c.appendChild(el("p", "hint", t(off.failed ? "tl.off.fail.load" : "tl.loading")));
      if (!off.failed) offLoad(ctx);
      return;
    }
    var P = off.P, every = offAll(), sAll = P.status(every, off.held);
    c.appendChild(el("p", "hint", t("tl.off.used", { have: Math.round(sAll.haveBytes / 1e6), total: mb(sAll.bytes) }) +
      (off.onStick ? " " + t("tl.off.stick") : sAll.have ? " " + t(off.sticky ? "tl.off.sticky" : "tl.off.loose") : "")));
    off.defs.forEach(function (p) {
      var st = P.status(off.files[p.id], off.held), ctl = null;
      var state = st.n && st.have === st.n ? t("tl.off.kept") : st.have ? t("tl.off.part", { p: Math.floor(100 * st.haveBytes / st.bytes) }) : t("tl.off.none");
      if (!off.busy) {
        if (st.have === st.n && st.n) ctl = ctx.button(t("tl.off.drop"), "tools-off-drop-" + p.id, function () { offDrop(ctx, p.id); });
        else ctl = ctx.button(t("tl.off.get"), "tools-off-get-" + p.id, function () { offGet(ctx, [p.id]); });
        if (!st.n) ctl.disabled = true;
      }
      var hint = state + " · " + t("tl.off.size", { mb: mb(st.bytes) }) + ". " + pick(p.what, ctx.LANG);
      c.appendChild(ctx.row(pick(p.name, ctx.LANG) || p.id, ctl, { hint: hint }));
    });
    if (off.busy) {
      var name = off.busy === "all" ? t("tl.off") : pick((off.defs.filter(function (p) { return p.id === off.busy; })[0] || {}).name, ctx.LANG);
      var pr = el("progress");
      pr.max = Math.max(1, off.total); pr.value = off.done; pr.setAttribute("data-k", "tools-off-progress");
      pr.setAttribute("aria-label", t("tl.off.busy", { name: name, done: mb(off.done), total: mb(off.total) }));
      var line = el("p", "hint", t("tl.off.busy", { name: name, done: mb(off.done), total: mb(off.total) }));
      line.setAttribute("role", "status");
      c.appendChild(line); c.appendChild(pr);
      c.appendChild(ctx.actions(ctx.button(t("tl.off.cancel"), "tools-off-stop", function () { off.stop = true; })));
    } else {
      var rest = every.filter(function (f) { return !off.held.has(f.url); }).reduce(function (n, f) { return n + f.size; }, 0);
      var allB = ctx.button(t("tl.off.all", { mb: mb(rest || sAll.bytes) }), "tools-off-all", function () { offGet(ctx, off.defs.map(function (p) { return p.id; })); });
      if (!rest) allB.disabled = true;
      c.appendChild(ctx.actions(allB, ctx.button(t("tl.off.check"), "tools-off-check", function () { off.check = !off.check; ctx.render(); })));
    }
    if (off.msg) {
      var m = el("p", "hint", off.msg);
      m.setAttribute("role", "alert");
      c.appendChild(m);
    }
    if (off.check) {
      var box = el("div", "tl-check");
      box.setAttribute("data-k", "tools-off-result");
      box.appendChild(el("p", null, t("tl.off.checkHead")));
      var ctl2 = navigator.serviceWorker && navigator.serviceWorker.controller;
      box.appendChild(el("p", "hint", t(ctl2 ? "tl.off.sw" : "tl.off.nosw")));
      var ul = el("ul");
      off.defs.forEach(function (p) {
        var st = P.status(off.files[p.id], off.held), ok = st.n && st.have === st.n;
        ul.appendChild(el("li", ok ? "tl-yes" : "tl-no", t(ok ? "tl.off.yes" : "tl.off.no", { name: pick(p.name, ctx.LANG) || p.id })));
      });
      box.appendChild(ul);
      box.appendChild(el("p", "hint", t("tl.off.llm")));
      if (ctx.act) box.appendChild(ctx.actions(ctx.button(t("tl.off.llmOpen"), "tools-off-llm", function () { ctx.act("openApp", "assistant"); })));
      c.appendChild(box);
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
    var by = { web: [], hosted: [], local: [], extra: [] };
    list.forEach(function (x) { if (by[x.tier]) by[x.tier].push(x); });
    offCard(host, ctx);
    tier(host, ctx, "web", by.web, false);
    tier(host, ctx, "hosted", by.hosted, false);
    localCard(host, ctx, by.local);
    if (by.extra.length) tier(host, ctx, "extra", by.extra, false);
  }

  window.SettingsTools = { draw: draw, STRINGS: STR, _off: off };
})();
