// J12 Music: the Daily mix stays the same all day; liking songs in it
// does not reshuffle it (MU-DAY, 8.98.02, #1277). A 14-song playlist
// (saved from a shared link) fills the pool; open Made for you › Daily
// mix, note the order, like 4 songs from the list: hearts filled, order
// unchanged; Home and back, and a full reload: same order.
"use strict";
const path = require("path");
const { until, openApp, appFrame } = require("../core.js");
const order = (f) => f.evaluate(() => [...document.querySelectorAll("li.row button.row-main")].filter((b) => b.offsetParent !== null).map((b) => (b.textContent.match(/OJ Mix \d+/) || [""])[0]).join(","));
module.exports = { id: "J12", app: "music", ctx: { audio: true }, timeout: 200000, async run(page, s, env) {
  let f, first;
  const mf = () => appFrame(page, "music");
  await s.step("shared 14-song playlist saved as my playlist", async () => {
    const K = require(path.join(env.root, "share/kinds.js"));
    const i = Array.from({ length: 14 }, (_, n) => ({ t: "OJ Mix " + (n + 1), a: "OJ Band " + (n % 4), s: "ia", u: "https://archive.org/download/ojtest/song" + (n + 1) + ".wav", k: "ia:ojmix" + String(n + 1).padStart(3, "0"), d: 6 }));
    await page.goto(env.base + "share/#" + await K.encode(K.pack("tracks", { t: "OJ Mix List", ty: "pl", i })));
    await page.locator("button.prim").first().click();
    await page.waitForFunction(() => window.__orosOpenApp, null, { timeout: 20000 });
    await until(async () => { const fr = mf(); return fr && (await fr.locator("dialog[open] button").count()) >= 2; }, 15000, "Play all / Save dialog");
    await mf().locator("dialog[open] button").nth(1).click();
    await until(() => page.evaluate(() => window.__orosMusicHost.api.data().pls.some((x) => x.n === "OJ Mix List")), 6000, "playlist saved");
  });
  await s.step("open Daily mix: at least 8 songs", async () => {
    f = await openApp(page, "music", { mix: "daily" });
    await until(async () => (await order(f)).split(",").filter(Boolean).length >= 8, 8000, "Daily mix rows");
    first = await order(f);
    return first.split(",").length + " songs";
  });
  await s.step("like 4 songs in the mix: hearts filled, order unchanged", async () => {
    for (const n of [0, 2, 4, 6]) {
      const lb = f.locator("li.row").filter({ has: f.locator("button.row-main", { hasText: first.split(",")[n] }) }).locator(".like").first();
      await lb.scrollIntoViewIfNeeded().catch(() => {});
      await lb.click();
      await page.waitForTimeout(500);
      const now = await order(f);
      if (now !== first) throw new Error("order changed after like " + (n / 2 + 1) + ": " + now + " vs " + first);
    }
    const on = await f.locator("li.row .like.on").count();
    if (on < 4) throw new Error("filled hearts: " + on);
  });
  await s.step("Home and back: same order", async () => {
    await f.locator('#tabs [data-tab="home"]').click();
    await page.waitForTimeout(600);
    f = await openApp(page, "music", { mix: "daily" });
    await until(async () => (await order(f)) === first, 6000, "same order after Home (now " + await order(f) + ")");
  });
  await s.step("reload orOS: same order", async () => {
    await page.reload();
    await page.waitForFunction(() => window.__orosOpenApp, null, { timeout: 20000 });
    f = await openApp(page, "music", { mix: "daily" });
    await until(async () => (await order(f)) === first, 8000, "same order after reload (now " + await order(f) + ")");
  });
}};
