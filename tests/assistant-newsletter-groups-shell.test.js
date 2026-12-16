"use strict";
// NL-GROUPS (GATE-PAR): the Assistant has the gate's newsletter_groups.
// Real shell in Chromium with a fake OpenAI-compatible model: it reads
// the groups (counts only), shows one card for four new groups, and
// after Apply Newsletter has them. Newsletter at Never offers no tool.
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

function sse(calls, text) {
  const ch = (delta, fin) => "data: " + JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta: delta, finish_reason: fin || null }] }) + "\n\n";
  let out = "";
  if (calls) {
    calls.forEach((c, i) => { out += ch({ role: "assistant", tool_calls: [{ index: i, id: "call" + i + Math.random().toString(36).slice(2, 6), type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } }] }); });
    out += ch({}, "tool_calls");
  } else out += ch({ role: "assistant", content: text }) + ch({}, "stop");
  return out + "data: [DONE]\n\n";
}
const NL = { ver: 1, lists: [{ id: "lst1", m: 1, name: "Γλαρόλυκοι", salt: "abcdefghijk" }],
  subs: [["sa1", ["Πελάτες"]], ["sa2", ["Πελάτες", "Τύπος"]], ["sa3", ["Ομάδα"]]].map(([id, tags]) => ({ id, m: 1, list: "lst1", email: id + "@example.org", tags, at: 1, conf: 2 })) };

async function run(perm, shot) {
  const srv = await serve();
  const br = await PW.chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "en-US" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    const asks = [];
    await ctx.route(/ai\.test/, (r) => {
      const url = r.request().url();
      if (!/chat\/completions/.test(url)) return r.fulfill({ status: 200, contentType: "application/json", body: '{"data":[{"id":"m"}],"models":[{"name":"m"}]}' });
      const body = JSON.parse(r.request().postData() || "{}");
      asks.push(body);
      const tools = (body.tools || []).map((t) => t.function && t.function.name);
      const results = (body.messages || []).filter((m) => m.role === "tool");
      let out;
      if (!tools.includes("newsletter_groups")) out = sse(null, "I cannot.");
      else if (results.length === 0) out = sse([{ name: "newsletter_groups", args: {} }]);
      else if (results.length === 1) out = sse([{ name: "newsletter_groups", args: { groups: [{ name: "Πελάτες" }, { name: "Τύπος" }, { name: "Ομάδα" }, { name: "Καταστήματα" }] } }]);
      else out = sse(null, "Done.");
      r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: out });
    });
    await page.addInitScript(([perm, NL]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("oros-newsletter-data", JSON.stringify(NL));
      const d = { ver: 1, set: { m: 1, chat: 0, prov: "local", web: 0, ws: "auto", wsBase: "", fb: "", auto: 0, skip: [] },
        provs: { local: { m: 1, base: "https://ai.test/v1", model: "m" } }, perm: perm ? { newsletter: { m: 1, v: perm } } : {} };
      localStorage.setItem("oros-assistant-data", JSON.stringify(d));
    }, [perm, NL]);
    await page.goto("http://127.0.0.1:" + srv.address().port + "/?standalone");
    await page.waitForTimeout(3000);
    await page.evaluate(() => window.__orosOpenAt ? window.__orosOpenAt("assistant", {}) : null);
    let fr = null;
    for (let i = 0; i < 60 && !fr; i++) { await page.waitForTimeout(250); fr = page.frames().find((f) => /\/assistant\/(index\.html)?(\?|#|$)/.test(f.url()) && !/gate=1/.test(f.url())); }
    assert.ok(fr, "the Assistant opened");
    await fr.waitForSelector("textarea", { timeout: 60000 });
    await page.waitForTimeout(1500);
    await fr.fill("textarea", "Make the groups Customers, Press, Team and Stores in Newsletter.");
    await fr.press("textarea", "Enter");
    let applied = false;
    for (let i = 0; i < 240; i++) {
      await page.waitForTimeout(250);
      if (!applied) {
        const b = await fr.$(".cr-card .dlg-actions button.primary");
        if (b) { if (shot) await page.screenshot({ path: shot }); await b.evaluate((x) => x.click()); applied = true; }
      }
      const last = asks[asks.length - 1];
      if (last && (last.messages || []).filter((m) => m.role === "tool").length >= 2) break;
      if (asks.length && !(asks[0].tools || []).some((t) => t.function && t.function.name === "newsletter_groups") && i > 20) break;
    }
    await page.waitForTimeout(1000);
    const segs = await page.evaluate(() => { const C = window.OrosNewsletterCore, d = C.normalize(JSON.parse(localStorage.getItem("oros-newsletter-data"))); return C.segsOf(d, "lst1").map((g) => g.name).sort(); });
    return { asks, errs, segs };
  } finally { await br.close(); srv.close(); }
}
const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 300000 };

test("Newsletter at Always: the Assistant reads the groups and makes four after Apply", opt, async () => {
  const r = await run("always", process.env.NL_SHOT || "");
  assert.deepEqual(r.errs, []);
  const names = (r.asks[0].tools || []).map((t) => t.function.name);
  assert.ok(names.includes("newsletter_groups"), names.join(", "));
  const res = r.asks[r.asks.length - 1].messages.filter((m) => m.role === "tool").map((m) => String(m.content || ""));
  assert.equal(res.length, 2, res.join("\n---\n"));
  assert.equal(JSON.parse(res[0]).lists[0].active, 3);
  assert.doesNotMatch(res[0], /@example\.org/);
  assert.deepEqual(JSON.parse(res[1]).groups.map((g) => [g.name, g.status, g.active]), [["Πελάτες", "made", 2], ["Τύπος", "made", 1], ["Ομάδα", "made", 1], ["Καταστήματα", "made", 0]]);
  assert.deepEqual(r.segs, ["Καταστήματα", "Ομάδα", "Πελάτες", "Τύπος"]);
});

test("Newsletter at Never: no newsletter_groups for the Assistant", opt, async () => {
  const r = await run("never");
  assert.deepEqual(r.errs, []);
  const names = (r.asks[0].tools || []).map((t) => t.function.name);
  assert.ok(!names.includes("newsletter_groups"));
  assert.deepEqual(r.segs, []);
});
