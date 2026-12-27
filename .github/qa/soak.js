// orOS quality gate, Σ9 (Wave C of the 2026-12 study): does the shell
// hold on to memory while it stays open for a long time? CI only, never
// shipped. Follow-up of MEM-1 / MEM-SLOW (orOS USB grew to Chromium's
// 8 GiB limit while idle, 2026-12-20/21; the laptop kiosk rebuilt the
// app menu every minute, 2026-12-24).
//
// One Chromium, 1280 px, EN, offline, empty data, multitasking ON. The
// shell opens five apps (each stays alive in the background), then for
// --minutes (default 30) brings one of them to the front every
// --every seconds (default 20), in turn, and once a minute closes and
// reopens one, so frames are made and dropped all the time. Once a
// minute, after a forced garbage collection, it reads the JS heap of
// the page (all same-origin frames share it: Performance.getMetrics
// JSHeapUsedSize) and the DOM counters (documents, nodes, listeners:
// Memory.getDOMCounters).
//
// The baseline is the median of the samples of minutes 2-4 (all apps
// open, first-run caches filled); the end is the median of the last
// three. It fails when the end heap is more than max(64 MB, 30 %)
// above the baseline, or the documents grew by more than 5 (a closed
// frame that is never freed keeps its whole document). Every sample
// goes to --out and a table to the job summary.
//
// Usage: node .github/qa/soak.js [--minutes 30] [--every 20]
//                                [--apps notes,calendar,files,todo,settings] [--out file.json]
"use strict";

const fs = require("fs");
const QA = require("./smoke.js");

const MB = 1048576;
const HEAP_SLACK_BYTES = 64 * MB, HEAP_SLACK_PCT = 0.30, DOC_SLACK = 5;

function median(a) {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

// samples: [{ min, heap, docs, nodes, listeners }] → verdict (pure, node tests)
function judge(samples) {
  const base = samples.filter((s) => s.min >= 2 && s.min <= 4);
  const end = samples.slice(-3);
  if (base.length < 1 || end.length < 1 || samples[samples.length - 1].min < 6) {
    return { ok: true, short: true, why: "too short to judge (needs 6 minutes)" };
  }
  const b = { heap: median(base.map((s) => s.heap)), docs: median(base.map((s) => s.docs)), nodes: median(base.map((s) => s.nodes)) };
  const e = { heap: median(end.map((s) => s.heap)), docs: median(end.map((s) => s.docs)), nodes: median(end.map((s) => s.nodes)) };
  const heapRoom = Math.max(HEAP_SLACK_BYTES, b.heap * HEAP_SLACK_PCT);
  const why = [];
  if (e.heap - b.heap > heapRoom) why.push("JS heap grew " + ((e.heap - b.heap) / MB).toFixed(0) + " MB (" + (b.heap / MB).toFixed(0) + " → " + (e.heap / MB).toFixed(0) + " MB, room " + (heapRoom / MB).toFixed(0) + " MB)");
  if (e.docs - b.docs > DOC_SLACK) why.push("documents grew from " + b.docs + " to " + e.docs + " (closed frames kept alive?)");
  return { ok: !why.length, base: b, end: e, why: why.join("; ") };
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const minutes = Math.max(1, +arg("--minutes", 30) || 30);
  const every = Math.max(5, +arg("--every", 20) || 20);
  const ids = String(arg("--apps", "notes,calendar,files,todo,settings")).split(",").filter(Boolean);
  const outFile = arg("--out", null);
  process.env.OROS_MULTITASK = "1";

  const { chromium } = QA.loadPlaywright();
  const srv = await QA.serve();
  const base = "http://127.0.0.1:" + srv.address().port;
  const browser = await chromium.launch(QA.launchOptions());
  const ctx = await QA.newContext(browser, 1280, "en");
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  await page.goto(base + "/index.html", { waitUntil: "load" });
  await page.waitForFunction(() => window.__orosOpenApp, null, { timeout: 30000 });
  await page.waitForTimeout(3000);

  const open = (id) => page.evaluate((x) => { try { window.__orosOpenApp(x); return true; } catch (e) { return false; } }, id);
  const close = (id) => page.evaluate((x) => { try { return !!(window.orosMonitor && window.orosMonitor.close(x)); } catch (e) { return false; } }, id);
  for (const id of ids) { await open(id); await page.waitForTimeout(4000); }

  const samples = [];
  async function sample(min) {
    await cdp.send("HeapProfiler.collectGarbage");
    await page.waitForTimeout(1000);
    const m = await cdp.send("Performance.getMetrics");
    const heap = (m.metrics.find((x) => x.name === "JSHeapUsedSize") || {}).value || 0;
    const dc = await cdp.send("Memory.getDOMCounters");
    const s = { min, heap, docs: dc.documents, nodes: dc.nodes, listeners: dc.jsEventListeners };
    samples.push(s);
    console.log("min " + min + ": heap " + (heap / MB).toFixed(1) + " MB, documents " + s.docs + ", nodes " + s.nodes + ", listeners " + s.listeners);
  }

  const t0 = Date.now();
  let k = 0, nextMin = 1;
  await sample(0);
  while (Date.now() - t0 < minutes * 60000) {
    await open(ids[k % ids.length]);
    k++;
    await page.waitForTimeout(every * 1000);
    const min = Math.floor((Date.now() - t0) / 60000);
    if (min >= nextMin) {
      const id = ids[min % ids.length];
      if (await close(id)) { await page.waitForTimeout(1500); await open(id); }
      await sample(min);
      nextMin = min + 1;
    }
  }
  await browser.close();
  srv.close();

  const v = judge(samples);
  let md = "### Shell memory over " + minutes + " min with " + ids.length + " apps (Σ9)\n\n";
  md += v.short ? "Too short to judge.\n" : (v.ok ? "✅ No growth beyond the room.\n" : "❌ " + v.why + "\n");
  md += "\n| min | JS heap MB | documents | nodes | listeners |\n|---|---|---|---|---|\n";
  samples.forEach((s) => { md += "| " + s.min + " | " + (s.heap / MB).toFixed(1) + " | " + s.docs + " | " + s.nodes + " | " + s.listeners + " |\n"; });
  if (errors.length) md += "\nPage errors (" + errors.length + "): " + errors.slice(0, 5).join(" · ") + "\n";
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  else process.stdout.write(md);
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ minutes, every, apps: ids, samples, verdict: v, errors }, null, 1));
  if (!v.ok) { console.log("::error title=Shell memory (Σ9)::" + v.why); process.exitCode = 1; }
}

if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { judge, median, HEAP_SLACK_BYTES, HEAP_SLACK_PCT, DOC_SLACK };
