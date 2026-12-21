// J10 (from «🐞🎨 Διπλά wallpapers και μπάρα που ξεχειλίζει», 8.96.01 /
// 8.98.03): the top bar fits the screen, on the desktop and with an app
// open, at 360 and 1366, EN and EL: nothing off-screen, no sideways scroll.
"use strict";
const { shell, openApp } = require("../core.js");
const fits = (page) => page.evaluate(() => {
  const bar = document.getElementById("oros-bar"), W = document.documentElement.clientWidth;
  const off = [...bar.querySelectorAll("button, a, [role=button], .chip, span")].filter((e) => {
    const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && s.visibility !== "hidden" && (r.right > W + 1 || r.left < -1);
  }).map((e) => (e.id || e.className || e.tagName) + "@" + Math.round(e.getBoundingClientRect().right));
  return { W, scroll: document.documentElement.scrollWidth, barScroll: bar.scrollWidth, barW: bar.clientWidth, off: off.slice(0, 6) };
});
module.exports = { id: "J10", app: "shell", source: "cmsg_01L4BDo82SDv5sVq6f8U4SEYHmXK4iEHxni2nyzovSvkya", async run(page, s, env) {
  const check = async () => {
    const r = await fits(page);
    if (r.off.length || r.scroll > r.W + 1 || r.barScroll > r.barW + 1) throw new Error("top bar overflows: " + JSON.stringify(r));
    return "bar " + r.barScroll + "/" + r.barW;
  };
  await s.step("open orOS", () => shell(page, env.base));
  await s.step("top bar fits on the desktop", check);
  await s.step("top bar fits with Notes open", async () => { await openApp(page, "notes"); return check(); });
  await s.step("top bar fits with Settings open", async () => { await openApp(page, "settings"); return check(); });
}};
