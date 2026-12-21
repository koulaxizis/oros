// User journeys (tests/user-journeys.test.js): the core every journey
// shares. A static server for this checkout, Chromium, one fresh browser
// context per journey with every outside host refused.
// Came from the weekly user-journeys routine (J1-J8 and J10 green for
// four weeks, made permanent by Chris 2026-12-18).
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");

// Playwright: a global install, the CI-only copy in .github/qa
// (tests.yml "journeys" job installs it there), or none (tests skip).
function playwright() {
  const tries = ["playwright", path.join(__dirname, "..", "..", ".github", "qa", "node_modules", "playwright"), "/opt/node22/lib/node_modules/playwright"];
  for (const mod of tries) {
    try {
      const pw = require(mod);
      const exe = pw.chromium.executablePath();
      if (exe && fs.existsSync(exe)) return pw;
    } catch (e) {}
  }
  return null;
}
const PW = playwright();
const MIME = { ".html": "text/html", ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain",
  ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".wav": "audio/wav", ".mp3": "audio/mpeg" };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split("?")[0]);
      if (p.endsWith("/")) p += "index.html";
      const f = path.join(root, p);
      if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end("nf"); }
      rsp.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(0, "127.0.0.1", () => res(srv));
  });
}

// A short silent-ish WAV (sine), so <audio> really plays.
function wav(sec, hz) {
  const rate = 8000, n = Math.round(rate * sec), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * hz * i / rate) * 2000), 44 + i * 2);
  return b;
}

const VIEWPORTS = { "360": { width: 360, height: 800 }, "1366": { width: 1366, height: 768 } };

async function launch() {
  return PW.chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
}

// A fresh context: offline-first (every external host refused) except
// the audio host the journeys serve themselves.
async function context(browser, o) {
  const mobile = o.vp === "360";
  const ctx = await browser.newContext(Object.assign({ serviceWorkers: "block", viewport: VIEWPORTS[o.vp], locale: o.lang === "el" ? "el-GR" : "en-US" },
    mobile ? { isMobile: true, hasTouch: true } : {}));
  // Playwright tries the LAST registered route first: the catch-all
  // refusal goes first, the journeys' own hosts after it.
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  if (o.extraRoutes) await o.extraRoutes(ctx);
  // The songs answer byte ranges like archive.org does: without them a
  // song is not seekable, and a saved position cannot come back (J1).
  if (o.audio) await ctx.route(/^https:\/\/archive\.org\/download\/ojtest\//, (r) => {
    const m = /song(\d+)/.exec(r.request().url());
    const body = wav(o.audioSec || 6, 220 + 40 * (m ? +m[1] : 0));
    const head = { "Content-Type": "audio/wav", "Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes" };
    const rg = /^bytes=(\d*)-(\d*)$/.exec(r.request().headers().range || "");
    if (!rg || (rg[1] === "" && rg[2] === "")) return r.fulfill({ status: 200, headers: head, body });
    let a, b;
    if (rg[1] === "") { a = Math.max(0, body.length - +rg[2]); b = body.length - 1; }
    else { a = +rg[1]; b = rg[2] === "" ? body.length - 1 : Math.min(+rg[2], body.length - 1); }
    if (a >= body.length || a > b) return r.fulfill({ status: 416, headers: Object.assign({}, head, { "Content-Range": "bytes */" + body.length }), body: "" });
    return r.fulfill({ status: 206, headers: Object.assign({}, head, { "Content-Range": "bytes " + a + "-" + b + "/" + body.length }), body: body.subarray(a, b + 1) });
  });
  await ctx.addInitScript(({ lang }) => {
    try {
      if (!localStorage.getItem("__oj_init")) {
        localStorage.setItem("__oj_init", "1");
        localStorage.setItem("oros-lang", lang);
        localStorage.setItem("oros-tour-done", "1");
      }
      sessionStorage.setItem("oros-skip-splash", "1");
    } catch (e) {}
  }, { lang: o.lang });
  return ctx;
}

// Standalone pages have no shell, so no orosSync: apps that log this
// as console.error are noted once per run as "standalone-nosync", not
// counted as journey errors.
const STANDALONE_NOISE = /orosSync never became available|Check shell\.js boot order/;
function watch(page, errors) {
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e.stack || e.message).split("\n").slice(0, 2).join(" | ")));
  page.on("console", (m) => { if (m.type() === "error" && STANDALONE_NOISE.test(m.text())) { errors.noise = (errors.noise || 0) + 1; return; }
    if (m.type() === "error" && !/Failed to load resource|net::ERR|ERR_FAILED/.test(m.text())) errors.push("console.error: " + m.text().slice(0, 300)); });
}

// A step log: s.step(name, fn) runs fn, records ok / failure text.
function stepper(label) {
  const out = { label, steps: [], warnings: [], ok: true };
  out.step = async (name, fn) => {
    if (!out.ok) { out.steps.push({ name, status: "skipped" }); return; }
    try { const r = await fn(); out.steps.push({ name, status: "ok", info: r === undefined ? undefined : String(r).slice(0, 200) }); }
    catch (e) { out.ok = false; out.steps.push({ name, status: "fail", error: String(e && e.message || e).split("\n")[0].slice(0, 300) }); }
  };
  return out;
}

// Click: the visible control first; if it is hidden at this size, a
// script click and a warning (a control missing at 360px is a finding
// only when no other way exists, so it is reported, not failed).
async function click(target, sel, s, what) {
  const loc = target.locator(sel).first();
  if (await loc.isVisible().catch(() => false)) { await loc.click({ timeout: 5000 }); return; }
  const done = await target.evaluate((q) => { const e = document.querySelector(q); if (!e) return false; e.click(); return true; }, sel);
  if (!done) throw new Error("not found: " + (what || sel));
  if (s) s.warnings.push("hidden control clicked by script: " + (what || sel));
}

async function until(fn, ms, what) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < (ms || 8000)) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("timeout: " + (what || "condition") + (last instanceof Error ? " (" + last.message.split("\n")[0] + ")" : ""));
}

module.exports = { PW, serve, launch, context, watch, stepper, click, until, wav, VIEWPORTS };

// ---- the real shell (apps that need it: Files' disk, Music's player,
// sync, the Dock) ----
async function shell(page, base) {
  await page.goto(base + "index.html");
  await page.waitForFunction(() => window.orosSync && window.__orosOpenApp, null, { timeout: 20000 });
  await page.waitForTimeout(1200);
}
function appFrame(page, id) {
  return page.frames().find((f) => f !== page.mainFrame() && new RegExp("/" + id + "/(index\\.html)?(\\?|#|$)").test(f.url()));
}
async function openApp(page, id, target) {
  await page.evaluate(({ id, target }) => target ? window.__orosOpenAt(id, target) : window.__orosOpenApp(id), { id, target });
  const f = await until(async () => { const fr = appFrame(page, id); if (!fr) return null; const rs = await fr.evaluate(() => document.readyState).catch(() => ""); return rs === "complete" ? fr : null; }, 15000, "app frame " + id);
  await page.waitForTimeout(1200);
  return f;
}
module.exports.shell = shell;
module.exports.appFrame = appFrame;
module.exports.openApp = openApp;
