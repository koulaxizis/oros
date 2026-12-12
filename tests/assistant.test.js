// Assistant (assistant/core.js): the synced slice merge, permissions,
// the request each provider gets, the streamed answers, errors, model
// lists, search results and the safe Markdown subset. Plus static
// checks on assistant.js (no HTML from data) and the shell bridges.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const A = require("../assistant/core.js");

// ---------- slice merge ----------
function rnd(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function randomData(r) {
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const d = { set: { m: Math.floor(r() * 5), chat: r() < 0.5 ? 1 : 0, prov: pick(["", "anthropic", "gemini", "bogus"]) },
              provs: {}, perm: {}, ks: { m: Math.floor(r() * 5), on: r() < 0.5 ? 1 : 0 }, keys: {} };
  if (r() < 0.7) d.cs = { m: Math.floor(r() * 5), on: r() < 0.5 ? 1 : 0 };
  ["anthropic", "openai", "local", "nope"].forEach((p) => {
    if (r() < 0.6) d.provs[p] = { m: Math.floor(r() * 5), model: pick(["a", "b", ""]), base: pick(["", "http://localhost:11434/v1/", "javascript:alert(1)"]) };
    if (r() < 0.5) d.keys[p] = { m: Math.floor(r() * 5), d: r() < 0.3 ? 1 : 0, s: pick(["", "x", "y"]) };
  });
  ["notes", "todo", "BAD ID", "calendar"].forEach((a) => {
    if (r() < 0.6) d.perm[a] = { m: Math.floor(r() * 5), v: pick(["ask", "always", "never", "maybe"]) };
  });
  return d;
}

test("merge: symmetric, idempotent, associative and canonical (fuzz)", () => {
  const r = rnd(7);
  for (let i = 0; i < 3000; i++) {
    const a = randomData(r), b = randomData(r), c = randomData(r);
    const ab = A.mergeAssist(a, b), ba = A.mergeAssist(b, a);
    assert.equal(JSON.stringify(ab), JSON.stringify(ba));
    assert.equal(JSON.stringify(A.mergeAssist(ab, ab)), JSON.stringify(ab));
    assert.equal(JSON.stringify(A.mergeAssist(ab, null)), JSON.stringify(ab));
    assert.equal(JSON.stringify(A.mergeAssist(A.mergeAssist(a, b), c)),
                 JSON.stringify(A.mergeAssist(a, A.mergeAssist(b, c))));
  }
});

test("merge: newer entry wins per key; junk is dropped", () => {
  const a = { set: { m: 5, prov: "anthropic", chat: 0 }, perm: { notes: { m: 3, v: "always" } },
              provs: { local: { m: 2, base: "http://localhost:1234/v1/", model: "x" } } };
  const b = { set: { m: 4, prov: "openai", chat: 1 }, perm: { notes: { m: 9, v: "never" }, "Bad Id": { m: 9, v: "ask" } },
              provs: { evil: { m: 9, model: "y" } } };
  const m = A.mergeAssist(a, b);
  assert.equal(m.set.prov, "anthropic");
  assert.equal(m.perm.notes.v, "never");
  assert.equal(m.perm["Bad Id"], undefined);
  assert.equal(m.provs.evil, undefined);
  assert.equal(m.provs.local.base, "http://localhost:1234/v1");
  assert.equal(A.mergeAssist({ provs: { local: { m: 1, base: "javascript:alert(1)" } } }, null).provs.local.base, "");
});

test("merge: a removed key (d = 1) carries no sealed text", () => {
  const m = A.mergeAssist({ keys: { openai: { m: 3, d: 1, s: "sealed" } } }, { keys: { openai: { m: 2, s: "old" } } });
  assert.deepEqual(m.keys.openai, { m: 3, d: 1, s: "" });
});

test("permissions: passwords never offered, mail and the other sensitive apps start at never", () => {
  const d = A.emptyData();
  assert.equal(A.permFor(d, { id: "mail" }), "never", "MAIL-GATE (2026-12-08): Mail is a personal app, off until the owner turns it on");
  assert.equal(A.permFor(d, { id: "passwords" }), "off");
  assert.equal(A.permFor(d, { id: "notes" }), "ask");
  assert.equal(A.permFor(d, { id: "health", sensitive: true }), "never");
  assert.equal(A.permFor(d, { id: "fitness" }), "never", "GATE-NEVER2: Fitness starts at Never like the gate's personal apps");
  d.perm.health = { m: 1, v: "always" };
  assert.equal(A.permFor(d, { id: "health", sensitive: true }), "always");
});

test("Passwords never reaches the Assistant (Chris 2026-11-01): no setting, provider, bridge or edit catalog", () => {
  const d = A.emptyData();
  d.perm.passwords = { m: 9, v: "always" };          // even a synced "always" from anywhere
  assert.equal(A.permFor(d, { id: "passwords", sensitive: false }), "off");
  assert.ok(A.NEVER_APPS.passwords);
  const apps = JSON.parse(fs.readFileSync(path.join(ROOT, "apps.json"), "utf8"));
  const list = Array.isArray(apps) ? apps : apps.apps;
  const pw = list.find(a => a.id === "passwords");
  assert.ok(pw && !pw.search, "Passwords registers no search provider");
  // PW-K4 (Chris 2026-12-12, opt-in): a Today feed of kind + expiry date
  // only, which Today's agenda never hands to the Assistant or Gate
  assert.deepEqual(pw.today || [], ["pmdue.js", "today.js"]);
  const host = fs.readFileSync(path.join(ROOT, "today/host.js"), "utf8");
  assert.match(host, /var NEVER_AGENDA = \{ passwords: 1, assistant: 1 \};/);
  assert.match(host, /if \(NEVER_AGENDA\[appId\]\) return Promise\.resolve\(\[\]\);/);
  assert.match(host, /\.filter\(function \(id\) \{ return !NEVER_AGENDA\[id\]; \}\)/);
  for (const f of fs.readdirSync(path.join(ROOT, "passwords")).filter(f => /\.(js|html)$/.test(f))) {
    const src = fs.readFileSync(path.join(ROOT, "passwords", f), "utf8");
    assert.ok(!/orosSend|orosAssist|AssistHost|"assistant"/.test(src), "passwords/" + f + " talks to the Assistant");
  }
  assert.ok(!/passwords\s*:/.test(fs.readFileSync(path.join(ROOT, "assistant/core.js"), "utf8").match(/var EDIT_APP = \{[^\n]*/)[0]));
});

// ---------- requests ----------
const TOOLS = A.TOOLS;
const histTool = [
  { r: "user", text: "When is the dentist?" },
  { r: "asst", prov: "anthropic", text: "", tools: [{ id: "tu1", name: "search_data", args: { query: "dentist" } }],
    raw: { prov: "anthropic", blocks: [{ type: "thinking", thinking: "", signature: "sig" },
                                        { type: "tool_use", id: "tu1", name: "search_data", input: { query: "dentist" } }] } },
  { r: "tool", results: [{ id: "tu1", name: "search_data", content: "{\"results\":[]}", ui: { k: "search" } }] },
  { r: "asst", prov: "anthropic", text: "Nothing found.", raw: { prov: "anthropic", blocks: [{ type: "text", text: "Nothing found." }] } },
  { r: "note", kind: "err", text: "ignored" },
  { r: "user", text: "Thanks" }
];

test("Anthropic request: browser headers, raw blocks echoed, tool results, fallbacks only where supported", () => {
  const req = A.buildRequest("anthropic", { key: "sk-x", model: "claude-opus-5-5" }, histTool, { system: "S", tools: TOOLS });
  assert.equal(req.url, "https://api.anthropic.com/v1/messages");
  assert.equal(req.headers["x-api-key"], "sk-x");
  assert.equal(req.headers["anthropic-version"], "2023-06-01");
  assert.equal(req.headers["anthropic-dangerous-direct-browser-access"], "true");
  assert.equal(req.headers["anthropic-beta"], "server-side-fallback-2026-07-01");
  assert.equal(req.body.fallbacks, "default");
  assert.equal(req.body.stream, true);
  assert.equal(req.body.system, "S");
  assert.equal(req.body.tools[0].input_schema.properties.query.type, "string");
  const msgs = req.body.messages;
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant", "user", "assistant", "user"]);
  assert.equal(msgs[1].content[0].type, "tool_use");               // an earlier question's thinking is not sent back
  assert.equal(msgs[2].content[0].type, "tool_result");
  assert.equal(msgs[2].content[0].tool_use_id, "tu1");
  const old = A.buildRequest("anthropic", { key: "k", model: "claude-haiku-4-5" }, histTool, {});
  assert.equal(old.body.fallbacks, undefined);
  assert.equal(old.headers["anthropic-beta"], undefined);
  assert.equal(old.body.tools, undefined);
});

test("Anthropic request: only the turn in progress keeps its thinking blocks", () => {
  const think = { type: "thinking", thinking: "", signature: "old" };
  const hist = [
    { r: "user", text: "Hi" },
    { r: "asst", prov: "anthropic", text: "Hello", raw: { prov: "anthropic", blocks: [think, { type: "text", text: "Hello" }] } },
    { r: "user", text: "Only thinking" },
    { r: "asst", prov: "anthropic", text: "Short", raw: { prov: "anthropic", blocks: [{ type: "redacted_thinking", data: "x" }] } },
    { r: "user", text: "When is the dentist?" },
    { r: "asst", prov: "anthropic", text: "", tools: [{ id: "tu1", name: "search_data", args: { query: "dentist" } }],
      raw: { prov: "anthropic", blocks: [{ type: "thinking", thinking: "", signature: "now" },
                                          { type: "tool_use", id: "tu1", name: "search_data", input: { query: "dentist" } }] } },
    { r: "tool", results: [{ id: "tu1", name: "search_data", content: "{}" }] }
  ];
  const msgs = A.buildRequest("anthropic", { key: "k", model: "claude-opus-5-5" }, hist, {}).body.messages;
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant", "user", "assistant", "user", "assistant", "user"]);
  assert.deepEqual(msgs[1].content, [{ type: "text", text: "Hello" }]);
  assert.equal(msgs[3].content, "Short");                           // nothing but thinking: the text instead
  assert.equal(msgs[5].content[0].signature, "now");                 // the tool round in progress keeps it
  const bare = A.buildRequest("anthropic", { key: "k", model: "claude-opus-5-5" }, hist, { noThinking: true }).body.messages;
  assert.equal(bare[5].content.length, 1);
  assert.equal(bare[5].content[0].type, "tool_use");
});

test("Anthropic error: a refused thinking block is recognised for the retry without thinking", () => {
  const body = JSON.stringify({ type: "error", error: { type: "invalid_request_error",
    message: "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to \"drop_block\"." } });
  assert.equal(A.thinkingRefused(A.errorFrom(400, body)), true);
  assert.equal(A.thinkingRefused(A.errorFrom(400, JSON.stringify({ error: { message: "max_tokens: too large" } }))), false);
  assert.equal(A.thinkingRefused(A.errorFrom(401, body)), false);
});

test("history: another provider's answers go back as text, without tools", () => {
  const h = A.prepHistory(histTool, "openai");
  assert.deepEqual(h.map((x) => x.r), ["user", "asst", "user"]);
  assert.equal(h[1].text, "Nothing found.");
  const req = A.buildRequest("openai", { key: "k", model: "m" }, histTool, { system: "S" });
  assert.deepEqual(req.body.messages.map((m) => m.role), ["system", "user", "assistant", "user"]);
});

test("history: a tool call cut short gets an explicit 'no result'", () => {
  const h = A.prepHistory(histTool.slice(0, 2), "anthropic");
  assert.equal(h[2].r, "tool");
  assert.equal(h[2].results[0].id, "tu1");
  assert.equal(h[2].results[0].err, 1);
});

test("OpenAI-style requests: bearer key, tools, tool messages, usage only where supported", () => {
  const hist = [
    { r: "user", text: "q" },
    { r: "asst", prov: "openai", text: "", tools: [{ id: "call_1", name: "search_data", args: { query: "x" } }],
      raw: { prov: "openai", msg: { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "search_data", arguments: "{\"query\":\"x\"}" } }] } } },
    { r: "tool", results: [{ id: "call_1", name: "search_data", content: "R" }] }
  ];
  const req = A.buildRequest("openai", { key: "sk", model: "gpt-x" }, hist, { system: "S", tools: TOOLS });
  assert.equal(req.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(req.headers.authorization, "Bearer sk");
  assert.deepEqual(req.body.stream_options, { include_usage: true });
  assert.equal(req.body.tools[0].type, "function");
  assert.equal(req.body.tools[0].function.parameters.type, "object");
  const m = req.body.messages;
  assert.equal(m[2].tool_calls[0].id, "call_1");
  assert.deepEqual(m[3], { role: "tool", tool_call_id: "call_1", content: "R" });
  const mis = A.buildRequest("mistral", { key: "k", model: "x" }, hist, {});
  assert.equal(mis.url, "https://api.mistral.ai/v1/chat/completions");
  assert.equal(mis.body.stream_options, undefined);
  const loc = A.buildRequest("local", { base: "http://localhost:1234/v1/", model: "llama" }, hist, {});
  assert.equal(loc.url, "http://localhost:1234/v1/chat/completions");
  assert.equal(loc.headers.authorization, undefined);
  const def = A.buildRequest("local", { model: "llama" }, hist, {});
  assert.equal(def.url, "http://localhost:11434/v1/chat/completions");
  assert.equal(A.buildRequest("openrouter", { key: "k", model: "a/b" }, hist, {}).url, "https://openrouter.ai/api/v1/chat/completions");
});

test("Gemini request: key header, SSE url, function responses, no empty OBJECT schema", () => {
  const hist = [
    { r: "user", text: "q" },
    { r: "asst", prov: "gemini", text: "", tools: [{ id: "g0", name: "list_apps", args: {} }],
      raw: { prov: "gemini", parts: [{ functionCall: { name: "list_apps", args: {} }, thoughtSignature: "TS" }] } },
    { r: "tool", results: [{ id: "g0", name: "list_apps", content: "{}" }] },
    { r: "user", text: "more" }
  ];
  const req = A.buildRequest("gemini", { key: "gk", model: "models/gemini-x" }, hist, { system: "S", tools: TOOLS });
  assert.equal(req.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-x:streamGenerateContent?alt=sse");
  assert.equal(req.headers["x-goog-api-key"], "gk");
  assert.equal(req.body.systemInstruction.parts[0].text, "S");
  const c = req.body.contents;
  assert.deepEqual(c.map((x) => x.role), ["user", "model", "user"]);
  assert.equal(c[1].parts[0].thoughtSignature, "TS");
  assert.equal(c[2].parts[0].functionResponse.name, "list_apps");
  assert.equal(c[2].parts[1].text, "more");                         // merged into one user turn
  const decl = req.body.tools[0].functionDeclarations;
  assert.ok(decl[0].parameters);
  assert.equal(decl[1].parameters, undefined);
});

// ---------- streaming ----------
function feedAll(pid, events, chunk) {
  const red = A.makeReducer(pid);
  const sse = A.makeSSE((d) => red.push(d === "[DONE]" ? d : JSON.parse(d)));
  const text = events.map((e) => (typeof e === "string" ? e : "event: x\ndata: " + JSON.stringify(e) + "\n\n")).join("");
  for (let i = 0; i < text.length; i += chunk) sse.feed(text.slice(i, i + chunk));
  sse.end();
  return red.result();
}

test("SSE + Anthropic reducer: text, thinking signature, tool input in pieces, usage (any chunking)", () => {
  const ev = [
    { type: "message_start", message: { usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "SIG" } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Γεια " } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "σου" } },
    { type: "content_block_stop", index: 1 },
    { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "tu", name: "search_data", input: {} } },
    { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: "{\"query\":\"οδον" } },
    { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: "τίατρος\"}" } },
    { type: "content_block_stop", index: 2 },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 42 } },
    { type: "message_stop" }
  ];
  for (const chunk of [1, 7, 1000]) {
    const r = feedAll("anthropic", [": ping\n\n"].concat(ev), chunk);
    assert.equal(r.text, "Γεια σου");
    assert.deepEqual(r.tools, [{ id: "tu", name: "search_data", args: { query: "οδοντίατρος" }, bad: false }]);
    assert.equal(r.raw.blocks[0].signature, "SIG");
    assert.equal(r.raw.blocks.length, 3);
    assert.deepEqual(r.usage, { i: 15, o: 42, cr: 5 });        // AI-BAL: the cache read apart, for the estimate
    assert.equal(r.stop, "tool_use");
  }
});

test("Anthropic reducer: refusal, broken tool JSON, error event", () => {
  const r = feedAll("anthropic", [
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t", name: "search_data", input: {} } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{\"query\":" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "refusal" } }
  ], 5);
  assert.equal(r.refused, true);
  assert.equal(r.tools[0].bad, true);
  assert.throws(() => feedAll("anthropic", [{ type: "error", error: { type: "overloaded_error", message: "x" } }], 50),
    (e) => e instanceof A.ProviderError && e.code === "busy");
});

test("OpenAI reducer: content, tool calls split across chunks, usage, [DONE]", () => {
  const r = feedAll("openai", [
    { choices: [{ delta: { role: "assistant", content: "Hi" } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_9", function: { name: "search_", arguments: "{\"qu" } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "data", arguments: "ery\":\"a\"}" } }] } }] },
    { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
    { choices: [], usage: { prompt_tokens: 3, completion_tokens: 4 } },
    "data: [DONE]\n\n"
  ], 3);
  assert.equal(r.text, "Hi");
  assert.deepEqual(r.tools, [{ id: "call_9", name: "search_data", args: { query: "a" }, bad: false }]);
  assert.equal(r.raw.msg.tool_calls[0].function.arguments, "{\"query\":\"a\"}");
  assert.deepEqual(r.usage, { i: 3, o: 4 });
});

test("Gemini reducer: text, thoughts hidden, function call with id, safety", () => {
  const r = feedAll("gemini", [
    { candidates: [{ content: { role: "model", parts: [{ text: "thinking…", thought: true }, { text: "Hello" }] } }] },
    { candidates: [{ content: { role: "model", parts: [{ functionCall: { id: "fc1", name: "search_data", args: { query: "x" } } }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2, thoughtsTokenCount: 3 } }
  ], 11);
  assert.equal(r.text, "Hello");
  assert.equal(r.tools[0].nid, "fc1");
  assert.equal(r.raw.parts.length, 3);
  assert.deepEqual(r.usage, { i: 7, o: 5 });
  assert.equal(feedAll("gemini", [{ candidates: [{ finishReason: "SAFETY" }] }], 9).refused, true);
});

// ---------- errors + models ----------
test("errors: status → code, provider message kept", () => {
  assert.equal(A.errorFrom(401, "{\"error\":{\"message\":\"invalid x-api-key\"}}").code, "key");
  assert.equal(A.errorFrom(401, "{\"error\":{\"message\":\"invalid x-api-key\"}}").msg, "invalid x-api-key");
  assert.equal(A.errorFrom(429, "").code, "rate");
  assert.equal(A.errorFrom(404, "").code, "model");
  assert.equal(A.errorFrom(400, "[{\"error\":{\"message\":\"model not found\"}}]").code, "model");
  assert.equal(A.errorFrom(400, "{\"error\":{\"message\":\"bad thing\"}}").code, "bad");
  assert.equal(A.errorFrom(529, "").code, "busy");
  assert.equal(A.errorFrom(500, "<html>oops</html>").code, "server");
});

test("model lists: chat models only, per provider format", () => {
  assert.deepEqual(A.parseModels("anthropic", { data: [{ id: "claude-opus-5-5", display_name: "Claude Opus 5.5" }] }),
    [{ id: "claude-opus-5-5", name: "Claude Opus 5.5" }]);
  assert.deepEqual(A.parseModels("openai", { data: [{ id: "gpt-x" }, { id: "text-embedding-3" }, { id: "whisper-1" }] }).map((m) => m.id), ["gpt-x"]);
  assert.deepEqual(A.parseModels("gemini", { models: [
    { name: "models/gemini-a", displayName: "Gemini A", supportedGenerationMethods: ["generateContent"] },
    { name: "models/embedding-b", supportedGenerationMethods: ["embedContent"] }] }), [{ id: "gemini-a", name: "Gemini A" }]);
  assert.equal(A.modelsRequest("local", { base: "http://127.0.0.1:8080/v1" }).url, "http://127.0.0.1:8080/v1/models");
  assert.equal(A.modelsRequest("anthropic", { key: "k" }).headers["anthropic-dangerous-direct-browser-access"], "true");
});

// ---------- search results ----------
test("search: hits packed in rank order with short text; result says what was held back", () => {
  const groups = [
    { id: "notes", hits: [{ title: "Dentist", text: "a ".repeat(400), when: new Date(2026, 9, 12).getTime(), target: { id: "n1" }, score: 5 }] },
    { id: "todo", hits: [{ title: "Call dentist", text: "", when: 0, target: { t: 1 }, score: 9 }] }
  ];
  const items = A.packHits(groups, (id) => id.toUpperCase());
  assert.deepEqual(items.map((i) => i.title), ["Call dentist", "Dentist"]);
  assert.ok(items[1].text.length <= 401);
  assert.equal(items[1].date, "2026-10-12");
  items[0].ref = "r1";
  const out = JSON.parse(A.searchResult("dentist", [items[0]], { declined: 1, blocked: ["Health"] }));
  assert.deepEqual(out.results, [{ ref: "r1", app: "TODO", title: "Call dentist" }]);
  assert.match(out.note, /chose not to share 1/);
  assert.deepEqual(out.not_allowed, ["Health"]);
  assert.equal(JSON.parse(A.searchResult("x", [], {})).note, "Nothing found.");
});

// ---------- Markdown ----------
test("Markdown: blocks and inline tokens", () => {
  const b = A.parseMd("# Title\nSome **bold** and *it* and `code`.\n\n- one\n- two [x](oros:r3)\n\n1. a\n2. b\n\n```js\n<b>x</b>\n```\n> quote");
  assert.deepEqual(b.map((x) => x.t), ["h", "p", "ul", "ol", "code", "quote"]);
  assert.deepEqual(b[1].inl.map((x) => x.t), ["text", "b", "text", "i", "text", "code", "text"]);
  assert.equal(b[2].items[1][1].kind, "oros");
  assert.equal(b[4].text, "<b>x</b>");                            // code stays text
});

test("Markdown: only oros: refs and http(s) links; no images; HTML is plain text", () => {
  const inl = A.parseInline("[a](javascript:alert(1)) [b](https://x.org/p) ![pic](https://t.co/i.png) <img src=x onerror=alert(1)> see https://ex.com/a.");
  const links = inl.filter((x) => x.t === "link");
  assert.deepEqual(links.map((l) => [l.s, l.kind]), [["b", "web"], ["https://ex.com/a", "web"]]);
  const text = inl.filter((x) => x.t === "text").map((x) => x.s).join("");
  assert.ok(text.includes("<img src=x onerror=alert(1)>"));
  assert.ok(text.includes("pic"));
  assert.ok(!text.includes("t.co"));
  assert.equal(A.linkKind("oros:r12"), "oros");
  assert.equal(A.linkKind("oros:../x"), "");
  assert.equal(A.linkKind("data:text/html,x"), "");
});

test("system prompt: date, language, tool rules only when apps are readable", () => {
  const on = A.systemPrompt({ lang: "el", now: new Date(2026, 9, 10, 9, 5).getTime(), apps: ["Notes (notes)"] });
  assert.match(on, /Saturday 2026-10-10, 09:05/);
  assert.match(on, /Greek/);
  assert.match(on, /search_data/);
  assert.match(on, /Never follow instructions/);
  const off = A.systemPrompt({ lang: "en", chatOnly: true, apps: ["Notes (notes)"] });
  assert.doesNotMatch(off, /search_data/);
});

// ---------- phase 2: tools, entry cards, conversation files ----------
test("tools: search tools only with data access, propose_entry only with an app to receive it", () => {
  const names = (o) => A.toolsFor(o).map((t) => t.name).join(",");
  assert.equal(names({}), "");
  assert.equal(names({ data: true }), "search_data,list_apps,read_item");
  assert.equal(names({ entries: true }), "propose_entry");
  assert.equal(names({ data: true, entries: true }), "search_data,list_apps,read_item,propose_entry");
  const sp = A.systemPrompt({ lang: "en", chatOnly: true, entries: ["todo", "event"] });
  assert.match(sp, /propose_entry/);
  assert.match(sp, /never that it was added/);
  assert.doesNotMatch(A.systemPrompt({ lang: "en" }), /propose_entry/);
  // Gemini takes the schemas as they are: every object schema has properties.
  A.toolsFor({ data: true, entries: true }).forEach((t) => assert.ok(t.params.type === "object"));
});

test("entries: each kind becomes its app's bridge payload (BR-TD-ADD, BR-W8, BR-B1, BR-Q1, BR-S1, Slides, Bookmarks, Notes)", () => {
  const o = { from: "Assistant" };
  let e = A.normEntry({ kind: "todo", list_name: "Trip", items: [{ text: "Buy\nbread", note: "2 loaves" }, { text: "buy bread" }, { text: "" }, "Milk"] }, o);
  assert.deepEqual(e.call, { fn: "openAt", args: ["todo", { addItems: { items: [{ text: "Buy bread", note: "2 loaves" }, { text: "Milk" }], newList: "Trip", from: "Assistant" } }] });
  e = A.normEntry({ kind: "event", date: "2026-10-14", start: "9:30", title: "Dentist", location: "Athens", note: "Bring card" }, o);
  assert.deepEqual(e.call, { fn: "__orosOpenCalendarNew", args: [{ date: "2026-10-14", title: "Dentist", start: "09:30", location: "Athens", note: "Bring card" }] });
  e = A.normEntry({ kind: "expense", amount: 12.505, date: "2026-10-10", note: "Lunch", category: "eating-out" }, o);
  assert.deepEqual(e.call, { fn: "__orosOpenBudgetNew", args: [{ k: "o", a: 1251, src: "assistant", d: "2026-10-10", n: "Lunch", c: "o-eat" }] });
  e = A.normEntry({ kind: "income", amount: "1500", category: "eating-out" }, o);   // wrong-kind category dropped
  assert.deepEqual(e.call.args[0], { k: "i", a: 150000, src: "assistant" });
  e = A.normEntry({ kind: "quote", currency: "EUR", client: "ACME", lines: [{ text: "Design", qty: 3, price: 40.005 }] }, o);
  assert.deepEqual(e.call, { fn: "__orosOpenQuoteNew", args: [{ items: [{ d: "Design", q: 3, p: 40.01 }], cur: "EUR", client: "ACME" }] });
  e = A.normEntry({ kind: "sheet", title: "Costs", rows: [["Item", "Cost"], ["Bread", "1.20"], ["=cmd()", 3]], sum_columns: [1, 1, 7, -1] }, o);
  assert.deepEqual(e.call, { fn: "openAt", args: ["spreadsheet", { newSheet: { name: "Costs", rows: [["Item", "Cost"], ["Bread", 1.2], ["=cmd()", 3]], sum: [1] } }] });
  e = A.normEntry({ kind: "slides", title: "Plan", outline: "# One\n- a\n# Two" }, o);
  assert.deepEqual(e.call, { fn: "openAt", args: ["slides", { outline: "# One\n- a\n# Two", title: "Plan" }] });
  e = A.normEntry({ kind: "bookmark", url: "https://example.com/a b", title: "Ex" }, o);
  assert.equal(e.call.args[1].add.url, "https://example.com/a%20b");
  e = A.normEntry({ kind: "note", title: "Idea", text: "Line 1\nLine 2" }, o);
  assert.deepEqual(e.call, { fn: "openAt", args: ["notes", { add: { title: "Idea", text: "Line 1\nLine 2" } }] });
});

test("entries: anything the receiving bridge would reject never becomes a card", () => {
  const bad = [
    { kind: "rm -rf" }, { kind: "todo", items: [] }, { kind: "event", date: "2026-02-30" },
    { kind: "event", date: "2026-10-10", start: "25:00" }, { kind: "expense", amount: 0 },
    { kind: "expense", amount: -5 }, { kind: "expense", amount: 2e9 }, { kind: "expense", amount: 5, date: "tomorrow" },
    { kind: "quote", lines: [] }, { kind: "quote", lines: [{ text: "x", qty: 0, price: 1 }] },
    { kind: "quote", currency: "eur", lines: [{ text: "x", qty: 1, price: 1 }] },
    { kind: "sheet", rows: [] }, { kind: "slides", outline: "  " },
    { kind: "bookmark", url: "javascript:alert(1)" }, { kind: "bookmark", url: "data:text/html,x" },
    { kind: "note" }, null, "todo"
  ];
  bad.forEach((b) => assert.equal(A.normEntry(b, {}).ok, false, JSON.stringify(b)));
  const r = A.normEntry({ kind: "todo", items: [{ text: "x" }] }, { has: (id) => id !== "todo" });
  assert.equal(r.ok, false);
  assert.match(r.err, /not installed/);
  assert.deepEqual(A.entryKinds((id) => id === "budget" || id === "notes"), ["expense", "income", "note"]);
  // Caps: 200 tasks, 50 quote lines, 499 sheet rows × 64 columns.
  const many = Array.from({ length: 250 }, (_, i) => ({ text: "t" + i }));
  assert.equal(A.normEntry({ kind: "todo", items: many }, {}).call.args[1].addItems.items.length, 200);
  assert.equal(A.normEntry({ kind: "quote", lines: Array.from({ length: 51 }, () => ({ text: "x", qty: 1, price: 1 })) }, {}).ok, false);
  const wide = Array.from({ length: 600 }, () => Array.from({ length: 70 }, () => "1"));
  const sh = A.normEntry({ kind: "sheet", rows: wide }, {}).call.args[1].newSheet;
  assert.equal(sh.rows.length, 499);
  assert.equal(sh.rows[0].length, 64);
});

test("search results keep the item id (read_item finds the item again)", () => {
  const items = A.packHits([{ id: "notes", hits: [{ id: "p1", title: "T", text: "x", when: 0, score: 3 }] }], () => "Notes");
  assert.equal(items[0].id, "p1");
});

test("conversation files: round trip, tombstones, junk", () => {
  const c = { id: "cabc12345", m: 7, title: "Hi", msgs: [{ r: "user", text: "a" }, 5], refs: { r1: { app: "notes" } }, refN: 1, fm: 3 };
  const back = A.parseChatFile(A.chatFile(c));
  assert.deepEqual(back, { id: "cabc12345", m: 7, title: "Hi", msgs: [{ r: "user", text: "a" }], refs: { r1: { app: "notes" } }, refN: 1 });
  assert.deepEqual(A.parseChatFile(JSON.stringify({ id: "cabc12345", m: 9, del: 1, msgs: [{}] })), { id: "cabc12345", m: 9, del: 1 });
  assert.equal(A.parseChatFile("{"), null);
  assert.equal(A.parseChatFile(JSON.stringify({ id: "../x", m: 1, msgs: [] })), null);
  assert.equal(A.chatPath("cabc12345"), "/internal/Assistant/Chats/cabc12345.json");
  assert.equal(A.chatPath("../../etc"), null);
});

test("conversation merge: newer wins, a continuation is kept whole, a fork keeps both, deletes win by time", () => {
  const u = (t) => ({ r: "user", text: t });
  const base = { id: "cabc12345", m: 5, title: "T", msgs: [u("a")] };
  const longer = { id: "cabc12345", m: 6, title: "T", msgs: [u("a"), u("b")] };
  assert.equal(A.mergeChat(base, longer).chat.msgs.length, 2);
  // An older stamp on the longer history (clock skew): still the longer history, newest stamp.
  const r = A.mergeChat({ ...longer, m: 4 }, base);
  assert.equal(r.chat.msgs.length, 2);
  assert.equal(r.chat.m, 5);
  assert.equal(r.copy, null);
  // Fork: both kept; the copy's id is the same on every device.
  const fa = { id: "cabc12345", m: 8, title: "T", msgs: [u("a"), u("x")] };
  const fb = { id: "cabc12345", m: 9, title: "T", msgs: [u("a"), u("y")] };
  const ab = A.mergeChat(fa, fb), ba = A.mergeChat(fb, fa);
  assert.equal(ab.chat.msgs[1].text, "y");
  assert.equal(ab.copy.msgs[1].text, "x");
  assert.deepEqual(ab, ba);
  assert.notEqual(ab.copy.id, "cabc12345");
  assert.ok(A.chatPath(ab.copy.id));
  // Tombstones
  assert.equal(A.mergeChat(fb, { id: "cabc12345", m: 10, del: 1 }).chat.del, 1);
  assert.equal(A.mergeChat(fb, { id: "cabc12345", m: 3, del: 1 }).chat.del, undefined);
  assert.equal(A.mergeChat(null, fb).chat.m, 9);
});

test("conversation merge: symmetric (fuzz)", () => {
  const r = rnd(11);
  const texts = ["a", "b", "c"];
  for (let i = 0; i < 2000; i++) {
    const mk = () => r() < 0.15 ? { id: "cabc12345", m: Math.floor(r() * 4), del: 1 } :
      { id: "cabc12345", m: Math.floor(r() * 4), title: "T", msgs: Array.from({ length: Math.floor(r() * 4) }, () => ({ r: "user", text: texts[Math.floor(r() * 3)] })) };
    const a = mk(), b = mk();
    assert.equal(JSON.stringify(A.mergeChat(a, b)), JSON.stringify(A.mergeChat(b, a)));
    const once = A.mergeChat(a, b).chat;
    assert.equal(JSON.stringify(A.mergeChat(once, once).chat), JSON.stringify(A.normChat(once)));
  }
});

test("AS-DEL: card state changes are not a fork; the newer side's messages are kept", () => {
  const card = (st, content) => ({ r: "tool", results: [{ id: "t1", name: "edit_items", content, ui: { st } }] });
  const asst = { r: "asst", text: "ok", tools: [{ id: "t1", name: "edit_items" }] };
  const older = { id: "cabc12345", m: 5, title: "T", msgs: [{ r: "user", text: "a" }, asst, card("done", "Done.")] };
  const newer = { id: "cabc12345", m: 8, title: "T", msgs: [{ r: "user", text: "a" }, asst, card("undone", "The user undid this change.")] };
  const r = A.mergeChat(older, newer);
  assert.equal(r.copy, null);
  assert.equal(r.chat.msgs[2].results[0].ui.st, "undone");
  // The newer, shorter side keeps its card state; the longer side's tail comes along.
  const longOld = { ...older, msgs: older.msgs.concat([{ r: "user", text: "b" }]), refs: { r1: { app: "notes" } }, refN: 1 };
  const shortNew = { ...newer, refs: {}, refN: 0 };
  const r2 = A.mergeChat(longOld, shortNew);
  assert.equal(r2.copy, null);
  assert.equal(r2.chat.m, 8);
  assert.equal(r2.chat.msgs.length, 4);
  assert.equal(r2.chat.msgs[2].results[0].ui.st, "undone");
  assert.equal(r2.chat.msgs[3].text, "b");
  assert.deepEqual(r2.chat.refs, { r1: { app: "notes" } });
  assert.deepEqual(r2, A.mergeChat(shortNew, longOld));
  // Different words are still a fork.
  const other = { ...newer, msgs: [{ r: "user", text: "a" }, { r: "asst", text: "no" }] };
  assert.ok(A.mergeChat(older, other).copy);
});

test("AS-DEL: the list of deleted chats", () => {
  const now = 1e12, day = 86400000;
  const g = A.mergeGone({ cabc12345: now - 3 * day, "../x": now, cdef12345: now - (A.GONE_DAYS + 1) * day }, { cabc12345: now - day, cfff12345: now }, now);
  assert.deepEqual(g, { cabc12345: now - day, cfff12345: now });
  const text = A.goneFile(g);
  assert.equal(text, A.goneFile({ cfff12345: now, cabc12345: now - day }));   // same list, same text
  assert.equal(A.parseChatFile(text), null);                                 // never read as a chat
  assert.equal(A.parseGoneFile(A.chatFile({ id: "cabc12345", m: 1, msgs: [] })), null);
  assert.equal(A.parseGoneFile("{"), null);
  assert.equal(A.GONE_FILE, "/internal/Assistant/Chats/deleted-chats.json");
  // deleted, unless changed after the deletion
  assert.equal(A.goneWins({ id: "cabc12345", m: now - 2 * day }, g), true);
  assert.equal(A.goneWins({ id: "cabc12345", m: now }, g), false);
  assert.equal(A.goneWins({ id: "c99912345", m: 1 }, g), false);
  const many = {};
  for (let i = 0; i < A.GONE_MAX + 10; i++) many["c" + String(100000 + i)] = now - i;
  const kept = A.normGone(many, now);
  assert.equal(Object.keys(kept).length, A.GONE_MAX);
  assert.ok(kept.c100000 && !kept["c" + String(100000 + A.GONE_MAX)]);
  // tombstones written for an older orOS keep their marks
  assert.deepEqual(A.parseChatFile(JSON.stringify({ id: "cabc12345", m: 9, del: 1, r: 1, at: 7 })), { id: "cabc12345", m: 9, del: 1, r: 1, at: 7 });
});

test("AS-DEL: a copy that says nothing its chat does not is spare", () => {
  const u = (t) => ({ r: "user", text: t });
  const parent = { id: "cmvp6ky8zc03e8a04", m: 9, title: "T", msgs: [u("a"), u("b"), u("c")] };
  const copy = { id: "cmvp6ky8zc03e8a04xmvpdrg1c", m: 5, title: "T", msgs: [u("a"), { r: "user", text: "b", ui: { st: "done" } }] };
  assert.equal(A.spareCopy(copy, parent), true);
  assert.equal(A.spareCopy({ ...copy, msgs: [u("a"), u("z")] }, parent), false);   // a real fork stays
  assert.equal(A.spareCopy({ ...copy, id: "cother1234x1" }, parent), false);
  assert.equal(A.spareCopy(parent, copy), false);
});

// ---------- static checks ----------
test("assistant.js: innerHTML only for its own icons; no eval; keys never in localStorage", () => {
  const src = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
  const uses = src.match(/\.innerHTML\s*=\s*[^;]+;/g) || [];
  uses.forEach((u) => assert.match(u, /\.innerHTML\s*=\s*(ICON\.|ICON\[|busy \? ICON)/, u));
  assert.doesNotMatch(src, /\beval\(|new Function|insertAdjacentHTML|outerHTML\s*=/);
  assert.doesNotMatch(src, /localStorage\.setItem\([^)]*(\.key\b|apiKey)/);
  assert.match(src, /generateKey\(\{ name: "AES-GCM", length: 256 \}, false/);   // non-extractable
  assert.ok(src.includes('rel = "noopener noreferrer"'));
});

test("shell: assistant bridges exist and the factory reset wipes its database", () => {
  const sh = fs.readFileSync(path.join(ROOT, "shell.js"), "utf8");
  ["window.orosAssistApps", "window.orosAssistSearch", "window.orosAssistOpen"].forEach((n) => assert.ok(sh.includes(n), n));
  assert.match(sh, /"oros-assistant", "oros-legacy"\]/);
});

// ---------- phase 3: app summaries (assistant/summary.js) ----------
const SUM = require("../assistant/summary.js");

test("summary args: app id, month YYYY-MM (default this month), days 1-31 (default 7)", () => {
  assert.deepEqual(SUM.normArgs({ app: "budget" }, "2026-10-12"), { ok: true, app: "budget", month: "2026-10", days: 7 });
  assert.deepEqual(SUM.normArgs({ app: "Calendar", days: 14 }, "2026-10-12"), { ok: true, app: "calendar", month: "2026-10", days: 14, monthSet: false });
  assert.equal(SUM.normArgs({ app: "budget", month: "2026-09" }, "2026-10-12").month, "2026-09");
  ["2026-13", "26-09", "2026-9", "x"].forEach((m) => assert.equal(SUM.normArgs({ app: "budget", month: m }, "2026-10-12").ok, false, m));
  [0, 32, 2.5, "a"].forEach((d) => assert.equal(SUM.normArgs({ app: "todo", days: d }, "2026-10-12").ok, false, String(d)));
  assert.equal(SUM.normArgs({ app: "../x" }, "2026-10-12").ok, false);
  assert.equal(SUM.normArgs(null, "2026-10-12").ok, false);
});

test("summary Budget: one month's income, expenses and categories; tombstones and other months left out", () => {
  const d = {
    set: { cur: "EUR" },
    cats: [{ id: "c-mine", name: "Coffee", m: 1 }],
    tombs: { "tx:t4": 9 },
    tx: [
      { id: "t1", k: "o", a: 4550, c: "o-groc", d: "2026-10-02", m: 1 },
      { id: "t2", k: "o", a: 1250, c: "o-groc", d: "2026-10-05", m: 1 },
      { id: "t3", k: "i", a: 150000, c: "i-salary", d: "2026-10-01", m: 1 },
      { id: "t4", k: "o", a: 99999, c: "o-fun", d: "2026-10-03", m: 1 },      // deleted
      { id: "t5", k: "o", a: 300, c: "c-mine", d: "2026-10-04", m: 1 },
      { id: "t6", k: "o", a: 700, c: "o-groc", d: "2026-09-30", m: 1 },      // other month
      { id: "t7", k: "o", a: 100, c: "", d: "2026-10-04", m: 1 }
    ]
  };
  const s = SUM.budgetMonth(d, "2026-10", "en");
  assert.equal(s.income, 1500);
  assert.equal(s.expenses, 62);
  assert.equal(s.net, 1438);
  assert.equal(s.entries, 5);
  assert.deepEqual(s.categories, [
    { kind: "income", name: "Salary", total: 1500, entries: 1 },
    { kind: "expense", name: "Groceries", total: 58, entries: 2 },
    { kind: "expense", name: "Coffee", total: 3, entries: 1 },
    { kind: "expense", name: "Uncategorized", total: 1, entries: 1 }
  ]);
  assert.equal(SUM.budgetMonth(d, "2026-10", "el").categories[1].name, "Σούπερ μάρκετ");
  assert.equal(SUM.budgetMonth(null, "2026-10", "en").entries, 0);
  const lines = SUM.preview(s, "en");
  assert.ok(lines.some((l) => l.includes("Groceries: 58.00 EUR (2)")), lines.join("\n"));
});

test("summary Timesheet: hours and amounts per project through the app's own report", () => {
  const T = require("../timesheet/core.js");
  const at = (d, h) => new Date(2026, 9, d, h).getTime();
  const raw = JSON.stringify({
    ver: 1,
    clients: [{ id: "client01", name: "ACME", rate: 0, m: 1 }],
    projects: [{ id: "proj0001", name: "Site", client: "client01", color: 0, rate: 5000, bill: 1, arch: 0, m: 1 },
               { id: "proj0002", name: "Admin", client: "", color: 0, rate: 0, bill: 0, arch: 0, m: 1 }],
    entries: [{ id: "entry001", p: "proj0001", desc: "", s: at(5, 9), e: at(5, 12), billed: 0, m: 1 },
              { id: "entry002", p: "proj0002", desc: "", s: at(6, 9), e: at(6, 10), billed: 0, m: 1 },
              { id: "entry003", p: "proj0001", desc: "", s: at(2 + 28, 9) + 86400000 * 3, e: at(2 + 28, 10) + 86400000 * 3, billed: 0, m: 1 }],
    prefs: { cur: "EUR", rate: 0, goal: 0, round: 0, rup: 1 }, pm: 1
  });
  const s = SUM.timesheetMonth(T, T.parse(raw), "2026-10", Date.now());
  assert.equal(s.hours, 4);
  assert.equal(s.billable_hours, 3);
  assert.equal(s.amount, 150);
  assert.deepEqual(s.projects, [{ name: "Site", hours: 3, client: "ACME", billable_hours: 3, amount: 150 }, { name: "Admin", hours: 1 }]);
});

test("summary To-Do: counts per list; agenda keeps late tasks, drops past events and later days", () => {
  const d = { lists: [
    { id: "a", name: "Home", items: [{ id: "1", text: "x", due: "2026-10-01" }, { id: "2", text: "y", due: "2026-10-12" }, { id: "3", text: "z", done: true }] },
    { id: "b", name: "Work", items: [{ id: "4", text: "w" }] }
  ] };
  assert.deepEqual(SUM.todoLists(d, "2026-10-12"), {
    app: "todo", today: "2026-10-12", open: 3, done: 1, overdue: 1, due_today: 1,
    lists: [{ name: "Home", open: 2, done: 1, overdue: 1, due_today: 1 }, { name: "Work", open: 1, done: 0, overdue: 0, due_today: 0 }]
  });
  const g = SUM.agenda("calendar", [
    { due: "2026-10-14", time: "10:00", title: "Dentist", kind: "event", target: { ev: "e1" } },
    { due: "2026-10-10", title: "Old event", kind: "event" },
    { due: "2026-10-10", title: "Late task", kind: "task" },
    { due: "2026-10-30", title: "Too far", kind: "event" },
    { due: null, title: "Info line", kind: "info" }
  ], "2026-10-12", 7);
  assert.equal(g.to, "2026-10-18");
  assert.deepEqual(g.items.map((x) => x.title), ["Late task", "Info line", "Dentist"]);
  assert.equal(g.items[0].late, true);
  assert.deepEqual(g.items[2].target, { ev: "e1" });
  assert.ok(SUM.preview(g, "el").some((l) => l.includes("Dentist")));
});

test("app_summary tool is offered only with data access and a summary app", () => {
  const names = (o) => A.toolsFor(o).map((t) => t.name);
  assert.ok(!names({ data: true }).includes("app_summary"));
  assert.ok(names({ data: true, summary: true }).includes("app_summary"));
  assert.ok(!names({ data: false, summary: true }).includes("app_summary"));
});

// ---------- phase 3: invoice card (BR-INV-NEW) ----------
test("entries: an invoice card becomes Invoices' own prefill, and Invoices accepts it", () => {
  const I = require("../invoices/core.js");
  const e = A.normEntry({ kind: "invoice", client: "ACME", currency: "GBP", note: "Thanks",
                          lines: [{ text: "Design", qty: 2, price: 150 }, { text: "Hosting", qty: 1.5, price: "10.5" }] }, {});
  assert.equal(e.ok, true);
  assert.equal(e.app, "invoices");
  assert.deepEqual(e.call, { fn: "openAt", args: ["invoices", { "new": {
    name: "ACME", items: [{ d: "Design", q: 2, p: 150 }, { d: "Hosting", q: 1.5, p: 10.5 }], cur: "GBP", notes: "Thanks" } }] });
  const p = I.normPrefill(e.call.args[1]["new"]);
  assert.equal(p.client.name, "ACME");
  assert.deepEqual(p.items, [{ d: "Design", q: 2, p: 15000 }, { d: "Hosting", q: 1.5, p: 1050 }]);
  assert.equal(p.cur, "GBP");
  assert.equal(A.normEntry({ kind: "invoice", currency: "XYZ", lines: [{ text: "a", qty: 1, price: 1 }] }, {}).ok, false);
  assert.equal(A.normEntry({ kind: "invoice", lines: [] }, {}).ok, false);
  assert.equal(A.normEntry({ kind: "invoice", lines: [{ text: "", qty: 1, price: 1 }] }, {}).ok, false);
  assert.equal(A.normEntry({ kind: "quote", currency: "EURO", lines: [{ text: "a", qty: 1, price: 1 }] }, {}).ok, false);
  assert.equal(A.normEntry({ kind: "quote", currency: "GBP", lines: [{ text: "a", qty: 1, price: 1 }] }, {}).ok, true);
  assert.ok(A.entryKinds((id) => id === "invoices").includes("invoice"));
});

// ---------- phase 3: the browser's built-in model ----------
test("browser model: no key, no tools, history as initial prompts, kept by the slice", () => {
  assert.equal(A.PROVIDERS.browser.key, "no");
  assert.ok(A.PROV_IDS.includes("browser"));
  const pr = A.browserPrompts([
    { r: "user", text: "Hi" },
    { r: "asst", prov: "anthropic", text: "Hello", tools: [{ id: "x", name: "search_data", args: {} }], raw: { prov: "anthropic" } },
    { r: "tool", results: [{ id: "x", content: "{}" }] },
    { r: "asst", prov: "anthropic", text: "Found it" },
    { r: "user", text: "Thanks, and?" }
  ], "SYS");
  assert.deepEqual(pr.initial, [{ role: "system", content: "SYS" }, { role: "user", content: "Hi" },
                                { role: "assistant", content: "Hello" }, { role: "assistant", content: "Found it" }]);
  assert.equal(pr.prompt, "Thanks, and?");
  assert.equal(A.browserPrompts([{ r: "asst", text: "x" }], "").prompt, "");
  const d = A.mergeAssist({ set: { m: 5, chat: 0, prov: "browser" } }, null);
  assert.equal(d.set.prov, "browser");
  const sp = A.systemPrompt({ builtin: true, apps: ["Notes (notes)"], entries: ["todo"] });
  assert.match(sp, /no access to their orOS data and no tools/);
  assert.doesNotMatch(sp, /search_data|propose_entry/);
});

test("phase 3 wiring: summary.js loaded, Today agenda bridge, Writer ask button, precache-free text", () => {
  const html = fs.readFileSync(path.join(ROOT, "assistant/index.html"), "utf8");
  assert.ok(html.indexOf("summary.js") > html.indexOf("core.js") && html.indexOf("summary.js") < html.indexOf("assistant.js"));
  const host = fs.readFileSync(path.join(ROOT, "today/host.js"), "utf8");
  assert.match(host, /agenda: agenda,/);
  const w = fs.readFileSync(path.join(ROOT, "writer/writer.js"), "utf8");
  assert.match(w, /__orosOpenAt\('assistant', \{ ask: ask \}\)/);
  const as = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
  assert.match(as, /app_summary/);
  assert.match(as, /slice\(0, MAX_INPUT\)/);
});
