// AUDIO-1 K1 (Chris 2026-12-05): Radio and Podcasts are tabs of Music.
// audiotabs.js switches the page in Music's one frame and hands targets
// over; the shell treats "radio" and "podcasts" as page aliases.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const SRC = read("audiotabs.js");

function page(folder, opts) {
  opts = opts || {};
  const store = new Map(Object.entries(opts.session || {}));
  const replaced = [];
  const loc = {
    pathname: "/" + folder + "/",
    href: "http://x/" + folder + "/?standalone",
    replace: (u) => replaced.push(u),
  };
  const ctx = {
    location: loc,
    URL,
    JSON, Date: opts.Date || Date, Object, Array,
    sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    localStorage: { getItem: (k) => (k === "oros-lang" ? opts.lang || null : null) },
    document: { readyState: "loading", addEventListener: () => {}, getElementById: () => null, querySelector: () => null },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { ctx, store, replaced, T: ctx.OrosAudioTabs };
}

test("audiotabs: knows its page and strips the tab key", () => {
  const p = page("radio");
  assert.equal(p.T.page(), "radio");
  assert.equal(p.T.strip({ tab: "music" }), null);
  assert.deepEqual(JSON.parse(JSON.stringify(p.T.strip({ tab: "music", station: "x" }))), { station: "x" });
  assert.equal(p.T.strip("text"), "text");
});

test("audiotabs: a target for another tab replaces the page and is handed over once", () => {
  const p = page("music");
  assert.equal(p.T.route({ tab: "radio", station: "abc" }), true);
  assert.deepEqual(p.replaced, ["http://x/radio/"], "location.replace: no history entry (BK-1)");
  const raw = JSON.parse(p.store.get("oros-audiotab-go"));
  assert.equal(raw.p, "radio");
  assert.deepEqual(raw.t, { station: "abc" });
  // the radio page takes it, once
  const r = page("radio", { session: { "oros-audiotab-go": p.store.get("oros-audiotab-go") } });
  assert.deepEqual(JSON.parse(JSON.stringify(r.T.take())), { station: "abc" });
  assert.equal(r.T.take(), null);
  // another page does not take it
  const q = page("podcasts", { session: { "oros-audiotab-go": p.store.get("oros-audiotab-go") } });
  assert.equal(q.T.take(), null);
  // the own tab or an unknown one does not switch
  assert.equal(p.T.route({ tab: "music" }), false);
  assert.equal(p.T.route({ tab: "notes" }), false);
  assert.equal(p.T.route(null), false);
  assert.equal(p.replaced.length, 1);
});

test("audiotabs: a stale hand-over (over 30 s) is dropped", () => {
  const old = JSON.stringify({ p: "podcasts", t: { feed: "f" }, at: Date.now() - 31000 });
  const q = page("podcasts", { session: { "oros-audiotab-go": old } });
  assert.equal(q.T.take(), null);
  assert.equal(q.store.has("oros-audiotab-go"), false);
});

test("audiotabs: the page's __orosOpenAt gets its own targets without the tab key", () => {
  const p = page("podcasts");
  const got = [];
  p.ctx.__orosOpenAt = (t) => got.push(t);
  p.ctx.__orosOpenAt({ tab: "podcasts", feed: "f" });
  p.ctx.__orosOpenAt({ tab: "podcasts" });
  p.ctx.__orosOpenAt({ episode: "e" });
  assert.deepEqual(JSON.parse(JSON.stringify(got)), [{ feed: "f" }, null, { episode: "e" }]);
  p.ctx.__orosOpenAt({ tab: "radio", station: "s" });
  assert.equal(got.length, 3, "a target for Radio leaves the page");
  assert.deepEqual(p.replaced, ["http://x/radio/"]);
});

test("audiotabs: Music opened for another tab goes there before it draws", () => {
  const staged = JSON.stringify({ app: "music", target: { tab: "radio", station: "s" } });
  const p = page("music", { session: { "oros-open-at": staged } });
  assert.deepEqual(p.replaced, ["http://x/radio/"]);
  assert.equal(p.store.has("oros-open-at"), false);
  const own = page("music", { session: { "oros-open-at": JSON.stringify({ app: "music", target: { tab: "music" } }) } });
  assert.deepEqual(own.replaced, [], "Music's own tab stays");
});

test("audiotabs: names in EN, EL and DE", () => {
  assert.equal(page("music", { lang: "el" }).T.word("radio"), "Ραδιόφωνο");
  assert.equal(page("music", { lang: "de" }).T.word("music"), "Music");   // German left (LANG-0): English
  assert.equal(page("music", { lang: "xx" }).T.word("podcasts"), "Podcasts");
});

test("audiotabs: the three pages load it right after i18n.js and take the hand-over at boot", () => {
  for (const id of ["music", "radio", "podcasts"]) {
    const html = read(id + "/index.html");
    assert.match(html, /<script src="\.\.\/i18n\.js[^"]*"[^>]*><\/script>\s*<script src="\.\.\/audiotabs\.js(\?v=[^"]*)?"><\/script>/, id);
  }
  assert.match(read("music/music.js"), /window\.OrosAudioTabs && window\.OrosAudioTabs\.take\(\)\) \|\| window\.parent\.__orosTakeTarget\("music"\)/);
  assert.match(read("radio/radio.js"), /window\.OrosAudioTabs && window\.OrosAudioTabs\.take\(\)\) \|\| window\.parent\.__orosTakeTarget\("radio"\)/);
  assert.match(read("podcasts/podcasts.js"), /window\.OrosAudioTabs && window\.OrosAudioTabs\.take\(\)\) \|\| window\.parent\.__orosTakeTarget\("podcasts"\)/);
});

test("apps.json: Radio and Podcasts are page aliases of Music; their data keys stay", () => {
  const A = JSON.parse(read("apps.json"));
  for (const id of ["radio", "podcasts"]) {
    assert.ok(!A.apps.some((a) => a.id === id), id + " is no app of its own");
    const al = A.aliases.find((a) => a.id === id);
    assert.deepEqual({ to: al.to, tab: al.target.tab, page: al.page }, { to: "music", tab: id, page: true });
  }
  assert.match(read("radio/radio.js"), /oros-radio-data/);
});

test("shell: page aliases find their frame through the host and the host's own tab", () => {
  const sh = read("shell.js");
  assert.match(sh, /if \(x\.page === true && tg && tg\.tab === x\.id\) al\.page = true;/);
  assert.match(sh, /function appFrameOf\(id\) \{\n\s+var al = appAlias\(id\);[^\n]*\n\s+if \(al && al\.page\) \{ var hf = appFrameOf\(al\.to\); return hf && framePage\(hf\) === al\.id \? hf : null; \}/);
  assert.match(sh, /else target = hostTarget\(appId, target\);/);
  assert.match(sh, /function soloId\(\)/);
});
