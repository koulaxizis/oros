#!/usr/bin/env node
// SITE-GEN (design exchange, Chris 2026-12-23): two public files made from
// the repo itself, so they never drift from it.
//  - el/welcome/index.html: the Greek welcome page at its own address
//    (search engines and shared links see Greek without ?lang=el), made
//    from welcome/index.html: same page, Greek article shown, Greek title,
//    description, canonical and link preview.
//  - llms.txt: a plain map of orOS for AI assistants and search tools
//    (llmstxt.org): key pages and every app with the first paragraph of
//    its own English guide.
//  - whatsnew/en.xml, whatsnew/el.xml: RSS 2.0 feeds of What's new (RSS-1,
//    Chris 2026-12-24: one English and one Greek feed per project), the 30
//    newest releases from help/topics/whatsnew.<lang>.txt, each dated by
//    its Part XII heading in OROS_BIBLE.md (no heading = no date).
// Run: node tools/site-gen.js (the Downloads page versions workflow runs it
// on every push to main and commits what changed). Pure parts are exported
// for tests/site-gen.test.js.
"use strict";
var fs = require("fs");
var path = require("path");

var SITE = "https://useoros.online";

function attr(tag, name) {
  var m = new RegExp("\\s" + name + "=\"([^\"]*)\"").exec(tag);
  return m ? m[1] : "";
}

function articleTag(html, lang) {
  var m = new RegExp("<article lang=\"" + lang + "\"[^>]*>").exec(html);
  if (!m) throw new Error("welcome: no <article lang=\"" + lang + "\">");
  return m[0];
}

function setMeta(html, re, value) {
  if (!re.test(html)) throw new Error("welcome: missing " + re);
  return html.replace(re, function (all, a, b) { return a + value + b; });
}

// welcome/index.html -> el/welcome/index.html
function elWelcome(src) {
  var en = articleTag(src, "en"), el = articleTag(src, "el");
  var title = attr(el, "data-title"), desc = attr(el, "data-desc");
  if (!title || !desc) throw new Error("welcome: the Greek article needs data-title and data-desc");
  var elImg = /<article lang="el"[\s\S]*?<img [^>]*alt="([^"]*)"/.exec(src);
  var out = src;
  out = out.replace("<html lang=\"en\">", "<html lang=\"el\">");
  out = out.replace(en, en.replace(/>$/, " hidden>"));
  out = out.replace(el, el.replace(/ hidden>$/, ">"));
  out = setMeta(out, /(<title>)[^<]*(<\/title>)/, title);
  out = setMeta(out, /(<meta name="description" content=")[^"]*(")/, desc);
  out = setMeta(out, /(<meta property="og:title" content=")[^"]*(")/, title);
  out = setMeta(out, /(<meta property="og:description" content=")[^"]*(")/, desc);
  out = setMeta(out, /(<meta name="twitter:title" content=")[^"]*(")/, title);
  out = setMeta(out, /(<meta name="twitter:description" content=")[^"]*(")/, desc);
  out = setMeta(out, /(<link rel="canonical" href=")[^"]*(")/, SITE + "/el/welcome/");
  out = setMeta(out, /(<meta property="og:url" content=")[^"]*(")/, SITE + "/el/welcome/");
  out = setMeta(out, /(<meta property="og:locale" content=")[^"]*(")/, "el_GR");
  out = setMeta(out, /(<meta property="og:locale:alternate" content=")[^"]*(")/, "en_US");
  if (elImg) {
    out = setMeta(out, /(<meta property="og:image:alt" content=")[^"]*(")/, elImg[1]);
    out = setMeta(out, /(<meta name="twitter:image:alt" content=")[^"]*(")/, elImg[1]);
  }
  // One folder deeper: the shared pickers come from the root.
  out = out.replace('<script src="../pickers.js', '<script src="../../pickers.js');
  out = out.replace(/<!-- WELCOME-1 /, "<!-- Made by tools/site-gen.js from welcome/index.html: edit that file, not this one. -->\n  <!-- WELCOME-1 ");
  return out;
}

// First paragraph after the guide's title, without Markdown (as TIP-1).
function guideLine(text, max) {
  max = max || 240;
  var lines = String(text || "").replace(/\r/g, "").split("\n"), i = 0, para = [];
  while (i < lines.length && !/^# /.test(lines[i])) i++;
  for (i++; i < lines.length; i++) {
    var l = lines[i].trim();
    if (!l) { if (para.length) break; continue; }
    if (/^#/.test(l)) break;
    if (/^[-*] /.test(l)) { if (para.length) break; para.push(l.slice(2)); break; }
    para.push(l);
  }
  var out = para.join(" ")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (out.length <= max) return out;
  var cut = out.slice(0, max), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return end > 80 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "…";
}

var CAT_ORDER = ["Office", "Business", "Personal", "Lifestyle", "Internet", "Creativity", "Image", "Video", "Sound", "Learning", "Accessories", "System", "Security", "Fun", "Games"];

// apps: apps.json "apps"; guide(id) -> the app's help.en.txt text or "".
function llms(apps, guide) {
  var out = [
    "# orOS",
    "",
    "> orOS is a free, open-source (MIT) operating system that runs in the browser at useoros.online, as an app on phones and computers (Windows, Linux, Mac, Android), from a USB stick (orOS Portable) and as its own bootable Linux-based system (orOS Live USB). Over 140 apps, offline first, encrypted sync through the user's own Dropbox, Nextcloud or WebDAV, no account with any company, no ads, no tracking. In English and Greek.",
    "",
    "orOS is made by one person and stays free: nothing is locked, there is no Premium. Every app opens directly at https://useoros.online/<app>/ and has a guide at https://useoros.online/<app>/help.en.txt (Greek: help.el.txt).",
    "",
    "## Key pages",
    "",
    "- [Welcome](" + SITE + "/welcome/): what orOS is and every form it comes in",
    "- [Καλωσόρισμα (Greek)](" + SITE + "/el/welcome/): the same page in Greek", // i18n-inline-ok: the Greek page's own name in llms.txt
    "- [Downloads](" + SITE + "/download/): installer, Portable, Live USB, Mac, Android apps, orOS Drive, orOS Bridge, single apps",
    "- [Help and guide](" + SITE + "/help/): guides for every app, first steps, privacy",
    "- [What's new](" + SITE + "/help/topics/whatsnew.en.txt): every release, newest first (RSS: " + SITE + "/whatsnew/en.xml, Greek " + SITE + "/whatsnew/el.xml)",
    "- [Privacy](" + SITE + "/privacy.html)",
    "- [Media kit](" + SITE + "/media-kit/): logos and pictures for articles",
    "- [Source code](https://github.com/koulaxizis/oros): MIT licence",
    "- [App list (JSON)](" + SITE + "/apps.json)",
    ""
  ];
  var byCat = {};
  apps.forEach(function (a) {
    if (!a || a.type !== "internal" || !/^[a-z0-9-]+$/.test(a.id)) return;
    (byCat[a.category] = byCat[a.category] || []).push(a);
  });
  var cats = Object.keys(byCat).sort(function (x, y) {
    var i = CAT_ORDER.indexOf(x), j = CAT_ORDER.indexOf(y);
    return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || (x < y ? -1 : x > y ? 1 : 0);
  });
  cats.forEach(function (c) {
    out.push("## Apps: " + c, "");
    byCat[c].slice().sort(function (x, y) { return x.name.localeCompare(y.name, "en"); }).forEach(function (a) {
      var line = guideLine(guide(a.id));
      out.push("- [" + a.name + "](" + SITE + "/" + String(a.url || a.id + "/").replace(/^\.?\//, "") + ")" + (line ? ": " + line : ""));
    });
    out.push("");
  });
  return out.join("\n");
}

// ---------- What's new as RSS (RSS-1) ----------
var FEED = {
  en: { title: "orOS: What's new", desc: "Every orOS release, newest first.", head: /^## Version (\d+\.\d+\.\d+)\s*$/, item: "orOS " },
  el: { title: "orOS: Τι νέο υπάρχει", desc: "Κάθε έκδοση του orOS, η πιο πρόσφατη πρώτη.", head: /^## Έκδοση (\d+\.\d+\.\d+)\s*$/, item: "orOS " } // i18n-inline-ok: the Greek feed's own title
};
var FEED_MAX = 30;

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Part XII headings "### 2026-12-22 — orOS 10.80.00 — …": version -> date.
function releaseDates(bible) {
  var out = {}, re = /^### (\d{4}-\d{2}-\d{2}) — orOS (\d+\.\d+\.\d+) — /gm, m;
  while ((m = re.exec(bible))) if (!out[m[2]]) out[m[2]] = m[1];
  return out;
}

// One Markdown line of the guide (bold, links, code) as safe HTML.
function inline(md) {
  var t = esc(md);
  t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, function (all, txt, url) {
    return "<a href=\"" + url + "\">" + txt + "</a>";
  });
  return t;
}

function releases(txt, lang) {
  var out = [], cur = null;
  String(txt).split(/\r?\n/).forEach(function (line) {
    var m = FEED[lang].head.exec(line);
    if (m) { cur = { v: m[1], lines: [] }; out.push(cur); return; }
    if (/^#/.test(line)) { cur = null; return; }
    if (cur && line.trim()) cur.lines.push(line);
  });
  return out;
}

function rfc822(day) {
  var d = new Date(day + "T12:00:00Z");
  return isNaN(d) ? "" : d.toUTCString().replace("GMT", "+0000");
}

function feed(txt, lang, dates) {
  var F = FEED[lang], self = SITE + "/whatsnew/" + lang + ".xml";
  var link = SITE + "/help/" + (lang === "el" ? "?lang=el" : "") + "#t/whatsnew";
  var items = releases(txt, lang).slice(0, FEED_MAX).map(function (r) {
    var html = "<ul>" + r.lines.map(function (l) { return "<li>" + inline(l.replace(/^\s*-\s*/, "")) + "</li>"; }).join("") + "</ul>";
    var first = r.lines[0] ? /^\s*-\s*\*\*([^*]+)\*\*/.exec(r.lines[0]) : null;
    var title = F.item + r.v + (first ? ": " + first[1].replace(/[.:]\s*$/, "") : "");
    var day = dates[r.v] ? rfc822(dates[r.v]) : "";
    return "    <item>\n" +
      "      <title>" + esc(title) + "</title>\n" +
      "      <link>" + esc(link) + "</link>\n" +
      "      <guid isPermaLink=\"false\">useoros.online/whatsnew/" + lang + "/" + r.v + "</guid>\n" +
      (day ? "      <pubDate>" + day + "</pubDate>\n" : "") +
      "      <description>" + esc(html) + "</description>\n" +
      "    </item>";
  });
  return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
    "<!-- Made by tools/site-gen.js from help/topics/whatsnew." + lang + ".txt: do not edit by hand. -->\n" +
    "<rss version=\"2.0\" xmlns:atom=\"http://www.w3.org/2005/Atom\">\n" +
    "  <channel>\n" +
    "    <title>" + esc(F.title) + "</title>\n" +
    "    <link>" + esc(link) + "</link>\n" +
    "    <description>" + esc(F.desc) + "</description>\n" +
    "    <language>" + (lang === "el" ? "el" : "en") + "</language>\n" +
    "    <atom:link href=\"" + self + "\" rel=\"self\" type=\"application/rss+xml\"/>\n" +
    "    <image><url>" + SITE + "/icons/icon-192.png</url><title>" + esc(F.title) + "</title><link>" + esc(link) + "</link></image>\n" +
    items.join("\n") + "\n" +
    "  </channel>\n" +
    "</rss>\n";
}

module.exports = { elWelcome: elWelcome, llms: llms, guideLine: guideLine, feed: feed, releaseDates: releaseDates, releases: releases, inline: inline };

if (require.main === module) {
  var root = path.join(__dirname, "..");
  var rd = function (p) { return fs.readFileSync(path.join(root, p), "utf8"); };
  var wr = function (p, s) {
    var f = path.join(root, p);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    var old = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
    if (old !== s) { fs.writeFileSync(f, s); console.log("wrote " + p); }
  };
  wr("el/welcome/index.html", elWelcome(rd("welcome/index.html")));
  var apps = JSON.parse(rd("apps.json")).apps;
  wr("llms.txt", llms(apps, function (id) {
    try { return rd(id + "/help.en.txt"); } catch (e) { return ""; }
  }));
  var dates = releaseDates(rd("OROS_BIBLE.md"));
  ["en", "el"].forEach(function (l) {
    wr("whatsnew/" + l + ".xml", feed(rd("help/topics/whatsnew." + l + ".txt"), l, dates));
  });
}
