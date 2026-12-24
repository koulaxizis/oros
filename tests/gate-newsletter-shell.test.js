"use strict";
// NL-GROUPS (Γλαρόλυκοι inbox gl-20261214-newsletter-groups): in the real
// shell, list_apps offers Newsletter with newsletter_groups, the tool
// reads the groups with counts (no address), makes the four groups the
// owner wants, the Newsletter app sees them, and Claude's change undoes.
// With Newsletter at read only the change is refused.
// Real shell in Chromium; the gate socket is faked.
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
const b64u = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");




const NL = { ver: 1, lists: [{ id: "lst1", m: 1, name: "Γλαρόλυκοι", salt: "abcdefghijk" }],
  subs: [["sa1", ["Πελάτες"]], ["sa2", ["Πελάτες", "Τύπος"]], ["sa3", ["Ομάδα"]], ["sa4", ["Καταστήματα"]]].map(([id, tags]) => ({ id, m: 1, list: "lst1", email: id + "@example.org", tags, at: 1, conf: 2 })) };

async function run(level, seed, makeArgs, more) {
  seed = seed || NL;
  makeArgs = makeArgs || { groups: [{ name: "Πελάτες" }, { name: "Τύπος" }, { name: "Ομάδα" }, { name: "Καταστήματα" }] };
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
    await page.addInitScript(([ID, TOK, level, NL]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("oros-gate", JSON.stringify({ on: true, id: ID, tok: TOK, r: "https://relay.test", lv: { newsletter: level }, at: 1, lvd: 1 }));
      localStorage.setItem("oros-newsletter-data", JSON.stringify(NL));
    }, [ID, TOK, level, seed]);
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
    if (more) return Object.assign({ apps, errs }, await more(call, page));   // NL-TOOLS
    const read = await call("newsletter_groups", {});
    const make = await call("newsletter_groups", makeArgs);
    const subs = await call("newsletter_subscribers", { basis: "consent", consent_note: "MailerLite, confirmed", source: "platform",
      people: [{ email: "n1@example.org", tags: ["Πελάτες"] }, { email: "gone@example.org", status: "off" }] });
    const lid = await page.evaluate(() => { const d = window.OrosNewsletterCore.normalize(JSON.parse(localStorage.getItem("oros-newsletter-data"))); const l = d.lists.filter((x) => !x.del)[0]; return l ? l.id : ""; });
    const lists = await page.evaluate(() => window.OrosNewsletterCore.normalize(JSON.parse(localStorage.getItem("oros-newsletter-data"))).lists.filter((x) => !x.del).map((l) => [l.name, l.from, l.lang, l.addr]));
    const segs = await page.evaluate((lid) => { const d = JSON.parse(localStorage.getItem("oros-newsletter-data")); return window.OrosNewsletterCore.segsOf(window.OrosNewsletterCore.normalize(d), lid).map((g) => [g.name, g.tags]); }, lid);
    const undo = await page.evaluate(async () => { const G = window.orosGate; let last = null; for (const c of G.changes().filter((e) => e.app === "newsletter" && e.undo)) last = await G.undo(c.id); return last; });   // newest first: people, then groups
    const after = await page.evaluate((lid) => { const d = JSON.parse(localStorage.getItem("oros-newsletter-data")); return window.OrosNewsletterCore.segsOf(window.OrosNewsletterCore.normalize(d), lid).length; }, lid);
    const listsAfter = await page.evaluate(() => window.OrosNewsletterCore.normalize(JSON.parse(localStorage.getItem("oros-newsletter-data"))).lists.filter((x) => !x.del).length);
    return { apps, read, make, subs, lists, segs, undo, after, listsAfter, errs };
  } finally { await br.close(); srv.close(); }
}
const opt = { skip: PW ? false : "Playwright / Chromium not installed", timeout: 180000 };
test("Newsletter may change: list_apps offers newsletter_groups; read counts, make four groups, undo", opt, async () => {
  const r = await run("write");
  assert.deepEqual(r.errs, []);
  const a = JSON.parse(r.apps.c).apps.find((x) => x.id === "newsletter");
  assert.ok(a, "Newsletter is in list_apps");
  assert.deepEqual(a.tools, ["search_data", "read_item", "newsletter_groups", "newsletter_subscribers", "newsletter_series", "newsletter_issues"]);
  assert.deepEqual(a.change_tools, ["newsletter_groups", "newsletter_subscribers", "newsletter_series", "newsletter_issues"]);
  assert.equal(r.read && r.read.ok, true, JSON.stringify(r.read));
  const l = JSON.parse(r.read.c).lists[0];
  assert.equal(l.active, 4);
  assert.deepEqual(l.groups, []);
  assert.doesNotMatch(r.read.c, /@example\.org/);
  assert.equal(r.make && r.make.ok, true, JSON.stringify(r.make));
  assert.deepEqual(JSON.parse(r.make.c).groups.map((g) => [g.name, g.status, g.active]), [["Πελάτες", "made", 2], ["Τύπος", "made", 1], ["Ομάδα", "made", 1], ["Καταστήματα", "made", 1]]);
  assert.deepEqual(r.segs.map((g) => g[0] + ":" + g[1].join(",")).sort(), ["Καταστήματα:Καταστήματα", "Ομάδα:Ομάδα", "Πελάτες:Πελάτες", "Τύπος:Τύπος"]);
  assert.equal(r.undo && r.undo.ok, true, JSON.stringify(r.undo));
  assert.equal(r.after, 0, "undo took the four groups away");
});
test("Newsletter at read only: groups are read, a change is refused", opt, async () => {
  const r = await run("read");
  assert.deepEqual(r.errs, []);
  const a = JSON.parse(r.apps.c).apps.find((x) => x.id === "newsletter");
  assert.equal(a.change_tools, undefined);
  assert.equal(r.read && r.read.ok, true, JSON.stringify(r.read));
  assert.equal(r.make && r.make.ok, false);
  assert.deepEqual(r.segs, []);
});

// NL-LIST: Newsletter without a list: new_list makes it with the four groups; undo takes both away
test("Newsletter without a list: new_list makes the list and four groups, undo takes them away", opt, async () => {
  const r = await run("write", { ver: 1 }, { list: "Γλαρόλυκοι", new_list: { from: "news@example.org", from_name: "Γλαρόλυκοι", address: "Οδός 1, 10000 Αθήνα", language: "el" },
    groups: [{ name: "Πελάτες" }, { name: "Τύπος" }, { name: "Ομάδα" }, { name: "Καταστήματα" }] });
  assert.deepEqual(r.errs, []);
  assert.equal(r.read && r.read.ok, true, JSON.stringify(r.read));
  assert.deepEqual(JSON.parse(r.read.c).lists, []);
  assert.equal(r.make && r.make.ok, true, JSON.stringify(r.make));
  const m = JSON.parse(r.make.c);
  assert.equal(m.list_made.name, "Γλαρόλυκοι");
  assert.deepEqual(r.lists, [["Γλαρόλυκοι", "news@example.org", "el", "Οδός 1, 10000 Αθήνα"]]);
  assert.equal(r.segs.length, 4);
  // NL-SUBS: people added to the new list, counts only
  assert.equal(r.subs && r.subs.ok, true, JSON.stringify(r.subs));
  assert.deepEqual([JSON.parse(r.subs.c).counts.added, JSON.parse(r.subs.c).counts.kept_out_for_good], [1, 1]);
  assert.doesNotMatch(r.subs.c, /@/);
  assert.equal(r.undo && r.undo.ok, true, JSON.stringify(r.undo));
  assert.equal(r.listsAfter, 0, "undo took the people, then the list and its groups away");
});

// NL-TOOLS: series and issues in the real shell: read, a draft from HTML
// (cleaned), a series made off, the copy's reads, undo takes both away
test("Newsletter series and issues: read, draft from HTML, series made off, undo", opt, async () => {
  const seed = Object.assign({}, NL, { tpls: [{ id: "tpl1", m: 1, name: "Καλώς ήρθες", subj: "Καλώς ήρθες", fmt: "md", md: "Γεια" }],
    issues: [{ id: "iss1", m: 2, list: "lst1", subj: "Νέα", fmt: "md", md: "x", st: "draft" }] });
  const r = await run("write", seed, null, async (call, page) => {
    const iRead = await call("newsletter_issues", {});
    const draft = await call("newsletter_issues", { new: { as: "draft", subject: "Από HTML", html: "<p>Γεια</p><script>alert(1)</script>" } });
    const ser = await call("newsletter_series", { series: [{ name: "Welcome", steps: [{ template: "Καλώς ήρθες", days: 0 }] }] });
    const sRead = await call("newsletter_series", {});
    const stored = await page.evaluate(() => { const d = window.OrosNewsletterCore.normalize(JSON.parse(localStorage.getItem("oros-newsletter-data")));
      return { sers: d.sers.filter((x) => !x.del).map((x) => [x.name, x.on]), html: (d.issues.find((x) => x.subj === "Από HTML") || {}).html || "" }; });
    const undo = await page.evaluate(async () => { const G = window.orosGate; const out = []; for (const c of G.changes().filter((e) => e.app === "newsletter" && e.undo)) out.push(await G.undo(c.id)); return out; });
    const after = await page.evaluate(() => { const d = window.OrosNewsletterCore.normalize(JSON.parse(localStorage.getItem("oros-newsletter-data")));
      return [d.sers.filter((x) => !x.del).length, d.issues.filter((x) => !x.del).length]; });
    return { iRead, draft, ser, sRead, stored, undo, after };
  });
  assert.deepEqual(r.errs, []);
  assert.equal(r.iRead && r.iRead.ok, true, JSON.stringify(r.iRead));
  assert.equal(JSON.parse(r.iRead.c).lists[0].issues[0].subject, "Νέα");
  assert.equal(r.draft && r.draft.ok, true, JSON.stringify(r.draft));
  assert.ok(JSON.parse(r.draft.c).cleaned);
  assert.doesNotMatch(r.stored.html, /script/i);
  assert.equal(r.ser && r.ser.ok, true, JSON.stringify(r.ser));
  assert.deepEqual(r.stored.sers, [["Welcome", 0]], "made off");
  assert.equal(JSON.parse(r.sRead.c).lists[0].series[0].steps[0].template, "Καλώς ήρθες");
  assert.equal(r.undo.length, 2);
  assert.ok(r.undo.every((u) => u && u.ok), JSON.stringify(r.undo));
  assert.deepEqual(r.after, [0, 1], "undo took the series and the draft away");
});
