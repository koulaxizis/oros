// J2 Music: a shared song link (share/#1.…) opens, plays on the page,
// and "Add to my orOS" opens Music, which plays it. Chromium only;
// Firefox and Safari are untested. The song is a WAV this runner
// serves under archive.org/download/ojtest/ (no real network).
"use strict";
const path = require("path");
const { until } = require("../core.js");
async function link(root) {
  const K = require(path.join(root, "share/kinds.js"));
  const env = K.pack("track", { t: "OJ Song", a: "OJ Band", s: "ia", u: "https://archive.org/download/ojtest/song1.wav", k: "ia:ojtest01", d: 6 });
  return "share/#" + await K.encode(env);
}
function hostState(page) { return page.evaluate(() => { const h = window.__orosMusicHost; return h && h.api ? h.api.getState() : null; }); }
module.exports = { id: "J2", app: "music", ctx: { audio: true }, hostState, async run(page, s, env) {
  let code;
  await s.step("make the link", async () => { code = await link(env.root); });
  await s.step("open the shared link", async () => {
    await page.goto(env.base + code);
    await until(() => page.evaluate(() => /OJ Song/.test(document.body.innerText)), 8000, "song title on the share page");
  });
  await s.step("plays on the share page", async () => {
    await page.evaluate(() => { const a = document.querySelector("audio.tr-audio"); a.muted = true; return a.play(); });
    await until(() => page.evaluate(() => { const a = document.querySelector("audio.tr-audio"); return a && !a.paused && a.currentTime > 0.3; }), 8000, "page audio playing");
    await page.evaluate(() => document.querySelector("audio.tr-audio").pause());
  });
  await s.step("Add to my orOS opens Music", async () => {
    await page.locator("button.prim").first().click();
    await page.waitForFunction(() => window.__orosOpenApp, null, { timeout: 20000 });
    await until(() => page.frames().some((f) => /\/music\//.test(f.url())), 15000, "Music frame");
  });
  await s.step("Play in Music's dialog", async () => {
    const f = page.frames().find((x) => /\/music\//.test(x.url()));
    await until(async () => (await f.locator("dialog[open] button").count()) > 0, 10000, "Play / Like dialog");
    await f.locator("dialog[open] button").first().click();   // first action = Play
    await page.evaluate(() => { document.querySelectorAll("audio[data-oros-music]").forEach((a) => { a.muted = true; }); });
    await until(async () => { const st = await hostState(page); return st && st.playing && st.pos > 0.3 && st.cur && /OJ Song/.test(st.cur.t || ""); }, 10000, "Music host playing OJ Song");
  });
}};
