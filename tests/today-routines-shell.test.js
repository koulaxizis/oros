"use strict";
// AI-1 / CR-1 (Chris 2026-12-27 «να είναι πλήρως ισότιμα») in the real
// shell: the Dashboard's Routines card shows Claude's run files and the
// office routines like the Village, and its Pause / Once more write
// control.json the same way Automations does.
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
    await page.addInitScript(() => {
      localStorage.setItem("oros-tour-done", "1");
      localStorage.setItem("oros-today-layout", JSON.stringify({ v: 3, items: [{ id: "routines", size: "L" }] }));
    });
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForFunction(() => window.orosFS && typeof window.__orosOpenAt === "function", null, { timeout: 30000 });
    await page.waitForTimeout(1000);
    const now = Date.now();
    await page.evaluate(async (now) => {
      const F = window.orosFS, base = "/internal/Claude/Κοινό/routines", off = "/internal/Claude/Κοινό/shared/office";
      for (const d of ["/internal/Claude", "/internal/Claude/Κοινό", base, base + "/runs", base + "/runs/orOS", "/internal/Claude/Κοινό/shared", off]) { try { await F.mkdir(d); } catch (e) {} }
      await F.writeText(base + "/runs/orOS/ai-morning.json", JSON.stringify({ v: 1, name: "Morning briefing", sched: "daily 07:37",
        next: new Date(now + 86400000).toISOString(), last: { at: new Date(now - 3600000).toISOString(), out: "clean", line: "<b>Nothing</b> late" } }));
      await F.writeText(base + "/runs/orOS/ci-health.json", JSON.stringify({ v: 1, name: "CI health", sched: "Tue 14:41",
        last: { at: new Date(now - 7200000).toISOString(), out: "failed", line: "GitHub did not answer", url: "https://claude.ai/code/session_x" } }));
      await F.writeText(off + "/null-jsfx.json", JSON.stringify({ version: 1, project: "null-jsfx", name: "NULL JSFX", updated: new Date(now).toISOString(),
        routines: [{ name: "Weekly CI", last: new Date(now - 86400000).toISOString(), result: "issues", note: "two red runs" }] }));
    }, now);
    await page.evaluate(() => window.__orosOpenAt("today", {}));
    let fr = null;
    for (let i = 0; i < 60 && !fr; i++) { await page.waitForTimeout(250); fr = page.frames().find((f) => /\/today\//.test(f.url())); }
    await fr.waitForSelector(".vg-w .vg-row", { timeout: 20000 });
    const r = {};
    const rows = () => fr.evaluate(() => [...document.querySelectorAll("[data-id=\"routines\"] .vg-row")].map((li) => ({
      name: li.querySelector(".rs-name").textContent, state: li.querySelector(".rs-a").textContent, text: li.textContent,
      html: li.innerHTML.indexOf("<b>") >= 0, acts: [...li.querySelectorAll(".vg-acts button")].map((b) => b.textContent) })));
    r.rows = await rows();
    r.big = await fr.evaluate(() => document.querySelector("[data-id=\"routines\"] .cash-big").textContent);
    r.wide = await fr.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    await fr.evaluate(() => [...document.querySelectorAll("[data-id=\"routines\"] .vg-row")].find((li) => /Morning/.test(li.textContent)).querySelector(".vg-acts button").click());
    await page.waitForTimeout(800);
    await fr.evaluate(() => [...document.querySelectorAll("[data-id=\"routines\"] .vg-row")].find((li) => /CI health/.test(li.textContent)).querySelectorAll(".vg-acts button")[1].click());
    await page.waitForTimeout(800);
    r.ctl = JSON.parse(await page.evaluate(() => window.orosFS.readText("/internal/Claude/Κοινό/routines/control.json")));
    r.after = (await rows()).map((x) => x.name + "=" + x.state);
    if (process.env.RO_SHOT) { const card = fr.locator(".vg-w", { has: fr.locator(".vg-acts") }).first(); await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: process.env.RO_SHOT }); }
    r.errs = errs;
    return r;
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("Dashboard Routines card in the real shell: same rows as the Village, Pause and Once more write control.json", opt, async () => {
  const r = await run();
  assert.deepEqual(r.errs, []);
  assert.deepEqual(r.rows.map((x) => x.name + "=" + x.state), ["CI health=failed", "Weekly CI=found something", "Morning briefing=ok"]);
  assert.equal(r.big, "2 need you");
  assert.match(r.rows[2].text, /<b>Nothing<\/b> late/, "a line is text, never markup");
  assert.equal(r.rows.some((x) => x.html), false);
  assert.deepEqual(r.rows[0].acts, ["Pause", "Once more"]);
  assert.deepEqual(r.rows[1].acts, [], "office routines have no control");
  assert.ok(r.wide, "fits 360 px");
  assert.equal(r.ctl.r["orOS/ai-morning"].p, 1);
  assert.ok(r.ctl.r["orOS/ci-health"].o > 0);
  assert.deepEqual(r.after, ["Weekly CI=found something", "CI health=once more asked", "Morning briefing=paused"]);
});
