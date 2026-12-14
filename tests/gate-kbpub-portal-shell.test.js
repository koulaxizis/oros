"use strict";
// KB-LINK2 + KB-PORTAL (shared inbox gl-20261214-kbpub-linking and
// gl-20261214-kbpub-portal-gate) in the real shell: the gate links a
// Publishing title to a Kanban card and undoes it, ticks a card for the
// Author Portal and says why it does not show yet (no shop here), reads
// the step columns back, and portal_push dry_run explains.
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
const C = require(path.join(ROOT, "publish/core.js"));
const T0 = Date.now() - 86400000;
function card(id, text, extra) { return Object.assign({ id, text, notes: "", due: null, labels: [], subtasks: [], info: [], mtime: T0, pos: 0 }, extra || {}); }
function col(id, name, cards, ap) { const c = { id, name, mtime: T0, om: T0, pos: 0, cards: cards || [] }; if (ap) c.ap = ap; return c; }
const KB = M.canonState({ ver: 5, om: T0, boardDeleted: {}, boards: [{ id: "books", name: "Βιβλία", archived: false, mtime: T0, om: T0, deleted: {}, labels: [],
  columns: [col("wait", "Αναμονή", []), col("ed", "Επιμέλεια", [card("k1", "Μαριώ")], { on: 1 }),
    col("lay", "Σελιδοποίηση", [card("k2", "Μποράκια και Θελάκια")], { on: 1 }), col("rel", "Κυκλοφορία", [], { on: 1, e: 1 })] }] }, T0);
let PUB = C.empty();
[{ id: "t1", t: "Θελάκια και Μποράκια", st: "prod" }].forEach((t) => { PUB = C.put(PUB, "titles", t, T0); });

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
    await page.addInitScript(([ID, TOK, KB, PUB]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("oros-gate", JSON.stringify({ on: true, id: ID, tok: TOK, r: "https://relay.test", lv: { kanban: "write", publish: "write" }, at: 1, lvd: 1 }));
      localStorage.setItem("oros-kanban-data", JSON.stringify(KB));
      localStorage.setItem("oros-publish-data", JSON.stringify(PUB));
    }, [ID, TOK, KB, PUB]);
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
    const apps = await call("list_apps", {});
    const link = await call("publish_link_kanban", { title: "Θελάκια και Μποράκια", card: "Μποράκια και Θελάκια" });
    const kbAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("oros-publish-data")).titles.filter((t) => t.id === "t1")[0].kb);
    const undo = await page.evaluate(() => { const G = window.orosGate, c = G.changes().filter((e) => e.app === "publish" && e.undo)[0]; return c ? G.undo(c.id) : null; });
    const kbUndone = await page.evaluate(() => JSON.parse(localStorage.getItem("oros-publish-data")).titles.filter((t) => t.id === "t1")[0].kb || null);
    const tick = await call("kanban_change_card", { board: "Βιβλία", card: "k1", portal: true });
    const ap = await page.evaluate(() => JSON.parse(localStorage.getItem("oros-kanban-data")).boards[0].columns[1].cards[0].ap);
    const sum = await call("app_summary", { app: "kanban", board: "Βιβλία" });
    const push = await call("portal_push", { dry_run: true });
    return { apps, link, kbAfter, undo, kbUndone, tick, ap, sum, push, errs };
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("KB-LINK2 / KB-PORTAL in the real shell: link a title by hand and undo it, tick a card for the portal, read it back, dry run", opt, async () => {
  const r = await run();
  assert.deepEqual(r.errs, []);
  const apps = JSON.parse(r.apps.c).apps;
  assert.ok(apps.find((x) => x.id === "publish").change_tools.indexOf("publish_link_kanban") >= 0);
  assert.ok(apps.find((x) => x.id === "kanban").change_tools.indexOf("portal_push") >= 0);
  assert.equal(r.link && r.link.ok, true, JSON.stringify(r.link));
  assert.equal(JSON.parse(r.link.c).kanban.card, "Μποράκια και Θελάκια");
  assert.deepEqual(r.kbAfter, { b: "books", c: "k2" });
  assert.equal(r.undo && r.undo.ok, true, JSON.stringify(r.undo));
  assert.equal(r.kbUndone, null);
  assert.equal(r.tick && r.tick.ok, true, JSON.stringify(r.tick));
  assert.equal(r.ap, 1);
  assert.equal(JSON.parse(r.tick.c).portal.why, "noshop", r.tick.c);
  const s = JSON.parse(r.sum.c);
  assert.deepEqual(s.boards[0].columns[1].portal_step, { step: true });
  assert.equal(s.items.find((i) => i.title === "Μαριώ").portal, true);
  assert.equal(r.push && r.push.ok, true, JSON.stringify(r.push));
  assert.match(JSON.parse(r.push.c).note, /No shop/);
});
