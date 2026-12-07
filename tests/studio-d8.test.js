// STUDIO-DAW D8: a plugin of this computer live in a chain, through orOS
// Bridge, rendered ahead in the browser (Chris 2026-12-06: «Προπαραγωγή
// στον browser»). brlive.js against a stand-in bridge: the sound comes back
// in place (the plugin's delay cut), passes and loop rounds line up, an
// instrument gets its notes on the right frames, Export renders the range.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");
global.StudioCore = C;
const BrLive = require("../studio/brlive.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const SR = 8000;

// a bridge whose effect gives back input × 0.5, LAT frames late; an instrument
// answers each note-on with 1 on its frame. Blocks come back in order, a tick later.
function fakeBridge(LAT) {
  const seen = { blocks: [], opens: [], resets: 0, states: {} };
  let next = 1;
  const plug = {};
  const BR = {
    open(p, sr, block) { const h = next++; plug[h] = { p, sr, hist: [[], []], inst: /synth/.test(p) }; seen.opens.push({ p, sr, block }); return Promise.resolve({ h, latency: plug[h].inst ? 0 : LAT, instrument: plug[h].inst }); },
    reset(h) { plug[h].hist = [[], []]; seen.resets++; return Promise.resolve(); },
    setState(h, b64) { plug[h].state = b64; return Promise.resolve(); },
    state(h) { return Promise.resolve(plug[h].state || "c3RhdGU="); },
    close() { return Promise.resolve(); },
    editor() { return Promise.resolve({}); },
    render(h, chans, frames, events) {
      seen.blocks.push({ h, frames, events });
      const P = plug[h], out = [new Float32Array(frames), new Float32Array(frames)];
      if (P.inst) events.forEach(e => { if ((e[1] & 0xf0) === 0x90) { out[0][e[0]] = 1; out[1][e[0]] = 1; } });
      else for (let c = 0; c < 2; c++) {
        const hist = P.hist[c];
        for (let i = 0; i < frames; i++) hist.push(chans[c][i]);
        for (let i = 0; i < frames; i++) { const k = hist.length - frames + i - LAT; out[c][i] = k >= 0 ? 0.5 * hist[k] : 0; }
      }
      return new Promise(res => setTimeout(() => res(out), 1));
    },
    renderAll(h, input, events, len, latency, block) {
      const total = len + latency, outs = [new Float32Array(len), new Float32Array(len)];
      let p = Promise.resolve();
      for (let s = 0; s < total; s += block) {
        const n = Math.min(block, total - s);
        p = p.then(() => BR.render(h, input.map(ch => { const x = new Float32Array(n); if (s < ch.length) x.set(ch.subarray(s, Math.min(ch.length, s + n))); return x; }), n,
          events.filter(e => e[0] >= s && e[0] < s + n).map(e => [e[0] - s, e[1], e[2], e[3]]))).then(out => {
          out.forEach((o, c) => { for (let i = 0; i < o.length; i++) { const k = s + i - latency; if (k >= 0 && k < len) outs[c][k] = o[i]; } });
        });
      }
      return p.then(() => outs);
    }
  };
  return { BR, seen };
}
// the track's input: a ramp of its project time (seconds), so every sample says where it came from
function hostFor(BR, fx, notes) {
  const tr = { id: "tvox0001", fx: C.normFx(fx) }, placed = [], toasts = [], states = {};
  return {
    placed, toasts, states, tr,
    bridge: () => BR, tracks: () => [tr], ver: () => 1, t: (k) => k, toast: (x) => toasts.push(x),
    input: (t, k, a, b, sr) => { const n = Math.ceil((b - a) * sr), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = a + i / sr; return Promise.resolve([x, x]); },
    notes: () => notes || [],
    place: (tid, chans, when, sr) => placed.push({ tid, chans: chans.map(c => Float32Array.from(c)), when, sr }),
    readState: (u) => Promise.resolve(states[u] || ""), writeState: (u, b) => { states[u] = b; return Promise.resolve(); }
  };
}
const FXB = [{ u: "fgain0001", id: "gain", on: true, s: {} }, { u: "fbrid0001", id: "bridge", on: true, s: {}, br: { p: "vst3:ABCDEF0123", n: "Zeta Verb" } }, { u: "feq000001", id: "eq", on: true, s: {} }];
const wait = (ms) => new Promise(r => setTimeout(r, ms));
// runs the stream like studio.js tick: the clock moves on, pump each 50 ms
async function run(L, h, passes, secs) {
  const a = { currentTime: 10 };
  for (let k = 0; k < secs * 20; k++) { L.pump(a, passes); await wait(3); a.currentTime += 0.05; }
  return a;
}
// the placed sound on the audio clock: value at a clock time
function at(placed, when) {
  for (const p of placed) { const i = Math.round((when - p.when) * p.sr); if (i >= 0 && i < p.chans[0].length) return p.chans[0][i]; }
  return undefined;
}

test("the slot in the model: kept with its plugin, found as the chain's live one", () => {
  const fx = C.normFx(FXB.concat([{ u: "fbrid0002", id: "bridge", on: true, s: {}, br: { p: "clap:x.y", n: "Second" } }, { u: "fbrid0003", id: "bridge", s: {}, br: { p: "not an id" } }]));
  assert.deepStrictEqual(fx.map(x => x.u), ["fgain0001", "fbrid0001", "feq000001", "fbrid0002"]);
  assert.deepStrictEqual(fx[1].br, { p: "vst3:ABCDEF0123", n: "Zeta Verb" });
  assert.strictEqual(C.bridgeSlot(fx).k, 1);
  assert.strictEqual(C.bridgeSlot(fx.map(x => x.u === "fbrid0001" ? Object.assign({}, x, { on: false }) : x)).x.u, "fbrid0002");
  assert.strictEqual(C.normFx([{ u: "fbrid0001", id: "bridge", on: true, s: {}, br: { p: "clap:s", n: "S", i: 1 } }])[0].br.i, 1);
});

test("live: the plugin's sound comes back where it belongs, its delay cut", async () => {
  const { BR, seen } = fakeBridge(64), h = hostFor(BR, FXB), L = BrLive(h);
  h.states.fbrid0001 = "c2F2ZWQ=";
  assert.strictEqual(await L.prime(2, SR, 6), true);
  assert.strictEqual(seen.opens[0].sr, SR);
  assert.ok(seen.resets >= 1);
  const start = 10.06, passes = [{ from: 2, to: 6, start }];
  await run(L, h, passes, 2);
  assert.ok(h.placed.length > 5, "blocks were placed");
  assert.ok(L.active("tvox0001"));
  for (const s of [0, 0.1, 0.5, 1.2, 1.7]) {
    const v = at(h.placed, start + s);
    assert.ok(v !== undefined, "sound at " + s);
    assert.ok(Math.abs(v - 0.5 * (2 + s)) < 1e-3, s + ": " + v);
  }
  assert.ok(h.placed.every(p => p.when >= 10 - 1e-9), "nothing in the past");
  await L.stop();
});

test("live: a loop round goes on in the same stream, in time", async () => {
  const { BR } = fakeBridge(0), h = hostFor(BR, FXB), L = BrLive(h);
  await L.prime(1, SR, 1.5, true);
  const p1 = { from: 1, to: 1.5, start: 10.06 }, passes = [p1];
  const a = { currentTime: 10 };
  for (let k = 0; k < 40; k++) {
    if (k === 2) passes.push({ from: 1, to: 1.5, start: 10.56 }, { from: 1, to: 1.5, start: 11.06 });
    L.pump(a, passes); await wait(3); a.currentTime += 0.05;
  }
  for (const s of [0.1, 0.45, 0.55, 0.8, 1.2]) {
    const v = at(h.placed, 10.06 + s), want = 0.5 * (1 + (s % 0.5));
    assert.ok(v !== undefined && Math.abs(v - want) < 1e-3, s + ": " + v + " vs " + want);
  }
});

test("live: an instrument gets the notes on their frames, and all notes off where the song jumps", async () => {
  const { BR, seen } = fakeBridge(0);
  const h = hostFor(BR, [{ u: "fbrid0001", id: "bridge", on: true, s: {}, br: { p: "clap:com.example.synth", n: "Alpha Synth", i: 1 } }],
    [[0.25, 0.4, 60, 100], [0.6, 0.9, 62, 90]]);
  const L = BrLive(h);
  await L.prime(0, SR, 0.5, true);
  const passes = [{ from: 0, to: 0.5, start: 10.06 }];
  const a = { currentTime: 10 };
  for (let k = 0; k < 30; k++) { if (k === 1) passes.push({ from: 0, to: 0.5, start: 10.56 }); L.pump(a, passes); await wait(3); a.currentTime += 0.05; }
  const ons = seen.blocks.flatMap((b, i) => b.events.filter(e => e[1] === 0x90).map(e => i * 2048 + e[0]));
  assert.deepStrictEqual(ons.slice(0, 2), [0.25 * SR, 0.5 * SR + 0.25 * SR], "the note, then again in the next round");
  assert.ok(seen.blocks.some(b => b.events.some(e => e[1] === 0xB0 && e[2] === 123)), "all notes off at the jump");
  assert.ok(!seen.blocks.some(b => b.events.some(e => e[2] === 62 && e[1] === 0x90)), "a note past the loop is not played");
  assert.strictEqual(at(h.placed, 10.06 + 0.25), 1);
});

test("export: the whole range through the plugin, with the sound its window set", async () => {
  const { BR } = fakeBridge(100), h = hostFor(BR, FXB), L = BrLive(h);
  h.states.fbrid0001 = "c2F2ZWQ=";
  const out = await L.renderRange({ a: 3, b: 4 }, 48000);
  const ch = out.tvox0001[0];
  assert.strictEqual(ch.length, 48000);
  [0, 100, 24000, 47999].forEach(i => assert.ok(Math.abs(ch[i] - 0.5 * (3 + i / 48000)) < 1e-4, i + ": " + ch[i]));
  assert.deepStrictEqual(await BrLive(hostFor(BR, [{ u: "fgain0001", id: "gain", on: true, s: {} }])).renderRange({ a: 0, b: 1 }, 48000), {});
});

test("the window marks the plugin's sound to keep; stop saves it per slot", async () => {
  const { BR } = fakeBridge(0), h = hostFor(BR, FXB), L = BrLive(h);
  await L.openWindow(h.tr.fx[1], SR);
  await L.stop();
  assert.strictEqual(h.states.fbrid0001, "c3RhdGU=");
});

test("wiring: studio.js streams, renders, skips what went into the plugin; the dialog adds a slot", () => {
  const st = read("studio/studio.js"), html = read("studio/index.html"), fx = read("studio/fx.js");
  assert.match(st, /lazyScript\("brlive\.js", "StudioBrLive"\)/);
  assert.ok(!/src="brlive/.test(html), "loaded on first use");
  assert.match(st, /if \(BL && p\.bl\) BL\.pump\(a, p\.passes\);/);
  assert.match(st, /if \(n && !n\.br\) scheduleClip\(a, c, ps\.from/);
  assert.match(st, /if \(qn && !qn\.br\) scheduleNote\(/);
  assert.match(st, /var chain = FX\.insert\(a, tr\.id, post \|\| tr\.fx, tap,/);
  assert.match(st, /return dry \? null : blRender\(r, rate, only\)/);
  assert.match(st, /if \(!opts\.bl && tracks\(\)\.some\(function \(tr\) \{ return !!C\.bridgeSlot\(tr\.fx\); \}\)\)/);
  assert.match(st, /\$\("br-live"\)\.addEventListener\("click", brAddLive\);/);
  assert.ok(html.includes('id="br-live"'));
  assert.match(fx, /if \(x\.id === C\.BRIDGE_FX && x\.br\) return brSlotEl\(key, x, k\);/);
  assert.match(fx, /if \(x\.br\) n\.br = Object\.assign\(\{\}, x\.br\);/);
  ["bl.live", "bl.hint", "bl.added", "bl.failed", "bl.off", "br.live", "fx.brWin"].forEach(k =>
    assert.strictEqual(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL"));
});

// BUG D8 (2026-12-07, inbox chat-20261207-10): one plugin that fails must
// not fail the whole export (nor Gate export/measure with «This browser
// cannot play sound»): its slot is left out and named, the rest renders.
test("export: a plugin that fails is left out and named, the other slots still render", async () => {
  const good = fakeBridge(0).BR;
  const BR = Object.assign({}, good, {
    open(p, sr, block) { return /BAD/.test(p) ? Promise.reject(new Error("plugin")) : good.open(p, sr, block); }
  });
  const h = hostFor(BR, FXB), tr2 = { id: "tbas0001", fx: C.normFx([{ u: "fbrid0002", id: "bridge", on: true, s: {}, br: { p: "vst3:BAD0000001", n: "Broken Comp" } }]) };
  h.tracks = () => [h.tr, tr2];
  const failed = [];
  const out = await BrLive(h).renderRange({ a: 0, b: 1 }, 8000, (n) => failed.push(n));
  assert.deepStrictEqual(failed, ["Broken Comp"]);
  assert.deepStrictEqual(Object.keys(out), ["tvox0001"]);
  assert.strictEqual(out.tvox0001[0].length, 8000);
  // a plugin that stops answering mid-render: the same
  const BR2 = Object.assign({}, good, { renderAll() { return Promise.reject(new Error("timeout")); } }), f2 = [];
  assert.deepStrictEqual(await BrLive(hostFor(BR2, FXB)).renderRange({ a: 0, b: 1 }, 8000, (n) => f2.push(n)), {});
  assert.deepStrictEqual(f2, ["Zeta Verb"]);
});

test("export wiring: a bridge failure never rejects the mix; only a missing audio engine says so", () => {
  const st = read("studio/studio.js"), de = read("i18n/de/studio.js");
  assert.match(st, /return BL\.renderRange\(r, rate, function \(name\) \{ failed\.push\(name\); \}, want\);/);
  assert.match(st, /showToast\(t\(bridged \? "bl\.failExport" : "bl\.offExport", \{ name: "orOS Bridge" \}\)\);\n\s+return null;/);
  assert.strictEqual(st.split('"bl.failExport":').length - 1, 2, "EN and EL");
  assert.ok(de.includes('"bl.failExport":'), "DE");
  assert.match(st, /var fail = function \(e\) \{[^\n]*e && e\.message === "noaudio" \? "toast\.noAudio" : "toast\.exportFail"/);
});

test("export: a slot on a track this render does not hear (muted, or out of the stem) is not run", async () => {
  const { BR, seen } = fakeBridge(0), h = hostFor(BR, FXB);
  const out = await BrLive(h).renderRange({ a: 0, b: 1 }, 8000, null, () => false);
  assert.deepStrictEqual(out, {});
  assert.strictEqual(seen.opens.length, 0);
  const st = read("studio/studio.js");
  assert.match(st, /var want = function \(tr\) \{ return !!aud\[tr\.id\]; \};/);
});

test("Gate export/measure: the reason Studio made nothing reaches save_failed.why", () => {
  const st = read("studio/studio.js"), as = read("studio/assist.js"), rc = read("recipes/core.js");
  assert.match(rc, /typeof fl\.why === "string" && \/\^\[a-zA-Z\]\{1,30\}\$\/\.test\(fl\.why\) \? fl\.why : "error"/);
  assert.match(rc, /ex\.outFail\.push\(\{ to: st\.out, why: why \}\)/);
  assert.match(as, /return \{ why: H\.exportWhy \? H\.exportWhy\(\) : "error" \};/);
  assert.match(st, /exportWhy: function \(\) \{ return exportWhy \|\| "error"; \},/);
  ["\"empty\"", "\"missingSounds\"", "\"noAudio\"", "\"encode\"", "\"args\""].forEach(c => assert.ok(st.includes("exportWhy = " + c), c));
  assert.match(st, /return m === "noaudio" \? "noAudio" : m === "smp" \? "instrument" : "render";/);
});
