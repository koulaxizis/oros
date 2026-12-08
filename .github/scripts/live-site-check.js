// Daily model-free check of the live site (read-only, no secrets).
// Usage: node .github/scripts/live-site-check.js [outFile] [baseUrl]
//
// Checks, without any browser or AI model:
//   uptime  - the shell, sw.js, apps.json, manifest and download page answer 200
//   deploy  - the live shell.js APP_VERSION equals the one in this checkout
//             (main); a gap is only a warning while the last change to
//             shell.js on main is under 30 minutes old (Pages still deploying)
//   tls     - the certificate of the site is valid for at least 14 more days
//   links   - every https link on the live download page answers (HEAD, then
//             a 1-byte GET where HEAD is refused), redirects followed
// Writes a JSON result (default live-site-check.json), a Markdown summary to
// $GITHUB_STEP_SUMMARY when set, and exits 1 when any check failed.
// The weekly orOS walk routine reads the latest run of this workflow instead
// of making these requests itself (RUN-RULES 12e).
"use strict";
const fs = require("fs");
const path = require("path");
const tls = require("tls");
const { execFileSync } = require("child_process");

const OUT = process.argv[2] || "live-site-check.json";
const BASE = (process.argv[3] || "https://useoros.online/").replace(/\/?$/, "/");
const HOST = new URL(BASE).hostname;
const UA = "oros-live-site-check (GitHub Actions)";
const TLS_MIN_DAYS = 14;
const DEPLOY_GRACE_MIN = 30;

const results = { base: BASE, at: new Date().toISOString(), checks: [] };
function add(kind, name, ok, detail, warn) {
  results.checks.push({ kind, name, ok: !!ok, warn: !!warn, detail: detail || "" });
}

async function get(url, opts) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    return await fetch(url, Object.assign({ redirect: "follow", signal: ctl.signal, headers: { "user-agent": UA } }, opts || {}));
  } finally { clearTimeout(t); }
}

function versionIn(text) {
  const m = /APP_VERSION\s*=\s*"([^"]+)"/.exec(text || "");
  return m ? m[1] : null;
}

async function uptime() {
  const pages = ["", "sw.js", "apps.json", "manifest.webmanifest", "download/"];
  const bodies = {};
  for (const p of pages) {
    try {
      const r = await get(BASE + p + (p ? "" : "?lsc=" + Date.now()));
      const body = await r.text();
      bodies[p] = body;
      add("uptime", "/" + p, r.status === 200 && body.length > 0, "HTTP " + r.status + ", " + body.length + " bytes");
    } catch (e) {
      add("uptime", "/" + p, false, String(e.cause || e.message || e));
    }
  }
  return bodies;
}

async function deploy() {
  const local = versionIn(fs.readFileSync(path.join(__dirname, "..", "..", "shell.js"), "utf8"));
  let live = null, detail = "";
  try {
    const r = await get(BASE + "shell.js?lsc=" + Date.now(), { headers: { "user-agent": UA, "cache-control": "no-cache" } });
    live = versionIn(await r.text());
    detail = "HTTP " + r.status;
  } catch (e) { detail = String(e.cause || e.message || e); }
  if (live && live === local) return add("deploy", "APP_VERSION", true, "live " + live + " = main " + local);
  let ageMin = Infinity;
  try {
    const ts = Number(execFileSync("git", ["log", "-1", "--format=%ct", "--", "shell.js"], { encoding: "utf8" }).trim());
    if (ts) ageMin = (Date.now() / 1000 - ts) / 60;
  } catch (e) {}
  const young = ageMin < DEPLOY_GRACE_MIN;
  add("deploy", "APP_VERSION", young, "live " + (live || "?") + " ≠ main " + local + " (" + detail +
    (isFinite(ageMin) ? ", shell.js changed " + Math.round(ageMin) + " min ago" : "") + ")", young);
}

function tlsCheck() {
  return new Promise((resolve) => {
    const s = tls.connect({ host: HOST, port: 443, servername: HOST, timeout: 20000 }, () => {
      const c = s.getPeerCertificate();
      const days = c && c.valid_to ? (new Date(c.valid_to) - Date.now()) / 864e5 : -1;
      add("tls", HOST, s.authorized && days >= TLS_MIN_DAYS,
        (s.authorized ? "valid" : "NOT valid: " + s.authorizationError) + ", " + Math.floor(days) + " days left (until " + (c && c.valid_to) + ")");
      s.end(); resolve();
    });
    s.on("timeout", () => { add("tls", HOST, false, "timeout"); s.destroy(); resolve(); });
    s.on("error", (e) => { add("tls", HOST, false, String(e.message || e)); resolve(); });
  });
}

async function linkOk(url) {
  try {
    let r = await get(url, { method: "HEAD" });
    if (r.status === 405 || r.status === 403 || r.status === 501) {
      r = await get(url, { headers: { "user-agent": UA, range: "bytes=0-0" } });
      try { await r.body.cancel(); } catch (e) {}
    }
    return { ok: r.status >= 200 && r.status < 400, detail: "HTTP " + r.status };
  } catch (e) { return { ok: false, detail: String(e.cause || e.message || e) }; }
}

async function links(html) {
  const urls = [...new Set([...(html || "").matchAll(/href="(https:\/\/[^"#]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")))];
  if (!urls.length) return add("links", "download page", false, "no links found");
  let i = 0;
  const bad = [];
  async function worker() {
    while (i < urls.length) {
      const u = urls[i++];
      const r = await linkOk(u);
      if (!r.ok) bad.push(u + " (" + r.detail + ")");
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  add("links", "download page", bad.length === 0, urls.length + " links, " + bad.length + " failed" + (bad.length ? ": " + bad.join("; ") : ""));
}

(async () => {
  const bodies = await uptime();
  await deploy();
  await tlsCheck();
  await links(bodies["download/"]);
  const failed = results.checks.filter((c) => !c.ok);
  const warned = results.checks.filter((c) => c.ok && c.warn);
  results.ok = failed.length === 0;
  fs.writeFileSync(OUT, JSON.stringify(results, null, 2) + "\n");
  const lines = ["## Live site check " + BASE, "", "| | Check | Result |", "|---|---|---|"];
  for (const c of results.checks) lines.push("| " + (c.ok ? (c.warn ? "⚠️" : "✅") : "❌") + " | " + c.kind + " " + c.name + " | " + c.detail.replace(/\|/g, "\\|") + " |");
  lines.push("", failed.length ? failed.length + " failed" : "All OK" + (warned.length ? " (" + warned.length + " warning)" : ""));
  const md = lines.join("\n") + "\n";
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  process.stdout.write(md);
  process.exit(failed.length ? 1 : 0);
})();
