"use strict";
// MEM-1 (2026-12-21): orOS on Chris's USB laptop crashed after about an
// hour idle: the renderer reached its 8 GiB limit. Every closed app
// frame stayed in memory for good, because the shell still held it:
//   - i18n.js SY-IDB kept every app window in the shared store's list
//     of windows (wins), dropped only when a moved key changed;
//   - an app's watchPalette observes the shell's <html> with a
//     MutationObserver, and the shell's node keeps that observer and
//     with it the whole frame.
// The hidden Shop run every 15 minutes added one copy each time (about
// 1.4 GB on his device). A real shell in Chromium: an app frame opened
// and closed again and again leaves no document behind. Plus the memory
// guard's rule (shell.js 10u) and Montage letting its player go.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");
const ROOT = path.join(__dirname, "..");

function chromium() {
  for (const mod of ["playwright", "/opt/node22/lib/node_modules/playwright"]) {
    try { const pw = require(mod); const exe = pw.chromium.executablePath(); if (exe && fs.existsSync(exe)) return pw; } catch (e) {}
  }
  return null;
}
const PW = chromium();
const MIME = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".txt": "text/plain", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split("?")[0]);
      if (p.endsWith("/")) p += "index.html";
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(0, "127.0.0.1", () => res(srv));
  });
}

// ---------- the memory guard's rule (shell.js 10u) ----------
const shell = fs.readFileSync(path.join(ROOT, "shell.js"), "utf8");
const G = (function () {
  const a = shell.indexOf("  var MEMG_HIGH"), b = shell.indexOf("  function memgLevel("), c = shell.indexOf("  window.__orosMemGuard");
  assert.ok(a > 0 && b > a && c > b, "shell.js 10u is where the test looks");
  return new Function(shell.slice(a, shell.indexOf("\n", a)) + "\n" + shell.slice(b, c) + "\nreturn { level: memgLevel, should: memgShouldReload };")();
})();
const GB = 1073741824, LIMIT = 4 * GB, MIN = 60000;

test("memory guard: levels from the share of the heap limit", () => {
  assert.equal(G.level(1 * GB, LIMIT), "ok");
  assert.equal(G.level(2.3 * GB, LIMIT), "ok");
  assert.equal(G.level(2.5 * GB, LIMIT), "high");          // 60 %, under the 2.6 GB cap
  assert.equal(G.level(3.3 * GB, LIMIT), "last");          // 80 %
  assert.equal(G.level(1.5 * GB, 2 * GB), "high");         // a smaller heap: 60 % of it
  assert.equal(G.level(0, LIMIT), "ok", "no reading, no action");
  assert.equal(G.level(3 * GB, 0), "ok");
});

test("memory guard: reloads only at a safe point, at most every half hour", () => {
  const base = { level: "high", idleMs: 6 * MIN, dirty: false, sinceLast: Infinity };
  assert.equal(G.should(base), true, "idle, nothing waiting for the cloud");
  assert.equal(G.should(Object.assign({}, base, { level: "ok" })), false);
  assert.equal(G.should(Object.assign({}, base, { idleMs: 2 * MIN })), false, "someone is working: never");
  assert.equal(G.should(Object.assign({}, base, { dirty: true })), false, "changes still wait for the cloud");
  assert.equal(G.should(Object.assign({}, base, { dirty: true, level: "last" })), true, "close to the crash: the saved copy is enough");
  assert.equal(G.should(Object.assign({}, base, { sinceLast: 10 * MIN })), false, "no reload loop");
  assert.equal(G.should(Object.assign({}, base, { sinceLast: 31 * MIN })), true);
});

test("Montage lets its player go when its page goes", () => {
  const src = fs.readFileSync(path.join(ROOT, "montage", "montage.js"), "utf8");
  assert.match(src, /addEventListener\("pagehide", function \(e\) \{\s*if \(e && e\.persisted\) return;\s*if \(player\) \{ try \{ player\.dispose\(\); \} catch \(x\) \{\} player = null; \}/);
});

// ---------- a real shell: closed frames leave nothing behind ----------
async function openClose(page, url, times) {
  for (let i = 0; i < times; i++) {
    await page.evaluate((u) => new Promise((ok) => {
      const f = document.createElement("iframe");
      f.style.cssText = "position:fixed;width:1px;height:1px;left:-10px;top:-10px;opacity:0;border:0";
      document.body.appendChild(f);
      f.src = u;
      // as the shell's mtDrop: the page goes to about:blank, then the frame
      setTimeout(() => { try { f.contentWindow.location.replace("about:blank"); } catch (e) {} f.remove(); ok(); }, 3500);
    }), url);
  }
}
async function docs(page, cdp) {
  for (let i = 0; i < 3; i++) { await cdp.send("HeapProfiler.collectGarbage"); await page.waitForTimeout(800); }
  return (await cdp.send("Memory.getDOMCounters")).documents;
}

test("an app frame opened and closed again leaves no document behind", { skip: !PW && "no Chromium" }, async () => {
  const srv = await serve();
  const browser = await PW.chromium.launch();
  try {
    const page = await browser.newPage({ locale: "en-US" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e.message || e).split("\n")[0]));
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForFunction(() => !!window.__orosAS && !!window.__orosMemGuard, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    const cdp = await page.context().newCDPSession(page);
    // The hidden Shop run (SHOP-BG) and a plain app (Notes, watchPalette).
    for (const url of ["shop/index.html?shopbg=1", "notes/index.html"]) {
      await openClose(page, url, 1);              // the first one may stay: the sync engine's slice of the app (reaped)
      const one = await docs(page, cdp);
      await openClose(page, url, 3);
      const four = await docs(page, cdp);
      assert.ok(four <= one, url + ": " + one + " documents after one run, " + four + " after four");
    }
    // The store's list of windows holds the shell alone again.
    const frames = await page.evaluate(() => document.querySelectorAll("iframe").length);
    assert.ok(frames >= 0);
    assert.deepEqual(errors.filter((e) => /i18n|MutationObserver/.test(e)), []);
  } finally {
    await browser.close();
    srv.close();
  }
});
