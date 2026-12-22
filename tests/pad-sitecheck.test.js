// BYHAND-1 (ΑΥΤ-4, Chris 2026-12-21): the Assistant's web_check has a
// button in Pad › Tools › Site check: the same rules (DNS through
// Cloudflare's DNS-over-HTTPS, never Google; the page and sitemap through
// the orOS relay, Reader's network layer), text only, three languages.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const D = require("../pad/devtools.js");
const A = require("../assistant/core.js");

test("the same answers as the Assistant's web_check helpers", () => {
  ["noxpress.tech", "https://www.a.gr/x", "bad name", "", "http://localhost", "ftp://x.gr"].forEach((x) => {
    assert.equal(D.dnsName(x) || "", A.dnsName ? (A.dnsName(x) || "") : D.dnsName(x) || "", x);
  });
  assert.equal(D.dnsName("a.gr/blog"), "a.gr");                      // a typed path is left out
  assert.equal(D.dohUrl("noxpress.tech", "MX"), "https://cloudflare-dns.com/dns-query?name=noxpress.tech&type=MX");
  assert.equal(D.dohUrl("noxpress.tech", "XX"), "https://cloudflare-dns.com/dns-query?name=noxpress.tech&type=A");
  assert.equal(D.dohUrl("not a name", "A"), "");
  assert.equal(D.sitemapUrl("a.gr/blog"), "https://a.gr/sitemap.xml");
  assert.equal(D.sitemapUrl("https://a.gr/post-sitemap.xml"), "https://a.gr/post-sitemap.xml");
  assert.equal(D.siteUrl("javascript:alert(1)"), "");
  const sm = D.sitemapParse("<sitemapindex><sitemap><loc>https://a.gr/s1.xml</loc></sitemap></sitemapindex>");
  assert.deepEqual(sm, { kind: "index", n: 1, urls: ["https://a.gr/s1.xml"] });
  const sh = D.dohShape({ Status: 0, Answer: [{ name: "a.gr.", type: 15, TTL: 300, data: "10 mx.a.gr." }] });
  assert.deepEqual(sh, { status: "ok", records: [{ name: "a.gr.", type: "MX", ttl: 300, data: "10 mx.a.gr." }] });
});

test("in the Tools list, via the relay and Cloudflare, strings in three languages", () => {
  const ui = read("pad/devui.js") + read("pad/sitecheck.js"), de = read("i18n/de/pad.js");
  assert.ok(!/fetch\(/.test(read("pad/devui.js")), "devui.js itself sends nothing");
  assert.ok(!/innerHTML/.test(read("pad/sitecheck.js")));
  assert.match(read("pad/devui.js"), /loadScript\("sitecheck\.js"/);
  assert.match(ui, /value: "site", label: t\("tools\.site"\)/);
  assert.match(ui, /site: siteTool/);
  assert.match(ui, /F\.fetchOne\(url, \{ via: "relay"/);
  assert.ok(!/google/i.test(read("pad/sitecheck.js").replace(/^\/\/.*$/gm, "")), "no Google in the code");
  [...ui.matchAll(/t\("((?:site|tools)\.[a-zA-Z.]+)"/g)].map((m) => m[1]).filter((k) => /^site\.|tools\.(site|gWeb)/.test(k)).forEach((k) => {
    assert.equal(ui.split('"' + k + '":').length - 1, 2, k + " en+el");
    assert.ok(de.includes('"' + k + '":'), "de " + k);
  });
});
