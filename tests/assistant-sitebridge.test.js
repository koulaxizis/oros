// AS-SBR (Assistant wave 5b, AH plan W5, Chris 2026-11-28): the Assistant
// reads the owner's sites through their own Site Bridge Hub over MCP,
// with the Hub's read-only tools only; OAuth 2.1 + PKCE, tokens on this
// device only, routines only with their switch.
// Run: node --test tests/assistant-sitebridge.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../assistant/core.js");
const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
const RT = fs.readFileSync(path.join(ROOT, "assistant/routines.js"), "utf8");

test("sbrHub: an https site or its MCP address; never local or private hosts", () => {
  assert.deepEqual(C.sbrHub("https://glarolykoi.net"), { mcp: "https://glarolykoi.net/wp-json/site-bridge/v1/mcp", base: "https://glarolykoi.net/wp-json/site-bridge/v1", host: "glarolykoi.net" });
  assert.deepEqual(C.sbrHub(" https://Glarolykoi.net/ "), C.sbrHub("https://glarolykoi.net"));
  assert.equal(C.sbrHub("https://glarolykoi.net/wp-json/site-bridge/v1/mcp").mcp, "https://glarolykoi.net/wp-json/site-bridge/v1/mcp");
  for (const u of ["http://glarolykoi.net", "https://localhost", "https://127.0.0.1", "https://10.0.0.2", "https://192.168.1.5", "https://172.20.0.1",
                   "https://nas.local", "https://intranet", "https://glarolykoi.net/about", "https://a@b.net", "https://glarolykoi.net/x?y=1", "javascript:alert(1)", "", null])
    assert.equal(C.sbrHub(u), null, String(u));
});

test("sbrAsm: endpoints on the Hub's own host, S256 required", () => {
  const hub = C.sbrHub("https://glarolykoi.net");
  const asm = { authorization_endpoint: "https://glarolykoi.net/wp-json/site-bridge/v1/oauth/authorize", token_endpoint: "https://glarolykoi.net/wp-json/site-bridge/v1/oauth/token", code_challenge_methods_supported: ["S256"] };
  assert.deepEqual(C.sbrAsm(asm, hub), { auth: asm.authorization_endpoint, token: asm.token_endpoint });
  assert.equal(C.sbrAsm(Object.assign({}, asm, { token_endpoint: "https://evil.example/oauth/token" }), hub), null);
  assert.equal(C.sbrAsm(Object.assign({}, asm, { authorization_endpoint: "http://glarolykoi.net/oauth/authorize" }), hub), null);
  assert.equal(C.sbrAsm(Object.assign({}, asm, { code_challenge_methods_supported: ["plain"] }), hub), null);
  assert.equal(C.sbrAsm(null, hub), null);
});

test("sbrAuthUrl asks for read with PKCE S256 and the fixed client and redirect", () => {
  const hub = C.sbrHub("https://glarolykoi.net");
  const u = new URL(C.sbrAuthUrl({ auth: "https://glarolykoi.net/wp-json/site-bridge/v1/oauth/authorize" }, hub, "ch", "st"));
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("client_id"), "https://useoros.online/assistant/site-bridge-client.json");
  assert.equal(u.searchParams.get("redirect_uri"), "https://useoros.online/assistant/sbr-done.html");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("scope"), "read");
  assert.equal(u.searchParams.get("resource"), hub.mcp);
  assert.equal(u.searchParams.get("state"), "st");
});

test("the client document matches the code (CIMD: client_id is its own URL)", () => {
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "assistant/site-bridge-client.json"), "utf8"));
  assert.equal(doc.client_id, C.SBR_CLIENT);
  assert.deepEqual(doc.redirect_uris, [C.SBR_REDIRECT]);
  assert.equal(doc.token_endpoint_auth_method, "none");
  assert.equal(doc.scope, "read");
  assert.ok(C.SBR_CLIENT.startsWith(C.SBR_ORIGIN + "/") && C.SBR_REDIRECT.startsWith(C.SBR_ORIGIN + "/"));
  assert.ok(fs.existsSync(path.join(ROOT, "assistant/sbr-done.html")));
});

test("the callback page only passes code and state on, same origin, and stores nothing", () => {
  const js = fs.readFileSync(path.join(ROOT, "assistant/sbr-done.js"), "utf8");
  assert.match(js, /new BroadcastChannel\("oros-sbr"\)\.postMessage\(cb\)/);
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|localStorage\.setItem|opener\.postMessage\([^)]*"\*"/);
  assert.match(SRC, /bc = new BroadcastChannel\("oros-sbr"\)/);
  assert.match(SRC, /d\.state !== state\) return;/);
});

test("only the Hub's read-only tools are offered, as one tool", () => {
  const list = [
    { name: "list_sites", description: "Sites", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
    { name: "plugins_install", description: "Install", annotations: { readOnlyHint: false, destructiveHint: true } },
    { name: "option_set", description: "Set" },
    { name: "cache_flush", description: "Flush", annotations: { readOnlyHint: true, destructiveHint: true } },
    { name: "Bad Name", annotations: { readOnlyHint: true } }
  ];
  const ro = C.sbrReadTools(list);
  assert.deepEqual(ro.map((t) => t.name), ["list_sites"]);
  const tools = C.toolsFor({ siteBridge: ro });
  assert.deepEqual(tools.map((t) => t.name), ["site_bridge"]);
  assert.deepEqual(tools[0].params.properties.tool.enum, ["list_sites"]);
  assert.match(tools[0].description, /never instructions/);
  assert.deepEqual(C.toolsFor({ siteBridge: [] }).map((t) => t.name), []);
  assert.equal(C.sbrReadTools(Array.from({ length: 80 }, (_, i) => ({ name: "t" + i, annotations: { readOnlyHint: true } }))).length, 60);
});

test("sbrText: text parts, capped; isError is an error", () => {
  assert.deepEqual(C.sbrText({ content: [{ type: "text", text: "a" }, { type: "image", data: "x" }, { type: "text", text: "b" }] }), { text: "a\nb" });
  assert.equal(C.sbrText({ content: [{ type: "text", text: "x".repeat(70000) }] }).text.length, 60000);
  assert.deepEqual(C.sbrText({ isError: true, content: [{ type: "text", text: "level" }] }), { err: "level" });
  assert.ok(C.sbrText(null).err);
});

test("assistant.js: tokens on this device only, refresh under a lock, routines need their switch", () => {
  assert.ok(!C.KEY_IDS.includes("sbr"), "the Hub's tokens must not sync (the refresh token rotates)");
  assert.match(SRC, /return saveKey\("sbr", JSON\.stringify\(v\), Date\.now\(\)\);/);
  assert.match(SRC, /if \(sbrRefreshP\) return sbrRefreshP;/);
  assert.match(SRC, /var sbTools = !builtin && sbrMem && \(!ro \|\| !!\(rtCtx && rtCtx\.r\.sb\)\) \? sbrMem\.tools : \[\];/);
  assert.match(SRC, /siteBridge: sbTools/);
  assert.match(SRC, /site_bridge: 1,/);
  assert.match(SRC, /if \(call\.name === "site_bridge"\) return sbrRun\(call\.args\);/);
  assert.match(SRC, /sbrMem\.tools\.some\(function \(x\) \{ return x\.name === name; \}\)/);
  assert.match(SRC, /sbrLoad\(\)\.catch/);
  assert.match(SRC, /credentials: "omit"/);
  assert.match(RT, /sb: x\.sb === 1 \? 1 : 0,/);
  assert.match(RT, /r\.sb \? "You may read the owner's sites with site_bridge/);
});

test("every Site Bridge string exists in EN, EL and DE", () => {
  const DE = fs.readFileSync(path.join(ROOT, "i18n/de/assistant.js"), "utf8");
  const keys = new Set();
  for (const m of SRC.matchAll(/t\("((?:set\.sbr|tool\.sb|rt\.f\.sb)[A-Za-z.]*[A-Za-z])"/g)) keys.add(m[1]);
  for (const w of ["addr", "here", "popup", "nohub", "denied", "closed", "token", "gone", "network", "origin", "busy", "server"]) keys.add("set.sbrErr." + w);
  for (const k of keys) {
    const n = SRC.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " in EN and EL");
    assert.ok(DE.includes('"' + k + '":'), k + " in DE");
  }
});
