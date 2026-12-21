// ============================================================
// orOS Help — gen.js: the pages drawn from a list (TOOLS-1, BYHAND-1)
// Help › Tools comes from ../tools.json and Help › Everything by hand
// from ../byhand.json (ΑΥΤ-1 and ΑΥΤ-4, Chris 2026-12-21): one source,
// so a tool is never written up twice. Each list becomes the text of a
// guide page in the language asked for (English when a text is missing),
// which help.js parses like any other page. Only plain text from the
// lists goes in: markup characters of the guide syntax are taken out,
// links are only app:<id>, help:t/<id> and the https home pages.
// Pure: no DOM. window.OrosHelpGen (browser) or module.exports (tests).
// ============================================================
(function (root) {
  "use strict";

  var ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
  var HTTPS_RE = /^https:\/\/[^\s"'<>\\()\[\]]+$/;

  var S = {
    en: {
      "tools.title": "Tools",
      "tools.intro": "Every tool orOS works with, where it lives and which apps use it. Everything here works by hand in the app named; the Assistant and Claude use the same tools.",
      "tools.web": "Built into orOS",
      "tools.web.hint": "Runs in the browser, so it is also in installed orOS, orOS Portable, orOS USB and the Android apps.",
      "tools.hosted": "On orOS's own servers",
      "tools.hosted.hint": "Too big for every visit: downloaded once, the first time an app needs it, from orOS's own copies on GitHub Pages, then kept on this device.",
      "tools.local": "Programs on this computer (extras)",
      "tools.local.hint": "Only where no orOS app covers the need. The Software Center installs them on orOS USB and on Windows; orOS reaches them through orOS Bridge for a closed list of jobs. orOS works the same without them.",
      "tools.licence": "Licence: {v}.", "tools.size": "Size: {v} MB.", "tools.home": "Home page",
      "tools.gap": "What it adds", "tools.guide": "Guide", "tools.alsoLocal": "On a computer it can also use: {v}.", "tools.alsoWeb": "Without it: {v}.",
      "tools.settings": "Settings › System › Tools shows what this device has and installs the programs.",
      "byhand.title": "Everything by hand",
      "byhand.intro": "Whatever the Assistant or Claude (through orOS Gate) can do, you can do yourself in the app, with no AI. Here is each of their tools with the button that does the same work.",
      "byhand.meta": "About Claude and orOS Gate",
      "byhand.outside": "On your own accounts elsewhere",
      "byhand.tool": "tool"
    },
    el: {
      "tools.title": "Εργαλεία",
      "tools.intro": "Κάθε εργαλείο με το οποίο δουλεύει το orOS, πού βρίσκεται και ποιες εφαρμογές το χρησιμοποιούν. Όλα εδώ γίνονται με το χέρι στην εφαρμογή που αναφέρεται· ο Βοηθός και το Claude χρησιμοποιούν τα ίδια εργαλεία.",
      "tools.web": "Ενσωματωμένα στο orOS",
      "tools.web.hint": "Τρέχουν στον browser, άρα υπάρχουν και στο εγκατεστημένο orOS, στο orOS Portable, στο orOS USB και στις εφαρμογές Android.",
      "tools.hosted": "Στους διακομιστές του orOS",
      "tools.hosted.hint": "Πολύ μεγάλα για κάθε επίσκεψη: κατεβαίνουν μία φορά, την πρώτη φορά που τα χρειάζεται μια εφαρμογή, από τα αντίγραφα του orOS στο GitHub Pages, και μένουν σε αυτή τη συσκευή.",
      "tools.local": "Προγράμματα σε αυτόν τον υπολογιστή (έξτρα)",
      "tools.local.hint": "Μόνο όπου καμία εφαρμογή orOS δεν καλύπτει την ανάγκη. Το Software Center τα εγκαθιστά στο orOS USB και στα Windows· το orOS τα φτάνει μέσω του orOS Bridge για μια κλειστή λίστα εργασιών. Το orOS δουλεύει το ίδιο και χωρίς αυτά.",
      "tools.licence": "Άδεια: {v}.", "tools.size": "Μέγεθος: {v} MB.", "tools.home": "Αρχική σελίδα",
      "tools.gap": "Τι προσθέτει", "tools.guide": "Οδηγός", "tools.alsoLocal": "Σε υπολογιστή μπορεί να χρησιμοποιήσει και: {v}.", "tools.alsoWeb": "Χωρίς αυτό: {v}.",
      "tools.settings": "Οι Ρυθμίσεις › Σύστημα › Εργαλεία δείχνουν τι έχει αυτή η συσκευή και εγκαθιστούν τα προγράμματα.",
      "byhand.title": "Όλα με το χέρι",
      "byhand.intro": "Ό,τι μπορεί να κάνει ο Βοηθός ή το Claude (μέσω του orOS Gate), μπορείς να το κάνεις κι εσύ στην εφαρμογή, χωρίς AI. Εδώ είναι κάθε εργαλείο τους με το κουμπί που κάνει την ίδια δουλειά.",
      "byhand.meta": "Για το Claude και το orOS Gate",
      "byhand.outside": "Στους δικούς σου λογαριασμούς αλλού",
      "byhand.tool": "εργαλείο"
    },
    de: {
      "tools.title": "Werkzeuge",
      "tools.intro": "Jedes Werkzeug, mit dem orOS arbeitet, wo es liegt und welche Apps es nutzen. Alles hier geht von Hand in der genannten App; der Assistent und Claude nutzen dieselben Werkzeuge.",
      "tools.web": "In orOS eingebaut",
      "tools.web.hint": "Läuft im Browser, also auch im installierten orOS, in orOS Portable, auf orOS USB und in den Android-Apps.",
      "tools.hosted": "Auf den eigenen Servern von orOS",
      "tools.hosted.hint": "Zu groß für jeden Besuch: einmal geladen, wenn eine App es zum ersten Mal braucht, von den eigenen Kopien von orOS auf GitHub Pages, dann auf diesem Gerät behalten.",
      "tools.local": "Programme auf diesem Computer (Extras)",
      "tools.local.hint": "Nur wo keine orOS-App den Bedarf deckt. Das Software Center installiert sie auf orOS USB und unter Windows; orOS erreicht sie über orOS Bridge für eine geschlossene Liste von Aufgaben. orOS funktioniert ohne sie genauso.",
      "tools.licence": "Lizenz: {v}.", "tools.size": "Größe: {v} MB.", "tools.home": "Website",
      "tools.gap": "Was es hinzufügt", "tools.guide": "Anleitung", "tools.alsoLocal": "Auf einem Computer kann es auch nutzen: {v}.", "tools.alsoWeb": "Ohne es: {v}.",
      "tools.settings": "Einstellungen › System › Werkzeuge zeigt, was dieses Gerät hat, und installiert die Programme.",
      "byhand.title": "Alles von Hand",
      "byhand.intro": "Was der Assistent oder Claude (über orOS Gate) tun kann, kannst du selbst in der App tun, ohne KI. Hier ist jedes ihrer Werkzeuge mit der Schaltfläche, die dieselbe Arbeit macht.",
      "byhand.meta": "Über Claude und orOS Gate",
      "byhand.outside": "Bei deinen eigenen Konten anderswo",
      "byhand.tool": "Werkzeug"
    }
  };

  function langOf(l) { return l === "el" || l === "de" ? l : "en"; }
  function str(lang, key, v) {
    var s = (S[lang] && S[lang][key]) || S.en[key] || key;
    return v === undefined ? s : s.replace("{v}", v);
  }
  // A text from a list, in the language asked for; guide markup out.
  function plain(s) {
    return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").replace(/[*`\[\]<>#]/g, "").replace(/^\s*[->]\s*/, "").trim();
  }
  function pick(o, lang) {
    if (!o || typeof o !== "object") return "";
    return plain(typeof o[lang] === "string" && o[lang] ? o[lang] : o.en);
  }
  function appLink(id, name) {
    return ID_RE.test(id) ? "[" + plain(name(id) || id) + "](app:" + id + ")" : plain(id);
  }

  // tools.json → the text of Help › Tools. name(id) = the app's name.
  function toolsPage(list, name, lang) {
    lang = langOf(lang);
    var tools = list && Array.isArray(list.tools) ? list.tools : [];
    var byId = {};
    tools.forEach(function (t) { if (t && ID_RE.test(t.id)) byId[t.id] = t; });
    var out = ["# " + str(lang, "tools.title"), str(lang, "tools.intro"), ""];
    ["web", "hosted", "local"].forEach(function (tier) {
      var group = tools.filter(function (t) { return t && t.tier === tier && ID_RE.test(t.id); });
      if (!group.length) return;
      out.push("## " + str(lang, "tools." + tier), str(lang, "tools." + tier + ".hint"), "");
      group.forEach(function (t) {
        out.push("### " + plain(t.name), pick(t.what, lang), "");
        (Array.isArray(t.used) ? t.used : []).forEach(function (u) {
          if (u && ID_RE.test(u.app)) out.push("- " + appLink(u.app, name) + ": " + pick(u.how, lang));
        });
        out.push("");
        if (tier === "local" && t.gap) out.push("**" + str(lang, "tools.gap") + ":** " + pick(t.gap, lang), "");
        var facts = [str(lang, "tools.licence", plain(t.licence))];
        if (typeof t.mb === "number" && t.mb > 0) facts.push(str(lang, "tools.size", t.mb < 1 ? "<1" : String(Math.round(t.mb))));
        if (HTTPS_RE.test(t.home || "")) facts.push("[" + str(lang, "tools.home") + "](" + t.home + ")");
        if (tier === "local" && ID_RE.test(t.guide || "")) facts.push("[" + str(lang, "tools.guide") + "](help:t/" + t.guide + ")");
        out.push(facts.join(" "));
        if (t.local && byId[t.local]) out.push(str(lang, "tools.alsoLocal", plain(byId[t.local].name)));
        if (t.web && byId[t.web]) out.push(str(lang, "tools.alsoWeb", plain(byId[t.web].name)));
        out.push("");
      });
    });
    out.push("> " + str(lang, "tools.settings"));
    return out.join("\n");
  }

  // byhand.json → the text of Help › Everything by hand, by app.
  function byhandPage(list, name, lang) {
    lang = langOf(lang);
    var tools = list && list.tools && typeof list.tools === "object" ? list.tools : {};
    var apps = {}, order = [], meta = [], outside = [];
    Object.keys(tools).sort().forEach(function (n) {
      var e = tools[n];
      if (!e || !/^[a-z][a-z_]{1,39}$/.test(n)) return;
      var tag = " (" + str(lang, "byhand.tool") + " `" + n + "`)";
      if (typeof e.app === "string" && ID_RE.test(e.app)) {
        if (!apps[e.app]) { apps[e.app] = []; order.push(e.app); }
        apps[e.app].push("- " + pick(e.how, lang) + tag);
      } else if (e.meta) meta.push("- " + pick(e.meta, lang) + tag);
      else if (HTTPS_RE.test(e.outside || "")) outside.push("- " + pick(e.how, lang) + " ([" + plain(e.outside.replace(/^https:\/\//, "").replace(/\/.*$/, "")) + "](" + e.outside + "))" + tag);
    });
    var out = ["# " + str(lang, "byhand.title"), str(lang, "byhand.intro"), ""];
    order.sort(function (a, b) { var x = plain(name(a) || a), y = plain(name(b) || b); return x < y ? -1 : x > y ? 1 : 0; });
    order.forEach(function (id) { out.push("## " + plain(name(id) || id), appLink(id, name)); out.push.apply(out, apps[id]); out.push(""); });
    if (outside.length) { out.push("## " + str(lang, "byhand.outside")); out.push.apply(out, outside); out.push(""); }
    if (meta.length) { out.push("## " + str(lang, "byhand.meta")); out.push.apply(out, meta); }
    return out.join("\n");
  }

  var api = { toolsPage: toolsPage, byhandPage: byhandPage, STR: S, plain: plain };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosHelpGen = api;
})(typeof window !== "undefined" ? window : this);
