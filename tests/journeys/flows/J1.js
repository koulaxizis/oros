// J1 Music: a 4-song playlist (from a shared playlist link, saved as my
// playlist); tap song 3 → plays 3; Next → 4; Previous → 3; Play on the
// playlist starts at song 1 in its own order (shuffle off, MU-ORDER1);
// Next after it → 2. Reopen inside the same session keeps the song and
// position; after a reload of the whole orOS Music starts on Home
// (MU-HOME, Bible 8.70.01, #1243: the last tab is no longer restored)
// and the song and position are kept.
"use strict";
const path = require("path");
const { until, openApp, appFrame } = require("../core.js");
const st = (page) => page.evaluate(() => { const h = window.__orosMusicHost; return h && h.api ? h.api.getState() : null; });
const curT = async (page) => { const s = await st(page); return s && s.cur ? s.cur.t : ""; };
const mute = (page) => page.evaluate(() => document.querySelectorAll("audio[data-oros-music]").forEach((a) => { a.muted = true; }));
module.exports = { id: "J1", app: "music", ctx: { audio: true, audioSec: 30 }, timeout: 240000, async run(page, s, env) {
  let f, plId;
  const mf = () => appFrame(page, "music");
  await s.step("shared playlist saved as my playlist", async () => {
    const K = require(path.join(env.root, "share/kinds.js"));
    const i = [1, 2, 3, 4].map((n) => ({ t: "OJ Track " + n, a: "OJ Band", s: "ia", u: "https://archive.org/download/ojtest/song" + n + ".wav", k: "ia:ojtrack0" + n, d: 30 }));
    await page.goto(env.base + "share/#" + await K.encode(K.pack("tracks", { t: "OJ List", ty: "pl", i })));
    await page.locator("button.prim").first().click();
    await page.waitForFunction(() => window.__orosOpenApp, null, { timeout: 20000 });
    await until(async () => { const fr = mf(); return fr && (await fr.locator("dialog[open] button").count()) >= 2; }, 15000, "Play all / Save dialog");
    await mf().locator("dialog[open] button").nth(1).click();        // Save as my playlist
    plId = await until(() => page.evaluate(() => { const p = window.__orosMusicHost.api.data().pls.filter((x) => x.n === "OJ List")[0]; return p && p.id; }), 6000, "playlist saved");
  });
  await s.step("open the playlist, tap song 3", async () => {
    f = await openApp(page, "music", { pl: plId });
    await until(() => f.locator("button.row-main").filter({ hasText: "OJ Track 3" }).first().isVisible(), 8000, "rows");
    await f.locator("button.row-main").filter({ hasText: "OJ Track 3" }).first().click();
    await mute(page);
    await until(async () => (await curT(page)) === "OJ Track 3" && (await st(page)).playing, 10000, "song 3 playing");
  });
  await s.step("Next → song 4", async () => {
    await f.locator("#pl-next").click();
    await until(async () => (await curT(page)) === "OJ Track 4", 8000, "song 4 after Next (now " + await curT(page) + ")");
  });
  await s.step("Previous → song 3", async () => {
    await f.locator("#pl-open").click();
    await f.waitForSelector("#mu-full[open], dialog#mu-full", { timeout: 5000 });
    const prev = f.locator("#mu-full button").filter({ has: f.locator("svg") }).and(f.locator('[title*="revious"], [aria-label*="revious"], [title*="ροηγ"], [aria-label*="ροηγ"]')).first();
    await prev.click();
    // the first Previous may restart the song if it played > a few s
    await page.waitForTimeout(500);
    if ((await curT(page)) === "OJ Track 4") await prev.click();
    await until(async () => (await curT(page)) === "OJ Track 3", 8000, "song 3 after Previous (now " + await curT(page) + ")");
    await f.evaluate(() => { const d = document.getElementById("mu-full"); if (d && d.open) d.close(); });
  });
  await s.step("Shuffle on, pause, then Play on the playlist starts at song 1 in order", async () => {
    // Play on the list that is playing pauses it (by design); with the
    // song paused it starts the list from its first song (MU-ORDER1).
    await page.evaluate(() => { window.__orosMusicHost.api.setShuffle(true); window.__orosMusicHost.api.pause(); });
    await page.waitForTimeout(400);
    await f.locator("button.big-play").first().click();
    await mute(page);
    await until(async () => (await curT(page)) === "OJ Track 1", 8000, "song 1 after Play (now " + await curT(page) + ")");
    await f.locator("#pl-next").click();
    await until(async () => (await curT(page)) === "OJ Track 2", 8000, "song 2 after Next (now " + await curT(page) + ")");
    if ((await st(page)).shf) throw new Error("shuffle still on after Play");
  });
  let pos = 0;
  await s.step("switch to the Search tab, let it play, pause", async () => {
    await f.locator('#tabs [data-tab="search"]').click();
    await page.waitForTimeout(3000);
    await page.evaluate(() => window.__orosMusicHost.api.pause());
    pos = (await st(page)).pos;
    if (!(pos > 1)) throw new Error("position did not advance: " + pos);
    return "pos " + pos.toFixed(1);
  });
  await s.step("close and reopen Music: Search tab, song 2, position kept", async () => {
    await page.evaluate(() => { if (window.__orosCloseApp) window.__orosCloseApp(); else { const b = document.querySelector("#app-close, .app-close"); if (b) b.click(); } });
    await page.waitForTimeout(800);
    f = await openApp(page, "music");
    await until(() => f.evaluate(() => { const b = document.querySelector('#tabs [data-tab="search"]'); return b && (b.classList.contains("on") || b.getAttribute("aria-selected") === "true"); }), 6000, "Search tab active after reopen");
    const s2 = await st(page);
    if (!s2.cur || s2.cur.t !== "OJ Track 2") throw new Error("song after reopen: " + (s2.cur && s2.cur.t));
    if (Math.abs(s2.pos - pos) > 2) throw new Error("position after reopen " + s2.pos + " vs " + pos);
  });
  await s.step("reload orOS, reopen Music: starts on Home (MU-HOME), song and position kept", async () => {
    await page.reload();
    await page.waitForFunction(() => window.__orosOpenApp, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    f = await openApp(page, "music");
    await until(() => f.evaluate(() => { const b = document.querySelector('#tabs [data-tab="home"]'); return b && (b.classList.contains("on") || b.getAttribute("aria-selected") === "true"); }), 6000, "Home tab active after reload");
    const s3 = await until(async () => { const x = await st(page); return x && x.cur ? x : null; }, 8000, "a song in the player after reload");
    if (s3.cur.t !== "OJ Track 2") throw new Error("song after reload: " + s3.cur.t);
    if (Math.abs(s3.pos - pos) > 3) throw new Error("position after reload " + s3.pos.toFixed(1) + " vs " + pos.toFixed(1));
  });
}};
