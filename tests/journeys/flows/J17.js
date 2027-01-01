// J17 Sync guard SY-HOLD (9.73.00, #1395): an app that cannot read its own
// data on a device is not uploaded over the cloud copy. Device A and B on
// the local fake WebDAV share 60 Budget entries. A's stored Budget data
// becomes unreadable; Budget opens (keeps the bytes as "-broken", writes
// first-run data). A's next sync must hold the slice, B and the cloud keep
// all 60 entries, and "bring back the cloud's copy" restores them on A.
"use strict";
const { until, openApp } = require("../core.js");
const U = require("../syncutil.js");
module.exports = { id: "J17", app: "sync", custom: true, combos: [["1366", "en"]], timeout: 240000, async run(_p, s, env) {
  const dav = await U.DAV.start();
  const D = {};
  const N = 60, now = Date.now(), today = new Date().toISOString().slice(0, 10);
  const txCount = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem("oros-budget-data") || "{}").tx.length; } catch (e) { return -1; } });
  try {
    await s.step("A and B share " + N + " Budget entries through the cloud", async () => {
      D.A = await U.device(env, dav);
      await D.A.page.evaluate(({ N, now, today }) => {
        const tx = []; for (let i = 0; i < N; i++) tx.push({ id: "ojtx" + i, m: now, d: today, a: 100 + i, k: "o", c: "", n: "OJ entry " + i });
        localStorage.setItem("oros-budget-data", JSON.stringify({ ver: 1, tx, cats: [], bud: [], rec: [], acc: [], xfer: [], asg: [], goal: [], prof: [], rule: [], bnk: [], bgt: [], loan: [], lpay: [], adj: [], area: [], set: { m: 0, cur: "EUR" }, tombs: {} }));
      }, { N, now, today });
      await openApp(D.A.page, "budget");
      await D.A.page.evaluate(() => window.orosSync.markDirty && window.orosSync.markDirty());
      if (await U.sync(D.A.page) !== "done") throw new Error("A first sync failed");
      await U.home(D.A.page);
      D.B = await U.device(env, dav);
      if (await U.sync(D.B.page) !== "done") throw new Error("B first sync failed");
      await openApp(D.B.page, "budget");
      await until(async () => (await txCount(D.B.page)) === N, 12000, "B has " + N + " entries");
      await U.home(D.B.page);
    });
    await s.step("A's Budget data becomes unreadable and Budget opens", async () => {
      await D.A.page.evaluate(() => localStorage.setItem("oros-budget-data", "{this is not json"));
      await U.shell(D.A.page, env.base);
      await openApp(D.A.page, "budget");
      await until(() => D.A.page.evaluate(() => localStorage.getItem("oros-budget-data-broken") !== null), 8000, "unreadable copy kept as -broken");
      await U.home(D.A.page);
    });
    await s.step("A syncs: the slice is held, nothing is uploaded over the cloud", async () => {
      await U.sync(D.A.page); await U.sync(D.A.page);
      const held = await D.A.page.evaluate(() => (window.orosSync.heldSlices ? window.orosSync.heldSlices() : []).map((h) => h.name));
      if (!held.length) throw new Error("no slice held on A after an unreadable Budget");
      return "held: " + held.join(",");
    });
    await s.step("B syncs: still " + N + " entries (cloud untouched)", async () => {
      if (await U.sync(D.B.page) !== "done") throw new Error("B sync failed");
      await openApp(D.B.page, "budget");
      const n = await txCount(D.B.page);
      if (n !== N) throw new Error("B has " + n + " entries, expected " + N);
      await U.home(D.B.page);
    });
    await s.step("bring back the cloud's copy on A: " + N + " entries again", async () => {
      const name = await D.A.page.evaluate(() => window.orosSync.heldSlices().map((h) => h.name)[0]);
      await D.A.page.evaluate((n) => window.orosSync.releaseHeld(n, "cloud"), name);
      await U.pass(D.A.page);
      await U.shell(D.A.page, env.base);
      await openApp(D.A.page, "budget");
      await until(async () => (await txCount(D.A.page)) === N, 12000, "A restored to " + N + " entries");
      const held = await D.A.page.evaluate(() => window.orosSync.heldSlices().length);
      if (held) throw new Error("still held after the choice");
    });
  } finally {
    // The app's own "unreadable data copied to -broken" log is the point of this journey, not an error.
    for (let i = env.errors.length - 1; i >= 0; i--) if (/unreadable data copied to oros-budget-data-broken/.test(env.errors[i])) env.errors.splice(i, 1);
    for (const k in D) { if (!s.ok) await D[k].page.screenshot({ path: require("path").join(env.outDir, "J17-" + k + ".png") }).catch(() => {}); await D[k].ctx.close().catch(() => {}); }
    dav.close();
  }
}};
