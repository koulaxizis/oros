// J4 Passwords: create a TEST vault, add a login, lock, unlock, entry still there.
// The passphrase is a throwaway test value, never a real one.
"use strict";
const { until } = require("../core.js");
const PASS = "oj-test-only-" + "passphrase-0000";   // >= 10 chars, test vault only
module.exports = { id: "J4", app: "passwords", async run(page, s, env) {
  const title = "OJ site " + env.tag;
  await s.step("open Passwords", async () => { await page.goto(env.base + "passwords/index.html?standalone"); await page.waitForSelector("#pv-new1"); });
  await s.step("create test vault", async () => {
    await page.locator("#pv-new1").fill(PASS); await page.locator("#pv-new2").fill(PASS);
    await page.locator("button.act.primary.wide").first().click();
    await page.waitForSelector("dialog[open] .pv-check input", { timeout: 60000 });
  });
  await s.step("confirm recovery key dialog", async () => {
    await page.locator("dialog[open] .pv-check input").check();
    await page.locator("dialog[open] button:not([disabled])").last().click();
    await until(async () => (await page.locator("dialog[open]").count()) === 0 && page.locator("#pv-search").isVisible(), 8000, "open vault");
  });
  await s.step("add a login entry", async () => {
    await page.locator(".pv-toolbar button.act.primary").first().click();
    await page.locator('dialog[open] [data-kind="login"]').click();
    await page.waitForSelector("#pv-e-title");
    await page.locator("#pv-e-title").fill(title);
    await page.locator("#pv-e-user").fill("oj-user");
    await page.locator("#pv-e-pw").fill("oj-entry-pw-123");
    // the editor's Save is the last primary action on the card
    await page.locator("button.act.primary:visible").last().click();
    await until(() => page.evaluate((t) => document.body.innerText.includes(t), title), 15000, "entry saved");
  });
  await s.step("lock", async () => {
    // back to the list if the entry view is open
    const back = page.locator("button.pv-back, .pv-toolbar button.act:not(.primary):not(.pv-more):not(.pv-lock)").first();
    if (!(await page.locator("button.pv-lock").isVisible().catch(() => false)) && await back.isVisible().catch(() => false)) await back.click();
    await page.locator("button.pv-lock").first().click();
    await page.waitForSelector("#pv-master", { timeout: 8000 });
  });
  await s.step("unlock", async () => {
    await page.locator("#pv-master").fill(PASS);
    await page.locator("button.act.primary.wide").first().click();
    await page.waitForSelector("#pv-search", { timeout: 60000 });
  });
  await s.step("entry still there", async () => until(() => page.evaluate((t) => document.body.innerText.includes(t), title), 8000, "entry after unlock"));
  await s.step("reload, unlock again, entry there", async () => {
    await page.reload(); await page.waitForSelector("#pv-master", { timeout: 15000 });
    await page.locator("#pv-master").fill(PASS);
    await page.locator("button.act.primary.wide").first().click();
    await page.waitForSelector("#pv-search", { timeout: 60000 });
    await until(() => page.evaluate((t) => document.body.innerText.includes(t), title), 8000, "entry after reload");
  });
}};
