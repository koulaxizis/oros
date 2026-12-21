// J3 Notes: create, edit, reload, still there; search finds it.
"use strict";
const { click, until } = require("../core.js");
module.exports = { id: "J3", app: "notes", async run(page, s, env) {
  const url = env.base + "notes/index.html?standalone";
  const title = "OJ note " + env.tag, word = "zebrafish" + env.tag.replace(/\W/g, "");
  await s.step("open Notes", async () => { await page.goto(url); await page.waitForSelector("#page-title", { state: "attached" }); await page.waitForTimeout(800); });
  await s.step("new page", async () => { await click(page, "#btn-new-page", s, "New page"); await page.waitForTimeout(400); });
  await s.step("type title and text", async () => {
    await page.locator("#page-title").fill(title);
    await page.locator("#page-text").click().catch(() => {});
    await page.locator("#page-text").fill("first line " + word);
    await page.waitForTimeout(400);
    await page.locator("#page-text").press("End");
    await page.locator("#page-text").type(" edited");
    await page.waitForTimeout(1500);
  });
  await s.step("reload keeps the note", async () => {
    await page.reload(); await page.waitForSelector("#page-title", { state: "attached" }); await page.waitForTimeout(1200);
    return until(() => page.evaluate((t) => document.body.innerText.includes(t) || document.getElementById("page-title").value === t, title), 6000, "title after reload");
  });
  await s.step("edit kept", async () => {
    // open it if not the current page
    const cur = await page.locator("#page-title").inputValue().catch(() => "");
    if (cur !== title) await page.getByText(title, { exact: true }).first().click({ force: true });
    await until(async () => (await page.locator("#page-text").inputValue()).includes("edited"), 5000, "edited text after reload");
  });
  await s.step("search finds it", async () => {
    await click(page, "#btn-search", s, "Search");
    await page.waitForSelector("#search-input");
    await page.locator("#search-input").fill(word);
    await until(() => page.evaluate((t) => { const r = document.getElementById("search-results"); return r && r.innerText.includes(t); }, title), 5000, "search result");
  });
}};
