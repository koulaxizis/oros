// J8 To-Do: add a task, complete it, reload; still there and done.
"use strict";
const { until } = require("../core.js");
module.exports = { id: "J8", app: "todo", async run(page, s, env) {
  const text = "OJ task " + env.tag;
  const row = () => page.locator("li.item").filter({ hasText: text }).first();
  await s.step("open To-Do", async () => { await page.goto(env.base + "todo/index.html?standalone"); await page.waitForSelector("#quick-add"); await page.waitForTimeout(600); });
  await s.step("add a task", async () => {
    await page.locator("#quick-add").fill(text); await page.locator("#quick-add").press("Enter");
    await until(() => row().isVisible(), 5000, "new task row");
  });
  await s.step("complete it", async () => {
    // "Hide completed" may hide it at once: check state, not visibility.
    await row().locator("input.check").check({ timeout: 5000 });
    await page.waitForTimeout(1200);
  });
  await s.step("reload: task kept and done", async () => {
    await page.reload(); await page.waitForSelector("#quick-add"); await page.waitForTimeout(1200);
    const hide = page.locator("#hide-completed");
    if (await hide.isChecked().catch(() => false)) await hide.uncheck().catch(() => {});
    await until(() => page.evaluate((t) => [...document.querySelectorAll("li.item")].some((li) => li.textContent.includes(t) && li.classList.contains("done")), text), 6000, "done task after reload");
  });
}};
