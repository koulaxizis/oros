"use strict";
// HELPER-3 "Claude first" (Chris 2026-12-27) in the real shell: the
// Assistant stays in the menu and opens when the owner opens it, while
// an ask (Ctrl+Alt+Shift+A's way, an app's { ask }, the menu search row)
// opens Claude with the question on the clipboard; on Android the link
// is the Claude app's intent. Real shell in Chromium.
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

async function run(ua) {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "en-US", userAgent: ua });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.addInitScript(() => {
      localStorage.setItem("oros-tour-done", "1");
      localStorage.setItem("oros-ai-helper", JSON.stringify({ v: "first", m: 5 }));
      window.__opened = []; window.__copied = [];
      window.open = function (u) { window.__opened.push(String(u)); return null; };
      try { Object.defineProperty(navigator, "clipboard", { value: { writeText: function (t) { window.__copied.push(t); return Promise.resolve(); } } }); } catch (e) {}
    });
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForFunction(() => window.orosAiHelper && typeof window.__orosOpenAt === "function", null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    const r = {};
    r.mode = await page.evaluate(() => [window.orosAiHelper.mode(), window.orosAiHelper.asks()]);
    // An app's ask goes to Claude.
    await page.evaluate(() => window.__orosOpenAt("assistant", { ask: "What is due this week?" }));
    await page.waitForTimeout(300);
    r.afterAsk = await page.evaluate(() => ({ opened: window.__opened.slice(), copied: window.__copied.slice(),
      frame: !!document.querySelector('iframe[src*="assistant/"]') }));
    // The search's ask row says Claude.
    r.askRow = await page.evaluate(() => window.t("search.askClaude"));
    // A plain open (menu, Dock) still opens the Assistant.
    await page.evaluate(() => window.__orosOpenAt("assistant", {}));
    let frame = false;
    for (let i = 0; i < 40 && !frame; i++) { await page.waitForTimeout(250); frame = page.frames().some((f) => /\/assistant\//.test(f.url())); }
    r.frame = frame;
    r.openedAfter = await page.evaluate(() => window.__opened.length);
    r.errs = errs;
    return r;
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
const DESK = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
test("Claude first in the real shell: an ask opens Claude, the Assistant still opens on its own", opt, async () => {
  const r = await run(DESK);
  assert.deepEqual(r.errs, []);
  assert.deepEqual(r.mode, ["first", true]);
  assert.deepEqual(r.afterAsk.opened, ["https://claude.ai/new"]);
  assert.deepEqual(r.afterAsk.copied, ["What is due this week?"]);
  assert.equal(r.afterAsk.frame, false, "no Assistant window for an ask");
  assert.equal(r.frame, true, "the Assistant opens when opened");
  assert.equal(r.openedAfter, 1, "opening the Assistant does not open Claude");
});
test("Claude first on Android: the Claude app's link, claude.ai as the fallback", opt, async () => {
  const r = await run(PHONE);
  assert.deepEqual(r.errs, []);
  assert.equal(r.afterAsk.opened.length, 1);
  assert.match(r.afterAsk.opened[0], /^intent:\/\/claude\.ai\/new#Intent;scheme=https;package=com\.anthropic\.claude;S\.browser_fallback_url=https%3A%2F%2Fclaude\.ai%2Fnew;end$/);
});
