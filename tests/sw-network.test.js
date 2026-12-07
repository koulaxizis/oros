// Service worker on a bad connection (sw.js, SW-T1/SW-T2): network-
// first requests fall back to the cache after NET_TIMEOUT_MS instead
// of hanging, a late answer still refreshes the cache, and an update
// whose precache cannot reach the network keeps the current release.
// sw.js runs in a vm with small fakes for caches, fetch and self.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const BASE = "https://useoros.online/";

const abs = (u) => new URL(typeof u === "string" ? u : u.url, BASE).href;
const noSearch = (u) => u.split("?")[0];

function fakeCaches() {
  const store = new Map();   // name → Map(url → Response)
  const limit = { n: Infinity };
  const scans = [];          // cache names matched with ignoreSearch
  function open(name) {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return Promise.resolve({
      match(req, opts) {
        const key = abs(req);
        if (m.has(key)) return Promise.resolve(m.get(key).clone());
        if (opts && opts.ignoreSearch) {
          scans.push(name);
          for (const [k, v] of m) if (noSearch(k) === noSearch(key)) return Promise.resolve(v.clone());
        }
        return Promise.resolve(undefined);
      },
      put(req, res) {
        // SW-Q1: a storage limit in entries, across every cache
        let total = 0;
        for (const c of store.values()) total += c.size;
        if (!m.has(abs(req)) && total >= limit.n) {
          const e = new Error("Quota exceeded");
          e.name = "QuotaExceededError";
          return Promise.reject(e);
        }
        m.set(abs(req), res);
        return Promise.resolve();
      },
      delete(req) { return Promise.resolve(m.delete(abs(req))); },
      keys() { return Promise.resolve([...m.keys()].map((u) => ({ url: u }))); }
    });
  }
  return {
    store,
    limit,
    scans,
    open,
    keys() { return Promise.resolve([...store.keys()]); },
    delete(name) { return Promise.resolve(store.delete(name)); },
    match(req, opts) {
      let chain = Promise.resolve(undefined);
      for (const name of store.keys()) {
        chain = chain.then((hit) => hit || open(name).then((c) => c.match(req, opts)));
      }
      return chain;
    }
  };
}

// fetchImpl(url, init) → Promise<Response>
function loadSW(fetchImpl, opts) {
  const handlers = {};
  const caches = fakeCaches();
  class Req {
    constructor(u, init) {
      this.url = abs(u);
      this.mode = (init && init.mode) || "cors";
      this.destination = (init && init.destination) || "";
      this.method = "GET";
      this.cache = init && init.cache;
    }
  }
  const self = {
    location: new URL(BASE + "sw.js"),
    registration: { active: opts && opts.updating ? {} : null },
    clients: { claim: () => Promise.resolve() },
    skipWaiting() {},
    crypto: globalThis.crypto,
    addEventListener(type, fn) { handlers[type] = fn; }
  };
  const fetchLog = [];
  const ctx = {
    self, caches, URL, Response, Request: Req, console: { warn() {}, log() {} },
    setTimeout, clearTimeout, Promise,
    fetch(req, init) {
      const u = abs(req);
      fetchLog.push(u);
      return fetchImpl(u, init || {});
    }
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  ctx.NET_TIMEOUT_MS = 40;   // keep the test fast
  return { ctx, handlers, caches, fetchLog, Req };
}

function fire(sw, request) {
  const waits = [];
  let answer = null;
  sw.handlers.fetch({
    request,
    respondWith(p) { answer = Promise.resolve(p); },
    waitUntil(p) { waits.push(p); }
  });
  return { answer, settled: () => Promise.all(waits) };
}

const never = () => new Promise(() => {});
const delay = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
const html = (s) => new Response(s, { status: 200, headers: { "Content-Type": "text/html" } });

async function seed(sw, name, url, body) {
  const c = await sw.caches.open(name);
  await c.put(url, html(body));
}

test("navigation: a hanging network answers from the cache after the timeout", async () => {
  const sw = loadSW(() => never());
  await seed(sw, sw.ctx.SHELL_CACHE, "./", "cached shell");
  const t0 = Date.now();
  const { answer } = fire(sw, new sw.Req("/", { mode: "navigate", destination: "document" }));
  const res = await answer;
  assert.equal(await res.text(), "cached shell");
  assert.ok(Date.now() - t0 < 1000, "answered quickly");
});

test("navigation: the start URL with a query falls back to the cached index.html", async () => {
  const sw = loadSW(() => never());
  await seed(sw, sw.ctx.SHELL_CACHE, "./index.html", "cached index");
  const { answer } = fire(sw, new sw.Req("/?source=pwa", { mode: "navigate", destination: "document" }));
  assert.equal(await (await answer).text(), "cached index");
});

test("navigation: a fast network wins and is stored", async () => {
  const sw = loadSW(() => Promise.resolve(html("fresh")));
  await seed(sw, sw.ctx.SHELL_CACHE, "./", "cached shell");
  const ev = fire(sw, new sw.Req("/todo/", { mode: "navigate", destination: "iframe" }));
  assert.equal(await (await ev.answer).text(), "fresh");
  await ev.settled();
  const c = await sw.caches.open(sw.ctx.RUNTIME_CACHE);
  assert.equal(await (await c.match(BASE + "todo/")).text(), "fresh");
});

// SW-F2: a page of THIS release answers at once; the network-first
// path below is for a page that only an older cache holds.
const OLD_CACHE = "oros-runtime-oros-v0.0.1";

test("navigation: a late answer after the timeout still refreshes the cache", async () => {
  const sw = loadSW(() => delay(120, html("late fresh")));
  await seed(sw, OLD_CACHE, "./", "cached shell");
  const ev = fire(sw, new sw.Req("/", { mode: "navigate", destination: "document" }));
  assert.equal(await (await ev.answer).text(), "cached shell");
  await ev.settled();
  const c = await sw.caches.open(sw.ctx.RUNTIME_CACHE);
  assert.equal(await (await c.match(BASE)).text(), "late fresh");
});

test("navigation: with nothing cached it keeps waiting for a slow network", async () => {
  const sw = loadSW(() => delay(120, html("slow but only copy")));
  const ev = fire(sw, new sw.Req("/todo/", { mode: "navigate", destination: "iframe" }));
  assert.equal(await (await ev.answer).text(), "slow but only copy");
});

test("navigation: an app frame never falls back to the shell page", async () => {
  const sw = loadSW(() => Promise.reject(new TypeError("offline")));
  await seed(sw, sw.ctx.SHELL_CACHE, "./index.html", "shell");
  const res = await fire(sw, new sw.Req("/todo/", { mode: "navigate", destination: "iframe" })).answer;
  assert.equal(res.status, 503);
  assert.match(await res.text(), /not been saved for offline use/);
});

test("navigation: one-shot URLs (?code=, ?file-open=) are never stored", async () => {
  for (const q of ["?code=abc", "?file-open=txt", "?share-url=x", "?search=y"]) {
    const sw = loadSW(() => Promise.resolve(html("page")));
    const ev = fire(sw, new sw.Req("/" + q, { mode: "navigate", destination: "document" }));
    await ev.answer;
    await ev.settled();
    const c = await sw.caches.open(sw.ctx.RUNTIME_CACHE);
    assert.equal(await c.match(BASE + q), undefined, q);
  }
});

test("apps.json: a hanging network answers with the cached list", async () => {
  const sw = loadSW(() => never());
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  await c.put("./apps.json", new Response('{"apps":[]}'));
  const res = await fire(sw, new sw.Req("/apps.json")).answer;
  assert.equal(await res.text(), '{"apps":[]}');
});

test("apps.json: offline with no copy is a network error, not a hang", async () => {
  const sw = loadSW(() => Promise.reject(new TypeError("offline")));
  const res = await fire(sw, new sw.Req("/apps.json")).answer;
  assert.equal(res.type, "error");
});

function install(sw) {
  let p;
  sw.handlers.install({ waitUntil(x) { p = x; } });
  return p;
}

test("update install: a network failure keeps the current release, the retry resumes", async () => {
  let down = new Set(["./shell.js", "./sync.js"].map(abs));
  const sw = loadSW((u) => down.has(u)
    ? Promise.reject(new TypeError("Failed to fetch"))
    : Promise.resolve(new Response("x")), { updating: true });
  await assert.rejects(install(sw), /keeping the current release/);
  const n = sw.ctx.PRECACHE_URLS.length;
  // Every file once, the two failed ones once more (SW-T4).
  assert.equal(sw.fetchLog.length, n + 2);
  // Second attempt: only the two missing files go to the network.
  down = new Set();
  sw.fetchLog.length = 0;
  await install(sw);
  assert.deepEqual(sw.fetchLog.sort(), ["./shell.js", "./sync.js"].map(abs).sort());
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  assert.equal(await c.match(sw.ctx.PARTIAL_MARK), undefined, "marker cleared");
  // A later re-install of the same release refreshes everything again.
  sw.fetchLog.length = 0;
  await install(sw);
  assert.equal(sw.fetchLog.length, n);
});

// SW-T4: a request that never answers, an attempt the browser killed,
// a file the network never delivers: none of them may hold a device
// on an old release forever.
test("update install: a download that never answers fails after PRECACHE_FETCH_MS", async () => {
  const sw = loadSW((u) => u === abs("./shell.js") ? never() : Promise.resolve(new Response("x")),
    { updating: true });
  sw.ctx.PRECACHE_FETCH_MS = 30;
  await assert.rejects(install(sw), /keeping the current release \(attempt 1\)/);
});

test("update install: a file that fails once is tried again in the same attempt", async () => {
  let failed = false;
  const sw = loadSW((u) => {
    if (u === abs("./shell.js") && !failed) { failed = true; return Promise.reject(new TypeError("reset")); }
    return Promise.resolve(new Response("x"));
  }, { updating: true });
  await install(sw);
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  assert.ok(await c.match("./shell.js"), "shell.js stored on the second try");
  assert.equal(await c.match(sw.ctx.PARTIAL_MARK), undefined, "marker cleared");
});

test("update install: the marker is written at the start, so a killed attempt resumes", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const sw = loadSW((u) => u === abs("./shell.js") ? gate.then(() => new Response("late")) : Promise.resolve(new Response("x")),
    { updating: true });
  sw.ctx.PRECACHE_FETCH_MS = 60000;
  install(sw);   // the browser kills this attempt: it never settles
  await delay(50);
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  assert.equal(await (await c.match(sw.ctx.PARTIAL_MARK)).text(), "1");
  // Next attempt: only the file that never arrived is downloaded.
  sw.fetchLog.length = 0;
  sw.ctx.fetch = (req) => { sw.fetchLog.push(abs(req)); return Promise.resolve(new Response("x")); };
  await install(sw);
  assert.deepEqual(sw.fetchLog, [abs("./shell.js")]);
  release();
});

test("update install: after PRECACHE_GIVE_UP attempts the release activates without the unreachable file", async () => {
  const sw = loadSW((u) => u === abs("./shell.js")
    ? Promise.reject(new TypeError("blocked"))
    : Promise.resolve(new Response("x")), { updating: true });
  await assert.rejects(install(sw), /attempt 1/);
  await assert.rejects(install(sw), /attempt 2/);
  await install(sw);   // attempt 3 activates
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  assert.equal(await c.match(sw.ctx.PARTIAL_MARK), undefined, "marker cleared");
  assert.equal(await c.match("./shell.js"), undefined, "the blocked file is not stored");
  assert.ok(await c.match("./sync.js"), "the rest is stored");
});

test("update install: failed attempts count across releases", async () => {
  const sw = loadSW((u) => u === abs("./shell.js")
    ? Promise.reject(new TypeError("blocked"))
    : Promise.resolve(new Response("x")), { updating: true });
  // An older release that never activated already failed twice here.
  const older = await sw.caches.open("oros-shell-oros-v0.0.2");
  await older.put(sw.ctx.PARTIAL_MARK, new Response("2"));
  await install(sw);   // this release's first attempt is the third: it activates
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  assert.equal(await c.match(sw.ctx.PARTIAL_MARK), undefined, "marker cleared");
});

test("update install: a server error (404) only logs and does not block", async () => {
  const sw = loadSW((u) => u === abs("./shell.js")
    ? Promise.resolve(new Response("", { status: 404 }))
    : Promise.resolve(new Response("x")), { updating: true });
  await install(sw);
});

test("first install stays tolerant of network failures", async () => {
  const sw = loadSW((u) => u === abs("./shell.js")
    ? Promise.reject(new TypeError("Failed to fetch"))
    : Promise.resolve(new Response("x")), { updating: false });
  await install(sw);
});

// SW-U1: a file whose content did not change since the previous
// release is copied from that release's cache, never downloaded again.
const crypto = require("crypto");
const h16 = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);

async function prevRelease(sw, files) {
  const c = await sw.caches.open("oros-shell-oros-v0.0.1");
  for (const [u, body] of Object.entries(files)) await c.put(u, new Response(body));
}

test("update install: unchanged files come from the previous release, changed ones from the network", async () => {
  const sw = loadSW((u) => Promise.resolve(new Response("net " + u)), { updating: true });
  sw.ctx.PRECACHE_HASH = { "./shell.js": h16("old shell"), "./sync.js": h16("new sync"), "./fs.js": h16("fs") };
  // shell.js unchanged; sync.js changed (old copy hashes differently);
  // fs.js has no old copy; everything else has no hash entry.
  await prevRelease(sw, { "./shell.js": "old shell", "./sync.js": "old sync" });
  await install(sw);
  assert.ok(!sw.fetchLog.includes(abs("./shell.js")), "shell.js not downloaded");
  assert.ok(sw.fetchLog.includes(abs("./sync.js")), "changed sync.js downloaded");
  assert.ok(sw.fetchLog.includes(abs("./fs.js")), "fs.js without an old copy downloaded");
  assert.equal(sw.fetchLog.length, sw.ctx.PRECACHE_URLS.length - 1);
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  assert.equal(await (await c.match("./shell.js")).text(), "old shell");
  assert.equal(await (await c.match("./sync.js")).text(), "net " + abs("./sync.js"));
});

test("update install: no hash table means every file is downloaded, as before", async () => {
  const sw = loadSW(() => Promise.resolve(new Response("x")), { updating: true });
  await prevRelease(sw, { "./shell.js": "old shell" });
  await install(sw);
  assert.equal(sw.fetchLog.length, sw.ctx.PRECACHE_URLS.length);
});

test("update install: at most PRECACHE_POOL downloads at a time", async () => {
  let open = 0, peak = 0;
  const sw = loadSW(() => {
    open++; peak = Math.max(peak, open);
    return delay(1).then(() => { open--; return new Response("x"); });
  }, { updating: true });
  await install(sw);
  assert.equal(sw.fetchLog.length, sw.ctx.PRECACHE_URLS.length);
  assert.ok(peak <= sw.ctx.PRECACHE_POOL, "peak " + peak);
});

test("the network timeout is a few seconds", () => {
  assert.match(SRC, /var NET_TIMEOUT_MS = 3000;/);
});

test("only apps.json is network-first, never a 9-character path like /shell.js", () => {
  const sw = loadSW(() => never());
  assert.equal(sw.ctx.isAppsList("/apps.json"), true);
  assert.equal(sw.ctx.isAppsList("/oros/apps.json"), true);
  for (const p of ["/shell.js", "/vault.js", "/icon.svg", "/", "/x", "/myapps.json", "/apps.json/x"]) {
    assert.equal(sw.ctx.isAppsList(p), false, p);
  }
});

test("a cached /shell.js?v= answers at once even when the network hangs", async () => {
  const sw = loadSW(() => never());
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  await c.put("./shell.js", new Response("shell code"));
  const stamp = sw.ctx.RELEASE;
  const t0 = Date.now();
  const res = await fire(sw, new sw.Req("/shell.js?v=" + stamp, { destination: "script" })).answer;
  assert.equal(await res.text(), "shell code");
  assert.ok(Date.now() - t0 < sw.ctx.NET_TIMEOUT_MS, "no network wait");
});

test("after one timeout the next network-first request answers from the cache at once", async () => {
  const sw = loadSW(() => never());
  sw.ctx.NET_TIMEOUT_MS = 300;
  await seed(sw, OLD_CACHE, "./", "cached shell");
  const c = await sw.caches.open(OLD_CACHE);
  await c.put("./apps.json", new Response('{"apps":[]}'));
  let t0 = Date.now();
  await fire(sw, new sw.Req("/", { mode: "navigate", destination: "document" })).answer;
  assert.ok(Date.now() - t0 >= 290, "first request waited for the timeout");
  t0 = Date.now();
  const res = await fire(sw, new sw.Req("/apps.json")).answer;
  assert.equal(await res.text(), '{"apps":[]}');
  assert.ok(Date.now() - t0 < 150, "second request did not wait again");
});

test("a quick network answer ends the slow spell", async () => {
  let slow = true;
  const sw = loadSW(() => slow ? never() : Promise.resolve(new Response('{"apps":[1]}')));
  sw.ctx.NET_TIMEOUT_MS = 100;
  const c = await sw.caches.open(OLD_CACHE);
  await c.put("./apps.json", new Response('{"apps":[]}'));
  await fire(sw, new sw.Req("/apps.json")).answer;            // times out → slow spell
  assert.ok(sw.ctx.netSlowUntil > Date.now());
  slow = false;
  const ev = fire(sw, new sw.Req("/apps.json"));
  await ev.answer;
  await ev.settled();                                          // network came back quickly
  assert.equal(sw.ctx.netSlowUntil, 0);
  const res = await fire(sw, new sw.Req("/apps.json")).answer;
  assert.equal(await res.text(), '{"apps":[1]}');
});

// SW-F1: an app frame opens from this release's precache, never
// waiting for the network; the shell page stays network-first.
test("app frame: the precached page answers at once even when the network hangs", async () => {
  const sw = loadSW(() => never());
  sw.ctx.NET_TIMEOUT_MS = 500;
  await seed(sw, sw.ctx.SHELL_CACHE, "./calendar/", "cached calendar");
  const t0 = Date.now();
  const res = await fire(sw, new sw.Req("/calendar/", { mode: "navigate", destination: "iframe" })).answer;
  assert.equal(await res.text(), "cached calendar");
  assert.ok(Date.now() - t0 < 200, "no network wait");
  assert.equal(sw.ctx.netSlowUntil, 0, "no slow spell either");
});

test("app frame: the precached page wins over a fast newer page from the network", async () => {
  const sw = loadSW(() => Promise.resolve(html("newer release")));
  await seed(sw, sw.ctx.SHELL_CACHE, "./calendar/", "this release");
  const res = await fire(sw, new sw.Req("/calendar/?standalone", { mode: "navigate", destination: "iframe" })).answer;
  assert.equal(await res.text(), "this release");
  assert.equal(sw.fetchLog.length, 0, "no network request");
});

test("app frame: an older release's runtime copy does not count, the network is asked", async () => {
  const sw = loadSW(() => Promise.resolve(html("fresh")));
  await seed(sw, "oros-runtime-oros-v0.0.1", "./calendar/", "old");
  const res = await fire(sw, new sw.Req("/calendar/", { mode: "navigate", destination: "iframe" })).answer;
  assert.equal(await res.text(), "fresh");
});

test("shell page: this release's precached page answers at once, also with a query (SW-F2)", async () => {
  for (const [u, dest] of [["/", "document"], ["/?source=pwa", "document"], ["/?solo=calendar", "iframe"]]) {
    const sw = loadSW(() => never());
    sw.ctx.NET_TIMEOUT_MS = 500;
    await seed(sw, sw.ctx.SHELL_CACHE, "./", "this release");
    const t0 = Date.now();
    const res = await fire(sw, new sw.Req(u, { mode: "navigate", destination: dest })).answer;
    assert.equal(await res.text(), "this release", u);
    assert.ok(Date.now() - t0 < 200, u + " no network wait");
    assert.equal(sw.fetchLog.length, 0, u + " no network request");
  }
});

test("top window: an app page opened directly answers from this release too", async () => {
  const sw = loadSW(() => Promise.resolve(html("fresh")));
  await seed(sw, sw.ctx.SHELL_CACHE, "./calendar/", "this release");
  const res = await fire(sw, new sw.Req("/calendar/?standalone", { mode: "navigate", destination: "document" })).answer;
  assert.equal(await res.text(), "this release");
});

test("apps.json: this release's list answers at once; without one, network-first", async () => {
  let sw = loadSW(() => never());
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  await c.put("./apps.json", new Response('{"apps":["this"]}'));
  assert.equal(await (await fire(sw, new sw.Req("/apps.json")).answer).text(), '{"apps":["this"]}');
  assert.equal(sw.fetchLog.length, 0);
  sw = loadSW(() => Promise.resolve(new Response('{"apps":["net"]}')));
  assert.equal(await (await fire(sw, new sw.Req("/apps.json")).answer).text(), '{"apps":["net"]}');
});

test("this release's scripts and pages come from the precache by exact key, never an ignoreSearch scan (SW-K1)", async () => {
  const sw = loadSW(() => never());
  const v = sw.ctx.RELEASE;
  await seed(sw, sw.ctx.SHELL_CACHE, "./", "shell page");
  await seed(sw, sw.ctx.SHELL_CACHE, "./shell.js", "shell script");
  await seed(sw, sw.ctx.SHELL_CACHE, "./todo/", "todo page");
  const page = await fire(sw, new sw.Req("/?standalone", { mode: "navigate", destination: "document" })).answer;
  assert.equal(await page.text(), "shell page");
  const script = await fire(sw, new sw.Req("/shell.js?v=" + v)).answer;
  assert.equal(await script.text(), "shell script");
  const frame = await fire(sw, new sw.Req("/todo/?standalone", { mode: "navigate", destination: "iframe" })).answer;
  assert.equal(await frame.text(), "todo page");
  assert.deepEqual(sw.caches.scans.filter((n) => n === sw.ctx.SHELL_CACHE), []);
});

test("every app page and every script it loads is precached (SW-F1 opens it with no network)", () => {
  const sw = loadSW(() => never());
  const pre = new Set(sw.ctx.PRECACHE_URLS.map((u) => new URL(u, BASE).pathname));
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, "apps.json"), "utf8"));
  // AUDIO-1: page aliases (Radio, Podcasts: tabs of Music) keep their pages
  const apps = json.apps.concat((json.aliases || []).filter((a) => a.page === true).map((a) => ({ type: "internal", url: a.id + "/" })));
  const missing = [];
  for (const a of apps) {
    if (a.type !== "internal") continue;
    const dir = a.url.replace(/\/$/, "");
    const file = path.join(ROOT, dir, "index.html");
    if (!fs.existsSync(file)) continue;
    if (!pre.has("/" + dir + "/")) missing.push("/" + dir + "/");
    const page = fs.readFileSync(file, "utf8");
    for (const m of page.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"#:]+?)(?:\?v=[^"]*)?"/g)) {
      const p = new URL(m[1], BASE + dir + "/").pathname;
      if (/\.(js|css)$/.test(p) && !pre.has(p)) missing.push(p + " (" + dir + ")");
    }
  }
  assert.deepEqual(missing, []);
});

// SW-Q1: a phone with its storage nearly full stayed on 7.97.00: a
// refused cache.put() failed every update, and each failed attempt
// left a half copy that took more room.
async function markedRelease(sw, name, files) {
  const c = await sw.caches.open(name);
  await c.put(sw.ctx.PARTIAL_MARK, new Response("1"));
  for (const u of files) await c.put(u, new Response("old " + u));
  return c;
}
const status = async (sw, key) => {
  const r = await (await sw.caches.open(sw.ctx.STATUS_CACHE)).match(key);
  return r ? r.json() : null;
};

test("update install: only the newest release that never activated is kept", async () => {
  // Versions far below any real one: a fake that equals the current CACHE_VERSION is the install's own cache (9.98.00 broke it)
  const sw = loadSW(() => Promise.resolve(new Response("x")), { updating: true });
  await markedRelease(sw, "oros-shell-oros-v2.50.00", ["./shell.js"]);
  await markedRelease(sw, "oros-shell-oros-v10.01.00", ["./shell.js"]);
  const active = await sw.caches.open("oros-shell-oros-v2.49.00");   // no marker: the active release
  await active.put("./shell.js", new Response("active"));
  await install(sw);
  const names = [...sw.caches.store.keys()];
  assert.ok(!names.includes("oros-shell-oros-v2.50.00"), "older unfinished release removed");
  assert.ok(names.includes("oros-shell-oros-v10.01.00"), "newest unfinished release kept (numeric order)");
  assert.ok(names.includes("oros-shell-oros-v2.49.00"), "the active release is never touched");
});

test("update install: no room → the unfinished release is removed and the files go again", async () => {
  const sw = loadSW(() => Promise.resolve(new Response("x")), { updating: true });
  const n = sw.ctx.PRECACHE_URLS.length;
  await markedRelease(sw, "oros-shell-oros-v0.0.2", sw.ctx.PRECACHE_URLS.slice(0, 50));
  // Room for the active copy's worth plus a full new copy, not for the half copy too.
  sw.caches.limit.n = n + 20;
  await install(sw);
  assert.ok(!sw.caches.store.has("oros-shell-oros-v0.0.2"), "half copy removed");
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  for (const u of sw.ctx.PRECACHE_URLS) assert.ok(await c.match(u), "stored " + u);
  assert.equal(await c.match(sw.ctx.PARTIAL_MARK), undefined, "marker cleared");
  const st = await status(sw, sw.ctx.STATUS_KEY);
  assert.equal(st.ok, true);
  assert.equal(st.missing, 0);
  assert.deepEqual(await status(sw, sw.ctx.DONE_KEY), { v: sw.ctx.CACHE_VERSION });
});

test("update install: still no room → it activates with what fit, and fillPrecache stores the rest later", async () => {
  const sw = loadSW(() => Promise.resolve(new Response("x")), { updating: true });
  const active = await sw.caches.open("oros-shell-oros-v0.0.1");
  for (const u of sw.ctx.PRECACHE_URLS) await active.put(u, new Response("old"));
  sw.caches.limit.n = sw.ctx.PRECACHE_URLS.length + 30;
  await install(sw);   // must not reject: waiting cannot make room
  const c = await sw.caches.open(sw.ctx.SHELL_CACHE);
  assert.equal(await c.match(sw.ctx.PARTIAL_MARK), undefined, "marker cleared");
  const st = await status(sw, sw.ctx.STATUS_KEY);
  assert.equal(st.reason, "space");
  assert.ok(st.missing > 0);
  // The download stopped at the first refusal: no point fetching what cannot be stored.
  assert.ok(sw.fetchLog.length < 40, "fetched " + sw.fetchLog.length);
  // Activation removes the old copy; then the rest comes.
  await sw.caches.delete("oros-shell-oros-v0.0.1");
  sw.caches.limit.n = Infinity;
  await sw.ctx.fillPrecache();
  for (const u of sw.ctx.PRECACHE_URLS) assert.ok(await c.match(u), "filled " + u);
  assert.deepEqual(await status(sw, sw.ctx.DONE_KEY), { v: sw.ctx.CACHE_VERSION }, "fill done");
  sw.fetchLog.length = 0;
  await sw.ctx.fillPrecache();
  assert.equal(sw.fetchLog.length, 0, "a finished release is not checked again");
});

test("update install: a network failure is recorded for the page", async () => {
  const sw = loadSW((u) => u === abs("./shell.js")
    ? Promise.reject(new TypeError("blocked"))
    : Promise.resolve(new Response("x")), { updating: true });
  await assert.rejects(install(sw), /attempt 1/);
  const st = await status(sw, sw.ctx.STATUS_KEY);
  assert.equal(st.ok, false);
  assert.equal(st.reason, "network");
  assert.equal(st.missing, 1);
});

test("update install: 'Update now' (FORCE_KEY) activates on the first attempt", async () => {
  const sw = loadSW((u) => u === abs("./shell.js")
    ? Promise.reject(new TypeError("blocked"))
    : Promise.resolve(new Response("x")), { updating: true });
  const sc = await sw.caches.open(sw.ctx.STATUS_CACHE);
  await sc.put(sw.ctx.FORCE_KEY, new Response(JSON.stringify({ at: Date.now() })));
  await install(sw);
  assert.equal(await status(sw, sw.ctx.FORCE_KEY), null, "force used up");
  assert.equal(await status(sw, sw.ctx.DONE_KEY), null, "not complete: fillPrecache will try shell.js again");
  // A stale request (older than FORCE_MS) does not count.
  const sw2 = loadSW((u) => u === abs("./shell.js")
    ? Promise.reject(new TypeError("blocked"))
    : Promise.resolve(new Response("x")), { updating: true });
  const sc2 = await sw2.caches.open(sw2.ctx.STATUS_CACHE);
  await sc2.put(sw2.ctx.FORCE_KEY, new Response(JSON.stringify({ at: Date.now() - sw2.ctx.FORCE_MS - 1 })));
  await assert.rejects(install(sw2), /attempt 1/);
});

test("the status cache outlives releases", () => {
  assert.match(SRC, /var keep = \[[^\]]*STATUS_CACHE/);
});
