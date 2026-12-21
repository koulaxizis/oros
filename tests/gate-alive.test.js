"use strict";
// GATE-ALIVE (Γλαρόλυκοι inbox glarolykoi-20261219-gate-tray, Chris
// 2026-12-19): on 18/12 orOS was open in the tray on Chris's Windows
// desktop, yet for 3+ hours Claude got «orOS is closed» and the copy of
// 15:15Z: the box had no socket of that device and the device never
// reconnected. A socket can look open on the device and be dead (a
// network change or a sleep that broke it without a close); the device
// pinged into it and never checked that the box answered. Now a socket
// that has not heard the box (its "pong" too) for DEAD_MS is renewed, an
// opening that hangs is dropped, the watch keeps ticking while no socket
// is open, and the desktop app's tray hears the link's state.
// Real shell in Chromium with Playwright's clock; the relay socket is faked.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");
const ROOT = path.join(__dirname, "..");
const DEV = fs.readFileSync(path.join(ROOT, "gate", "gate.js"), "utf8");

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
// The desktop app's origin (deskApp: localhost:47800) when that port is
// free, so the tray's beats are sent; else any port, and no beats.
function serve(beats) {
  const srv = http.createServer((req, rsp) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/__oros/gate-beat") {
      let b = ""; req.on("data", (d) => { b += d; });
      req.on("end", () => { try { beats.push({ h: req.headers["x-oros-gate"], o: JSON.parse(b) }); } catch (e) {} rsp.writeHead(204); rsp.end(); });
      return;
    }
    if (p.startsWith("/__oros/")) { rsp.writeHead(404); return rsp.end(); }
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
    rsp.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(rsp);
  });
  return new Promise((res) => {
    srv.once("error", () => { srv.listen(0, "127.0.0.1", () => res({ srv, desk: false })); });
    srv.listen(47800, "127.0.0.1", () => res({ srv, desk: true }));
  });
}

// pong: whether the fake box answers the device's pings
async function run(pong) {
  const beats = [];
  const { srv, desk } = await serve(beats);
  const base = (desk ? "http://localhost:47800/" : "http://127.0.0.1:" + srv.address().port + "/");
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    const socks = [];
    await page.routeWebSocket(/relay\.test\/gate\/ws/, (ws) => {
      const me = { pings: 0, closed: false };
      socks.push(me);
      ws.onMessage((m) => { if (m === "ping") { me.pings++; if (pong) ws.send("pong"); } });
      ws.onClose(() => { me.closed = true; });
      ws.send(JSON.stringify({ hi: Date.now() }));
    });
    await page.route(/relay\.test/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"data":{"ok":true}}' }));
    await page.addInitScript(() => {
      // the page's own timer ticks (Playwright's clock does not reach a worker)
      try { delete window.Worker; } catch (e) {} window.Worker = undefined;
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("oros-gate", JSON.stringify({ on: true, id: "GaTeBoX0123456789_-abc", tok: "T".repeat(43), r: "https://relay.test", lv: {}, at: 1, lvd: 1 }));
    });
    await page.clock.install();
    await page.goto(base + "?standalone");
    for (let i = 0; i < 40 && !socks.length; i++) { await page.clock.fastForward(500); await page.waitForTimeout(100); }
    assert.equal(socks.length, 1, "the gate connects");
    // nine minutes go by, in ticks, letting the socket's frames through
    for (let i = 0; i < 36; i++) { await page.clock.fastForward(15000); await page.waitForTimeout(30); }
    const alive = await page.evaluate(() => window.orosGate.alive());
    return { socks, alive, errs, beats, desk };
  } finally { await br.close(); srv.close(); }
}

const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("GATE-ALIVE: a socket the box no longer answers is renewed by itself", opt, async () => {
  const r = await run(false);
  assert.deepEqual(r.errs, []);
  if (process.env.GATE_ALIVE_LOG) console.log(JSON.stringify({ desk: r.desk, socks: r.socks, beats: r.beats.length }));
  assert.ok(r.socks.length >= 3, "renewed again and again while nothing answers (" + r.socks.length + ")");
  assert.ok(r.socks.length <= 8, "not a storm: a few renewals in nine minutes (" + r.socks.length + ")");
  assert.ok(r.socks[0].closed, "the dead one is closed");
  assert.ok(r.socks[0].pings >= 1 && r.socks[0].pings <= 3, "renewed after a ping or two with no pong");
  if (r.desk) {
    assert.ok(r.beats.length >= 2 && r.beats.every((b) => b.h === "1"), "the tray hears the link");
    assert.ok(r.beats.every((b) => /^[a-z0-9]{8}$/.test(b.o.tab) && typeof b.o.conn === "string" && !("id" in b.o) && !("tok" in b.o)), "state only, no gate id or token");
  }
});

test("GATE-ALIVE: a socket that answers stays, and the tray hears «on»", opt, async () => {
  const r = await run(true);
  assert.deepEqual(r.errs, []);
  assert.equal(r.socks.length, 1, "one socket all along");
  assert.ok(r.socks[0].pings >= 10, "pinged every 45 s (" + r.socks[0].pings + ")");
  assert.equal(r.alive.conn, "on");
  assert.equal(r.alive.down, 0);
  if (r.desk) {
    const last = r.beats[r.beats.length - 1].o;
    assert.equal(last.on, true); assert.equal(last.conn, "on"); assert.equal(last.down, 0);
  }
});

test("GATE-ALIVE: the rules in the code", () => {
  assert.match(DEV, /var rxAt = 0, wsAt = 0, downAt = 0, retryDue = 0, DEAD_MS = PING_MS \* 1\.5, CONNECT_MS = 20000;/);
  assert.match(DEV, /if \(ws === sock\) rxAt = Date\.now\(\);[^\n]*\n\s+if \(typeof ev\.data !== "string" \|\| ev\.data === "pong"\) return;/, "the pong counts before it is dropped");
  assert.match(DEV, /if \(pingAt - rxAt > DEAD_MS\) \{ renew\(\); return; \}/);
  assert.match(DEV, /if \(ws\.readyState === 0 && now - wsAt > CONNECT_MS\) \{/, "an opening that hangs is dropped");
  assert.match(DEV, /if \(wsState === "connecting" && retryDue && now > retryDue \+ 5000\)/, "a late retry still comes");
  assert.match(DEV, /function pingStop\(\) \{ tickFn = null; \}/, "the watch keeps ticking without a socket");
  assert.match(DEV, /root\.addEventListener\("online", function \(\) \{ api\.reconnect\(true\); \}\);/);
  assert.match(DEV, /if \(force \|\| ws\.readyState !== 1 \|\| Date\.now\(\) - rxAt > DEAD_MS\) renew\(\);/);
  // the beat says the state only, to our own launcher, same origin
  const b = DEV.slice(DEV.indexOf("function beat(now, bye)"), DEV.indexOf("function beatSoon()"));
  assert.match(b, /if \(beatNo \|\| !deskApp\(\)\) return;/);
  assert.match(b, /JSON\.stringify\(\{ tab: TAB, on: !!p\.on && !bye, conn: wsState, down: downAt, bg: bg \}\)/);
  assert.match(b, /fetch\("\/__oros\/gate-beat", \{ method: "POST", cache: "no-store", credentials: "same-origin"/);
});
