// WL-RM (Chris 2026-12-27): "removed the local model three times, each
// time it shows as downloaded and active again". WebLLM's own delete
// fetches tensor-cache.json to learn the shard names and leaves it in
// Cache Storage, and the Assistant took any file of the model's folder
// as "the model is here". Now only a weight shard counts, the removal
// sweeps what the library leaves, and a removed chosen model hands over
// to the next assistant set up on this device.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const A = require(path.join(ROOT, "assistant/core.js"));

const M = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
const base = "https://huggingface.co/mlc-ai/" + M + "/resolve/main/";

test("only a weight shard says the model is on this device", () => {
  assert.equal(A.webllmHas([base + "tensor-cache.json"], M), false, "the file WebLLM's delete leaves behind");
  assert.equal(A.webllmHas([base + "tensor-cache.json", base + "tokenizer.json"], M), false);
  assert.equal(A.webllmHas([base + "params_shard_0.bin"], M), true);
  assert.equal(A.webllmHas([base.replace(M, "Qwen3.5-2B-q4f16_1-MLC") + "params_shard_0.bin"], M), false, "another model");
  assert.equal(A.webllmHas([], M), false);
  assert.equal(A.webllmKeyOf(base + "tensor-cache.json", M), true);
  assert.equal(A.webllmKeyOf(base + "x.bin", ""), false);
});

test("the Assistant and Atelier check a shard, the removal sweeps the rest", () => {
  const JS = read("assistant/assistant.js"), AT = read("atelier/ai.js");
  const chk = JS.slice(JS.indexOf("function wlCheck("), JS.indexOf("function wlRemove("));
  assert.match(chk, /C\.webllmHas\(/);
  const rmf = JS.slice(JS.indexOf("function wlRemove("), JS.indexOf("function wlLib("));
  assert.match(rmf, /deleteModelAllInfoInCache\(model\)/);
  assert.match(rmf, /\["webllm\/model", "webllm\/config"\]/);
  assert.match(rmf, /C\.webllmKeyOf\(r\.url, model\)/);
  assert.match(rmf, /\.catch\(function \(e\) \{ libErr = e; \}\)/, "the sweep runs when the library's delete fails");
  const btn = JS.slice(JS.indexOf('var rm = button(t("wl.remove")'), JS.indexOf('rm.id = "as-wl-rm"'));
  assert.match(btn, /wlRemove\(m\)/);
  assert.match(btn, /data\.set\.prov !== "webllm"/);
  assert.match(btn, /setSetting\(\{ prov: next \}\)/);
  assert.ok(!/wlEngine\(/.test(btn), "removing never downloads");
  const ac = AT.slice(AT.indexOf("function wlCached("), AT.indexOf("function wlDrop("));
  assert.match(ac, /\\\.bin\(\\\?\|\$\)/);
});
