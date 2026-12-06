// AUDIO-1 K6 (Chris 2026-12-05): one APK for Music, Radio and Podcasts.
// Radio and Podcasts became tabs of Music; their own installed apps
// say once where they moved, and Koulaxizis Apps marks their APKs
// "Replaced" (no update, a Remove button while installed).
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const S = require(path.join(ROOT, "solo.js"));

function el(tag) {
  const e = { tag, style: {}, attrs: {}, kids: [], on: {}, textContent: "", href: "", target: "",
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { this.kids.push(c); c.parent = this; return c; },
    addEventListener(t, f) { this.on[t] = f; },
    remove() { this.removed = true; } };
  return e;
}
function win(opts) {
  const m = Object.assign({}, opts.store || {});
  const body = el("body");
  return {
    m, body,
    navigator: { userAgent: opts.ua || "Mozilla/5.0 (Linux; Android 14)" },
    matchMedia: (q) => ({ matches: q === "(display-mode: browser)" ? !!opts.tab : false }),
    localStorage: { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = v; } },
    document: { referrer: opts.referrer || "", body, createElement: el }
  };
}
const bar = (w) => w.body.kids.find((k) => k.attrs.role === "status");

test("Radio and Podcasts moved into Music; nothing else moved", () => {
  assert.equal(S.movedTo("radio"), "music");
  assert.equal(S.movedTo("podcasts"), "music");
  assert.equal(S.movedTo("music"), "");
  assert.equal(S.movedTo("notes"), "");
  assert.equal(S.movedTo("__proto__"), "");
});

test("the moved app's APK says once where it went, through Koulaxizis Apps", () => {
  const w = win({});
  assert.equal(S.movedNotice(w, "radio", 9710000), true);
  const b = bar(w);
  assert.ok(b, "a bar");
  assert.match(b.kids[0].textContent, /^orOS Radio is now a tab of orOS Music/);
  const a = b.kids[1];
  assert.match(a.href, /^intent:\/\/open\?u=.*koulaxizis-apps\.apk.*package=online\.useoros\.radio;/);
  assert.equal(JSON.parse(w.m["oros-solo-moved"]).radio, 1);
  // Once: the next start shows nothing, and the update notice stays quiet
  const w2 = win({ store: w.m });
  assert.equal(S.movedNotice(w2, "radio", 9710000), true);
  assert.equal(bar(w2), undefined);
});

test("a browser-installed moved app links to Music's install page, in Greek too", () => {
  const w = win({ ua: "Mozilla/5.0 (X11; Linux x86_64)", store: { "oros-lang": "el" } });
  assert.equal(S.movedNotice(w, "podcasts", 0), true);
  const b = bar(w);
  assert.match(b.kids[0].textContent, / orOS Podcasts /);
  assert.ok(!/ is now a tab /.test(b.kids[0].textContent), "the Greek note");
  assert.equal(b.kids[1].href, "/music/solo.html?install");
  assert.equal(b.kids[1].target, "_blank");
});

test("no moved bar in a browser tab or for an app that did not move", () => {
  const t = win({ tab: true });
  assert.equal(S.movedNotice(t, "radio", 0), false);
  assert.equal(bar(t), undefined);
  const n = win({});
  assert.equal(S.movedNotice(n, "notes", 7071000), false);
  assert.equal(bar(n), undefined);
  // The host asks the moved notice first and the APK notice only without it
  assert.match(read("solo.js"), /if \(!movedNotice\(win, id, code\)\) apkNotice\(win, id, code, mgr\);/);
});

test("German strings for the moved bar", () => {
  const de = read("i18n/de/solo.js");
  assert.match(de, /"moved\.note": "\{n\} ist jetzt ein Tab von orOS Musik/);
  assert.match(de, /"moved\.get": /);
});

test("Koulaxizis Apps marks Radio and Podcasts Replaced by Music", () => {
  const dir = "koulaxizis-apps/app/src/main/java/gr/koulaxizis/apps/";
  const r = read(dir + "Replaced.java");
  assert.match(r, /"online\.useoros\.radio", "online\.useoros\.music"/);
  assert.match(r, /"online\.useoros\.podcasts", "online\.useoros\.music"/);
  // No update offered for a replaced app; Remove while it is installed
  assert.match(read(dir + "Updates.java"), /Replaced\.is\(/);
  const ma = read(dir + "MainActivity.java");
  assert.match(ma, /Intent\.ACTION_DELETE/);
  assert.match(read("koulaxizis-apps/app/src/main/AndroidManifest.xml"), /android\.permission\.REQUEST_DELETE_PACKAGES/);
  ["values", "values-el", "values-de"].forEach((v) => {
    const x = read("koulaxizis-apps/app/src/main/res/" + v + "/strings.xml");
    ["replaced", "remove", "replaced_by"].forEach((k) => assert.match(x, new RegExp('name="' + k + '"'), v + ": " + k));
  });
  assert.ok(fs.existsSync(path.join(ROOT, "koulaxizis-apps/app/src/test/java/gr/koulaxizis/apps/ReplacedTest.java")));
});
