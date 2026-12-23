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
    "- [What's new](" + SITE + "/help/topics/whatsnew.en.txt): every release, newest first",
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

module.exports = { elWelcome: elWelcome, llms: llms, guideLine: guideLine };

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
}
