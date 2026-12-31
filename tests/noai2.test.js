// NOAI-2 (plan «orOS offline and without AI» wave Χ1, Chris 2026-12-31):
// «No AI» reaches every way to an AI, and a CI guard keeps new ones in
// line: a file that reaches the Assistant, its AI or an image AI must
// also know «No AI» (class oros-ai, the data-oros-noai mark, orosNoAI),
// or be listed below with the reason it needs no switch.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

// Folders that are the AI itself, its settings or not orOS app code.
const SKIP = /^(vendor|tests|node_modules|assistant|gate|relay|help|android|\.github|i18n|whatsnew|download|el|extension|glarolykoi-android|koulaxizis-apps)\//;
// Ways to an AI: an ask to the Assistant, its data or core, Text Tools'
// AI translation, the image AI, Atelier's AI parts. (orosAskAI is
// switched off centrally in quickmenu.js: its on() is false with «No AI».)
const REACH = /__orosOpenAt\(\s*["']assistant["']|openApp\(\s*["']assistant["']|\bTR\.ai\.|assistant\/imgai|oros-assistant-data|OrosAssistCore|\bAT\.ai\b|\bAT\.imagine\b|\bAT\.magicDesign\b/;
const MARK = /oros-ai|data-oros-noai|orosNoAI|noaiOn\(|noAI\(/;
// Files that reach an AI part but need no switch of their own.
const ALLOW = {
  "atelier/assist.js": "runs the Assistant's own edits (AT.ai.smart = background removal on this device)",
  "atelier/chat.js": "inside Atelier's AI tab (hidden with «No AI»); AT.ai.conf() is null then",
  "atelier/imagine.js": "inside Atelier's AI tab; the Magic buttons that use it carry oros-ai",
  "atelier/magicai.js": "opened only from oros-ai buttons",
  "atelier/magicdesign.js": "Design from a description sits in #home-magic (oros-ai); Magic animate uses no AI",
  "atelier/motion.js": "Magic animate (no AI) via AT.magicDesign.section",
  "automations/app.js": "reads the Assistant's routines list, never asks an AI",
  "automations/host.js": "reads the Assistant's routines list, never asks an AI",
  "enrich.js": "reads only the person's own SearXNG address from the Assistant's settings",
  "layout/houseui.js": "goes back to the Assistant chat that sent the request",
  "layout/io.js": "goes back to the Assistant chat that sent the request",
  "library/core.js": "a comment only",
  "notifications.js": "opens the Assistant chat a notice came from",
  "photolab/aiedit.js": "runs commands the Assistant or Claude sent; its menu items carry oros-ai",
  "photolab/commands.js": "runs commands the Assistant or Claude sent",
  "photolab/io.js": "loads aiedit.js for those commands",
  "sw.js": "precache list",
  "translate/panel.js": "TR.ai.on() is false with «No AI» (translate/engine.js)"
};

function files() {
  const out = [];
  (function walk(d) {
    for (const n of fs.readdirSync(path.join(ROOT, d))) {
      if (n.startsWith(".")) continue;
      const r = d ? d + "/" + n : n;
      const st = fs.statSync(path.join(ROOT, r));
      if (st.isDirectory()) { if (!SKIP.test(r + "/")) walk(r); }
      else if (/\.(js|html)$/.test(n) && !SKIP.test(r)) out.push(r);
    }
  })("");
  return out;
}

test("every file that reaches an AI knows «No AI» or says why it need not", () => {
  const bad = [];
  for (const f of files()) {
    const s = R(f);
    if (!REACH.test(s) || MARK.test(s)) continue;
    if (!ALLOW[f]) bad.push(f);
  }
  assert.deepStrictEqual(bad, [], "add class oros-ai / a data-oros-noai check, or a reason in ALLOW");
  for (const f of Object.keys(ALLOW)) assert.ok(fs.existsSync(path.join(ROOT, f)), "ALLOW names a file that is gone: " + f);
});

test("the shell refuses an ask to the Assistant and hides the command bar's ask row", () => {
  const sh = R("shell.js");
  assert.match(sh, /if \(appId === "assistant" && noaiOn\(\) && target && typeof target === "object" && \(askQ !== null \|\| target\.brief \|\| target\.edit\)\) return false;/);
  assert.match(sh, /ask: hasApp\("assistant"\) && !noaiOn\(\) \? function \(q\)/);
});

test("the apps' AI ways are marked or switched off", () => {
  assert.match(R("writer/writer.js"), /askBtn\.className = 'tb-btn oros-ai';/);
  assert.match(R("mail/mail.js"), /if \(!document\.documentElement\.hasAttribute\("data-oros-noai"\)\) \{\n      item\(t\("to\.sum"\)/);
  assert.match(R("library/lookup.js"), /function canAsk\(\) \{\n    if \(document\.documentElement\.hasAttribute\("data-oros-noai"\)\) return false;/);
  const ft = R("todo/fromtext.js");
  assert.match(ft, /el\("label", "ft-ai oros-ai"\)/);
  assert.match(ft, /aiCb\.checked = prefs\(\)\.ai === 1 && !document\.documentElement\.hasAttribute\("data-oros-noai"\);/);
  assert.match(R("texttools/texttools.js"), /el\("label", "check tr-ai oros-ai"\)/);
  assert.match(R("translate/engine.js"), /function aiOn\(\) \{ return prefs\(\)\.ai === 1 && !noAI\(\); \}/);
  assert.match(R("atelier/ai.js"), /function conf\(pidIn\) \{\n    \/\/ NOAI-2[^\n]*\n    if \(document\.documentElement\.hasAttribute\("data-oros-noai"\)\) return null;/);
  assert.match(R("feeds/ai.js"), /function conf\(C, d, pid\) \{\n    if \(root\.document && root\.document\.documentElement\.hasAttribute\("data-oros-noai"\)\) return null;/);
  const pn = R("atelier/panels.js");
  assert.match(pn, /var me = tool\("medit"[^\n]*me\.classList\.add\("oros-ai"\)/);
  assert.match(pn, /var mx = tool\("mexpand"[^\n]*mx\.classList\.add\("oros-ai"\)/);
});

test("the top bar and the desktop leave out the AI use and Claude cards", () => {
  const sb = R("smartbar-apps.js");
  assert.match(sb, /function aiNow\(now\) \{\n      if \(noAI\(\) \|\| appLocked\("assistant"\)\) return null;/);
  assert.match(sb, /function aiqNow\(now\) \{\n      if \(noAI\(\)\) return null;/);
  assert.match(sb, /function claudeNow\(\) \{\n      if \(noAI\(\)\) return null;/);
  assert.match(sb, /addEventListener\("oros-noai", function \(\) \{ api\.repaint\(\["ai", "claude"\]\); \}\)/);
  const wg = R("widgets.js");
  assert.match(wg, /function shownNow\(kind\) \{ if \(aiKind\(kind\) && noAI\(\)\) return false;/);
  assert.match(wg, /\.filter\(function \(k\) \{ return !\(aiKind\(k\) && noAI\(\)\); \}\)/);
});

test("translate engine: the AI is off with the mark, whatever the choice", () => {
  const src = R("translate/engine.js");
  const a = src.indexOf("  var PREFS = \"oros-translate-prefs\";");
  const b = src.indexOf("  var aiLoading = null;");
  assert.ok(a > 0 && b > a);
  const mk = (marked) => {
    const store = { "oros-translate-prefs": JSON.stringify({ ai: 1 }) };
    const root = { localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } },
      document: { documentElement: { hasAttribute: (n) => marked && n === "data-oros-noai" } } };
    return new Function("root", src.slice(a, b) + "\nreturn aiOn;")(root);
  };
  assert.strictEqual(mk(false)(), true);
  assert.strictEqual(mk(true)(), false);
});

test("help in English and Greek names the new parts and the way by hand", () => {
  assert.match(R("settings/help.en.txt"), /No app can hand a question to the Assistant or Claude while it is on\./);
  assert.match(R("settings/help.en.txt"), /\*\*By hand, without AI\.\*\*/);
  assert.match(R("settings/help.el.txt"), /καμία εφαρμογή δεν δίνει ερώτηση στον Βοηθό ή στον Claude/);
  assert.match(R("settings/help.el.txt"), /\*\*Με το χέρι, χωρίς AI\.\*\*/);
});
