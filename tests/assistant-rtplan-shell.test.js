"use strict";
// RT-PLAN (AI-1, Chris 2026-12-27) in the real shell: Claude writes a
// proposal in its shared folder; the Assistant's Routines window shows
// it and changes the routines only on Apply.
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
    await page.evaluate(async () => {
      const F = window.orosFS, base = "/internal/Claude/Κοινό/routines";
      for (const d of ["/internal/Claude", "/internal/Claude/Κοινό", base]) { try { await F.mkdir(d); } catch (e) {} }
      await F.writeText(base + "/assistant-plan.json", JSON.stringify({ v: 1, id: "ai1-test", note: "<b>AI</b> routines run in Claude now",
        set: { spending: { on: 1 }, sound: { on: 1, nm: 1, word: "Work" }, birthdays: { on: 1, nm: 1 } } }));
    });
    await page.evaluate(() => window.__orosOpenAt("assistant", {}));
    let fr = null;
    for (let i = 0; i < 80 && !fr; i++) { await page.waitForTimeout(250); fr = page.frames().find((f) => /\/assistant\//.test(f.url())); }
    await fr.waitForFunction(() => document.getElementById("side-rt"), null, { timeout: 20000 });
    await fr.waitForTimeout(1500);
    await fr.evaluate(() => document.getElementById("side-rt").click());
    await fr.waitForSelector(".rt-plan:not([hidden])", { timeout: 10000 });
    const r = {};
    r.items = await fr.evaluate(() => [...document.querySelectorAll(".rt-plan-l li")].map((li) => li.textContent));
    r.title = await fr.evaluate(() => document.querySelector(".rt-plan-t").textContent);
    r.html = await fr.evaluate(() => document.querySelector(".rt-plan").innerHTML.indexOf("<b>") >= 0);
    r.wide = await fr.evaluate(() => { const b = document.querySelector(".rt-plan").getBoundingClientRect(); return b.right <= window.innerWidth + 1; });
    if (process.env.RP_SHOT) await fr.locator(".rt-plan").screenshot({ path: process.env.RP_SHOT });
    await fr.evaluate(() => [...document.querySelectorAll(".rt-plan button")].find((b) => /Apply/.test(b.textContent)).click());
    await fr.waitForTimeout(800);
    r.after = await fr.evaluate(() => [...document.querySelectorAll(".rt-row")].filter((x) => /Spending|Sound|Birthdays/i.test(x.textContent))
      .map((x) => x.querySelector(".rt-name").textContent + "=" + x.querySelector(".rt-sw").checked));
    r.gone = await fr.evaluate(() => !document.querySelector(".rt-plan"));
    // RT-CHECK: the set-up goes to Claude's folder only on this press
    r.before = await page.evaluate(async () => { try { await window.orosFS.readText("/internal/Claude/Κοινό/routines/assistant-check.json"); return true; } catch (e) { return false; } });
    await fr.evaluate(() => [...document.querySelectorAll(".rt-dlg .dlg-actions button")].find((b) => /Send to Claude/.test(b.textContent)).click());
    await fr.waitForTimeout(800);
    r.check = await page.evaluate(async () => JSON.parse(await window.orosFS.readText("/internal/Claude/Κοινό/routines/assistant-check.json")));
    r.acts = await fr.evaluate(() => { const b = document.querySelector(".rt-dlg .dlg-actions").getBoundingClientRect(); return b.right <= window.innerWidth + 1; });
    r.errs = errs;
    return r;
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("RT-PLAN in the real shell: Claude's proposal shows in Routines and changes them only on Apply", opt, async () => {
  const r = await run();
  assert.deepEqual(r.errs, []);
  assert.match(r.title, /Claude proposes (a change to 1 routine|changes to 3 routines)/);
  // «no AI» rows: proposed with RT-NOAI (#1721), else shown as waiting and left alone
  assert.ok(r.items.some((x) => /Sound/.test(x) && (/no AI \(/.test(x) && /Work/.test(x) || /waits for the «no AI» update/.test(x))), r.items.join(" | "));
  assert.equal(r.html, false, "the note is text");
  assert.ok(r.wide, "fits 360 px");
  assert.ok(r.gone);
  assert.ok(r.after.some((x) => /=true$/.test(x)), r.after.join(" | "));
  assert.equal(r.before, false, "nothing is sent before the press");
  assert.equal(r.check.v, 1);
  assert.ok(r.check.rt.length >= 20, String(r.check.rt.length));
  assert.ok(r.check.rt.every((x) => !("text" in x) && !("file" in x) && !("refs" in x)));
  assert.ok(r.check.rt.some((x) => x.id === "rtplspending" && x.on === 1));
  assert.ok(r.acts, "buttons fit 360 px");
});
