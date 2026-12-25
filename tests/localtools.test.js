// LOCAL-TOOLS (image tools study P10, Chris 2026-12-21): programs on this
// computer through orOS Bridge, a closed list. Pure parts, and a whole job
// against a fake bridge that speaks oros-bridge 0.18.0's protocol.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const LT = require("../localtools.js");

const ROOT = path.join(__dirname, "..");

test("the closed list matches the bridge's jobs and tools", () => {
  const jobs = ["pdf-compress", "pdf-web", "pdf-check", "image-convert", "image-cmyk", "meta-read", "ocr",
    "media-convert", "doc-convert", "blender-render", "upscale-gpu"];
  assert.deepStrictEqual(Object.keys(LT.ACTIONS).sort(), jobs.sort());
  Object.keys(LT.ACTIONS).forEach((a) => {
    const A = LT.ACTIONS[a];
    assert.ok(LT.TOOLS.includes(A.tool), a);
    // every tool has its guide page (TOOL-GUIDE)
    assert.ok(fs.existsSync(path.join(ROOT, "help/topics/tool-" + A.tool + ".en.txt")), A.tool);
    assert.ok(["file", "report"].includes(A.out));
    assert.ok(A.inside, a + " names its way inside orOS");
    assert.ok(LT.STR.en["in." + A.inside] && LT.STR.el["in." + A.inside], A.inside);
    assert.ok(LT.STR.en["a." + a] && LT.STR.el["a." + a], a);
  });
});

test("jobs offered for a selection, one kind of file at a time", () => {
  assert.deepStrictEqual(LT.actionsFor(["a.pdf", "B.PDF"]), ["pdf-compress", "pdf-web", "pdf-check", "meta-read"]);
  assert.ok(LT.actionsFor(["a.jpg"]).includes("upscale-gpu"));
  assert.ok(LT.actionsFor(["a.jpg"]).includes("ocr"));
  assert.deepStrictEqual(LT.actionsFor(["a.pdf", "b.jpg"]), ["meta-read"]);
  assert.deepStrictEqual(LT.actionsFor(["notes"]), []);
  assert.deepStrictEqual(LT.actionsFor(["scene.blend"]), ["blender-render"]);
  assert.deepStrictEqual(LT.actionsFor(["a.mp4"], ["media-convert"]), ["media-convert"]);
});

test("options: listed values and ranges only", () => {
  assert.deepStrictEqual(LT.cleanOptions("pdf-compress", { preset: "printer", extra: "-dNOSAFER" }), { preset: "printer" });
  assert.deepStrictEqual(LT.cleanOptions("pdf-compress", { preset: "/etc/passwd" }), { preset: "ebook" });
  assert.deepStrictEqual(LT.cleanOptions("image-convert", { format: "jpg", quality: 250, width: "800" }), { format: "jpg", quality: 92, width: 800 });
  assert.deepStrictEqual(LT.cleanOptions("media-convert", { preset: "mp3", height: "720" }), { preset: "mp3", height: 720 });
  assert.deepStrictEqual(LT.cleanOptions("upscale-gpu", {}), { model: "realesrgan-x4plus", scale: 4 });
  assert.strictEqual(LT.cleanOptions("rm-rf", {}), null);
});

test("tools from the bridge, made safe", () => {
  const m = LT.cleanTools([
    { id: "ghostscript", found: true, version: "10.04.0", actions: ["pdf-compress", "evil"], install: "later" },
    { id: "evil", found: true },
    { id: "ffmpeg", found: false, install: "bridge", actions: ["media-convert"] }
  ]);
  assert.deepStrictEqual(Object.keys(m), ["ghostscript", "ffmpeg"]);
  assert.deepStrictEqual(m.ghostscript.actions, ["pdf-compress"]);
  assert.strictEqual(m.ffmpeg.install, "bridge");
});

test("blocks and names", () => {
  const b = LT.block(7, 1, 4194304, new Uint8Array([1, 2, 3]));
  assert.strictEqual(String.fromCharCode(...b.slice(0, 4)), "ORU1");
  const dv = new DataView(b.buffer);
  assert.deepStrictEqual([dv.getUint32(4, true), dv.getUint32(8, true), dv.getUint32(12, true)], [7, 1, 4194304]);
  const f = new Uint8Array(15);
  f.set([79, 82, 70, 49]); new DataView(f.buffer).setUint32(4, 10, true); new DataView(f.buffer).setUint32(8, 3, true); f.set([9, 8, 7], 12);
  assert.deepStrictEqual(Array.from(LT.parseBlock(f.buffer).data), [9, 8, 7]);
  assert.strictEqual(LT.parseBlock(f.buffer.slice(0, 13)), null);
  assert.strictEqual(LT.outName("Cover.png", "image-cmyk", "out.tif", "cmyk"), "Cover (cmyk).tif");
  assert.strictEqual(LT.outName("scan.jpg", "ocr", "out.txt", "κείμενο"), "scan (κείμενο).txt");
  assert.strictEqual(LT.reportText("meta-read", JSON.stringify([{ SourceFile: "in0.jpg", "EXIF:Artist": "Chris", "ExifTool:ExifToolVersion": 13, "EXIF:ThumbnailImage": "(Binary data 100 bytes)" }])),
    "EXIF:Artist: Chris");
});

// A fake orOS Bridge: hello, auth, tools, jobStart, ORU1, jobRead, jobClose.
function fakeBridge(opts) {
  const seen = { msgs: [], blocks: [], closed: [] };
  class WS {
    constructor(url) {
      assert.strictEqual(url, "ws://127.0.0.1:47621/");
      this.readyState = 1;
      this.files = {};
      setTimeout(() => { this.onopen && this.onopen(); this.emit({ event: "hello", app: "oros-bridge", version: "0.18.0", tools: true }); }, 1);
    }
    emit(o) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(o) }), 0); }
    close() { this.readyState = 3; }
    send(d) {
      if (typeof d !== "string") {
        const u8 = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
        const dv = new DataView(u8.buffer);
        const job = dv.getUint32(4, true), input = dv.getUint32(8, true), off = dv.getUint32(12, true);
        seen.blocks.push({ job, input, off, len: u8.length - 16 });
        const j = this.job;
        j.got[input] = (j.got[input] || 0) + u8.length - 16;
        this.emit({ event: "jobPut", job, input, received: j.got[input] });
        if (j.inputs.every((x, i) => j.got[i] === x.size)) {
          this.emit({ event: "jobProgress", job, step: "run", pct: 50 });
          if (opts.fail) this.emit({ event: "jobError", job, code: "failed", error: "gs said no" });
          else this.emit({ event: "jobDone", job, outputs: [{ name: opts.out, size: opts.bytes.length }], clean: opts.clean });
        }
        return;
      }
      const m = JSON.parse(d);
      seen.msgs.push(m);
      const ok = (o) => this.emit(Object.assign({ id: m.id, ok: true }, o));
      if (m.op === "auth") ok({});
      else if (m.op === "tools") ok({ tools: [{ id: "ghostscript", found: true, version: "10", actions: ["pdf-compress"], install: "later" }] });
      else if (m.op === "jobStart") { this.job = { id: 3, inputs: m.inputs, got: [] }; ok({ job: 3, chunk: 4194304 }); }
      else if (m.op === "jobRead") {
        const part = opts.bytes.slice(m.offset, m.offset + m.length);
        const b = new Uint8Array(12 + part.length);
        b.set([79, 82, 70, 49]); new DataView(b.buffer).setUint32(4, m.offset, true); new DataView(b.buffer).setUint32(8, part.length, true); b.set(part, 12);
        setTimeout(() => { this.onmessage({ data: b.buffer }); }, 0);
        ok({ size: opts.bytes.length, offset: m.offset, length: part.length });
      } else if (m.op === "jobClose" || m.op === "jobCancel") { seen.closed.push(m.op); ok({}); }
      else this.emit({ id: m.id, ok: false, error: "unknown op" });
    }
  }
  return { WS, seen };
}
const store = () => { const m = { "oros-studio-bridge": "tok" }; return { getItem: (k) => m[k] || null, setItem: (k, v) => { m[k] = v; }, removeItem: (k) => { delete m[k]; } }; };

test("a whole job: upload in blocks, the result back, the folder closed", async () => {
  const outBytes = new Uint8Array(5 * 1024 * 1024).map((_, i) => i & 255);
  const fb = fakeBridge({ out: "out.pdf", bytes: outBytes });
  const cl = LT.client(fb.WS, store());
  assert.strictEqual(await cl.connect(), "ok");
  const tools = await cl.tools();
  assert.ok(tools.ghostscript.found);
  const input = new Blob([new Uint8Array(9 * 1024 * 1024)]);
  const steps = [];
  const r = await LT.run(cl, "pdf-compress", [{ name: "Βιβλίο.pdf", blob: input }], { preset: "printer", sneaky: "x" }, (s) => steps.push(s.phase));
  const start = fb.seen.msgs.find((m) => m.op === "jobStart");
  assert.deepStrictEqual(start.inputs, [{ name: "in0.pdf", size: input.size }]);
  assert.deepStrictEqual(start.options, { preset: "printer" });
  assert.deepStrictEqual(fb.seen.blocks.map((b) => b.off), [0, 4194304, 8388608]);
  assert.strictEqual(r.files.length, 1);
  const got = new Uint8Array(await r.files[0].blob.arrayBuffer());
  assert.strictEqual(got.length, outBytes.length);
  assert.strictEqual(got[300], 300 & 255);
  assert.ok(steps.includes("up") && steps.includes("work") && steps.includes("down"));
  assert.deepStrictEqual(fb.seen.closed, ["jobClose"]);
});

test("a job the tool refuses rejects with its code and still closes", async () => {
  const fb = fakeBridge({ out: "out.pdf", bytes: new Uint8Array(1), fail: true });
  const cl = LT.client(fb.WS, store());
  await cl.connect();
  await assert.rejects(LT.run(cl, "pdf-compress", [{ name: "a.pdf", blob: new Blob([new Uint8Array(10)]) }], {}), (e) => e.code === "failed");
  assert.deepStrictEqual(fb.seen.closed, ["jobClose"]);
});

test("a report job gives text", async () => {
  const fb = fakeBridge({ out: "check.txt", bytes: new TextEncoder().encode("checking in0.pdf\nNo syntax or stream encoding errors found"), clean: true });
  const cl = LT.client(fb.WS, store());
  await cl.connect();
  const r = await LT.run(cl, "pdf-check", [{ name: "a.pdf", blob: new Blob([new Uint8Array(10)]) }], {});
  assert.match(r.text, /No syntax/);
  assert.strictEqual(r.clean, true);
});

test("Files offers it on computers and saves next to the original; the strings are complete", () => {
  const files = fs.readFileSync(path.join(ROOT, "files/files.js"), "utf8");
  assert.match(files, /cleanScript\("\.\.\/localtools\.js"/);
  assert.match(files, /mkItem\(APP_SVG, "menu\.localTools", localTools\)/);
  assert.match(fs.readFileSync(path.join(ROOT, "files/index.html"), "utf8"), /data-app="[^"]*localtools/);
  assert.deepStrictEqual(Object.keys(LT.STR.el).sort(), Object.keys(LT.STR.en).sort());
  // never a free command: the page sends only op, action, inputs by the bridge's names, options
  const lt = fs.readFileSync(path.join(ROOT, "localtools.js"), "utf8");
  assert.doesNotMatch(lt, /\beval\(|new Function/);
});

// LANG-0 (Chris 2026-12-22): OCR offers only the languages every orOS
// tesseract has (the USB ships ell, eng, osd); a stored "deu" falls back.
test("OCR offers Greek and English only, an old German choice falls back", () => {
  assert.deepStrictEqual(LT.ACTIONS.ocr.opts.lang, ["ell+eng", "eng", "ell"]);
  assert.strictEqual(LT.cleanOptions("ocr", { lang: "deu" }).lang, "ell+eng");
  assert.strictEqual(LT.cleanOptions("ocr", { lang: "ell+eng+deu" }).lang, "ell+eng");
  assert.ok(!LT.STR.en["v.deu"] && !LT.STR.el["v.deu"]);
});
