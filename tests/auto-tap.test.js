"use strict";
// AUTO-TAP (Chris 2026-12-27, «Πατάω στην ειδοποίηση και δεν ανοίγει
// κάτι»): a tap on an Automations notice of a rule that follows something
// happening (webhook, notice, Kanban, file...) did nothing, because the
// notification centre's "automations:run:<key>" bridge let only clock keys
// ("<rule>@YYYYMMDDHHMM") through, never the "<rule>@s<hash>" keys that
// core.js matches() makes. Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");
const ROOT = path.join(__dirname, "..");
const C = require("../automations/core.js");

test("AUTO-TAP: every run key core.js makes passes the notification bridge", () => {
  const src = fs.readFileSync(path.join(ROOT, "notifications.js"), "utf8");
  const m = /automations: function \(key\) \{[\s\S]*?if \(\/(\^[^/]+\$)\/\.test\(String\(key\)\)/.exec(src);
  assert.ok(m, "the automations bridge tests the key");
  const re = new RegExp(m[1]);
  const T0 = new Date(2026, 11, 27, 18, 37).getTime();
  const sig = C.cleanRule({ id: "r" + T0.toString(36) + "abcde", m: 1, on: true, when: { t: "hook", word: "[NULL JSFX]" },
    do: [{ a: "notify", text: "{text}" }, { a: "card", title: "{text}" }] }) ||
    C.cleanRule({ id: "r" + T0.toString(36) + "abcde", m: 1, on: true, when: { t: "notice", app: "" },
    do: [{ a: "notify", text: "{text}" }, { a: "card", title: "{text}" }] });
  const keys = [];
  for (const s of [{ kind: "notice", name: "webhook", key: "hook:1", text: "[NULL JSFX] release" },
                   { kind: "notice", name: "mail", key: "mail:x".repeat(80), text: "[NULL JSFX] x" }]) {
    const k = C.matches(sig, s, T0);
    if (k) keys.push(k);
  }
  const day = C.cleanRule({ id: "rday", m: 1, on: true, when: { t: "day", at: "09:00" }, do: [{ a: "todo", items: ["x"] }] });
  const d = C.due(day, new Date(2026, 11, 27, 9, 5).getTime(), "", 1);
  if (d) keys.push(d.key);
  keys.push("rday@20261227", "rday@202612270900");
  assert.ok(keys.some((k) => /@s/.test(k)), "a 'something happened' key is checked");
  keys.forEach((k) => assert.match(k, re, k));
  ["r1@", "r1@x123", "a b@s1", "r1@s", "../x@s1", "r1@sABC"].forEach((k) => assert.doesNotMatch(k, re, k));
});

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

test("AUTO-TAP: in the shell a tap on a 'something happened' notice runs it; an odd key opens Automations", { skip: !PW && "no Chromium" }, async () => {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForFunction(() => window.orosNotifs && window.orosNotifs.openLink && typeof window.__orosOpenAt === "function", null, { timeout: 30000 });
    const got = await page.evaluate(() => {
      const runs = [], opens = [];
      window.orosAutomations = Object.assign({}, window.orosAutomations || {}, { openRun: (k) => runs.push(k) });
      window.__orosOpenAt = (app, arg) => { opens.push([app, arg]); };
      const N = window.orosNotifs;
      N.openLink("automations:run:rmjo2abcde@s1x9k3q");
      N.openLink("automations:run:rmjo2abcde@202612271837");
      N.openLink("automations:run:bad key");
      N.openLink("automations:open");
      return { runs, opens };
    });
    assert.deepEqual(got.runs, ["rmjo2abcde@s1x9k3q", "rmjo2abcde@202612271837"]);
    assert.deepEqual(got.opens, [["automations", null], ["automations", null]]);
    assert.deepEqual(errs, []);
  } finally { await br.close(); srv.close(); }
});
