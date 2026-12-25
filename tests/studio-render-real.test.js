"use strict";
// MIX-OAC (Audio Works inbox audioworks-20261223-1): renderMixRun used
// renderMix's local OAC, so every mix render threw "OAC is not defined"
// and Export, measure and match all failed. This test really renders a
// short project in Chromium: a track with a few notes on the built-in
// sound, exported as WAV and measured through StudioAssistHost.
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
const MIME = { ".html": "text/html", ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".txt": "text/plain", ".wasm": "application/wasm", ".woff2": "font/woff2" };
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

const M = Date.now() - 60000;
const DATA = { ver: 1, tombs: {}, sources: [],
  projects: [{ id: "pmixoac1", m: M, name: "Render test", bpm: 120, sig: 4, vol: 0, loop: { on: false, a: 0, b: 0 }, fx: [] }],
  tracks: [{ id: "tmixoac1", m: M, p: "pmixoac1", name: "Keys", vol: 0, pan: 0, ord: 0, fx: [] }],
  clips: [{ id: "cmixoac1", m: M, p: "pmixoac1", t: "tmixoac1", at: 0, off: 0, len: 2, gain: 0, fi: 0, fo: 0,
    n: [[60, 0, 0.5, 100], [64, 0.5, 0.5, 100], [67, 1, 0.9, 100]] }] };

test("Studio really renders a short project (Export WAV and measure)", { skip: !PW && "no Playwright Chromium", timeout: 120000 }, async () => {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "en-US" });
    await ctx.addInitScript((d) => { if (!localStorage.getItem("oros-studio-data")) localStorage.setItem("oros-studio-data", d); }, JSON.stringify(DATA));
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto("http://127.0.0.1:" + srv.address().port + "/studio/index.html?standalone");
    await page.waitForFunction(() => window.StudioAssistHost && window.StudioAssistHost.data().clips.length === 1, null, { timeout: 30000 });
    await page.evaluate(() => window.StudioAssistHost.open("pmixoac1"));
    await page.waitForFunction(() => window.StudioAssistHost.pid() === "pmixoac1", null, { timeout: 10000 });

    const wav = await page.evaluate(async () => {
      const H = window.StudioAssistHost, f = await H.exportAs("wav", null);
      if (!f) return { why: H.exportWhy() };
      const one = Array.isArray(f) ? f[0] : f, buf = new Uint8Array(await one.blob.arrayBuffer());
      const dv = new DataView(buf.buffer);
      let at = 12, peak = 0;                       // walk the chunks to "data"
      while (at + 8 <= buf.length && String.fromCharCode(buf[at], buf[at + 1], buf[at + 2], buf[at + 3]) !== "data") at += 8 + dv.getUint32(at + 4, true);
      const bits = dv.getUint16(34, true), fmt = dv.getUint16(20, true), step = bits / 8, end = Math.min(buf.length, at + 8 + dv.getUint32(at + 4, true));
      for (let i = at + 8; i + step <= end; i += step) {
        const v = fmt === 3 ? dv.getFloat32(i, true) : bits === 24 ? ((dv.getInt8(i + 2) << 16) | (buf[i + 1] << 8) | buf[i]) / 8388608 : dv.getInt16(i, true) / 32768;
        peak = Math.max(peak, Math.abs(v));
      }
      return { name: one.name, size: buf.length, riff: String.fromCharCode(buf[0], buf[1], buf[2], buf[3]), peak };
    });
    assert.ok(!wav.why, "the export failed: " + wav.why + " " + errs.join(" | "));
    assert.equal(wav.riff, "RIFF");
    assert.ok(wav.size > 48000 * 2 * 2, "about two seconds of 16-bit stereo or more, got " + wav.size + " bytes");
    assert.ok(wav.peak > 0.01 && wav.peak < 1, "the notes are heard in the mix (peak " + wav.peak + ")");

    const m = await page.evaluate(async () => { const H = window.StudioAssistHost, x = await H.measure(false); return x ? { line: x.line } : { why: H.exportWhy() }; });
    assert.ok(m.line, "measure failed: " + m.why + " " + errs.join(" | "));
    const lufs = Number((/(-?[\d.]+) LUFS/.exec(m.line) || [])[1]);
    assert.ok(lufs > -40 && lufs < 0, "a real loudness, got " + m.line);
    assert.ok(errs.every((e) => !/OAC is not defined/.test(e)), errs.join(" | "));
  } finally {
    await br.close();
    srv.close();
  }
});
