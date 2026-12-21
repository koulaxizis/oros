"use strict";
// NOTIF-USB (Chris 2026-12-19, «Μέσα στο orOS»): on orOS USB the System
// extension hands the programs' desktop notifications (oros-usb
// system/notify.go) to the page as an "oros-desk-notify" event with a JSON
// string; they land in the notification centre under their own switch
// ("programs"), as plain text.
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

test("NOTIF-USB: programs' notices reach the notification centre as text", { skip: !PW && "no Chromium" }, async () => {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForFunction(() => window.orosNotifs && window.orosNotifs.getSlice && window.orosNotifs.getSlice(), null, { timeout: 30000 });
    assert.equal(await page.getAttribute("html", "data-oros-desk-notify"), "1");
    assert.ok((await page.evaluate(() => window.orosNotifs.getKnownApps())).includes("programs"));
    const send = (n) => page.evaluate((n) => document.dispatchEvent(new CustomEvent("oros-desk-notify", { detail: n })), n);
    await send(JSON.stringify({ key: "b-1-x", app: "Proton Mail Bridge", summary: "New mail", body: "<img src=x onerror=window.__pwn=1>" }));
    await send(JSON.stringify({ key: "b-1-x", app: "Proton Mail Bridge", summary: "New mail", body: "again" }));   // same key: once
    await send(JSON.stringify({ key: "b-2-y", app: "Steam", summary: "", body: "" }));   // the app's name alone
    await send(JSON.stringify({ app: "No key", summary: "dropped" }));
    await send("not json");
    await send({ key: "obj", summary: "an object, not a string" });
    await page.waitForTimeout(400);
    const items = await page.evaluate(() => window.orosNotifs.getSlice().items.filter((i) => i.ns === "programs").map((i) => [i.title, i.body]));
    assert.deepEqual(items, [["Steam", ""], ["Proton Mail Bridge: New mail", "<img src=x onerror=window.__pwn=1>"]]);
    assert.equal(await page.evaluate(() => window.__pwn), undefined);
    // its own switch turns it off
    await page.evaluate(() => window.orosNotifs.setAppToggle("programs", false));
    await send(JSON.stringify({ key: "b-3-z", app: "itch", summary: "Game ready" }));
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.orosNotifs.getSlice().items.filter((i) => i.ns === "programs").length), 2);
    assert.deepEqual(errs, []);
  } finally {
    await br.close();
    srv.close();
  }
});
