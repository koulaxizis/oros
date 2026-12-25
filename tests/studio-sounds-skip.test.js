// SND-SKIP (USB laptop, 2026-12-22): two samples of vsco-percussion are
// empty files, and one sample that could not be decoded failed the whole
// pack. Now an undecodable sample is left out and the pack plays; a
// sample that cannot be fetched still fails it, and so does a pack whose
// samples all fail to decode.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "..", "studio/sounds.js"), "utf8");
const Sfz = require(path.join(__dirname, "..", "studio/sfz.js"));
const SFZ = "<region> sample=good1.wav key=60\n<region> sample=bad.mp3 key=61\n<region> sample=good2.wav key=62\n";

function setup(files) {
  const fetch = (url) => {
    const name = decodeURIComponent(url.split("/").pop());
    if (name === "index.json") return Promise.resolve(resp(JSON.stringify({ packs: [{ id: "perc", name: "Perc", sfz: "perc.sfz", bytes: 100, kind: "drums" }] })));
    if (!(name in files)) return Promise.resolve({ ok: false, status: 404 });
    return Promise.resolve(resp(files[name]));
  };
  function resp(body) { return { ok: true, status: 200, clone() { return this; }, text: () => Promise.resolve(body), json: () => Promise.resolve(JSON.parse(body)), arrayBuffer: () => Promise.resolve(Buffer.from(body)) }; }
  const win = { StudioSfz: Sfz, fetch };
  const ctx = vm.createContext({ window: win, fetch, Promise, Error, JSON, Object, Array, encodeURIComponent, decodeURIComponent });
  vm.runInContext(src, ctx);
  const audio = { decodeAudioData(ab, ok, no) {
    const s = Buffer.from(ab).toString();
    if (s.startsWith("ID3")) { const e = new Error("Unable to decode audio data"); if (no) no(e); return Promise.reject(e); }
    const b = { sampleRate: 44100, duration: 1, numberOfChannels: 1, length: 44100, getChannelData: () => new Float32Array(44100) };
    if (ok) ok(b); return Promise.resolve(b);
  } };
  return { S: win.StudioSounds, audio };
}

test("sounds: an undecodable sample is left out and the pack plays", async () => {
  const { S, audio } = setup({ "perc.sfz": SFZ, "good1.wav": "RIFF1", "bad.mp3": "ID3\u0003", "good2.wav": "RIFF2" });
  await S.ensure(audio, ["perc"]);
  const inst = S.get("perc");
  assert.ok(inst, "the pack is ready");
  assert.ok(inst.buffers["good1.wav"] && inst.buffers["good2.wav"]);
  assert.equal(inst.buffers["bad.mp3"], undefined);
  assert.equal(S.state("perc"), "ok");
});

test("sounds: a sample that cannot be fetched still fails the pack", async () => {
  const { S, audio } = setup({ "perc.sfz": SFZ, "good1.wav": "RIFF1", "bad.mp3": "ID3" });
  await assert.rejects(S.ensure(audio, ["perc"]), /http 404/);
  assert.equal(S.state("perc"), "bad");
});

test("sounds: a pack where nothing decodes fails", async () => {
  const { S, audio } = setup({ "perc.sfz": SFZ, "good1.wav": "ID3", "bad.mp3": "ID3", "good2.wav": "ID3" });
  await assert.rejects(S.ensure(audio, ["perc"]), /undecodable/);
});
