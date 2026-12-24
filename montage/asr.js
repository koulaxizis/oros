// ============================================================
// orOS Montage — automatic subtitles: speech to text on the device
// with OpenAI's Whisper "tiny" model (MIT; ONNX export by Xenova for
// transformers.js, Apache-2.0) in ONNX Runtime Web (MIT, vendor/ort/,
// the same WebAssembly runtime Atelier uses). No library around it:
// the sound → log-mel picture, the greedy decoding with Whisper's
// timestamp rules and the byte-level BPE text are written here.
//   - nothing is downloaded until the user asks: then the runtime
//     (vendor/ort, this site) and the model (about 42 MB, from our own
//     unchanged copy on GitHub Pages, koulaxizis/oros-models-vision,
//     checked against the SHA-256 written below) are fetched once and kept in IndexedDB "oros-montage-ai", so it
//     works offline from then on; "Remove the speech model" deletes them
//   - the sound never leaves the device
//   MontageASR.ready(model?) → Promise<bool> (model on this device?)
//   MontageASR.prepare(model?, progress(f)?) → Promise<true> (download + load)
//   MontageASR.run(samples16k, { lang: "auto"|"en"|"el"|…, model?, progress(f, stage),
//     cancelled() }) → Promise<{ lang, cues: [{ start, end, text }] }>
//   model: "tiny" (default, what Montage, Lyric Sync and Notes use) or
//   "base" (SOLO-AS W2, the Assistant's voice input: about 77 MB, better
//   at Greek). Both share the runtime files; forget() removes every
//   model, forget("base") only that one.
// The pure steps (melFilters, logMel, decimate, applyTimestampRules,
// segmentsFrom, decodeText, splitCue) are unit-tested in node.
// UMD: module.exports in Node, window.MontageASR in the browser.
// ============================================================
(function (root) {
  "use strict";

  var SR = 16000, N_FFT = 400, HOP = 160, N_MELS = 80, N_FRAMES = 3000, CHUNK = 30;
  var LAYERS = 4, HEADS = 6, HEAD_DIM = 64;           // whisper-tiny (the default)
  var EOT = 50257, SOT = 50258, TRANSCRIBE = 50359, NO_TS = 50363, TS0 = 50364, TS_STEP = 0.02;
  var MAX_TOKENS = 224, MAX_INITIAL_TS = 1;
  // Our own unchanged copy of Xenova's export (koulaxizis/oros-models-vision,
  // index.json): size = bytes, sha = SHA-256, checked before a file is kept.
  var MIRROR = "https://koulaxizis.github.io/oros-models-vision/";
  var HF = MIRROR + "whisper-tiny/";
  var VOCAB = { size: 1036584, sha: "50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a" };
  var SUMS = {
    tiny: {
      enc: { size: 10124910, sha: "fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e" },
      dec: { size: 30727765, sha: "6c0c125986b007d2e3734bec84c18bda0152071b90b87fadac6d7764499927a0" },
      vocab: VOCAB,
      gen: { size: 3716, sha: "68ac791fcb4999461a313472125042934656240ba1cba7d1c2627fcbb19ac24c" }
    },
    base: {
      enc: { size: 23200850, sha: "3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9" },
      dec: { size: 53707539, sha: "a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861" },
      vocab: VOCAB,
      gen: { size: 3776, sha: "3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05" }
    }
  };
  var FILES = {
    js:   "../vendor/ort/ort.wasm.min.js",
    mjs:  "../vendor/ort/ort-wasm-simd-threaded.mjs",
    wasm: "../vendor/ort/ort-wasm-simd-threaded.wasm",
    enc:  HF + "onnx/encoder_model_quantized.onnx",
    dec:  HF + "onnx/decoder_model_merged_quantized.onnx",
    vocab: HF + "vocab.json",
    gen:  HF + "generation_config.json"
  };
  var FILES_VER = "ort1.22.0-whisper-tiny-q8";
  var MODEL_MB = 42, RUNTIME_MB = 11;
  // The models (same file layout on Hugging Face). tiny keeps the names
  // and version it always had, so a model already downloaded stays
  // valid; base gets keys of its own ("base.enc" …). The runtime files
  // (js, mjs, wasm) are shared and keep the tiny version string.
  // size + SHA-256 of each file (and of each part) from
  // oros-models-large/index.json; never edited by hand.
  var SMALL_SUMS = {
    enc: { size: 66182104, sha: "9f088ad0fe15ba2cf094c9fb22ac7fe1111fc9ef317c1e4d1f6a3bca38a931ba" },
    dec: { size: 233149327, sha: "795c61b344576719c2b249cc9911c78b4cc552c8c6a5407be21a3380a0791b13", parts: [
      { size: 95000000, sha: "1d52bbafed63af5fa915a36b81a9f9a80d9fd288034af53c2d007f77b0b79b9c" },
      { size: 95000000, sha: "757f26f9186e9b768f6e4c5b82d552b6c2c417e75af8d9a1ecff8ae6a07a3ff5" },
      { size: 43149327, sha: "aa2f1b0c35467b2dcea8a712ffa28faf53ef7061676677da03bb30e86bfad2e4" } ] },
    vocab: { size: 1036584, sha: "50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a" },
    gen: { size: 3893, sha: "f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0" }
  };
  var MODELS = {
    tiny: { hf: HF, layers: LAYERS, heads: HEADS, mb: MODEL_MB, ver: FILES_VER, pre: "", sums: SUMS.tiny },
    base: { hf: MIRROR + "whisper-base/", layers: 6, heads: 8, mb: 77,
            ver: "ort1.22.0-whisper-base-q8", pre: "base.", sums: SUMS.base }
  };
  // DICT-3: Whisper small (onnx-community q4 export, ~300 MB) from our
  // copy in koulaxizis/oros-models-large; the decoder is cut in parts
  // there (modelfetch.js joins and checks them). Offered only where
  // WebGPU works (gpuOk); it runs there with ONNX Runtime's WebGPU
  // build (vendor/ort, the same version), the CPU part of that build
  // where an operator has no GPU kernel.
  var LARGE = "https://koulaxizis.github.io/oros-models-large/";
  MODELS.small = { hf: LARGE + "whisper-small/", layers: 12, heads: 12, mb: 286, gpu: true,
                   ver: "ort1.22.0-whisper-small-q4", pre: "small.",
                   enc: "onnx/encoder_model_q4.onnx", dec: "onnx/decoder_model_merged_q4.onnx", sums: SMALL_SUMS };
  var RUNTIME = ["js", "mjs", "wasm"];
  var GPU_FILES = { js: "../vendor/ort/ort.webgpu.min.js", mjs: "../vendor/ort/ort-wasm-simd-threaded.jsep.mjs",
                    wasm: "../vendor/ort/ort-wasm-simd-threaded.jsep.wasm" };
  var GPU_VER = "ort1.22.0-webgpu", GPU_MB = 22;
  function modelOf(id) { return MODELS[id] ? id : "tiny"; }
  // → [{ key, url, ver }] of one model (runtime first)
  // The runtime's files: the plain build (keys js, mjs, wasm) or the
  // WebGPU build (keys g.js, g.mjs, g.wasm).
  function rtList(gpu) {
    return RUNTIME.map(function (k) {
      return gpu ? { key: "g." + k, url: GPU_FILES[k], ver: GPU_VER, name: k } : { key: k, url: FILES[k], ver: FILES_VER, name: k };
    });
  }
  function fileList(id) {
    var md = MODELS[modelOf(id)];
    return rtList(!!md.gpu).concat(
      [["enc", md.enc || "onnx/encoder_model_quantized.onnx"], ["dec", md.dec || "onnx/decoder_model_merged_quantized.onnx"],
       ["vocab", "vocab.json"], ["gen", "generation_config.json"]].map(function (x) {
        var f = { key: md.pre + x[0], url: md.hf + x[1], ver: md.ver, name: x[0] }, c = md.sums && md.sums[x[0]];
        if (c) { f.size = c.size; f.sha = c.sha; if (c.parts) f.parts = c.parts; }
        return f;
      }));
  }

  // ---------- Sound → log-mel ----------
  // librosa's mel filter bank (Slaney scale and norm), as Whisper uses:
  // n_mels rows of n_fft / 2 + 1 weights.
  function hzToMel(f) { return f < 1000 ? f * 3 / 200 : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27); }
  function melToHz(m) { return m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27)); }
  function melFilters(sr, nFft, nMels) {
    sr = sr || SR; nFft = nFft || N_FFT; nMels = nMels || N_MELS;
    var nb = Math.floor(nFft / 2) + 1, fft = [], mel = [], i, j;
    for (i = 0; i < nb; i++) fft.push(i * sr / nFft);
    var lo = hzToMel(0), hi = hzToMel(sr / 2);
    for (i = 0; i < nMels + 2; i++) mel.push(melToHz(lo + (hi - lo) * i / (nMels + 1)));
    var out = new Float32Array(nMels * nb);
    for (i = 0; i < nMels; i++) {
      var en = 2 / (mel[i + 2] - mel[i]);
      for (j = 0; j < nb; j++) {
        var lower = (fft[j] - mel[i]) / (mel[i + 1] - mel[i]), upper = (mel[i + 2] - fft[j]) / (mel[i + 2] - mel[i + 1]);
        out[i * nb + j] = Math.max(0, Math.min(lower, upper)) * en;
      }
    }
    return out;
  }
  var tables = null;
  function dftTables() {
    if (tables) return tables;
    var nb = N_FFT / 2 + 1, cos = new Float32Array(nb * N_FFT), sin = new Float32Array(nb * N_FFT), win = new Float32Array(N_FFT);
    for (var n = 0; n < N_FFT; n++) win[n] = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / N_FFT);   // periodic Hann
    for (var k = 0; k < nb; k++) for (var m = 0; m < N_FFT; m++) {
      var a = 2 * Math.PI * k * m / N_FFT;
      cos[k * N_FFT + m] = Math.cos(a); sin[k * N_FFT + m] = Math.sin(a);
    }
    tables = { cos: cos, sin: sin, win: win, mel: melFilters() };
    return tables;
  }
  // 16 kHz samples (at most 30 s; padded with silence) → the model's
  // input: N_MELS × N_FRAMES floats, row by row, like Whisper's
  // log_mel_spectrogram (centred STFT with reflect padding, power,
  // mel, log10, floor at max − 8, (x + 4) / 4).
  function logMel(samples) {
    var T = dftTables(), nb = N_FFT / 2 + 1, total = SR * CHUNK, pad = N_FFT / 2;
    var x = new Float32Array(total);
    x.set(samples.length > total ? samples.subarray(0, total) : samples);
    var used = Math.min(samples.length, total);
    var at = function (i) {                               // reflect padding
      if (i < 0) i = -i;
      if (i >= total) i = 2 * (total - 1) - i;
      return x[i];
    };
    var spec = new Float32Array(N_MELS * N_FRAMES), frame = new Float32Array(N_FFT), pw = new Float32Array(nb), max = -Infinity;
    for (var f = 0; f < N_FRAMES; f++) {
      var start = f * HOP - pad, silent = start > used + 1, i;
      if (!silent) {
        for (i = 0; i < N_FFT; i++) frame[i] = at(start + i) * T.win[i];
        for (var k = 0; k < nb; k++) {
          var re = 0, im = 0, o = k * N_FFT;
          for (i = 0; i < N_FFT; i++) { re += frame[i] * T.cos[o + i]; im -= frame[i] * T.sin[o + i]; }
          pw[k] = re * re + im * im;
        }
      }
      for (var mI = 0; mI < N_MELS; mI++) {
        var s = 0;
        if (!silent) for (var b = 0; b < nb; b++) s += T.mel[mI * nb + b] * pw[b];
        var v = Math.log(Math.max(s, 1e-10)) / Math.LN10;
        spec[mI * N_FRAMES + f] = v;
        if (v > max) max = v;
      }
    }
    for (var q = 0; q < spec.length; q++) spec[q] = (Math.max(spec[q], max - 8) + 4) / 4;
    return spec;
  }
  // 48 kHz → 16 kHz: low-pass (windowed sinc, 7.2 kHz) and keep every
  // third sample.
  var FIR = null;
  function decimate3(x) {
    if (!FIR) {
      FIR = new Float32Array(63);
      var s = 0, c = 7200 / 48000;
      for (var i = 0; i < 63; i++) {
        var n = i - 31, w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / 62) + 0.08 * Math.cos(4 * Math.PI * i / 62);
        FIR[i] = (n === 0 ? 2 * c : Math.sin(2 * Math.PI * c * n) / (Math.PI * n)) * w;
        s += FIR[i];
      }
      for (var j = 0; j < 63; j++) FIR[j] /= s;
    }
    var out = new Float32Array(Math.floor(x.length / 3));
    for (var o = 0; o < out.length; o++) {
      var acc = 0, c0 = o * 3;
      for (var t = 0; t < 63; t++) { var idx = c0 + t - 31; if (idx >= 0 && idx < x.length) acc += FIR[t] * x[idx]; }
      out[o] = acc;
    }
    return out;
  }

  // ---------- Decoding ----------
  // Whisper's rules for timestamp tokens, applied to one step's logits
  // (Float32Array over the vocabulary, changed in place); seq = tokens
  // sampled so far in this window (after the prompt).
  function applyTimestampRules(logits, seq, suppress, beginSuppress) {
    var V = logits.length, NEG = -Infinity, i;
    (suppress || []).forEach(function (id) { if (id < V) logits[id] = NEG; });
    logits[NO_TS] = NEG;
    if (!seq.length) (beginSuppress || []).forEach(function (id) { if (id < V) logits[id] = NEG; });
    var last = seq.length >= 1 && seq[seq.length - 1] >= TS0;
    var penult = seq.length < 2 || seq[seq.length - 2] >= TS0;
    if (last) {
      if (penult) for (i = TS0; i < V; i++) logits[i] = NEG;      // after a pair: text (or the end)
      else for (i = 0; i < EOT; i++) logits[i] = NEG;              // after text + one stamp: a stamp or the end
    }
    var stamps = seq.filter(function (t) { return t >= TS0; });
    if (stamps.length) {
      var lastTs = stamps[stamps.length - 1], upto = last && !penult ? lastTs : lastTs + 1;
      for (i = TS0; i < upto && i < V; i++) logits[i] = NEG;      // time never runs back
    }
    if (!seq.length) {
      for (i = 0; i < TS0; i++) logits[i] = NEG;                   // a window starts with a stamp
      for (i = TS0 + MAX_INITIAL_TS + 1; i < V; i++) logits[i] = NEG;
    }
    // a stamp wins when all stamps together are likelier than the best text token
    var m = NEG;
    for (i = 0; i < V; i++) if (logits[i] > m) m = logits[i];
    if (m === NEG) return logits;
    var sum = 0;
    for (i = 0; i < V; i++) if (logits[i] > NEG) sum += Math.exp(logits[i] - m);
    var lse = m + Math.log(sum), tsSum = 0, textMax = NEG;
    for (i = TS0; i < V; i++) if (logits[i] > NEG) tsSum += Math.exp(logits[i] - m);
    for (i = 0; i < TS0; i++) if (logits[i] > textMax) textMax = logits[i];
    if (tsSum > 0 && m + Math.log(tsSum) - lse > textMax - lse) for (i = 0; i < TS0; i++) logits[i] = NEG;
    return logits;
  }
  // The tokens of one window → segments [{ t0, t1, ids }] (seconds into
  // the window) and how far the window was used (seconds).
  function segmentsFrom(tokens, winLen) {
    var isTs = tokens.map(function (t) { return t >= TS0; }), segs = [];
    var single = isTs.length >= 2 && !isTs[isTs.length - 2] && isTs[isTs.length - 1];
    var cuts = [];
    for (var i = 1; i < tokens.length; i++) if (isTs[i] && isTs[i - 1]) cuts.push(i);
    var tsOf = function (t) { return (t - TS0) * TS_STEP; };
    if (cuts.length) {
      if (single) cuts.push(tokens.length);
      var from = 0;
      cuts.forEach(function (c) {
        var part = tokens.slice(from, c);
        if (part.length >= 2 && part[0] >= TS0 && part[part.length - 1] >= TS0) {
          segs.push({ t0: tsOf(part[0]), t1: tsOf(part[part.length - 1]), ids: part.slice(1, -1).filter(function (t) { return t < EOT; }) });
        }
        from = c;
      });
      var advance = single ? winLen : tsOf(tokens[cuts[cuts.length - 1] - 1]);
      return { segs: segs, advance: Math.max(advance, 0.5) };
    }
    var stamps = tokens.filter(function (t) { return t >= TS0; });
    var ids = tokens.filter(function (t) { return t < EOT; });
    if (ids.length) {
      var t1 = stamps.length && tsOf(stamps[stamps.length - 1]) > (stamps.length > 1 ? tsOf(stamps[0]) : 0) ? tsOf(stamps[stamps.length - 1]) : winLen;
      segs.push({ t0: stamps.length ? tsOf(stamps[0]) : 0, t1: t1, ids: ids });
    }
    return { segs: segs, advance: winLen };
  }
  // GPT-2 byte-level BPE: token text → bytes → UTF-8.
  var BYTE_OF = null;
  function byteMap() {
    if (BYTE_OF) return BYTE_OF;
    var bs = [], i;
    for (i = 33; i <= 126; i++) bs.push(i);
    for (i = 161; i <= 172; i++) bs.push(i);
    for (i = 174; i <= 255; i++) bs.push(i);
    var cs = bs.slice(), n = 0;
    for (i = 0; i < 256; i++) if (bs.indexOf(i) < 0) { bs.push(i); cs.push(256 + n); n++; }
    BYTE_OF = {};
    bs.forEach(function (b, k) { BYTE_OF[String.fromCharCode(cs[k])] = b; });
    return BYTE_OF;
  }
  function utf8(bytes) {
    var out = "", i = 0;
    while (i < bytes.length) {
      var b = bytes[i], cp, need;
      if (b < 0x80) { cp = b; need = 0; } else if (b >= 0xc0 && b < 0xe0) { cp = b & 31; need = 1; }
      else if (b >= 0xe0 && b < 0xf0) { cp = b & 15; need = 2; } else if (b >= 0xf0 && b < 0xf8) { cp = b & 7; need = 3; }
      else { i++; continue; }                         // a stray byte (a token cut mid-letter): dropped
      if (i + need >= bytes.length) break;           // a letter cut at the end: dropped
      var ok = true;
      for (var k = 1; k <= need; k++) { if ((bytes[i + k] & 0xc0) !== 0x80) { ok = false; break; } cp = (cp << 6) | (bytes[i + k] & 63); }
      if (!ok) { i++; continue; }
      out += String.fromCodePoint(cp);
      i += need + 1;
    }
    return out;
  }
  // token ids → text (vocabInv: id → token string)
  function decodeText(ids, vocabInv) {
    var map = byteMap(), bytes = [];
    ids.forEach(function (id) {
      var s = vocabInv[id];
      if (typeof s !== "string" || /^<\|.*\|>$/.test(s)) return;
      for (var i = 0; i < s.length; i++) { var b = map[s[i]]; if (b !== undefined) bytes.push(b); }
    });
    return utf8(bytes).replace(/\s+/g, " ").trim();
  }
  // A long line → pieces of at most maxChars (by words), the time
  // shared by length.
  function splitCue(c, maxChars) {
    maxChars = maxChars || 84;
    if (c.text.length <= maxChars) return [c];
    var words = c.text.split(" "), parts = [], cur = "";
    words.forEach(function (w) {
      if (cur && (cur + " " + w).length > maxChars) { parts.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
    });
    if (cur) parts.push(cur);
    var total = parts.reduce(function (n, p) { return n + p.length; }, 0), t = c.start, out = [];
    parts.forEach(function (p, i) {
      var end = i === parts.length - 1 ? c.end : t + (c.end - c.start) * p.length / total;
      out.push({ start: Math.round(t * 1000) / 1000, end: Math.round(end * 1000) / 1000, text: p });
      t = end;
    });
    return out;
  }

  // Transcribe 16 kHz samples with loaded models:
  //   m = { ort, enc, dec (InferenceSessions), vocabInv, gen (generation_config) }
  // → { lang, cues }. Works in node (onnxruntime-node) and the browser.
  async function transcribe(m, samples, opts) {
    opts = opts || {};
    var progress = opts.progress || function () {}, cancelled = opts.cancelled || function () { return false; };
    var T = m.ort.Tensor, gen = m.gen || {}, langIds = gen.lang_to_id || {};
    var suppress = Array.isArray(gen.suppress_tokens) ? gen.suppress_tokens : [];
    var beginSuppress = Array.isArray(gen.begin_suppress_tokens) ? gen.begin_suppress_tokens : [220, EOT];
    var total = samples.length / SR, seek = 0, cues = [], lang = opts.lang && opts.lang !== "auto" ? opts.lang : null;
    var layers = m.layers || LAYERS, heads = m.heads || HEADS;
    var emptyPast = function () { return new T("float32", new Float32Array(0), [1, heads, 0, HEAD_DIM]); };
    // DICT-1: opts.spans = [{ start, end }] seconds (montage/vad.js
    // windows): only those parts are heard; without it, everything.
    var spans = Array.isArray(opts.spans) ? opts.spans : [{ start: 0, end: total }], si = 0, stop = total;
    if (spans.length) { seek = spans[0].start; stop = Math.min(total, spans[0].end); }
    while (si < spans.length) {
      if (seek >= stop - 0.2) {
        if (++si >= spans.length) break;
        seek = spans[si].start; stop = Math.min(total, spans[si].end);
        continue;
      }
      if (cancelled()) throw new Error("cancelled");
      var a = Math.floor(seek * SR), win = samples.subarray(a, Math.min(samples.length, a + SR * CHUNK, Math.ceil(stop * SR))), winLen = win.length / SR;
      progress(seek / total, "listen");
      // a quiet window is skipped whole
      var peak = 0;
      for (var pi = 0; pi < win.length; pi++) if (Math.abs(win[pi]) > peak) peak = Math.abs(win[pi]);
      if (peak < 0.003) { seek += winLen; continue; }
      await pause();
      var mel = logMel(win);
      var encOut = await exclusive(() => m.enc.run({ input_features: new T("float32", mel, [1, N_MELS, N_FRAMES]) }));
      var hidden = encOut.last_hidden_state;
      // the language: given, or the likeliest language token after SOT
      if (!lang) {
        var lo = await exclusive(() => m.dec.run(decFeeds(T, [SOT], hidden, null, emptyPast, layers)));
        drop(m, lo, null);
        var lg = lo.logits.data, best = -Infinity;
        // opts.langs: only these may win (dictation: the orOS languages; a
        // short "Καλημέρα" otherwise came out as Japanese)
        var only = opts.langs && opts.langs.length ? opts.langs : null;
        Object.keys(langIds).forEach(function (k) {
          var id = langIds[k], code = k.replace(/[<|>]/g, "");
          if (only && only.indexOf(code) < 0) return;
          if (lg[id] > best) { best = lg[id]; lang = code; }
        });
        lang = lang || "en";
      }
      var langTok = langIds["<|" + lang + "|>"] || langIds["<|en|>"] || 50259;
      var prompt = [SOT, langTok, TRANSCRIBE], seq = [], past = null, input = prompt;
      while (seq.length < MAX_TOKENS) {
        if (cancelled()) throw new Error("cancelled");
        var out = await exclusive(() => m.dec.run(decFeeds(T, input, hidden, past, emptyPast, layers)));
        var V = out.logits.dims[2], n = out.logits.dims[1];
        var logits = Float32Array.from(out.logits.data.subarray((n - 1) * V, n * V));
        applyTimestampRules(logits, seq, suppress, beginSuppress);
        var tok = 0, bv = -Infinity;
        for (var i = 0; i < V; i++) if (logits[i] > bv) { bv = logits[i]; tok = i; }
        if (tok === EOT || bv === -Infinity) { drop(m, out, null); break; }
        seq.push(tok);
        // DICT-2: greedy decoding can get stuck repeating itself
        // ("πως πως πως …"): keep the first time, stop there.
        var lp = loopAt(seq);
        if (lp >= 0) { seq.length = lp; drop(m, out, null); break; }
        var nextPast = presents(out, past, layers);
        drop(m, out, nextPast);
        drop(m, past, nextPast);
        past = nextPast;
        input = [tok];
        if (seq.length % 8 === 0) progress(Math.min(0.99, (seek + Math.min(winLen, lastStamp(seq))) / total), "write");
      }
      drop(m, past, null);
      drop(m, { h: hidden }, null);
      var r = segmentsFrom(seq, winLen);
      r.segs.forEach(function (s) {
        var text = decodeText(s.ids, m.vocabInv);
        if (!text || !(s.t1 > s.t0)) return;
        splitCue({ start: seek + s.t0, end: Math.min(total, seek + s.t1), text: text }, 84).forEach(function (c) { if (c.end - c.start >= 0.1) cues.push(c); });
      });
      seek += Math.min(winLen, r.advance);
    }
    progress(1, "write");
    return { lang: lang, cues: cues };
  }
  // The same 1..12 tokens three times in a row at the end of seq (a
  // single token: four times) → where the repeats start (the first
  // copy is kept), else -1.
  function loopAt(seq) {
    var n = seq.length;
    for (var k = 1; k <= 12; k++) {
      var times = k === 1 ? 4 : 3;
      if (n < k * times) break;
      var same = true;
      for (var r = 1; r < times && same; r++) {
        for (var i = 0; i < k; i++) if (seq[n - 1 - i] !== seq[n - 1 - i - r * k]) { same = false; break; }
      }
      if (same) return n - (times - 1) * k;
    }
    return -1;
  }
  // DICT-3: on the GPU, tensors are freed by hand: every GPU tensor of
  // `from` that `keep` does not hold any more.
  function drop(m, from, keep) {
    if (!m.gpu || !from) return;
    var kept = [];
    if (keep) Object.keys(keep).forEach(function (k) { kept.push(keep[k]); });
    Object.keys(from).forEach(function (k) {
      var x = from[k];
      if (x && x.location === "gpu-buffer" && kept.indexOf(x) < 0 && typeof x.dispose === "function") { try { x.dispose(); } catch (e) {} }
    });
  }
  function lastStamp(seq) { for (var i = seq.length - 1; i >= 0; i--) if (seq[i] >= TS0) return (seq[i] - TS0) * TS_STEP; return 0; }
  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function decFeeds(T, ids, hidden, past, emptyPast, layers) {
    var f = {
      input_ids: new T("int64", BigInt64Array.from(ids.map(function (x) { return BigInt(x); })), [1, ids.length]),
      encoder_hidden_states: hidden,
      use_cache_branch: new T("bool", [!!past], [1])
    };
    for (var l = 0; l < (layers || LAYERS); l++) ["decoder.key", "decoder.value", "encoder.key", "encoder.value"].forEach(function (k) {
      f["past_key_values." + l + "." + k] = past ? past[l + "." + k] : emptyPast();
    });
    return f;
  }
  // The cache for the next step: the new self-attention keys / values,
  // and the encoder ones from the first step (they never change).
  function presents(out, past, layers) {
    var p = {};
    for (var l = 0; l < (layers || LAYERS); l++) {
      p[l + ".decoder.key"] = out["present." + l + ".decoder.key"];
      p[l + ".decoder.value"] = out["present." + l + ".decoder.value"];
      p[l + ".encoder.key"] = past ? past[l + ".encoder.key"] : out["present." + l + ".encoder.key"];
      p[l + ".encoder.value"] = past ? past[l + ".encoder.value"] : out["present." + l + ".encoder.value"];
    }
    return p;
  }
  function invertVocab(vocab) {
    var inv = [];
    Object.keys(vocab).forEach(function (k) { inv[vocab[k]] = k; });
    return inv;
  }

  var pure = {
    melFilters: melFilters, logMel: logMel, decimate3: decimate3, applyTimestampRules: applyTimestampRules,
    segmentsFrom: segmentsFrom, loopAt: loopAt, decodeText: decodeText, splitCue: splitCue, transcribe: transcribe, invertVocab: invertVocab,
    FILES: FILES, MODEL_MB: MODEL_MB, RUNTIME_MB: RUNTIME_MB, TS0: TS0, EOT: EOT,
    MODELS: MODELS, fileList: fileList, modelOf: modelOf
  };
  if (typeof module === "object" && module.exports) { module.exports = pure; return; }

  // ---------- Browser: files (IndexedDB) and runtime ----------
  var DB_NAME = "oros-montage-ai", dbP = null;
  function db() {
    if (!dbP) {
      dbP = new Promise(function (resolve, reject) {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains("files")) req.result.createObjectStore("files"); };
        req.onsuccess = function () { var d = req.result; d.onversionchange = function () { d.close(); dbP = null; }; resolve(d); };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error("blocked")); };
      });
      dbP.catch(function () { dbP = null; });
    }
    return dbP;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction("files", mode), res, r = fn(t.objectStore("files"));
        if (r) r.onsuccess = function () { res = r.result; };
        t.oncomplete = function () { resolve(res); };
        t.onerror = t.onabort = function () { reject(t.error || new Error("idb")); };
      });
    });
  }
  function stored(f) {
    return tx("readonly", function (s) { return s.get(f.key); }).then(function (rec) {
      return rec && rec.v === f.ver && rec.blob instanceof Blob ? rec.blob : null;
    }, function () { return null; });
  }
  function ready(model) {
    return Promise.all(fileList(model).map(stored)).then(function (l) { return l.every(Boolean); }, function () { return false; });
  }
  function fetchFile(url, onBytes, signal) {
    return fetch(url, { cache: "no-cache", signal: signal, credentials: "omit" }).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      if (!res.body || !res.body.getReader) return res.blob().then(function (b) { onBytes(b.size); return b; });
      var reader = res.body.getReader(), parts = [];
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return new Blob(parts);
          parts.push(r.value); onBytes(r.value.byteLength);
          return pump();
        });
      }
      return pump();
    });
  }
  // → { js, mjs, wasm, enc, dec, vocab, gen } blobs of one model
  function files(model, onProgress, signal) {
    var md = MODELS[modelOf(model)], list = fileList(model), got = {}, done = 0, total = (md.mb + (md.gpu ? GPU_MB : RUNTIME_MB)) * 1024 * 1024;
    return list.reduce(function (p, f) {
      var name = f.name || f.key;
      return p.then(function () {
        return stored(f).then(function (b) {
          if (b) { got[name] = b; return; }
          return (f.sha ? fetchChecked : function (g, b, sg) { return fetchFile(g.url, b, sg); })(f, function (n) { done += n; if (onProgress) onProgress(Math.min(0.99, done / total)); }, signal).then(function (blob) {
            got[name] = blob;
            return tx("readwrite", function (s) { s.put({ v: f.ver, blob: blob }, f.key); }).catch(function () {});
          });
        });
      });
    }, Promise.resolve()).then(function () { if (onProgress) onProgress(1); return got; });
  }
  // forget() = every model and the runtime (Montage's "Remove the speech
  // model"); forget("base") = only that model's own files.
  function forget(model) {
    if (!model) { modelsP = {}; return tx("readwrite", function (s) { s.clear(); }).catch(function () {}); }
    var id = modelOf(model);
    delete modelsP[id];
    return tx("readwrite", function (s) {
      fileList(id).forEach(function (f) { if (RUNTIME.indexOf(f.name) < 0) s.delete(f.key); });
    }).catch(function () {});
  }

  var modelsP = {};
  function loadScript(blob) {
    return new Promise(function (resolve, reject) {
      if (root.ort && root.ort.InferenceSession) { resolve(); return; }
      var s = document.createElement("script");
      s.src = URL.createObjectURL(new Blob([blob], { type: "text/javascript" }));
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("script")); };
      document.head.appendChild(s);
    });
  }
  function models(model, onProgress, signal) {
    var id = modelOf(model), md = MODELS[id];
    if (modelsP[id]) return modelsP[id];
    var mp = modelsP[id] = files(id, onProgress, signal).then(function (f) {
      return useRuntime(f, !!md.gpu).then(function (ort) {
        var gpu = !!md.gpu && rtKind === "gpu";
        if (md.gpu && !gpu) throw new Error("gpu");
        var mk = function (b, outs) {
          return b.arrayBuffer().then(function (buf) {
            var o = { executionProviders: gpu ? ["webgpu", "wasm"] : ["wasm"] };
            // on the GPU the caches stay there between decoder steps
            if (gpu && outs) o.preferredOutputLocation = outs;
            return ort.InferenceSession.create(new Uint8Array(buf), o);
          });
        };
        var keep = {};
        if (gpu) for (var l = 0; l < md.layers; l++) ["decoder.key", "decoder.value", "encoder.key", "encoder.value"].forEach(function (k) { keep["present." + l + "." + k] = "gpu-buffer"; });
        return Promise.all([mk(f.enc, gpu ? { last_hidden_state: "gpu-buffer" } : null), mk(f.dec, gpu ? keep : null), f.vocab.text(), f.gen.text()]).then(function (r) {
          return { ort: ort, enc: r[0], dec: r[1], vocabInv: invertVocab(JSON.parse(r[2])), gen: JSON.parse(r[3]),
                   layers: md.layers, heads: md.heads, gpu: gpu };
        });
      });
    });
    mp.catch(function () { if (modelsP[id] === mp) delete modelsP[id]; });
    return mp;
  }


  // samples: Float32Array at 16 kHz (decimate3 a 48 kHz mix first)
  function run(samples, opts) {
    opts = opts || {};
    var progress = opts.progress || function () {};
    return models(opts.model, function (f) { progress(f, "download"); }, opts.signal).then(function (m) {
      return transcribe(m, samples, opts);
    });
  }

  // ---------- DICT-1: the runtime and single files for other models ----------
  // (Silero VAD, montage/vad.js): the same runtime and IndexedDB.
  // file(f) = { key, ver, url, size, sha }: kept only when it is exactly
  // that copy (size and SHA-256).
  var rtP = null, rtKind = "";
  // Loads one runtime build into the page (only one can be there):
  // blobs = { js, mjs, wasm } of the plain or the WebGPU build.
  function useRuntime(blobs, gpu) {
    if (root.ort && root.ort.InferenceSession && rtKind) return Promise.resolve(root.ort);
    return loadScript(blobs.js).then(function () {
      var ort = root.ort;
      if (!ort || !ort.InferenceSession) throw new Error("runtime");
      if (!rtKind) {
        rtKind = gpu ? "gpu" : "wasm";
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        ort.env.wasm.wasmPaths = {
          mjs: URL.createObjectURL(new Blob([blobs.mjs], { type: "text/javascript" })),
          wasm: URL.createObjectURL(new Blob([blobs.wasm], { type: "application/wasm" }))
        };
      }
      return ort;
    });
  }
  // runtime(): the runtime for another model (Silero VAD): the one
  // already loaded, else the WebGPU build when this device dictates
  // with Whisper small on WebGPU (so both can live in one page).
  function runtime(onProgress, signal) {
    if (rtP) return rtP;
    if (root.ort && root.ort.InferenceSession && rtKind) return (rtP = Promise.resolve(root.ort));
    var gpu = preferred() === "small" && !!(root.navigator && navigator.gpu);
    var got = {}, done = 0, total = (gpu ? GPU_MB : RUNTIME_MB) * 1024 * 1024;
    var p = rtP = rtList(gpu).reduce(function (q, f) {
      return q.then(function () {
        return stored(f).then(function (b) {
          if (b) { got[f.name] = b; return; }
          return fetchFile(f.url, function (n) { done += n; if (onProgress) onProgress(Math.min(0.99, done / total)); }, signal).then(function (blob) {
            got[f.name] = blob;
            return tx("readwrite", function (s) { s.put({ v: f.ver, blob: blob }, f.key); }).catch(function () {});
          });
        });
      });
    }, Promise.resolve()).then(function () {
      return useRuntime(got, gpu);
    }).then(function (ort) { if (onProgress) onProgress(1); return ort; });
    p.catch(function () { if (rtP === p) rtP = null; });
    return p;
  }
  // A file with a SHA-256 (and maybe parts): modelfetch.js (next to
  // shell.js) downloads and checks it.
  var mfP = null;
  function fetchChecked(f, onBytes, signal) {
    if (!mfP) {
      mfP = root.OrosModelFetch ? Promise.resolve(root.OrosModelFetch) : new Promise(function (resolve, reject) {
        var sc = document.createElement("script"), me = document.querySelector('script[src*="asr.js"]');
        var src = me ? me.src : "", m = src.match(/[?&]v=([^&#]+)/);
        sc.src = (src ? src.replace(/[^/]*$/, "") : "../montage/") + "../modelfetch.js" + (m ? "?v=" + m[1] : "");
        sc.onload = function () { root.OrosModelFetch ? resolve(root.OrosModelFetch) : reject(new Error("load")); };
        sc.onerror = function () { sc.remove(); reject(new Error("load")); };
        document.head.appendChild(sc);
      });
      mfP.catch(function () { mfP = null; });
    }
    return mfP.then(function (MF) {
      return MF.get({ url: f.url, size: f.size, sha: f.sha, parts: f.parts }, {
        onBytes: onBytes, cancelled: function () { return !!(signal && signal.aborted); }
      });
    });
  }
  // Whisper small is offered only where WebGPU gives an adapter.
  function gpuOk() {
    try {
      if (!root.navigator || !navigator.gpu || !MODELS.small.sums) return Promise.resolve(false);
      return navigator.gpu.requestAdapter().then(function (a) { return !!a; }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function hexOf(buf) {
    var b = new Uint8Array(buf), out = "";
    for (var i = 0; i < b.length; i++) out += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return out;
  }
  function oneFile(f, onBytes, signal) {
    return stored(f).then(function (b) {
      if (b) return b;
      return fetchFile(f.url, onBytes || function () {}, signal).then(function (blob) {
        if (blob.size !== f.size) throw new Error("hash");
        return blob.arrayBuffer().then(function (buf) { return crypto.subtle.digest("SHA-256", buf); }).then(function (d) {
          if (hexOf(d) !== f.sha) throw new Error("hash");
          return tx("readwrite", function (s) { s.put({ v: f.ver, blob: blob }, f.key); }).catch(function () {}).then(function () { return blob; });
        });
      });
    });
  }
  function hasFile(f) { return stored(f).then(Boolean, function () { return false; }); }
  // DICT-2: the speech model this device uses for dictation (Notes, the
  // Assistant): device-local, "base" until the person picks another.
  var PREF_KEY = "oros-asr-model";
  function preferred() {
    try { var v = localStorage.getItem(PREF_KEY); if (v && MODELS[v] && (v !== "small" || MODELS.small.sums)) return v; } catch (e) {}
    return "base";
  }
  // One model run at a time for every session on this page (Whisper and
  // Silero VAD): ONNX Runtime's WebGPU build throws "Session already
  // started" when two runs overlap; for the WASM build it costs nothing.
  var gate = null;   // set on first use: in node this line never runs, yet transcribe calls exclusive
  function exclusive(fn) {
    var p = (gate || Promise.resolve()).then(fn);
    gate = p.catch(function () {});
    return p;
  }
  function setPreferred(v) { try { if (MODELS[v]) localStorage.setItem(PREF_KEY, v); } catch (e) {} }
  // The language the person speaks (shared by Notes Dictate and the
  // Assistant): "auto" lets Whisper find it, else a fixed language.
  // Nothing chosen: Greek with a Greek orOS (Whisper given the language
  // writes it reliably); with an English orOS, Greek from the browser's
  // languages, else automatic, because an English orOS does not mean
  // English speech (a Greek speaker forced to "en" got English
  // translations). German is a choice of its own (LANG-0: orOS speaks
  // English and Greek; other languages only when picked).
  // "auto" chooses among the orOS languages only (SPEAK_AUTO, passed as opts.langs).
  // LANG-DL Λ4: + the languages added in Settings › Languages on this
  // device (oros-langs, langs.js), each a language Whisper knows; they are
  // a choice here and among the languages "auto" chooses from.
  var LANG_KEY = "oros-asr-lang", SPEAK = ["auto", "el", "en", "de"];
  var WHISPER_ADD = ["ar", "bg", "cs", "es", "fi", "fr", "hu", "it", "ja", "nl", "pl", "pt", "ro", "ru", "sq", "sv", "tr", "uk", "zh"];
  function speakAdded() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem("oros-langs") || "null"); } catch (e) { o = null; }
    if (!o || typeof o !== "object" || Array.isArray(o)) return [];
    return WHISPER_ADD.filter(function (c) { return Object.prototype.hasOwnProperty.call(o, c); });
  }
  function speakOk(v) { return !!v && (SPEAK.indexOf(v) >= 0 || speakAdded().indexOf(v) >= 0); }
  function speakAuto() { return ["el", "en"].concat(speakAdded()); }
  function speakLang(ui) {
    var v = null;
    try { v = localStorage.getItem(LANG_KEY); } catch (e) {}
    if (speakOk(v)) return v;
    if (ui === "el") return ui;
    // an English orOS: Greek among the browser's languages wins
    // (detection on one short phrase is unreliable with tiny and base)
    var nl = (root.navigator && (navigator.languages || [navigator.language])) || [];
    for (var i = 0; i < nl.length; i++) {
      var c = String(nl[i] || "").slice(0, 2).toLowerCase();
      if (c === "el") return c;
    }
    return "auto";
  }
  function speakChoice() { try { var v = localStorage.getItem(LANG_KEY); return speakOk(v) ? v : ""; } catch (e) { return ""; } }
  function setSpeakLang(v) { try { if (!v) localStorage.removeItem(LANG_KEY); else if (speakOk(v)) localStorage.setItem(LANG_KEY, v); } catch (e) {} }
  // The model to use: the one chosen on this device, else small where
  // WebGPU works and base elsewhere (DICT-3).
  function pick() {
    var v = null;
    try { v = localStorage.getItem(PREF_KEY); } catch (e) {}
    if (v && MODELS[v]) return Promise.resolve(preferred());
    return gpuOk().then(function (g) { return g ? "small" : "base"; }, function () { return "base"; });
  }

  root.MontageASR = {
    ready: ready, run: run, forget: forget, decimate3: decimate3, MODEL_MB: MODEL_MB, RUNTIME_MB: RUNTIME_MB,
    melFilters: melFilters, logMel: logMel, splitCue: splitCue,
    runtime: runtime, file: oneFile, has: hasFile, preferred: preferred, setPreferred: setPreferred, gpuOk: gpuOk, pick: pick, exclusive: exclusive,
    speakLang: speakLang, speakChoice: speakChoice, setSpeakLang: setSpeakLang, speakAdded: speakAdded,
    get SPEAK_AUTO() { return speakAuto(); },
    mbOf: function (model) { return MODELS[modelOf(model)].mb; },
    // the runtime a model needs: the WebGPU build for small, else the WASM one
    rtMbOf: function (model) { return MODELS[modelOf(model)].gpu ? GPU_MB : RUNTIME_MB; },
    // download (if needed) and load a model ahead of the first run
    prepare: function (model, onProgress, signal) { return models(model, onProgress, signal).then(function () { return true; }); }
  };
})(typeof window !== "undefined" ? window : this);
