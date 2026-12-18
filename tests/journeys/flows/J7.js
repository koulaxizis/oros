// J7 Files (in the shell: Files needs the orOS disk): import a file,
// rename it, find it with the search, reload, still there.
"use strict";
const { until, shell, openApp } = require("../core.js");
module.exports = { id: "J7", app: "files", async run(page, s, env) {
  const name = "oj-renamed-" + env.tag + ".txt";
  let f;
  await page.addInitScript(() => { try { delete Window.prototype.showOpenFilePicker; } catch (e) {} window.showOpenFilePicker = undefined; });
  await s.step("open Files in the shell", async () => { await shell(page, env.base); f = await openApp(page, "files"); await f.waitForSelector("#pick-files"); });
  await s.step("import a file", async () => {
    await f.locator("#pick-files").click();
    const dev = f.locator("#gi-m-device");
    const chooser = page.waitForEvent("filechooser", { timeout: 8000 });
    if (await dev.isVisible({ timeout: 1500 }).catch(() => false)) await dev.click();
    const fc = await chooser;
    await fc.setFiles({ name: "oj-upload.txt", mimeType: "text/plain", buffer: Buffer.from("hello from the user-journeys routine") });
    await until(() => f.locator("#entries li.entry").filter({ hasText: "oj-upload.txt" }).first().isVisible(), 8000, "imported file in the list");
  });
  await s.step("rename it", async () => {
    await f.locator("#entries li.entry").filter({ hasText: "oj-upload.txt" }).first().click();
    await f.locator("#rename").click();
    await f.waitForSelector("#name-input");
    await f.locator("#name-input").fill(name);
    await f.locator("#name-input").press("Enter");
    await until(() => f.locator("#entries li.entry").filter({ hasText: name }).first().isVisible(), 8000, "renamed file in the list");
  });
  await s.step("search finds it", async () => {
    await f.locator("#search-input").fill(name.slice(0, 18));
    await until(async () => (await f.locator("#entries li.entry").filter({ hasText: name }).count()) > 0, 8000, "search hit");
    await f.locator("#search-input").fill("");
  });
  await s.step("reload: still there under the new name", async () => {
    await shell(page, env.base); f = await openApp(page, "files");
    await until(() => f.locator("#entries li.entry").filter({ hasText: name }).first().isVisible(), 10000, "renamed file after reload");
  });
}};
