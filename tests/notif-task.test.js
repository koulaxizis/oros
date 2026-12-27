"use strict";
// NOTIF-TASK K1 (Chris 2026-12-27): every notice, from any source, has a
// ⋯ menu: To-Do task, note, Kanban card, Calendar event (the app opens
// prefilled, nothing saved), Send to Claude, Open the thread (claude.ai
// links only) and «Always do this» (a ready rule in Automations, off).
// Passwords and locked apps never get it.
// Real shell in Chromium. Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");
const ROOT = path.join(__dirname, "..");

function chromium() {
  for (const mod of ["playwright", "/opt/node22/lib/node_modules/playwright"]) {
    try {
      const pw = require(mod);
      const exe = pw.chromium.executablePath();
      if (exe && fs.existsSync(exe)) return pw;
    } catch (e) {}
  }
  return null;
}
const PW = chromium();
const MIME = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".txt": "text/plain",
  ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split("?")[0]);
      if (p.endsWith("/")) p += "index.html";
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(0, "127.0.0.1", () => res(srv));
  });
}

test("NOTIF-TASK: actions on every notice", { skip: !PW && "no Chromium" }, async () => {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const vp of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
      for (const loc of ["en-US", "el-GR"]) {
        const ctx = await br.newContext({ serviceWorkers: "block", viewport: vp, locale: loc });
        const page = await ctx.newPage();
        const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
        await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone" + (loc === "el-GR" ? "&lang=el" : ""));
        await page.waitForFunction(() => window.orosNotifs && window.orosNotifs.getSlice && window.orosNotifs.getSlice() && window.orosAutomations, null, { timeout: 30000 });
        if (await page.waitForSelector("#oros-profiles .pf-x", { timeout: 10000 }).catch(() => null)) {
          await page.click("#oros-profiles .pf-x");
          await page.waitForSelector("#oros-profiles", { state: "detached", timeout: 5000 }).catch(() => {});
        }
        const apps = await page.evaluate(() => window.orosAutomations.installed());
        await page.evaluate(() => {
          window.__calls = []; window.__opened = []; window.__asked = [];
          const real = window.__orosOpenAt;
          window.__orosOpenAt = function (app, arg) { window.__calls.push([app, JSON.parse(JSON.stringify(arg || null))]); };
          window.__realOpenAt = real;
          window.open = function (u) { window.__opened.push(String(u)); return null; };
          if (window.orosAiHelper) window.orosAiHelper.claude = function (q) { window.__asked.push(q); };
          const N = window.orosNotifs;
          N.getSlice().items.length = 0;
          N.emit({ ns: "calendar", key: "e1", title: "Dentist", body: "<img src=x onerror=window.__pwn=1> at 10:00" });
          N.emit({ ns: "programs", type: "program", key: "c1", title: "Claude: orOS thread", body: "Done, see https://claude.ai/code/project/abc?thread=x1." });
          N.emit({ ns: "passwords", key: "p1", title: "Vault", body: "secret" });
          N.openNotificationPanel();
        });
        const panel = page.locator("#oros-notif-panel");
        await panel.waitFor();
        const item = (txt) => page.locator("#oros-notif-panel .notif-item", { hasText: txt });
        assert.equal(await item("Vault").locator(".notif-more").count(), 0, "no menu on Passwords");
        assert.equal(await item("Dentist").locator(".notif-more").count(), 1);

        // the menu: steps of the installed apps, Claude, no thread link here
        await item("Dentist").locator(".notif-more").click();
        assert.equal(await panel.count(), 1, "the menu does not close the panel");
        const row = item("Dentist").locator(".notif-acts");
        for (const k of ["todo", "note", "card", "event"]) {
          const want = { todo: "todo", note: "notes", card: "kanban", event: "calendar" }[k];
          assert.equal(await row.locator(".act-" + k).count(), apps.includes(want) ? 1 : 0, k);
        }
        assert.equal(await row.locator(".act-thread").count(), 0);
        assert.equal(await row.locator(".act-claude").count(), 1);
        const rb = await row.boundingBox(), pb = await panel.boundingBox();
        assert.ok(rb.x >= pb.x - 1 && rb.x + rb.width <= pb.x + pb.width + 1, "row fits " + JSON.stringify([rb, pb]));
        assert.ok(!/notifs\.act/.test(await row.textContent()), "all words translated");
        if (loc === "el-GR") assert.match(await row.textContent(), /Στείλε στον Claude/);
        await page.screenshot({ path: process.env.NOTIF_SHOT ? process.env.NOTIF_SHOT + "-" + vp.width + "-" + loc + ".png" : "/dev/null" }).catch(() => {});

        // a To-Do task: To-Do opens prefilled with the notice's text, the panel closes, the notice is read
        if (apps.includes("todo")) {
          await row.locator(".act-todo").click();
          const c = await page.evaluate(() => window.__calls.shift());
          assert.equal(c[0], "todo");
          assert.match(c[1].addItems.items[0].text, /^Dentist: <img src=x onerror=window.__pwn=1> at 10:00$/);
          assert.equal(await panel.count(), 0);
          assert.ok(await page.evaluate(() => !!window.orosNotifs.getSlice().items.find((i) => i.dedupKey === "e1" || i.title === "Dentist").readAt));
          await page.evaluate(() => window.orosNotifs.openNotificationPanel());
        }

        // Claude's notice: Open the thread (only the claude.ai link) and Send to Claude
        await item("orOS thread").locator(".notif-more").click();
        const crow = item("orOS thread").locator(".notif-acts");
        await crow.locator(".act-thread").click();
        assert.deepEqual(await page.evaluate(() => window.__opened), ["https://claude.ai/code/project/abc?thread=x1"]);
        await page.evaluate(() => window.orosNotifs.openNotificationPanel());
        await item("orOS thread").locator(".notif-more").click();
        await item("orOS thread").locator(".act-claude").click();
        const asked = await page.evaluate(() => window.__asked);
        assert.equal(asked.length, 1);
        assert.match(asked[0], /Claude: orOS thread: Done, see https:\/\/claude\.ai\/code\/project\/abc\?thread=x1\./);

        // Always do this: Automations opens with a rule that follows Claude's notices, off
        if (apps.includes("todo") && apps.includes("automations")) {
          await page.evaluate(() => window.orosNotifs.openNotificationPanel());
          await item("orOS thread").locator(".notif-more").click();
          await item("orOS thread").locator(".act-always").click();
          await item("orOS thread").locator(".always-todo").click();
          const c = await page.evaluate(() => window.__calls.pop());
          assert.equal(c[0], "automations");
          const r = c[1].newRule;
          assert.deepEqual(r.when, { t: "notice", app: "programs", word: "Claude" });
          assert.deepEqual(r["do"], [{ a: "todo", items: ["{text}"] }]);
          const clean = await page.evaluate((x) => window.OrosAutoCore.cleanRule(Object.assign({}, x, { id: "new", m: 1, on: false })), r);
          assert.ok(clean && clean.when.app === "programs", "the core takes the rule");
          // and a notice that rule follows runs it with the notice's text
          const m = await page.evaluate((x) => {
            const C = window.OrosAutoCore, rule = C.cleanRule(Object.assign({}, x, { id: "rx", m: 1, on: true }));
            const k = C.matches(rule, { kind: "notice", name: "programs", key: "c9", text: "Claude: thread 9 Reply" }, Date.now());
            const call = C.call(rule["do"][0], Date.now(), "en", "Automations", "Claude: thread 9 Reply");
            return [!!k, call.arg.addItems.items[0].text];
          }, r);
          assert.deepEqual(m, [true, "Claude: thread 9 Reply"]);
        }
        assert.equal(await page.evaluate(() => window.__pwn), undefined);
        assert.deepEqual(errs, []);
        await ctx.close();
      }
    }
  } finally {
    await br.close();
    srv.close();
  }
});

test("NOTIF-TASK K2: Where tasks go, in the Automations app, and a rule from Always", { skip: !PW && "no Chromium" }, async () => {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const vp of [{ width: 360, height: 740 }, { width: 1280, height: 800 }]) {
      const ctx = await br.newContext({ serviceWorkers: "block", viewport: vp, locale: "el-GR" });
      const page = await ctx.newPage();
      const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
      await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone&lang=el");
      await page.waitForFunction(() => window.orosAutomations && typeof window.__orosOpenAt === "function", null, { timeout: 30000 });
      if (await page.waitForSelector("#oros-profiles .pf-x", { timeout: 10000 }).catch(() => null)) {
        await page.click("#oros-profiles .pf-x");
        await page.waitForSelector("#oros-profiles", { state: "detached", timeout: 5000 }).catch(() => {});
      }
      await page.evaluate(() => window.__orosOpenAt("automations", {}));
      let fr = null;
      for (let i = 0; i < 60 && !fr; i++) { await page.waitForTimeout(250); fr = page.frames().find((f) => /\/automations\//.test(f.url())); }
      await fr.waitForSelector("#dest-to option", { state: "attached", timeout: 15000 });
      assert.equal(await fr.textContent("#dest-h"), "Πού πάνε οι εργασίες");
      assert.equal(await fr.inputValue("#dest-to"), "todo");
      assert.equal(await fr.isVisible("#dest-kb-row"), false);
      await fr.selectOption("#dest-to", "card");
      assert.equal(await fr.isVisible("#dest-kb-row"), true);
      assert.equal(await fr.isVisible("#dest-list-row"), false);
      await fr.fill("#dest-board", "Βιβλία");
      await fr.fill("#dest-col", "<b>Νέα</b>");
      await fr.click("#dest-save");
      await page.waitForTimeout(300);
      const d = await page.evaluate(() => window.orosAutomations.dest());
      assert.deepEqual([d.to, d.board, d.column], ["card", "Βιβλία", "<b>Νέα</b>"]);
      const box = await fr.evaluate(() => { const r = document.getElementById("dest-sec").getBoundingClientRect(); return [r.left, r.right, innerWidth]; });
      assert.ok(box[0] >= 0 && box[1] <= box[2] + 1, "fits " + box);
      if (process.env.NOTIF_SHOT) await page.screenshot({ path: process.env.NOTIF_SHOT + "-dest-" + vp.width + ".png" });
      // the ready-made list has the task rules under their own heading
      await fr.click("#tpl-btn");
      await fr.waitForSelector("#tpl-dlg[open] #tpl-list li", { timeout: 10000 });
      const tl = await fr.evaluate(() => [...document.querySelectorAll("#tpl-list li")].map((li) => li.textContent));
      assert.ok(tl.some((x) => /^Εργασίες από τις εφαρμογές σου/.test(x)), "task heading");
      assert.ok(tl.some((x) => /Ειδοποιήσεις του Claude σε εργασίες/.test(x)), "Claude task rule");
      assert.ok(tl.some((x) => /Νέες παραγγελίες σε εργασίες/.test(x)), "shop task rule");
      assert.ok(!tl.some((x) => /tpl\./.test(x)), "all translated");
      await fr.evaluate(() => document.getElementById("tpl-dlg").close());
      // a task step now opens Kanban on that board
      const calls = await page.evaluate(() => {
        const out = []; const real = window.__orosOpenAt;
        window.__orosOpenAt = function (app, arg) { out.push([app, arg]); };
        window.orosAutomations.runAction({ a: "task", text: "{text}" }, Date.now(), "Call the printer");
        window.__orosOpenAt = real;
        return out;
      });
      assert.deepEqual(calls, [["kanban", { asNew: { title: "Call the printer", board: "Βιβλία", column: "<b>Νέα</b>" } }]]);
      // «Always do this» opens the editor with the rule, off
      await page.evaluate(() => window.__orosOpenAt("automations", { newRule: { name: "Claude → Task", when: { t: "notice", app: "programs", word: "Claude" }, "do": [{ a: "task", text: "{text}" }] } }));
      await fr.waitForSelector("dialog[open] #acts li", { timeout: 10000 });
      const ed = await fr.evaluate(() => ({ name: document.getElementById("f-name") && document.getElementById("f-name").value,
        when: document.getElementById("f-when").value, app: document.getElementById("f-napp").value,
        appText: document.getElementById("f-napp").selectedOptions[0].textContent,
        word: document.getElementById("f-word").value, step: document.querySelector("#acts li strong").textContent,
        text: document.querySelector("#acts li input").value }));
      assert.equal(ed.when, "notice");
      assert.equal(ed.app, "programs");
      assert.equal(ed.appText, "Προγράμματα");
      assert.equal(ed.word, "Claude");
      assert.match(ed.step, /Νέα εργασία/);
      assert.equal(ed.text, "{text}");
      assert.deepEqual(errs, []);
      await ctx.close();
    }
  } finally {
    await br.close();
    srv.close();
  }
});

test("NOTIF-TASK K4: Claude's thread links ride on notices", { skip: !PW && "no Chromium" }, async () => {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 360, height: 740 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    // keep the notifs slice's get/merge so the test can sync it like another device
    await page.addInitScript(() => {
      let S;
      Object.defineProperty(window, "orosSync", { configurable: true, get() { return S; }, set(v) {
        S = v;
        if (v && typeof v.registerSlice === "function" && !v.__wrapped) {
          const reg = v.registerSlice;
          v.registerSlice = function (name, g, st, k, m) { if (name === "notifs") window.__notifSlice = { g, m }; return reg.apply(this, arguments); };
          v.__wrapped = true;
        }
      } });
    });
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForFunction(() => window.orosAutomations && window.orosNotifs && window.orosNotifs.getSlice(), null, { timeout: 30000 });
    if (await page.waitForSelector("#oros-profiles .pf-x", { timeout: 10000 }).catch(() => null)) {
      await page.click("#oros-profiles .pf-x");
      await page.waitForSelector("#oros-profiles", { state: "detached", timeout: 5000 }).catch(() => {});
    }
    const r = await page.evaluate(() => {
      const N = window.orosNotifs, A = window.orosAutomations, C = window.OrosAutoCore;
      N.getSlice().items.length = 0;
      window.__opened = []; window.open = function (u) { window.__opened.push(String(u)); return null; };
      // a url is kept only for claude.ai, and items without one keep their shape
      N.emit({ ns: "todo", key: "u1", title: "With link", body: "", url: "https://claude.ai/code/session_abc" });
      N.emit({ ns: "todo", key: "u2", title: "Bad link", body: "", url: "javascript:alert(1)" });
      N.emit({ ns: "todo", key: "u3", title: "Other site", body: "", url: "https://evil.example/claude.ai/" });
      const items = N.getSlice().items;
      const out = { kept: items.filter((i) => i.url).map((i) => i.title + "=" + i.url), keys: Object.keys(items.find((i) => i.title === "Bad link")).sort().join() };
      // a rule that follows Claude's routines makes a task, and its notice keeps the run's thread
      const res = C.put(A.rules(), { name: "Claude → task", on: true, when: { t: "event", ev: "claude.run" }, "do": [{ a: "task", text: "Claude: {text}" }] }, Date.now());
      A.save(res.data);
      const now = Date.now();
      A.claudeSignals([
        { key: "orOS/weekly-audit", name: "Weekly audit", project: "orOS", last: { at: now - 60000, out: "findings", line: "3 findings", url: "https://claude.ai/code/session_run1" } },
        { key: "orOS/clean", name: "Clean run", project: "orOS", last: { at: now - 60000, out: "clean", url: "https://claude.ai/code/session_run2" } },
        { key: "orOS/old", name: "Old run", project: "orOS", last: { at: now - 3 * 86400000, out: "failed" } }
      ], now);
      const auto = N.getSlice().items.filter((i) => i.ns === "automations");
      out.auto = auto.map((i) => [i.title, i.url || ""]);
      return out;
    });
    assert.deepEqual(r.kept, ["With link=https://claude.ai/code/session_abc"]);
    assert.ok(!/url/.test(r.keys), r.keys);
    assert.deepEqual(r.auto, [["Claude → task", "https://claude.ai/code/session_run1"]]);
    // the bell: Open the thread on the rule's notice
    await page.evaluate(() => window.orosNotifs.openNotificationPanel());
    const it = page.locator("#oros-notif-panel .notif-item", { hasText: "Claude → task" });
    await it.locator(".notif-more").click();
    assert.equal(await it.locator(".act-always").count(), 0, "no Always on Automations' own notices");
    await it.locator(".act-thread").click();
    assert.deepEqual(await page.evaluate(() => window.__opened), ["https://claude.ai/code/session_run1"]);
    // the url survives the slice's own merge (another device's copy)
    const merged = await page.evaluate(() => {
      const X = window.__notifSlice;
      if (!X || !X.m) return null;
      const a = X.g(), b = JSON.parse(JSON.stringify(a));
      b.items.forEach((i) => { if (i.url) i.readAt = Date.now(); });
      const ab = X.m(a, b), ba = X.m(b, a);
      return { n: ab.items.filter((i) => i.url).length, same: JSON.stringify(ab) === JSON.stringify(ba),
               none: ab.items.filter((i) => !i.url).every((i) => !("url" in i)) };
    });
    assert.deepEqual(merged, { n: 2, same: true, none: true });
    assert.deepEqual(errs, []);
    await ctx.close();
  } finally {
    await br.close();
    srv.close();
  }
});
