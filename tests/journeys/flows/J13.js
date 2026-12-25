// J13 Music: the light show moves with a playing song from a stream
// (MU-VIZ-BEAT, 9.05.00, #1283). A CORS-allowed stream (the test host
// sends Access-Control-Allow-Origin) plays; the full player's light
// show is turned on: the host's sound tap is live and hears the song
// (frequency levels above zero), the light canvas changes between
// frames; paused, the tap is no longer live.
"use strict";
const path = require("path");
const { until, openApp, appFrame } = require("../core.js");
const tap = (page) => page.evaluate(() => { const h = window.__orosMusicHost; const v = h && h.api && h.api.vizFrame ? h.api.vizFrame() : (h && h.vizFrame ? h.vizFrame() : null); if (!v) return null; let mx = 0; for (let i = 0; i < v.f.length; i++) mx = Math.max(mx, v.f[i]); return { live: v.live, max: mx }; });
const pix = (f) => f.evaluate(() => { const c = document.querySelector(".fp-viz"); if (!c || !c.width) return ""; try { const x = c.getContext("2d"); if (!x) return "nogl"; const d = x.getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0; return String(h); } catch (e) { return "err:" + e.message; } });
const dbg = (page) => page.evaluate(() => [...document.querySelectorAll("audio")].map((a) => ({ co: a.getAttribute("crossorigin"), p: a.paused, src: (a.getAttribute("src") || "").slice(0, 50), node: !!a._node, cap: !!a._cap })));
module.exports = { id: "J13", app: "music", ctx: { audio: true, audioSec: 40 }, timeout: 200000, async run(page, s, env) {
  let f;
  const mf = () => appFrame(page, "music");
  await s.step("shared song saved as a playlist, play it", async () => {
    const K = require(path.join(env.root, "share/kinds.js"));
    const i = [1, 2].map((n) => ({ t: "OJ Light " + n, a: "OJ Band", s: "ia", u: "https://archive.org/download/ojtest/song" + n + ".wav", k: "ia:ojlight0" + n, d: 40 }));
    await page.goto(env.base + "share/#" + await K.encode(K.pack("tracks", { t: "OJ Light List", ty: "pl", i })));
    await page.locator("button.prim").first().click();
    await page.waitForFunction(() => window.__orosOpenApp, null, { timeout: 20000 });
    await until(async () => { const fr = mf(); return fr && (await fr.locator("dialog[open] button").count()) >= 2; }, 15000, "Play all / Save dialog");
    await mf().locator("dialog[open] button").first().click();        // Play all
    await until(() => page.evaluate(() => { const s = window.__orosMusicHost.api.getState(); return s.playing && s.cur && /OJ Light/.test(s.cur.t); }), 10000, "song playing");
    f = mf();
  });
  await s.step("full player: turn the light show on", async () => {
    await f.locator("#pl-open").click();
    await f.waitForSelector("#mu-full[open]", { timeout: 5000 });
    const b = f.locator("#mu-full .fp-viz-btn").first();
    if (!(await b.count())) throw new Error("no light show button in the full player");
    if ((await b.getAttribute("aria-pressed")) !== "true") await b.click();
    await until(async () => (await b.getAttribute("aria-pressed")) === "true", 4000, "light show on");
  });
  await s.step("next song: the sound tap hears the playing stream", async () => {
    await page.evaluate(() => window.__orosMusicHost.api.next());
    await until(() => page.evaluate(() => { const s = window.__orosMusicHost.api.getState(); return s.playing && s.cur && s.cur.t === "OJ Light 2"; }), 10000, "song 2 playing");
    const r = await until(async () => { const v = await tap(page); return v && v.live && v.max > 0 ? v : null; }, 10000, "live tap with sound (last " + JSON.stringify(await tap(page)) + " " + JSON.stringify(await dbg(page)) + ")");
    return "max level " + r.max;
  });
  await s.step("the light canvas changes between frames", async () => {
    const seen = new Set();
    for (let n = 0; n < 6; n++) { seen.add(await pix(f)); await page.waitForTimeout(250); }
    if ([...seen].some((x) => !x || /^err|nogl/.test(x))) throw new Error("canvas not readable: " + [...seen].join(","));
    if (seen.size < 2) throw new Error("canvas did not change in 1.5 s");
    return seen.size + " different frames of 6";
  });
  await s.step("pause: the tap is no longer live", async () => {
    await page.evaluate(() => window.__orosMusicHost.api.pause());
    await until(async () => { const v = await tap(page); return v && !v.live; }, 4000, "tap not live after pause");
    await f.evaluate(() => { const d = document.getElementById("mu-full"); if (d && d.open) d.close(); });
  });
}};
