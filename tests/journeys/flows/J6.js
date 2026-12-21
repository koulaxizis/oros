// J6 Budget: add two expenses, reload, both kept, total right (12.34 + 7.66 = 20.00).
"use strict";
const { until } = require("../core.js");
module.exports = { id: "J6", app: "budget", async run(page, s, env) {
  const note = "OJ exp " + env.tag;
  const has = (re) => page.evaluate((src) => new RegExp(src).test(document.body.innerText), re.source);
  async function add(amount, n) {
    await page.locator("#add-btn").click();
    await page.waitForSelector("#bd-amt");
    await page.locator("#bd-amt").fill(amount);
    await page.locator("#bd-note").fill(n);
    await page.locator("dialog[open] button.dlg-btn.primary").click();
    await until(async () => (await page.locator("dialog[open]").count()) === 0, 5000, "dialog closed");
  }
  await s.step("open Budget", async () => { await page.goto(env.base + "budget/index.html?standalone"); await page.waitForSelector("#add-btn"); await page.waitForTimeout(800); });
  await s.step("add expense 12.34", () => add("12.34", note + " a"));
  await s.step("add expense 7.66", () => add("7.66", note + " b"));
  await s.step("reload", async () => { await page.reload(); await page.waitForSelector("#add-btn"); await page.waitForTimeout(1000); });
  await s.step("both entries kept", async () => {
    await page.locator("#tab-list").click();
    await until(async () => (await has(new RegExp(note + " a"))) && (await has(new RegExp(note + " b"))), 6000, "both notes in Entries");
  });
  await s.step("month total spent = 20.00", async () => {
    await page.locator("#tab-ov").click(); await page.waitForTimeout(600);
    await until(() => has(/20[.,]00/), 6000, "20.00 on the overview");
  });
}};
