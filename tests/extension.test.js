// "Send to orOS" browser add-on (extension/): the pure helpers in
// core.js, the manifest and the two locales. Plain node, no browser.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..", "extension");
const X = require(path.join(DIR, "core.js"));
const read = (f) => fs.readFileSync(path.join(DIR, f), "utf8");

test("normBase: https anywhere, http only on localhost, path ends in /", () => {
  assert.equal(X.normBase("useoros.online"), "https://useoros.online/");
  assert.equal(X.normBase(" https://useoros.online/?x=1#y "), "https://useoros.online/");
  assert.equal(X.normBase("https://example.org/oros"), "https://example.org/oros/");
  assert.equal(X.normBase("http://localhost:8080"), "http://localhost:8080/");
  assert.equal(X.normBase("http://127.0.0.1:5500/"), "http://127.0.0.1:5500/");
  assert.equal(X.normBase("http://useoros.online/"), null);
  assert.equal(X.normBase("javascript:alert(1)"), null);
  assert.equal(X.normBase("https://user:pw@example.org/"), null);
  assert.equal(X.normBase(""), null);
  assert.equal(X.normBase(null), null);
});

test("isSavable: web pages only", () => {
  assert.ok(X.isSavable("https://example.org/a?b=1#c"));
  assert.ok(X.isSavable("http://example.org/"));
  ["chrome://settings", "about:newtab", "file:///etc/passwd", "data:text/html,x",
   "javascript:alert(1)", "moz-extension://abc/x.html", "", undefined,
   "https://x.org/" + "a".repeat(3000)].forEach((u) => assert.equal(X.isSavable(u), false, String(u)));
});

test("shareUrl: the parameters shell.js reads, title clipped", () => {
  const u = new URL(X.shareUrl("https://useoros.online/", "https://example.org/a?b=1&c=2", "  A  <b>title</b>\n"));
  assert.equal(u.origin + u.pathname, "https://useoros.online/");
  assert.equal(u.searchParams.get("share-url"), "https://example.org/a?b=1&c=2");
  assert.equal(u.searchParams.get("share-title"), "A <b>title</b>");
  assert.equal(new URL(X.shareUrl("bad base", "https://e.org/", "t")).origin, "https://useoros.online");
  assert.equal(new URL(X.shareUrl(null, "https://e.org/", "x".repeat(400))).searchParams.get("share-title").length, 256);
});

test("searchUrl: ?search= with the words, empty opens orOS", () => {
  assert.equal(new URL(X.searchUrl("https://useoros.online/", " γιάννης  αθήνα ")).searchParams.get("search"), "γιάννης αθήνα");
  assert.equal(X.searchUrl("https://useoros.online/", "   "), "https://useoros.online/");
});

test("askUrl: the selected text rides in the fragment only, capped", () => {
  const u = new URL(X.askUrl("https://useoros.online/", "  Τι σημαίνει αυτό; & #x  "));
  assert.equal(u.search, "");
  assert.equal(u.hash.slice(0, 11), "#quick-ask=");
  assert.equal(decodeURIComponent(u.hash.slice(11)), "Τι σημαίνει αυτό; & #x");
  assert.equal(X.askUrl("https://useoros.online/", " "), "https://useoros.online/#quick-ask");
  assert.equal(decodeURIComponent(new URL(X.askUrl("https://x.example/", "a".repeat(9000))).hash.slice(11)).length, 8000);
});

test("manifest: MV3, minimal permissions, files exist", () => {
  const m = JSON.parse(read("manifest.json"));
  assert.equal(m.manifest_version, 3);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  // 2.0 (PW-AF1): scripting + alarms for Passwords; the only host is the
  // orOS address (to read the encrypted vault); never "all sites", never
  // a content script that runs by itself
  // 2.4 (PW-AF8): clipboardWrite + offscreen only to empty the clipboard
  // 30 s after a password was copied (Firefox gets no "offscreen")
  assert.deepEqual(m.permissions.slice().sort(), ["activeTab", "alarms", "clipboardWrite", "contextMenus", "offscreen", "scripting", "storage"]);
  assert.deepEqual(m.host_permissions, ["https://useoros.online/*"]);
  assert.equal(m.content_scripts, undefined);
  assert.ok(!JSON.stringify(m.host_permissions).includes("<all_urls>"));
  // Chromium form: a service worker only; "background.scripts" next to it
  // makes Chrome/Edge/Brave warn "requires manifest version of 2 or lower"
  // (the Firefox form is built by .github/scripts/ext-firefox.js)
  assert.deepEqual(Object.keys(m.background), ["service_worker"]);
  const files = [m.background.service_worker, m.options_ui.page, m.action.default_popup,
    ...Object.values(m.icons), ...Object.values(m.action.default_icon)];
  files.forEach((f) => assert.ok(fs.existsSync(path.join(DIR, f)), f));
  assert.ok(m.browser_specific_settings.gecko.id);
});

test("locales: en and el have the same keys, every key used exists", () => {
  const en = JSON.parse(read("_locales/en/messages.json"));
  const el = JSON.parse(read("_locales/el/messages.json"));
  assert.deepEqual(Object.keys(el).sort(), Object.keys(en).sort());
  Object.values(en).concat(Object.values(el)).forEach((v) => assert.ok(v.message && v.message.trim()));
  const used = new Set();
  const all = read("manifest.json") + read("background.js") + read("options.html") + read("options.js") +
    read("popup.html") + read("popup.js");
  for (const m of all.matchAll(/__MSG_(\w+)__/g)) used.add(m[1]);
  for (const m of all.matchAll(/(?:msg\(|data-i18n=|data-i18n-ph=)"(\w+)"/g)) used.add(m[1]);
  used.delete("pmKind_");   // msg("pmKind_" + kind)
  ["card", "identity", "address"].forEach((k) => used.add("pmKind_" + k));
  assert.ok(used.size > 10);
  used.forEach((k) => assert.ok(en[k], "missing key " + k));
  assert.ok(en.extDesc.message.length <= 132 && el.extDesc.message.length <= 132);
});

test("releasedVersion: only the exact browser-addon release title counts (ADDON-REL)", () => {
  const E = require(path.join(__dirname, "..", "extension", "core.js"));
  assert.equal(E.releasedVersion("orOS browser add-on 2.6.0"), "2.6.0");
  assert.equal(E.releasedVersion(" orOS browser add-on 2.5.1 "), "2.5.1");
  for (const bad of ["", null, undefined, "orOS browser add-on", "orOS browser add-on 2.6.0-beta", "x orOS browser add-on 2.6.0", "orOS browser add-on <b>9</b>"]) assert.equal(E.releasedVersion(bad), "", String(bad));
  assert.equal(E.RELEASE_API, "https://api.github.com/repos/koulaxizis/oros/releases/tags/browser-addon");
});

test("newerVersion: numeric parts, junk is never newer (add-on update notice, PW-AF5)", () => {
  const E = require(path.join(__dirname, "..", "extension", "core.js"));
  assert.equal(E.newerVersion("2.1.0", "2.0.1"), true);
  assert.equal(E.newerVersion("2.10.0", "2.9.3"), true);
  assert.equal(E.newerVersion("3", "2.9.9"), true);
  assert.equal(E.newerVersion("2.1", "2.1.0"), false);
  assert.equal(E.newerVersion("2.0.1", "2.1.0"), false);
  for (const bad of ["", "x", "2.1.0-beta", "<b>9</b>", "9.9.9.9.9", null, undefined]) assert.equal(E.newerVersion(bad, "1.0.0"), false, String(bad));
  assert.match(E.DOWNLOAD_URL, /^https:\/\/useoros\.online\/download\/#addon$/);
});
