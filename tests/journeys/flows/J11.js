// J11 Calendar: a book contract that ends today shows once (CAL-CTR-DUP,
// 8.92.01, #1269). Fixture: a CRM author with two contracts ending
// today, «OJ Night Book» (Print) and (Digital), and an own Calendar
// event «Λήξη: OJ Author – «OJ Night Book» (Print)» (as Gate wrote them
// before CTR-ALL). Day and Agenda views: the Print contract appears
// only as the own event (no «Contract ends» row), the Digital contract
// still shows its CRM row, once.
"use strict";
const { until } = require("../core.js");
const count = (page, re, box) => page.evaluate(([src, box]) => { const r = new RegExp(src); return [...document.querySelectorAll(box + " .ev-title-text")].filter((e) => e.offsetParent !== null && r.test(e.textContent)).length; }, [re, box]);
module.exports = { id: "J11", app: "calendar", async run(page, s, env) {
  await s.step("seed CRM contracts + own end-day event, open Calendar", async () => {
    await page.goto(env.base + "calendar/index.html?standalone"); await page.waitForTimeout(800);
    await page.evaluate(() => {
      const d = new Date(), ymd = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      localStorage.setItem("oros-crm-data", JSON.stringify({ ver: 1, cust: [{ id: "aaaaaa1", m: 5, name: "OJ Author", kind: "person", st: "active" }],
        ctr: [{ id: "ctr0001", m: 10, cust: "aaaaaa1", t: "«OJ Night Book» (Print)", rem: 5, to: ymd }, { id: "ctr0002", m: 10, cust: "aaaaaa1", t: "«OJ Night Book» (Digital)", rem: 5, to: ymd }] }));
      const cal = JSON.parse(localStorage.getItem("oros-calendar-data") || "null") || { ver: 1, labels: [], events: [], deleted: [] };
      cal.events.push({ id: "ojev0001", date: ymd, dateEnd: null, start: null, end: null, title: "Λήξη: OJ Author – «OJ Night Book» (Print)", note: "", location: "", labelId: null, mtime: Date.now() });
      localStorage.setItem("oros-calendar-data", JSON.stringify(cal));
    });
    await page.reload(); await page.waitForSelector("#vw-day", { state: "attached" }); await page.waitForTimeout(1000);
  });
  // At 1366 px the selected day's list (#ev-list) shows beside the
  // agenda (#agenda-list): each view's own list is counted.
  for (const [v, box] of [["day", "#ev-list"], ["agenda", "#agenda-list"]]) {
    await s.step(v + " view: Print contract once (own event), Digital contract once", async () => {
      const b = page.locator("#vw-" + v);
      if (await b.isVisible().catch(() => false)) await b.click(); else await b.click({ force: true });
      await page.locator("#cal-today").click({ force: true }).catch(() => {});
      await until(async () => (await count(page, "OJ Night Book", box)) > 0, 5000, "rows of today");
      const own = await count(page, "Λήξη: OJ Author . «OJ Night Book» \\(Print\\)", box);
      const print = await count(page, "OJ Night Book» \\(Print\\)", box);
      const dig = await count(page, "OJ Night Book» \\(Digital\\)", box);
      if (own !== 1 || print !== 1) throw new Error("Print contract rows: " + print + " (own event " + own + "), expected 1");
      if (dig !== 1) throw new Error("Digital contract rows: " + dig + ", expected 1");
      return "print 1, digital 1";
    });
  }
}};
