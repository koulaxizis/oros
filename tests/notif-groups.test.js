"use strict";
// NOTIF-GRP (Chris 2026-12-24): the notification inbox groups notices by
// source (an app, or a program by its name: "Claude: …" → Claude), a group
// folds and remembers it, a filter bar (text, source, Unread only) sits
// above the list, and the inbox opens in full size.
// Real shell in Chromium. Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");
const ROOT = path.join(__dirname, "..");

function chromium() {
  for (const mod of ["playwright", "/opt/node22/lib/node_modules/playwright"]) {
    try {
      const pw = require(mod);
      const exe = pw.chromium.executablePath();
      if (exe && fs.existsSync(exe)) return pw;
    } catch (e) {}
  }
  return null;
}
const PW = chromium();
const MIME = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".txt": "text/plain",
  ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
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

test("NOTIF-GRP: groups, folding, filter and full size", { skip: !PW && "no Chromium" }, async () => {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const vp of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
      const ctx = await br.newContext({ serviceWorkers: "block", viewport: vp, locale: "en-US" });
      const page = await ctx.newPage();
      const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
      await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
      await page.waitForFunction(() => window.orosNotifs && window.orosNotifs.getSlice && window.orosNotifs.getSlice(), null, { timeout: 30000 });
      // the first-run profile picker would cover the panel
      if (await page.waitForSelector("#oros-profiles .pf-x", { timeout: 10000 }).catch(() => null)) {
        await page.click("#oros-profiles .pf-x");
        await page.waitForSelector("#oros-profiles", { state: "detached", timeout: 5000 }).catch(() => {});
      }
      await page.evaluate(() => {
        const N = window.orosNotifs;
        N.getSlice().items.length = 0;
        for (let i = 0; i < 12; i++) N.emit({ ns: "programs", type: "program", key: "c" + i, title: "Claude: Thread " + i, body: "Reply " + i });
        N.emit({ ns: "programs", type: "program", key: "s1", title: "Steam", body: "" });
        N.emit({ ns: "calendar", key: "e1", title: "Dentist", body: "<img src=x onerror=window.__pwn=1>" });
        N.emit({ ns: "todo", key: "t1", title: "Call the printer", body: "Ψάρι κρασί" });
        N.openNotificationPanel();
      });
      const panel = page.locator("#oros-notif-panel");
      await panel.waitFor();
      const labels = () => page.$$eval("#oros-notif-panel .notif-group-toggle span:nth-child(2)", (a) => a.map((x) => x.textContent));
      const names = await labels();
      assert.equal(names.length, 4);
      assert.ok(names.includes("Claude") && names.includes("Steam") && names.includes("orOS") === false, names.join());
      assert.equal(await page.locator('[data-group="prog:claude"] .notif-item').count(), 12);
      assert.equal(await page.evaluate(() => window.__pwn), undefined);
      // panel fits the screen
      const box = await panel.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= vp.width + 1, "fits " + JSON.stringify(box));

      // fold Claude: the panel stays open, the fold is remembered
      await page.click('[data-group="prog:claude"] .notif-group-toggle');
      assert.equal(await panel.count(), 1);
      assert.equal(await page.locator('[data-group="prog:claude"] .notif-item').count(), 0);
      assert.equal(await page.getAttribute('[data-group="prog:claude"] .notif-group-toggle', "aria-expanded"), "false");
      await page.evaluate(() => { window.orosNotifs.closeNotificationPanel(); window.orosNotifs.openNotificationPanel(); });
      assert.equal(await page.locator('[data-group="prog:claude"] .notif-item').count(), 0);

      // text filter unfolds what it finds, matching without accents
      await page.fill('#oros-notif-panel input[data-f="q"]', "thread 7");
      assert.equal(await page.locator("#oros-notif-panel .notif-item").count(), 1);
      await page.fill('#oros-notif-panel input[data-f="q"]', "ψαρι");
      assert.equal(await page.locator("#oros-notif-panel .notif-item").count(), 1);
      await page.fill('#oros-notif-panel input[data-f="q"]', "zzz");
      assert.match(await page.textContent("#oros-notif-panel .notif-items"), /Nothing matches the filter/);
      await page.fill('#oros-notif-panel input[data-f="q"]', "");

      // source filter
      await page.selectOption('#oros-notif-panel select[data-f="src"]', "ns:calendar");
      assert.equal(await page.locator("#oros-notif-panel .notif-group").count(), 1);
      await page.selectOption('#oros-notif-panel select[data-f="src"]', "");

      // mark one group read, then Unread only hides it
      await page.click('[data-group="prog:steam"] .notif-group-read');
      assert.equal(await panel.count(), 1);
      await page.click('#oros-notif-panel button[data-f="unread"]');
      assert.equal(await page.locator('[data-group="prog:steam"]').count(), 0);
      assert.equal(await page.locator('[data-group="prog:claude"] .notif-item').count(), 12);
      await page.click('#oros-notif-panel button[data-f="unread"]');
      assert.deepEqual(await page.evaluate(() => window.orosNotifs.getSlice().items.filter((i) => i.ns === "programs" && !i.readAt).map((i) => i.title.slice(0, 6))), Array(12).fill("Claude"));

      // full size
      await page.click("#notif-full");
      assert.equal(await panel.getAttribute("data-full"), "1");
      const big = await panel.boundingBox();
      assert.ok(big.height > vp.height * 0.7, "full height " + big.height);
      assert.ok(big.width >= Math.min(1100, vp.width - 24) - 2, "full width " + big.width);
      await page.evaluate(() => { window.orosNotifs.closeNotificationPanel(); window.orosNotifs.openNotificationPanel(); });
      assert.equal(await panel.getAttribute("data-full"), "1");
      await page.screenshot({ path: process.env.NOTIF_SHOT ? process.env.NOTIF_SHOT + "-" + vp.width + ".png" : "/dev/null" }).catch(() => {});
      await page.click("#notif-full");
      assert.equal(await panel.getAttribute("data-full"), "0");
      assert.deepEqual(errs, []);
      await ctx.close();
    }
  } finally {
    await br.close();
    srv.close();
  }
});
