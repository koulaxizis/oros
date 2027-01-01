// J16 Calendar import while Calendar is closed (SY-IMP, 9.96.01, #1424;
// Chris 2026-12-07: a rescued calendar of 262 events imported with
// Calendar closed came back without them after the next sync).
// Device on the local fake WebDAV: the calendar holds a new event and is
// synced; Calendar is closed; an older backup file is imported; syncs
// follow; the new event must survive, the imported events must arrive
// (merged) once Calendar opens, and the cloud must hold both.
"use strict";
const { until, openApp } = require("../core.js");
const U = require("../syncutil.js");
module.exports = { id: "J16", app: "calendar", custom: true, combos: [["1366", "en"]], timeout: 180000, async run(_p, s, env) {
  const dav = await U.DAV.start();
  let dev;
  const today = new Date().toISOString().slice(0, 10);
  const ev = (id, title, mtime) => ({ id, date: today, dateEnd: null, start: "10:00", end: "11:00", title, note: "", location: "", labelId: null, recur: null, remindMin: null, mtime });
  const titles = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem("oros-calendar-data") || "{}").events.map((e) => e.title); } catch (e) { return []; } });
  try {
    await s.step("Calendar holds a new event and is synced to the cloud", async () => {
      dev = await U.device(env, dav);
      await dev.page.evaluate(({ e }) => { const c = { ver: 1, labels: [], events: [e], deleted: [] }; localStorage.setItem("oros-calendar-data", JSON.stringify(c)); }, { e: ev("ojnew1", "OJ new since the loss", Date.now()) });
      await openApp(dev.page, "calendar");                       // registers its merge on this device
      await dev.page.evaluate(() => window.orosSync.markDirty && window.orosSync.markDirty());
      const r = await U.sync(dev.page);
      if (r !== "done") throw new Error("first sync: " + r);
      await U.home(dev.page);
    });
    await s.step("reload with Calendar closed", async () => { await U.shell(dev.page, env.base); });
    await s.step("import an older backup file (2 events)", async () => {
      const r = await dev.page.evaluate(({ a, b }) => {
        const S = window.orosSync; const p = JSON.parse(S.exportData());
        p.apps = p.apps || {}; p.apps.calendar = { ver: 1, labels: [], events: [a, b], deleted: [] };
        const n = S.importData(JSON.stringify(p));
        return { n, waiting: S.importWaiting ? S.importWaiting() : null };
      }, { a: ev("ojold1", "OJ imported old 1", 1000), b: ev("ojold2", "OJ imported old 2", 1000) });
      if (!r.n) throw new Error("import applied nothing: " + JSON.stringify(r));
      return JSON.stringify(r);
    });
    await s.step("two syncs: the new event is still there", async () => {
      for (let i = 0; i < 2; i++) { const r = await U.pass(dev.page); if (r !== "done") throw new Error("sync " + i + ": " + r); }
      const t = await titles(dev.page);
      if (!t.includes("OJ new since the loss")) throw new Error("new event lost: " + JSON.stringify(t));
    });
    await s.step("open Calendar: imported and new events together", async () => {
      await openApp(dev.page, "calendar");
      await until(async () => { const t = await titles(dev.page); return ["OJ new since the loss", "OJ imported old 1", "OJ imported old 2"].every((x) => t.includes(x)); }, 12000, "all three events after Calendar opened");
      const r = await U.pass(dev.page);
      if (r !== "done") throw new Error("sync after open: " + r);
      const t = await titles(dev.page);
      if (t.length < 3) throw new Error("events after sync: " + JSON.stringify(t));
      return t.length + " events";
    });
    await s.step("a reload and sync keep all three", async () => {
      await U.shell(dev.page, env.base); await openApp(dev.page, "calendar");
      await U.pass(dev.page);
      const t = await titles(dev.page);
      if (t.length < 3) throw new Error("after reload: " + JSON.stringify(t));
    });
  } finally {
    if (!s.ok && dev) await dev.page.screenshot({ path: require("path").join(env.outDir, "J16-A.png") }).catch(() => {});
    if (dev) await dev.ctx.close().catch(() => {});
    dav.close();
  }
}};
