// User journeys J16 and J17 (tests/user-journeys.test.js): devices on the
// local fake WebDAV server (no Dropbox, no outside host).
"use strict";
const { context, watch, shell } = require("./core.js");
const DAV = require("./davserver.js");
const PASS = "oj-test-sync-passphrase";        // test vault only
function connect(page, port) {
  return page.evaluate(({ port, pass }) => {
    window.orosSync.setPassphrase(pass, false);
    return window.orosSync.connectWebdav({ url: "http://127.0.0.1:" + port + "/dav", user: "oja", pass: "test-dav-pass", dir: "/orOS" }).then(() => "ok", (e) => "err " + e.message);
  }, { port, pass: PASS });
}
function sync(page) {
  return page.evaluate(() => new Promise((res) => {
    const S = window.orosSync; let done = false;
    const t = setTimeout(() => { if (!done) { done = true; res("timeout"); } }, 30000);
    S.onAutoSync((k) => { if (!done && (k === "done" || k === "fail")) { done = true; clearTimeout(t); setTimeout(() => res(k), 300); } });
    S.reconcile("test");
  }));
}
// One pull, then a push when something is dirty (the engine's own order).
function pass(page) {
  return page.evaluate(async () => { const S = window.orosSync; try { await S.pull(); if (S.isDirty()) await S.push(); return "done"; } catch (e) { return "err " + (e && e.message); } });
}
// Reload the shell: the sync passphrase lives in the page, so set it again.
async function reshell(page, base) {
  await shell(page, base);
  await page.evaluate((pass) => window.orosSync.setPassphrase(pass, false), PASS);
}
async function device(env, dav) {
  const ctx = await context(env.browser, { vp: env.vp, lang: env.lang });
  const page = await ctx.newPage();
  watch(page, env.errors);
  await shell(page, env.base);
  const r = await connect(page, dav.port);
  if (r !== "ok") throw new Error("connect: " + r);
  return { ctx, page };
}
async function home(page) { const b = page.locator("#btn-menu.running"); if (await b.isVisible().catch(() => false)) await b.click(); await page.waitForTimeout(500); }
module.exports = { DAV, connect, sync, pass, device, home, shell: reshell };
