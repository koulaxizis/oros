// J5 Sync: two browser profiles (two devices) on one local fake WebDAV
// server (no Dropbox: storage rule). Device A writes a note, B gets it;
// both edit the same note offline from each other, both sync: nothing
// is lost (merged, or a conflict copy where expected); then 2 minutes
// idle with no upload loop (PUTs counted per device).
"use strict";
const { until, shell, openApp, context, watch } = require("../core.js");
const DAV = require("../davserver.js");
const PASS = "oj-test-sync-passphrase";        // test vault only
async function connect(page, port) {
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
const notesText = (page) => page.evaluate(() => {
  try { const d = JSON.parse(localStorage.getItem("oros-notes-data") || "{}"); return JSON.stringify(d); } catch (e) { return ""; }
});
async function home(page) { const b = page.locator("#btn-menu.running"); if (await b.isVisible().catch(() => false)) await b.click(); await page.waitForTimeout(500); }
async function editNote(page, title, line, create) {
  const f = await openApp(page, "notes");
  if (create) {
    await f.locator("#btn-new-page").click();
    await f.locator("#page-title").fill(title);
  } else {
    await until(() => f.getByText(title, { exact: true }).first().isVisible(), 10000, "note «" + title + "» in the list");
    await f.getByText(title, { exact: true }).first().click();
    await until(async () => (await f.locator("#page-title").inputValue()) === title, 5000, "note opened");
  }
  await f.locator("#page-text").click();
  await f.locator("#page-text").press("ControlOrMeta+End");
  await f.locator("#page-text").type((create ? "" : "\n") + line);
  await page.waitForTimeout(1500);
  await home(page);
}
module.exports = { id: "J5", app: "sync", custom: true, combos: [["1366", "en"]], timeout: 420000, async run(_p, s, env) {
  const dav = await DAV.start();
  const devs = {};
  try {
    await s.step("two profiles, both on the local WebDAV server", async () => {
      for (const n of ["A", "B"]) {
        const ctx = await context(env.browser, { vp: env.vp, lang: env.lang });
        const page = await ctx.newPage();
        const puts = [];
        page.on("request", (r) => { if (r.url().includes(":" + dav.port + "/") && r.method() === "PUT") puts.push(Date.now()); });
        watch(page, env.errors);
        await shell(page, env.base);
        devs[n] = { ctx, page, puts };
      }
      const a = await connect(devs.A.page, dav.port);
      if (a !== "ok") throw new Error("A connect: " + a);
      const sa = await sync(devs.A.page);
      const b = await connect(devs.B.page, dav.port);
      if (b !== "ok") throw new Error("B connect: " + b);
      const sb = await sync(devs.B.page);
      return "A " + sa + ", B " + sb;
    });
    const title = "OJ sync " + env.tag;
    await s.step("A writes a note and syncs", async () => {
      await editNote(devs.A.page, title, "base line", true);
      const r = await sync(devs.A.page);
      if (r !== "done") throw new Error("A sync: " + r);
    });
    await s.step("B syncs and has the note", async () => {
      const r = await sync(devs.B.page);
      if (r !== "done") throw new Error("B sync: " + r);
      // A closed app's data waits in the engine until the app opens: open Notes.
      const f = await openApp(devs.B.page, "notes");
      try { await until(async () => (await notesText(devs.B.page)).includes("base line") && await f.getByText(title, { exact: true }).first().isVisible(), 10000, "note on B"); await home(devs.B.page); }
      catch (e) {
        const a = await notesText(devs.A.page);
        throw new Error(e.message + " | A has it: " + a.includes("base line") + " | cloud: " + [...dav.files.keys()].join(",").slice(0, 300) + " | B keys: " + (await devs.B.page.evaluate(() => Object.keys(localStorage).filter((k) => /notes|vault/.test(k)).join(","))));
      }
    });
    await s.step("both edit the same note, then both sync", async () => {
      await editNote(devs.A.page, title, "line from A", false);
      await editNote(devs.B.page, title, "line from B", false);
      const r1 = await sync(devs.A.page), r2 = await sync(devs.B.page), r3 = await sync(devs.A.page);
      return [r1, r2, r3].join("/");
    });
    await s.step("nothing lost on either device", async () => {
      for (const n of ["A", "B"]) {
        await until(async () => { const t = await notesText(devs[n].page); return t.includes("line from A") && t.includes("line from B") && t.includes("base line"); }, 15000, "both edits on " + n);
      }
      const t = await notesText(devs.A.page);
      const copies = (t.match(/OJ sync [^"]*/g) || []).length;
      return "title occurrences on A: " + copies;
    });
    await s.step("2 minutes idle: no upload loop", async () => {
      const t0 = Date.now();
      await new Promise((r) => setTimeout(r, 120000));
      const a = devs.A.puts.filter((x) => x > t0).length, b = devs.B.puts.filter((x) => x > t0).length;
      if (a > 3 || b > 3) throw new Error("PUTs while idle: A " + a + ", B " + b);
      return "idle PUTs A " + a + ", B " + b;
    });
  } finally {
    for (const n in devs) {
      if (!s.ok && devs[n].page) await devs[n].page.screenshot({ path: require("path").join(env.outDir, "J5-" + n + ".png") }).catch(() => {});
      await devs[n].ctx.close().catch(() => {});
    }
    dav.close();
  }
}};
