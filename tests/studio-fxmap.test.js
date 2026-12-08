// FX-MAP (inbox nulljsfx-20261206-1, NULL JSFX PR #231): Studio reads and
// writes a NULL JSFX CLAP/VST3 state in a REAPER project by DPF symbol with
// NULL JSFX's parameter map (studio/nullfx/fx/params.json, null-jsfx
// web/STATE_FORMATS.md). Fixture: the 36 NULL CLAP chunks of Chris's
// Kithares3.rpp, as null-jsfx web/test/fixtures/kithares3_null_clap.txt.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const R = require("../studio/rpp.js");
const SP = require("../studio/package.js");
const C = require("../studio/core.js");

const FXDIR = path.join(__dirname, "../studio/nullfx/fx");
const MAP = JSON.parse(fs.readFileSync(path.join(FXDIR, "params.json"), "utf8"));
const base = (id) => {
  const f = path.join(FXDIR, id + ".js");
  if (!fs.existsSync(f)) return null;
  const m = /var FX = (\{.*\});\s*$/m.exec(fs.readFileSync(f, "utf8"));
  return m ? JSON.parse(m[1]) : null;
};
const withMap = (id) => { const m = base(id); return m && MAP.plugins[id] ? Object.assign({}, m, { params: MAP.plugins[id].sliders }) : m; };
const FIX = fs.readFileSync(path.join(__dirname, "fixtures/rpp/kithares3_null_clap.txt"), "utf8").replace(/^#.*\n/gm, "");
const chunks = FIX.split(/\n(?=<CLAP)/).map((s) => s.trim()).filter((s) => s.startsWith("<CLAP"));
const G = (n) => "{" + ("00000000" + n).slice(-8) + "-0000-4000-8000-000000000000}";

function rpp(list) {
  return "<REAPER_PROJECT 0.1 \"7.86/win64\" 1765000000\n  TEMPO 120 4 4\n  <TRACK " + G(1) + "\n    NAME \"FX\"\n    TRACKID " + G(1) + "\n    <FXCHAIN\n" +
    list.map((c, k) => "      BYPASS 0 0 0\n" + c.split("\n").map((l) => "      " + l).join("\n") + "\n      FXID " + G(100 + k)).join("\n") + "\n    >\n  >\n>\n";
}

test("the map is NULL JSFX's: format 1, suite as studio/nullfx, every Studio plugin in it", () => {
  assert.equal(MAP.format, 1);
  assert.equal(MAP.suite, fs.readFileSync(path.join(__dirname, "../studio/nullfx/release.txt"), "utf8").trim());
  const idx = JSON.parse(fs.readFileSync(path.join(FXDIR, "index.json"), "utf8"));
  idx.effects.concat(idx.instruments || [], idx.midi || []).forEach((e) => assert.ok(MAP.plugins[e.id], e.id));
});

test("every Kithares3 NULL CLAP state is read by symbol, nothing left out", () => {
  assert.equal(chunks.length, 36);
  let params = 0;
  chunks.forEach((c) => {
    const id = /tech\.nulljsfx\.([a-z0-9_-]+)/.exec(c)[1].replace(/-/g, "_");
    const out = R.toPackage(rpp([c]), { base: "/internal/Drive/PC/Songs/K", fxMeta: withMap, name: "K" });
    assert.deepEqual(out.report.filter((r) => r.k === "param" || r.k === "state" || r.k === "plugin"), [], id);
    const pk = typeof out.content === "string" ? JSON.parse(out.content) : out.content, slot = pk.tracks[0].fx[0];
    const b64 = c.split("<STATE")[1].split(">")[0].replace(/\s+/g, "");
    const ps = R.dpfParams(b64), bySym = R.symMap({ params: MAP.plugins[id].sliders });
    ps.forEach((q) => {
      const e = bySym[q.sym];
      assert.ok(e, id + "." + q.sym);
      assert.equal(slot.s[String(e.slider)], R.paramVal(q.v, e), id + "." + q.sym);
      params++;
    });
  });
  assert.ok(params > 300);
});

test("values: NaN is the default, clamped, on the step grid, 12 digits", () => {
  const e = { min: -24, max: 0, step: 0.1, def: -6 };
  assert.equal(R.paramVal(-10.8000001907, e), -10.8);
  assert.equal(R.paramVal(NaN, e), -6);
  assert.equal(R.paramVal(5, e), 0);
  assert.equal(R.paramVal(-30, e), -24);
  assert.equal(R.paramVal(0.3333333333333, { min: 0, max: 1, step: 0 }), 0.333333333333);
  assert.equal(R.symMap({ params: [{ slider: 3, symbol: null, file: true }] }), null, "file sliders have no symbol");
});

test("a state written back changes only its symbol's value, by symbol, and keeps the custom state before it", () => {
  // a state with a custom part first (STATE_FORMATS.md: __dpf_state_begin__ … before the parameters)
  const id = "glue_comp", sl = MAP.plugins[id].sliders.filter((x) => x.symbol);
  const pairs = sl.map((x) => [x.symbol, String(x.def)]).reverse();          // not in slider order on purpose
  const raw = "__dpf_state_begin__\0k\0v\0__dpf_state_end__\0__dpf_parameters_begin__\0" + pairs.map(([k, v]) => k + "\0" + v + "\0").join("") + "__dpf_parameters_end__\0\xfe\0";
  const b64 = Buffer.from(raw, "latin1").toString("base64");
  const c = "<CLAP \"CLAP: Glue Comp (NULL JSFX)\" tech.nulljsfx.glue_comp \"\"\nCFG 4 480 380 \"\"\n<STATE\n" + b64.match(/.{1,40}/g).join("\n") + "\n>\n>";
  const text = rpp([c]), O = { base: "/internal/Drive/PC/Songs/K", fxMeta: withMap, name: "K", guid: () => G(999) };
  const pk = R.toPackage(text, O), p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, O, p.ids), cur = JSON.parse(JSON.stringify({ project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources }));
  const thr = sl.find((x) => x.symbol === "threshold");
  assert.equal(cur.tracks[0].fx[0].s[String(thr.slider)], thr.def, "read by symbol even out of order");
  cur.tracks[0].fx[0].s[String(thr.slider)] = -21.5;
  const r = R.patch(text, cur, L.link, O);
  assert.equal(r.changed, 1);
  const nb = r.text.split("<STATE")[1].split(">")[0].replace(/\s+/g, "");
  const back = Buffer.from(nb, "base64").toString("latin1");
  assert.ok(back.startsWith("__dpf_state_begin__\0k\0v\0__dpf_state_end__\0"), "the custom state stays first");
  const got = R.dpfParams(nb);
  got.forEach((q, k) => assert.equal(q.v, q.sym === "threshold" ? -21.5 : +pairs[k][1], q.sym));
  assert.ok(back.endsWith("__dpf_parameters_end__\0\xfe\0"));
});
