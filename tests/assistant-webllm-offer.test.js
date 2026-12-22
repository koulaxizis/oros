// TOOLS-1 (ΑΥΤ-1, Chris 2026-12-21): with no AI set up, the Assistant's
// welcome offers the free model on this device (WebLLM) where the browser
// has WebGPU, and offline the status bar offers it in place of an online
// service. The tap only picks the provider; the download stays the
// settings' own button. Strings in English, Greek and German.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const JS = read("assistant/assistant.js"), HTML = read("assistant/index.html"), DE = read("i18n/de/assistant.js");

test("the welcome and the offline bar offer the model on this device", () => {
  assert.match(HTML, /id="wel-webllm" data-i18n="wl.offer" hidden/);
  assert.match(JS, /var wlOffer = sys !== "none" && wlGpu\(\);/);
  assert.match(JS, /\$\("wel-webllm"\)\.addEventListener\("click", useWebllm\)/);
  assert.match(JS, /ob\.addEventListener\("click", useWebllm\)/);
  const fn = JS.slice(JS.indexOf("function useWebllm()"), JS.indexOf("function settingsDialog()"));
  assert.match(fn, /setSetting\(\{ prov: "webllm" \}\)/);
  assert.ok(!/wlEngine\(/.test(fn), "a tap never starts the download by itself");
});

test("strings in English, Greek and German", () => {
  ["wl.offer", "wl.offerHint", "wl.offline"].forEach((k) => {
    const n = JS.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " en+el");
    assert.ok(DE.includes('"' + k + '":'), k + " de");
  });
});
