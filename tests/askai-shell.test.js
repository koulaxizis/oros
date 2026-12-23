"use strict";
// ASK-AI (Chris 2026-12-21) in the real shell: with the switch on, a
// right-click on a Kanban card offers "Ask the AI to…" first in the
// card's own menu and opens the line inside the window; with "Claude"
// (W5) a Send keeps the request, and orOS Gate's list_apps shows it to
// Claude only for apps Claude may read; Done takes it off the list.
// Real shell in Chromium; the relay socket is faked.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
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

const M = require(path.join(ROOT, "kanban/model.js"));
const T0 = Date.now() - 86400000;
const KB = M.canonState({ ver: 5, om: T0, boardDeleted: {}, boards: [{ id: "b1", name: "Work", archived: false, mtime: T0, om: T0, deleted: {}, labels: [],
  columns: [{ id: "c1", name: "To do", mtime: T0, om: T0, pos: 0, cards: [{ id: "k1", text: "Write the report", notes: "", due: null, labels: [], subtasks: [], info: [], mtime: T0, pos: 0 }] }] }] }, T0);

async function run() {
  const ID = "GaTeBoX0123456789_-abc", TOK = "T".repeat(43);
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    const got = []; let sock = null;
    await page.routeWebSocket(/relay\.test\/gate\/ws/, (ws) => {
      sock = ws;
      ws.onMessage((m) => { if (m === "ping" || m === "v0" || m === "v1") return; try { const o = JSON.parse(m); if (o.r) got.push(o); } catch (e) {} });
      setTimeout(() => ws.send(JSON.stringify({ hi: Date.now() })), 50);
    });
    await page.route(/relay\.test/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"data":{"ok":true}}' }));
    await page.route(/claude\.ai/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>claude</p>" }));
    await page.addInitScript(([ID, TOK, KB, T0]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("oros-gate", JSON.stringify({ on: true, id: ID, tok: TOK, r: "https://relay.test", lv: { kanban: "read" }, at: 1, lvd: 1 }));
      localStorage.setItem("oros-kanban-data", JSON.stringify(KB));
      localStorage.setItem("oros-tour-done", "1");
      // an older request for To-Do, which Claude may not read
      localStorage.setItem("oros-quick-menu", JSON.stringify({ ver: 1, items: [], ai: { on: 1, pers: 0, m: 5, who: "claude" },
        asks: { a0000todo1: { at: Date.now() - 60000, app: "todo", q: "[To-Do] tidy up" } } }));
    }, [ID, TOK, KB, T0]);
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    for (let i = 0; i < 40 && !sock; i++) await page.waitForTimeout(250);
    await page.waitForTimeout(2500);
    const call = async (n, a) => {
      const q = (n + "QQQQQQQQQQQQQQQQ").replace(/[^A-Za-z0-9]/g, "Q").slice(0, 16);
      const before = got.length;
      sock.send(JSON.stringify({ q: q, n: n, a: a, dl: Date.now() + 25000 }));
      for (let i = 0; i < 120 && got.length === before; i++) await page.waitForTimeout(250);
      return got[before] || null;
    };
    // Kanban, right-click on the card
    await page.evaluate(() => window.openAppById ? window.openAppById("kanban") : document.dispatchEvent(new CustomEvent("oros-app-open", { detail: "kanban" })));
    let fr = null;
    for (let i = 0; i < 60 && !fr; i++) {
      await page.waitForTimeout(250);
      fr = page.frames().find((f) => /\/kanban\//.test(f.url()));
    }
    let menu = null, line = null, by = null;
    if (fr) {
      await fr.waitForSelector(".card", { timeout: 15000 }).catch(() => {});
      const sel = await fr.evaluate(() => { const c = Array.from(document.querySelectorAll(".card")).find((n) => /Write the report/.test(n.textContent)); if (!c) return null; c.setAttribute("data-t", "1"); return 1; });
      if (sel) {
        await fr.click("[data-t]", { button: "right", timeout: 5000 }).catch(async (e) => { if (process.env.ASKAI_SHOT) await page.screenshot({ path: process.env.ASKAI_SHOT }); throw e; });
        await page.waitForTimeout(300);
        menu = await fr.evaluate(() => { const b = document.querySelector('#card-menu [data-k="cm.ai"]'); return b ? b.textContent : null; });
        if (menu) {
          await fr.click('#card-menu [data-k="cm.ai"]');
          await page.waitForTimeout(300);
          line = await page.evaluate(() => { const b = document.querySelector(".qm-ai"); return b ? b.textContent : null; });
          by = await page.evaluate(() => { const b = document.querySelector(".qm-ai-by"); return b ? b.textContent : null; });
          await page.fill(".qm-ai textarea", "move it to Done");
          await page.keyboard.press("Enter");
          await page.waitForTimeout(400);
        }
      }
    }
    const kept = await page.evaluate(() => window.orosQuick.asks());
    const apps = await call("list_apps", {});
    const id = kept.filter((a) => a.app === "kanban").map((a) => a.id)[0];
    await page.evaluate((id) => window.orosQuick.askMark(id, "done"), id);
    const apps2 = await call("list_apps", {});
    return { menu, line, by, kept, apps, apps2, errs };
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("ASK-AI in the real shell: Ask the AI first in Kanban's card menu, the line in the window, a request kept for Claude in Gate's list_apps", opt, async () => {
  const r = await run();
  assert.deepEqual(r.errs, []);
  assert.equal(r.menu, "Ask the AI to…");
  assert.match(r.line || "", /Write the report/);
  assert.match(r.by || "", /Claude/);
  const k = r.kept.filter((a) => a.app === "kanban");
  assert.equal(k.length, 1, JSON.stringify(r.kept));
  assert.match(k[0].q, /^\[.*Kanban.*Write the report.*\]\nmove it to Done$/s);
  const L = JSON.parse(r.apps.c);
  assert.equal(L.asks.length, 1, "only the apps Claude may read");
  assert.equal(L.asks[0].app, "kanban");
  assert.match(L.asks[0].request, /move it to Done/);
  assert.match(L.asks_note, /right-click/);
  const L2 = JSON.parse(r.apps2.c);
  assert.equal(L2.asks, undefined, "Done takes it off the list");
});
