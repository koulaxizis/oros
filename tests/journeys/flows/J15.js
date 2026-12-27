// J15 Tux dark: text on accent fills is readable (TUX-CONTRAST /
// ACCENT-INK-4, 9.46.01, #1339). Chris saw the selected "All" chip and
// "Done" in the widgets gallery as white on the near-white Tux accent
// (1.32:1). Open the widgets gallery (Settings › Appearance › Widgets
// and cards) in Tux dark: every visible text on an accent-coloured
// fill has contrast ≥ 4.5:1.
"use strict";
const { until, shell } = require("../core.js");
module.exports = { id: "J15", app: "shell", timeout: 120000, async run(page, s, env) {
  await page.addInitScript(() => { try { localStorage.setItem("oros-skin", "tux"); localStorage.setItem("oros-theme", "dark"); } catch (e) {} });
  await s.step("orOS in Tux dark, open the widgets gallery", async () => {
    await shell(page, env.base);
    const sk = await page.evaluate(() => [document.documentElement.getAttribute("data-skin"), document.documentElement.getAttribute("data-theme")].join("/"));
    if (!/tux/.test(sk)) throw new Error("skin not Tux: " + sk);
    await page.evaluate(() => window.orosWidgets.edit());
    await until(() => page.evaluate(() => [...document.querySelectorAll("dialog[open]")].some((d) => d.offsetParent !== null || d.getBoundingClientRect().width > 0)), 6000, "gallery open");
    await page.waitForTimeout(500);
    return sk;
  });
  await s.step("text on accent fills ≥ 4.5:1", async () => {
    const r = await page.evaluate(() => {
      const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ""); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const probe = document.createElement("i"); probe.style.color = "var(--accent)"; document.body.appendChild(probe);
      const acc = rgb(getComputedStyle(probe).color); probe.remove();
      const same = (a, b) => a && b && Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 6;
      const dlg = [...document.querySelectorAll("dialog[open]")].pop() || document.body;
      const out = [], bad = [];
      dlg.querySelectorAll("*").forEach((e) => {
        const cs = getComputedStyle(e), bg = rgb(cs.backgroundColor);
        if (!bg || bg.a < 0.9 || !same(bg, acc)) return;
        const r = e.getBoundingClientRect(); if (!r.width || !r.height || cs.visibility === "hidden") return;
        const txt = (e.innerText || "").trim(); if (!txt) return;
        const c = cr(rgb(cs.color), bg); out.push(c);
        if (c < 4.5) bad.push(txt.slice(0, 20) + " " + c.toFixed(2) + ":1");
      });
      return { acc: acc && [acc.r, acc.g, acc.b].join(","), n: out.length, bad };
    });
    if (!r.n) throw new Error("no text on accent fills found (accent " + r.acc + ")");
    if (r.bad.length) throw new Error("low contrast: " + r.bad.slice(0, 4).join("; "));
    return r.n + " fills checked";
  });
}};
