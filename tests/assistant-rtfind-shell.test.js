"use strict";
// RT-LANG + RT-FIND (Chris 2026-12-27) in the real shell: the ready-made
// routines put in while orOS was in English show in Greek once orOS is
// in Greek, and the Routines window has a search box and All / On / Off.
// Real shell in Chromium, 360 px.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");
const ROOT = path.join(__dirname, "..");

function chromium() {
  for (const mod of ["playwright", "/opt/node22/lib/node_modules/playwright"]) {
    try { const pw = require(mod); const exe = pw.chromium.executablePath(); if (exe && fs.existsSync(exe)) return pw; } catch (e) {}
  }
  return null;
}
const PW = chromium();
const MIME = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".txt": "text/plain", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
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

async function openRoutines(page) {
  await page.waitForFunction(() => window.orosFS && typeof window.__orosOpenAt === "function", null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__orosOpenAt("assistant", {}));
  let fr = null;
  for (let i = 0; i < 80 && !fr; i++) { await page.waitForTimeout(250); fr = page.frames().find((f) => /\/assistant\//.test(f.url())); }
  await fr.waitForFunction(() => document.getElementById("side-rt"), null, { timeout: 20000 });
  await fr.waitForTimeout(1500);
  return fr;
}

async function run() {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 360, height: 760 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.addInitScript(() => { localStorage.setItem("oros-tour-done", "1"); });
    const base = "http://127.0.0.1:" + srv.address().port + "/?standalone&lang=";
    // 1. English: the defaults are put in with English words
    
    await page.goto(base + "en");
    let fr = await openRoutines(page);
    await fr.evaluate(() => document.getElementById("side-rt").click());
    await fr.waitForSelector(".rt-row", { timeout: 10000 });
    const r = {};
    r.en = await fr.evaluate(() => [...document.querySelectorAll(".rt-row .rt-name")].map((x) => x.textContent));
    // 2. Greek: the same routines, in Greek
    await page.goto(base + "el");
    fr = await openRoutines(page);
    await fr.evaluate(() => document.getElementById("side-rt").click());
    await fr.waitForSelector(".rt-row", { timeout: 10000 });
    r.el = await fr.evaluate(() => [...document.querySelectorAll(".rt-row .rt-name")].map((x) => x.textContent));
    r.ph = await fr.evaluate(() => document.querySelector(".rt-q").placeholder);
    r.opts = await fr.evaluate(() => [...document.querySelectorAll(".rt-show option")].map((o) => o.textContent));
    if (process.env.RTF_SHOT) await fr.locator(".rt-dlg").screenshot({ path: process.env.RTF_SHOT });
    await fr.fill(".rt-q", "ΠΡΩΙΝΗ");
    await fr.waitForTimeout(200);
    r.found = await fr.evaluate(() => [...document.querySelectorAll(".rt-row .rt-name")].map((x) => x.textContent));
    r.count = await fr.evaluate(() => document.querySelector(".rt-count").textContent);
    if (process.env.RTF_SHOT2) await fr.locator(".rt-dlg").screenshot({ path: process.env.RTF_SHOT2 });
    await fr.fill(".rt-q", "zzzz");
    await fr.waitForTimeout(200);
    r.none = await fr.evaluate(() => document.querySelector(".rt-list").textContent);
    await fr.fill(".rt-q", "");
    await fr.selectOption(".rt-show", "on");
    await fr.waitForTimeout(200);
    r.on = await fr.evaluate(() => document.querySelectorAll(".rt-row").length);
    await fr.selectOption(".rt-show", "all");
    r.wide = await fr.evaluate(() => { const b = document.querySelector(".rt-find").getBoundingClientRect(); return b.right <= window.innerWidth + 1; });
    // RT-LAYOUT: settings folded below the list; groups; compact rows
    r.setOpen = await fr.evaluate(() => document.querySelector(".rt-set").open);
    r.setAfter = await fr.evaluate(() => !!(document.querySelector(".rt-list").compareDocumentPosition(document.querySelector(".rt-set")) & Node.DOCUMENT_POSITION_FOLLOWING));
    r.grps = await fr.evaluate(() => [...document.querySelectorAll(".rt-grp")].map((x) => x.textContent));
    r.actsHidden = await fr.evaluate(() => document.querySelectorAll(".rt-row .rt-acts").length);
    r.visible = await fr.evaluate(() => { const l = document.querySelector(".rt-list").getBoundingClientRect(); return [...document.querySelectorAll(".rt-row")].filter((x) => x.getBoundingClientRect().top < l.bottom).length; });
    await fr.evaluate(() => document.querySelector('.rt-row[data-id="rtplmorning"] .rt-more').click());
    r.acts = await fr.evaluate(() => [...document.querySelectorAll('.rt-row[data-id="rtplmorning"] .rt-acts button')].map((b) => b.textContent));
    if (process.env.RTF_SHOT3) await fr.locator(".rt-dlg").screenshot({ path: process.env.RTF_SHOT3 });
    // RT-BULK: select two, switch them on
    await fr.evaluate(() => [...document.querySelectorAll(".rt-dlg .dlg-actions button")].find((b) => b.textContent === "Επιλογή").click());
    await fr.evaluate(() => document.querySelector('.rt-row[data-id="rtplmorning"] .rt-pick').click());
    await fr.evaluate(() => document.querySelector('.rt-row[data-id="rtplmeals"] .rt-pick').click());
    r.bulkN = await fr.evaluate(() => document.querySelector(".rt-bulk-n").textContent);
    await fr.evaluate(() => [...document.querySelectorAll(".rt-bulk button")].find((b) => b.textContent === "Ενεργοποίηση").click());
    await fr.waitForTimeout(300);
    await fr.selectOption(".rt-show", "on");
    r.onNames = await fr.evaluate(() => [...document.querySelectorAll(".rt-row .rt-name")].map((x) => x.textContent).sort());
    r.onLine = await fr.evaluate(() => document.querySelector('.rt-row[data-id="rtplmorning"] .rt-sched').textContent);
    await fr.selectOption(".rt-show", "need");
    r.needList = await fr.evaluate(() => document.querySelector(".rt-list").textContent);
    await fr.selectOption(".rt-show", "all");
    // RT-RESET: change a default, then put it back
    await fr.evaluate(() => document.querySelector('.rt-row[data-id="rtplmeals"] .rt-more').click());
    await fr.evaluate(() => [...document.querySelectorAll('.rt-row[data-id="rtplmeals"] .rt-acts button')].find((b) => b.textContent === "Επεξεργασία").click());
    await fr.waitForSelector("#as-rt-edit #rt-name");
    r.editGrp = await fr.evaluate(() => document.getElementById("rt-grp").value);
    await fr.fill("#as-rt-edit #rt-name", "Τα φαγητά μου");
    await fr.selectOption("#as-rt-edit #rt-grp", "mine");
    await fr.evaluate(() => [...document.querySelectorAll("#as-rt-edit .dlg-actions button")].find((b) => b.textContent === "Αποθήκευση").click());
    await fr.waitForTimeout(300);
    r.renamed = await fr.evaluate(() => { const x = document.querySelector('.rt-row[data-id="rtplmeals"]'); let p = x.previousElementSibling; while (p && !p.classList.contains("rt-grp")) p = p.previousElementSibling; return [x.querySelector(".rt-name").textContent, p ? p.textContent : ""]; });
    if (!(await fr.evaluate(() => !!document.querySelector('.rt-row[data-id="rtplmeals"] .rt-acts')))) await fr.evaluate(() => document.querySelector('.rt-row[data-id="rtplmeals"] .rt-more').click());
    await fr.evaluate(() => [...document.querySelectorAll('.rt-row[data-id="rtplmeals"] .rt-acts button')].find((b) => b.textContent === "Επαναφορά στο πρότυπο").click());
    await fr.evaluate(() => [...document.querySelectorAll("dialog[open] .dlg-actions button")].find((b) => b.textContent === "Επαναφορά στο πρότυπο" && b.closest("dialog").id !== "as-rt").click());
    await fr.waitForTimeout(300);
    r.reset = await fr.evaluate(() => [document.querySelector('.rt-row[data-id="rtplmeals"] .rt-name').textContent, document.querySelector('.rt-row[data-id="rtplmeals"] .rt-sw').checked,
      [...document.querySelectorAll('.rt-row[data-id="rtplmeals"] .rt-acts button')].some((b) => b.textContent === "Επαναφορά στο πρότυπο")]);
    // the templates window searches too
    await fr.evaluate(() => [...document.querySelectorAll(".rt-dlg .dlg-actions button")].find((b) => /πρότυπο/i.test(b.textContent)).click());
    await fr.waitForSelector("#as-rt-tpl .rt-q", { timeout: 5000 });
    r.tplAll = await fr.evaluate(() => [...document.querySelectorAll("#as-rt-tpl .rt-tpl")].filter((x) => !x.hidden).length);
    await fr.fill("#as-rt-tpl .rt-q", "γενεθλ");
    await fr.waitForTimeout(200);
    r.tplHit = await fr.evaluate(() => [...document.querySelectorAll("#as-rt-tpl .rt-tpl")].filter((x) => !x.hidden).map((x) => x.querySelector(".rt-name").textContent));
    r.errs = errs;
    return r;
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("RT-LANG + RT-FIND in the real shell: defaults follow the language, Routines can be searched", opt, async () => {
  const r = await run();
  assert.deepEqual(r.errs, []);
  assert.ok(r.en.length >= 20, String(r.en.length));
  assert.ok(r.en.includes("Morning briefing"), r.en.join(" | "));
  assert.equal(r.el.length, r.en.length);
  assert.ok(r.el.includes("Πρωινή ενημέρωση"), r.el.join(" | "));
  assert.ok(!r.el.some((x) => /^[A-Za-z ,'-]+$/.test(x)), "no English names left: " + r.el.join(" | "));
  assert.equal(r.ph, "Αναζήτηση ρουτινών");
  assert.deepEqual(r.opts, ["Όλες", "Ενεργές", "Ανενεργές", "Θέλουν εσένα"]);
  assert.deepEqual(r.found, ["Πρωινή ενημέρωση"]);
  assert.match(r.count, /^1 από \d+ ρουτίνες$/);
  assert.match(r.none, /Καμία ρουτίνα/);
  assert.equal(r.on, 0, "the defaults are all off");
  assert.ok(r.wide, "fits 360 px");
  assert.equal(r.setOpen, false, "settings folded");
  assert.ok(r.setAfter, "settings below the list");
  assert.deepEqual(r.grps.map((x) => x.split(" · ")[0]), ["Καθημερινά", "Δουλειά", "Χρήματα", "Σπίτι"]);
  assert.equal(r.actsHidden, 0, "actions only behind ⋯");
  assert.ok(r.visible >= 4, "several rows fit at 360 px: " + r.visible);
  assert.deepEqual(r.acts, ["Τρέξε τώρα", "Άνοιγμα", "Επεξεργασία", "Διαγραφή"]);
  assert.equal(r.bulkN, "2 επιλεγμένες");
  assert.deepEqual(r.onNames, ["Πρωινή ενημέρωση", "Φαγητό της εβδομάδας"]);
  assert.match(r.onLine, /Επόμενη|επόμενη/);
  assert.match(r.needList, /Καμία ρουτίνα δεν σε χρειάζεται/);
  assert.equal(r.editGrp, "home");
  assert.deepEqual([r.renamed[0], r.renamed[1].split(" · ")[0]], ["Τα φαγητά μου", "Δικές μου"]);
  assert.deepEqual(r.reset, ["Φαγητό της εβδομάδας", true, false], "back to the template, still on");
  assert.ok(r.tplAll >= 20);
  assert.ok(r.tplHit.includes("Γενέθλια και επέτειοι") && r.tplHit.length < r.tplAll, r.tplHit.join(" | "));
});
