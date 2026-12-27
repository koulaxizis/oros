// J14 Notes opened on its own (?standalone, no shell): no false
// "orosSync never became available" console error, only an info line
// (UJ-1, 9.37.01, #1315; this routine's finding #1 of 2026-11-28).
// Inside the shell, Notes registers its sync slice with no error.
"use strict";
const { until, shell, openApp } = require("../core.js");
const RE = /orosSync never became available|sync WILL FAIL/;
module.exports = { id: "J14", app: "notes", timeout: 120000, async run(page, s, env) {
  const errs = [];
  page.on("console", (m) => { if (m.type() === "error" && RE.test(m.text())) errs.push(m.text().slice(0, 160)); });
  await s.step("Notes ?standalone: no false sync error after 7 s", async () => {
    await page.goto(env.base + "notes/index.html?standalone");
    await page.waitForTimeout(7000);
    if (errs.length) throw new Error("console.error: " + errs[0]);
  });
  await s.step("Notes inside orOS: no sync error after 7 s", async () => {
    await shell(page, env.base);
    await openApp(page, "notes");
    await page.waitForTimeout(7000);
    if (errs.length) throw new Error("console.error: " + errs[0]);
  });
}};
