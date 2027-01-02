// Checks the Reader's suggested sources (feeds/catalog.js, SUGGEST-1)
// against the live sites: each address must answer with a feed that
// the Reader's own parser (feeds/core.js parseFeed) reads, with at
// least one article. Read-only, no secrets, no AI model.
// Usage: node .github/scripts/feeds-catalog.js [outFile]
// Writes a JSON result (default feeds-catalog.json), a Markdown table
// to $GITHUB_STEP_SUMMARY when set, and exits 1 when any source fails.
// A site that refuses automated readers (HTTP 403/406/429/503) or does
// not answer, twice, is listed as "blocked" and counted apart: it is a
// warning, not a failure.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");
const C = require(path.join(ROOT, "feeds/core.js"));
const X = require(path.join(ROOT, "feeds/catalog.js"));

const OUT = process.argv[2] || "feeds-catalog.json";
const UA = "Mozilla/5.0 (X11; Linux x86_64) orOS-Reader-catalog-check";
const PAR = 8, TIMEOUT = 25000;

// One more try after a network error or a refusal, then a refusal
// (403/406/429/503) or a site that does not answer counts as "blocked":
// sites often turn away data-centre addresses for a while, which says
// nothing about the feed. A wrong address (404, 410, not a feed, no
// articles) fails.
async function check(s) {
  const r = await checkOnce(s);
  if (r.state !== "blocked" && !(r.state === "fail" && !r.status)) return r;
  await new Promise((ok) => setTimeout(ok, 5000));
  const again = await checkOnce(s);
  if (again.state === "fail" && !again.status) again.state = "blocked";
  return again;
}

async function checkOnce(s) {
  const r = { id: s.id, tab: s.tab, url: s.url };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(s.url, { redirect: "follow", signal: ctl.signal,
      headers: { "user-agent": UA, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" } });
    r.status = res.status;
    r.final = res.url;
    const text = await res.text();
    if (!res.ok) { r.state = [403, 406, 429, 503].indexOf(res.status) >= 0 ? "blocked" : "fail"; return r; }
    const p = C.parseFeed(text, res.url, Date.now());
    if (!p) { r.state = /<html/i.test(text.slice(0, 2000)) && /cloudflare|captcha|challenge/i.test(text.slice(0, 20000)) ? "blocked" : "fail"; r.why = "not a feed"; return r; }
    r.title = p.title || "";
    r.items = p.items.length;
    r.newest = p.items.reduce((m, it) => Math.max(m, it.date || 0), 0);
    r.state = p.items.length ? "ok" : "fail";
    if (!p.items.length) r.why = "no articles";
  } catch (e) {
    r.state = "fail";
    r.why = String(e && e.cause ? e.cause.code || e.cause.message : e && e.message || e).slice(0, 120);
  } finally { clearTimeout(timer); }
  return r;
}

(async () => {
  const list = X.SOURCES.slice(), out = [];
  let i = 0;
  await Promise.all(Array.from({ length: PAR }, async () => {
    while (i < list.length) { const s = list[i++]; out.push(await check(s)); }
  }));
  out.sort((a, b) => X.SOURCES.indexOf(X.byId(a.id)) - X.SOURCES.indexOf(X.byId(b.id)));
  const n = (k) => out.filter((r) => r.state === k).length;
  fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), ok: n("ok"), blocked: n("blocked"), fail: n("fail"), results: out }, null, 1));
  const day = (ms) => ms ? new Date(ms).toISOString().slice(0, 10) : "";
  const lines = out.map((r) => `${r.state.toUpperCase()} | ${r.id} | ${r.status || ""} | ${r.items || 0} | ${day(r.newest)} | ${r.title || r.why || ""} | ${r.final && r.final !== r.url ? r.final : ""}`);
  console.log(lines.join("\n"));
  console.log(`\nok ${n("ok")}, blocked ${n("blocked")}, fail ${n("fail")} of ${out.length}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "## Reader suggested sources\n\nok " + n("ok") + ", blocked " + n("blocked") + ", fail " + n("fail") +
      "\n\n| state | id | HTTP | articles | newest | title | moved to |\n|---|---|---|---|---|---|---|\n" +
      lines.map((l) => "| " + l.replace(/\|/g, "|") + " |").join("\n") + "\n");
  }
  process.exit(n("fail") ? 1 : 0);
})();
