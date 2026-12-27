"use strict";
// CR-1 (Chris 2026-12-27) in the real shell: Claude's routines write
// their run files on the orOS disk; Automations lists them (problems
// first) and its Pause / Ask for a run write control.json only.
// Real shell in Chromium.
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

async function run() {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 360, height: 760 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.addInitScript(() => { localStorage.setItem("oros-tour-done", "1"); });
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForFunction(() => window.orosFS && typeof window.__orosOpenAt === "function", null, { timeout: 30000 });
    await page.waitForTimeout(1000);
    const now = Date.now();
    await page.evaluate(async (now) => {
      const F = window.orosFS, base = "/internal/Claude/Κοινό/routines";
      for (const d of ["/internal/Claude", "/internal/Claude/Κοινό", base, base + "/runs", base + "/runs/orOS"]) { try { await F.mkdir(d); } catch (e) {} }
      await F.writeText(base + "/runs/orOS/weekly-backup.json", JSON.stringify({ v: 1, name: "Weekly backup", sched: "Sun 03:17",
        trig: "trig_01K6HTSGfMQRBx9bAiTNW8X7", next: new Date(now + 86400000).toISOString(),
        last: { at: new Date(now - 3600000).toISOString(), out: "clean", line: "<b>Nothing</b> changed" } }));
      await F.writeText(base + "/runs/orOS/token-expiry.json", JSON.stringify({ v: 1, name: "Token expiry", sched: "Mon 09:17",
        last: { at: new Date(now - 7200000).toISOString(), out: "failed", line: "GitHub did not answer", url: "https://claude.ai/code/session_x" } }));
    }, now);
    await page.evaluate(() => window.__orosOpenAt("automations", {}));
    let fr = null;
    for (let i = 0; i < 60 && !fr; i++) { await page.waitForTimeout(250); fr = page.frames().find((f) => /\/automations\//.test(f.url())); }
    await fr.waitForSelector("#cr-list li", { timeout: 15000 });
    const r = {};
    r.rows = await fr.evaluate(() => [...document.querySelectorAll("#cr-list li")].map((li) => ({ key: li.dataset.key,
      state: li.querySelector(".cr-state").textContent, text: li.textContent, html: li.innerHTML.indexOf("<b>") >= 0 })));
    r.hidden = await fr.evaluate(() => document.getElementById("cr-sec").hidden);
    await fr.click('#cr-list li[data-key="orOS/weekly-backup"] button[aria-pressed]');
    await page.waitForTimeout(600);
    await fr.click('#cr-list li[data-key="orOS/token-expiry"] .cr-acts button:not([aria-pressed])');
    await page.waitForTimeout(600);
    r.ctl = JSON.parse(await page.evaluate(() => window.orosFS.readText("/internal/Claude/Κοινό/routines/control.json")));
    r.after = await fr.evaluate(() => [...document.querySelectorAll("#cr-list li")].map((li) => li.dataset.key + "=" + li.querySelector(".cr-state").textContent));
    if (process.env.CR_SHOT) await page.screenshot({ path: process.env.CR_SHOT });
    r.errs = errs;
    return r;
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("CR-1 in the real shell: Claude's routines listed, Pause and Ask for a run write control.json", opt, async () => {
  const r = await run();
  assert.deepEqual(r.errs, []);
  assert.equal(r.hidden, false);
  assert.deepEqual(r.rows.map((x) => x.key), ["orOS/token-expiry", "orOS/weekly-backup"], "a failure first");
  assert.equal(r.rows[0].state, "Failed");
  assert.match(r.rows[1].text, /<b>Nothing<\/b> changed/, "a line is text, never markup");
  assert.equal(r.rows.some((x) => x.html), false);
  assert.equal(r.ctl.v, 1);
  assert.equal(r.ctl.r["orOS/weekly-backup"].p, 1);
  assert.ok(r.ctl.r["orOS/token-expiry"].o > 0);
  assert.deepEqual(r.after, ["orOS/token-expiry=Extra run asked", "orOS/weekly-backup=Paused"]);
});
