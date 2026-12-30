// RELAY-ASK (Chris 2026-12-27): Calendar subscriptions, Weather
// MeteoAlarm warnings, Television playlists/guides, Library OPDS
// catalogs and Fitness wger pictures go through orOS's shared relay
// after the shell's one question (orosRelay.ask), as Podcasts and
// Household do. With a relay of one's own nothing changes, background
// refreshes only use an earlier yes, and a no keeps the old answer.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const APPS = {
  "calendar/calendar.js": true,
  "weather/weather.js": true,
  "television/television.js": true,
  "library/catalog.js": false,
  "fitness/wger.js": false
};

test("each app asks the shell, never with a relay of one's own", () => {
  for (const f of Object.keys(APPS)) {
    const s = read(f);
    assert.match(s, /RELAY-ASK/, f);
    assert.match(s, /orosRelay\.ask === "function"/, f + " finds the shell's orosRelay");
    assert.match(s, /R\.mine\(\)\) return Promise\.resolve\(""\)/, f + " leaves an own relay alone");
    assert.match(s, /relayAvailable\(\{ relay: \w+ \}\)/, f + " checks Sensitive work for the shared relay");
    // background paths: only an earlier yes, no question
    if (APPS[f]) assert.match(s, /ask \? R\.ask\(url, \{ read: true \}\) : Promise\.resolve\(R\.allowed\(url\)\)/, f);
  }
});

test("calendar asks only on add and Refresh, not on the timed refresh", () => {
  const s = read("calendar/calendar.js");
  assert.match(s, /function \(\) \{ refreshSub\(x, true\); \}/);
  assert.match(s, /renderSubsList\(\);\n    refreshSub\(x, true\);/);
  assert.match(s, /return refreshSub\(x\); \}\);/, "subsDue keeps no question");
});

test("weather asks from the warnings switch and its button only", () => {
  const s = read("weather/weather.js");
  assert.match(s, /maybeFetchWarnings\(c, readPayload\(\), false, true\)/);
  assert.match(s, /maybeFetchWarnings\(activeCity\(\), readPayload\(\), true, true\)/);
  assert.match(s, /maybeFetchWarnings\(activeCity\(\), readPayload\(\), !!force\);/, "the forecast refresh does not ask");
});

test("television asks only when a source is forced (added or refreshed)", () => {
  const s = read("television/television.js");
  assert.equal((s.match(/fetchBytes\(src\.url, !!force\)/g) || []).length, 2);
});

test("new and changed strings are in EN and EL", () => {
  const w = read("weather/weather.js");
  assert.equal((w.match(/"warn\.st\.relay":/g) || []).length, 2);
  for (const [f, k] of [["calendar/calendar.js", "subs.err.norelay"], ["television/television.js", "src.err.cors"],
                        ["library/strings.js", "cat.err.norelay"], ["weather/weather.js", "warn.st.cors"]]) {
    const s = read(f);
    assert.equal((s.match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 2, f + " " + k);
    assert.doesNotMatch(s, /Set up the orOS relay|Ρύθμισε το relay του orOS/, f + " still says set up the relay");
  }
});

// Fitness wger.js runs in Node: a CORS-blocked wger.de goes through the
// shared relay after a yes, and not after a no.
function loadWger(answer, own) {
  const asked = [], relayed = [];
  const store = {};
  globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true, writable: true });
  globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));   // CORS
  globalThis.parent = { orosRelay: {
    SHARED: "https://shared.example", mine: () => !!own, url: () => own || "https://shared.example",
    allowed: () => false, ask: (u) => { asked.push(u); return Promise.resolve(answer); }
  } };
  globalThis.orosFeedsFetch = {
    relayAvailable: (o) => !!(o && o.relay) || !!own,
    fetchOne: (url, o) => {
      relayed.push({ url, relay: o.relay || "(own)", via: o.via });
      if (/search/.test(url)) return Promise.resolve({ status: 200, text: JSON.stringify({ suggestions: [] }) });
      return Promise.resolve({ status: 200, text: "{}" });
    }
  };
  const p = require.resolve(path.join(ROOT, "fitness/wger.js"));
  delete require.cache[p];
  return { W: require(p), asked, relayed };
}
const NAV = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const FETCH = globalThis.fetch;
function cleanup() {
  if (NAV) Object.defineProperty(globalThis, "navigator", NAV);
  globalThis.fetch = FETCH;
  for (const k of ["localStorage", "parent", "orosFeedsFetch", "OrosFitnessWger"]) {
    try { delete globalThis[k]; } catch (e) {}
  }
}

test("fitness: a yes sends wger.de through orOS's shared relay", async () => {
  const { W, asked, relayed } = loadWger(true, "");
  try {
    const r = await W.lookup("ex1", ["Squat"]);
    assert.deepEqual(r, { none: true });
    assert.equal(asked.length, 1);
    assert.match(asked[0], /^https:\/\/wger\.de\//);
    assert.equal(relayed.length, 1);
    assert.equal(relayed[0].relay, "https://shared.example");
    assert.equal(relayed[0].via, "relay");
  } finally { cleanup(); }
});

test("fitness: a no sends nothing through a relay", async () => {
  const { W, asked, relayed } = loadWger(false, "");
  try {
    await assert.rejects(W.lookup("ex1", ["Squat"]));
    assert.equal(asked.length, 1);
    assert.equal(relayed.length, 0);
  } finally { cleanup(); }
});

test("fitness: a relay of one's own is used without a question", async () => {
  const { W, asked, relayed } = loadWger(true, "https://mine.example");
  try {
    await W.lookup("ex1", ["Squat"]);
    assert.equal(asked.length, 0);
    assert.equal(relayed.length, 1);
    assert.equal(relayed[0].relay, "(own)");
  } finally { cleanup(); }
});

test("the shell's question for a read-only fetch speaks of no password, in EN and EL", () => {
  const sh = read("shell.js"), tr = read("translations.js");
  assert.match(sh, /function relayAsk\(server, opts\)/);
  assert.match(sh, /readOnly \? "relay\.ask\.read" : "relay\.ask\.text"/);
  const lines = tr.match(/"relay\.ask\.read": "[^"]*"/g) || [];
  assert.equal(lines.length, 2);
  for (const l of lines) {
    assert.match(l, /\{server\}/);
    assert.match(l, /\{relay\}/);
    assert.doesNotMatch(l, /password|κωδικ/i);
  }
});
