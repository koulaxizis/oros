/* orOS Studio — StudioSf2 1.0.0 (STUDIO-DAW E2): SoundFont 2 (.sf2) files
   turned into Studio's own sample instruments (an .sfz text and WAV
   samples, saved like an imported SFZ folder, studio/sounds.js save()).
   Our own code after the SoundFont 2.04 specification; nothing in the
   file is run.
   - parse(arrayBuffer) → { presets: [{ i, name, bank, prog }], … } or
     throws Error("notsf2" | "bad")
   - build(sf, i) → { name, sfz, files: [{ name, data: Int16Array, rate }],
     skipped }: the preset's zones as <region> lines (key and velocity
     ranges, root key, tuning, volume, pan, the volume envelope, loops,
     start offset, exclusive class), one mono WAV per sample it uses.
     A stereo pair becomes two regions panned left and right.
   - wav(data, rate) → Uint8Array: a 16-bit mono WAV file.
   Lazy: loaded when a .sf2 is imported (window.StudioSf2; Node too). */
(function (root) {
  "use strict";

  var MAX_PRESETS = 4096, MAX_ZONES = 65536;
  // generator numbers (SoundFont 2.04, 8.1.2)
  var G = { startOff: 0, endOff: 1, loopStartOff: 2, loopEndOff: 3, startCoarse: 4, endCoarse: 12, pan: 17,
    delayVol: 33, attackVol: 34, holdVol: 35, decayVol: 36, sustainVol: 37, releaseVol: 38, instrument: 41,
    keyRange: 43, velRange: 44, loopStartCoarse: 45, keynum: 46, velocity: 47, atten: 48, loopEndCoarse: 50,
    coarseTune: 51, fineTune: 52, sampleID: 53, sampleModes: 54, scaleTuning: 56, exclusive: 57, rootKey: 58 };
  // preset-level values add to the instrument's (8.5); these are the ones Studio plays
  var ADD = [G.pan, G.delayVol, G.attackVol, G.holdVol, G.decayVol, G.sustainVol, G.releaseVol, G.atten, G.coarseTune, G.fineTune, G.scaleTuning];
  var DEF = {}; DEF[G.delayVol] = DEF[G.attackVol] = DEF[G.holdVol] = DEF[G.decayVol] = DEF[G.releaseVol] = -12000; DEF[G.scaleTuning] = 100; DEF[G.rootKey] = -1;

  function str(u8, a, n) {
    var s = "";
    for (var i = 0; i < n && u8[a + i]; i++) s += String.fromCharCode(u8[a + i]);
    return s.replace(/[\u0000-\u001f\u007f-￿]/g, "").trim();
  }
  function chunks(dv, a, b) {
    var out = [];
    while (a + 8 <= b) {
      var id = String.fromCharCode(dv.getUint8(a), dv.getUint8(a + 1), dv.getUint8(a + 2), dv.getUint8(a + 3)), n = dv.getUint32(a + 4, true);
      if (a + 8 + n > b) throw new Error("bad");
      var c = { id: id, a: a + 8, n: n };
      if (id === "LIST") c.type = String.fromCharCode(dv.getUint8(a + 8), dv.getUint8(a + 9), dv.getUint8(a + 10), dv.getUint8(a + 11));
      out.push(c);
      a += 8 + n + (n & 1);
    }
    return out;
  }
  function parse(ab) {
    var dv = new DataView(ab), u8 = new Uint8Array(ab);
    if (ab.byteLength < 12 || str(u8, 0, 4) !== "RIFF" || str(u8, 8, 4) !== "sfbk") throw new Error("notsf2");
    var top = chunks(dv, 12, Math.min(ab.byteLength, 8 + dv.getUint32(4, true))), sdta = null, pdta = null;
    top.forEach(function (c) { if (c.id === "LIST" && c.type === "sdta") sdta = c; if (c.id === "LIST" && c.type === "pdta") pdta = c; });
    if (!sdta || !pdta) throw new Error("bad");
    var smpl = null, P = {};
    chunks(dv, sdta.a + 4, sdta.a + sdta.n).forEach(function (c) { if (c.id === "smpl") smpl = c; });
    chunks(dv, pdta.a + 4, pdta.a + pdta.n).forEach(function (c) { P[c.id] = c; });
    if (!smpl || !P.phdr || !P.pbag || !P.pgen || !P.inst || !P.ibag || !P.igen || !P.shdr) throw new Error("bad");
    var rec = function (c, size, fn) { var n = Math.floor(c.n / size), out = []; if (n > MAX_ZONES * 4) throw new Error("bad"); for (var i = 0; i < n; i++) out.push(fn(c.a + i * size)); return out; };
    var phdr = rec(P.phdr, 38, function (a) { return { name: str(u8, a, 20), prog: dv.getUint16(a + 20, true), bank: dv.getUint16(a + 22, true), bag: dv.getUint16(a + 24, true) }; });
    var bag = function (c) { return rec(c, 4, function (a) { return dv.getUint16(a, true); }); };
    var gen = function (c) { return rec(c, 4, function (a) { return [dv.getUint16(a, true), dv.getInt16(a + 2, true), dv.getUint8(a + 2), dv.getUint8(a + 3)]; }); };
    var inst = rec(P.inst, 22, function (a) { return { name: str(u8, a, 20), bag: dv.getUint16(a + 20, true) }; });
    var shdr = rec(P.shdr, 46, function (a) {
      return { name: str(u8, a, 20), start: dv.getUint32(a + 20, true), end: dv.getUint32(a + 24, true), ls: dv.getUint32(a + 28, true), le: dv.getUint32(a + 32, true),
               rate: dv.getUint32(a + 36, true), pitch: dv.getUint8(a + 40), corr: dv.getInt8(a + 41), link: dv.getUint16(a + 42, true), type: dv.getUint16(a + 44, true) };
    });
    var sf = { phdr: phdr, pbag: bag(P.pbag), pgen: gen(P.pgen), inst: inst, ibag: bag(P.ibag), igen: gen(P.igen), shdr: shdr,
               dv: dv, smplA: smpl.a, smplN: Math.floor(smpl.n / 2) };
    // the last header of each list is the terminal record ("EOP", "EOI", "EOS")
    sf.presets = phdr.slice(0, Math.max(0, Math.min(MAX_PRESETS, phdr.length - 1))).map(function (p, i) { return { i: i, name: p.name || "Preset " + (i + 1), bank: p.bank, prog: p.prog }; })
      .sort(function (a, b) { return a.bank - b.bank || a.prog - b.prog || a.i - b.i; });
    if (!sf.presets.length) throw new Error("bad");
    return sf;
  }
  // the zones of a preset or an instrument: [{ g: {oper: value}, kr: [lo, hi], vr: [lo, hi] }],
  // the global zone (the first, when it has no terminal generator) folded into each
  function zones(bags, gens, from, to, term) {
    var out = [], glob = null;
    for (var z = from; z < to && z < bags.length - 1; z++) {
      var g = {}, a = bags[z], b = Math.min(bags[z + 1], gens.length);
      for (var k = a; k < b; k++) {
        var o = gens[k][0];
        g[o] = o === G.keyRange || o === G.velRange ? [gens[k][2], gens[k][3]] : gens[k][1];
      }
      if (g[term] === undefined) { if (z === from) glob = g; continue; }
      if (glob) Object.keys(glob).forEach(function (o) { if (g[o] === undefined) g[o] = glob[o]; });
      out.push(g);
    }
    return out;
  }
  function tc(v) { return Math.round(Math.pow(2, v / 1200) * 10000) / 10000; }     // timecents → seconds
  function r2(x) { return Math.round(x * 100) / 100; }
  function build(sf, i) {
    var p = sf.phdr[i];
    if (!p || i >= sf.phdr.length - 1) throw new Error("bad");
    var lines = [], used = {}, files = [], skipped = 0;
    zones(sf.pbag, sf.pgen, p.bag, sf.phdr[i + 1].bag, G.instrument).forEach(function (pz) {
      var ins = sf.inst[pz[G.instrument]];
      if (!ins || pz[G.instrument] >= sf.inst.length - 1) return;
      zones(sf.ibag, sf.igen, ins.bag, sf.inst[pz[G.instrument] + 1].bag, G.sampleID).forEach(function (iz) {
        var s = sf.shdr[iz[G.sampleID]];
        if (!s || (s.type & 0x8000) || !(s.end > s.start) || s.end > sf.smplN || !(s.rate >= 400)) { skipped++; return; }
        var v = function (o) { var x = iz[o] !== undefined ? iz[o] : DEF[o] !== undefined ? DEF[o] : 0; if (ADD.indexOf(o) >= 0 && pz[o] !== undefined) x += pz[o]; return x; };
        var kr = [0, 127], vr = [0, 127];
        [pz[G.keyRange], iz[G.keyRange]].forEach(function (r) { if (r) { kr[0] = Math.max(kr[0], r[0]); kr[1] = Math.min(kr[1], r[1]); } });
        [pz[G.velRange], iz[G.velRange]].forEach(function (r) { if (r) { vr[0] = Math.max(vr[0], r[0]); vr[1] = Math.min(vr[1], r[1]); } });
        if (kr[0] > kr[1] || vr[0] > vr[1]) return;
        var start = s.start + v(G.startOff) + v(G.startCoarse) * 32768, end = s.end + v(G.endOff) + v(G.endCoarse) * 32768;
        start = Math.max(s.start, Math.min(start, s.end - 1)); end = Math.max(start + 1, Math.min(end, s.end));
        var key = s.start + ":" + s.end, f = used[key];
        if (!f) {
          f = used[key] = { name: "s" + String(files.length + 1).padStart(4, "0") + ".wav" };
          var d = new Int16Array(s.end - s.start);
          for (var q = 0; q < d.length; q++) d[q] = sf.dv.getInt16(sf.smplA + (s.start + q) * 2, true);
          files.push({ name: f.name, data: d, rate: s.rate });
        }
        var root = v(G.rootKey) >= 0 ? v(G.rootKey) : s.pitch <= 127 ? s.pitch : 60;
        var o = ["sample=" + f.name, "lokey=" + kr[0], "hikey=" + kr[1], "pitch_keycenter=" + root, "lovel=" + vr[0], "hivel=" + vr[1]];
        var tune = v(G.fineTune) + s.corr, tr = v(G.coarseTune), att = v(G.atten), pan = v(G.pan) / 5;
        if (s.type === 4) pan -= 100; else if (s.type === 2) pan += 100;               // the left and right of a stereo pair
        pan = Math.max(-100, Math.min(100, Math.round(pan)));
        if (tune) o.push("tune=" + tune);
        if (tr) o.push("transpose=" + tr);
        if (att) o.push("volume=" + r2(-0.04 * att));                                   // cB, with the 0.4 most players use
        if (pan) o.push("pan=" + pan);
        if (v(G.scaleTuning) !== 100) o.push("pitch_keytrack=" + v(G.scaleTuning));
        if (start > s.start) o.push("offset=" + (start - s.start));
        [["ampeg_delay", G.delayVol], ["ampeg_attack", G.attackVol], ["ampeg_hold", G.holdVol], ["ampeg_decay", G.decayVol], ["ampeg_release", G.releaseVol]].forEach(function (q) {
          var x = tc(Math.max(-12000, Math.min(8000, v(q[1]))));
          if (x > 0.0011) o.push(q[0] + "=" + x);
        });
        var sus = Math.max(0, Math.min(1440, v(G.sustainVol)));
        if (sus) o.push("ampeg_sustain=" + r2(100 * Math.pow(10, -sus / 200)));
        var mode = v(G.sampleModes) & 3;
        if (mode === 1 || mode === 3) {
          var ls = s.ls + v(G.loopStartOff) + v(G.loopStartCoarse) * 32768 - s.start, le = s.le + v(G.loopEndOff) + v(G.loopEndCoarse) * 32768 - s.start;
          if (ls >= 0 && le > ls && le <= s.end - s.start) o.push("loop_mode=" + (mode === 1 ? "loop_continuous" : "loop_sustain"), "loop_start=" + ls, "loop_end=" + (le - 1));
        }
        if (v(G.exclusive)) o.push("group=" + v(G.exclusive), "off_by=" + v(G.exclusive));
        lines.push("<region> " + o.join(" "));
      });
    });
    var name = p.name || "SoundFont";
    return { name: name, sfz: "// " + name.replace(/[\r\n]+/g, " ") + " (bank " + p.bank + ", program " + p.prog + ")\n" + lines.join("\n") + "\n", files: files, skipped: skipped };
  }
  function wav(data, rate) {
    var n = data.length * 2, b = new Uint8Array(44 + n), dv = new DataView(b.buffer);
    var w = function (a, s) { for (var k = 0; k < s.length; k++) b[a + k] = s.charCodeAt(k); };
    w(0, "RIFF"); dv.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt "); dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
    dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, n, true);
    for (var i = 0; i < data.length; i++) dv.setInt16(44 + i * 2, data[i], true);
    return b;
  }

  var api = { VERSION: "1.0.0", G: G, parse: parse, build: build, wav: wav, zones: zones };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.StudioSf2 = api;
})(typeof window !== "undefined" ? window : this);
