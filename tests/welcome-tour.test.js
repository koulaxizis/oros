// DX-1 (design exchange, Chris 2026-12-23): the presentation video on
// /welcome/ opens only on a press, in one shared dialog, loads nothing
// before that and stays small.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

for (const page of ["welcome/index.html", "el/welcome/index.html"]) {
  test(page + ": one dialog, a quiet video, a button per language", () => {
    const h = read(page);
    assert.strictEqual((h.match(/<dialog id="tour-dlg"/g) || []).length, 1);
    const v = /<video[^>]*>/.exec(h)[0];
    assert.match(v, /preload="none"/);
    assert.match(v, /controls/);
    assert.doesNotMatch(v, /autoplay|\ssrc=/);
    for (const l of ["en", "el"]) {
      const b = new RegExp('<button[^>]*class="btn soft tour"[^>]*data-video="/welcome/tour-' + l + '\\.mp4"[^>]*data-poster="/welcome/tour-' + l + '\\.webp"[^>]*data-close="[^"]+"[^>]*data-label="[^"]+"');
      assert.match(h, b, l + " button");
    }
  });
}

test("the tour files exist and stay small", () => {
  for (const l of ["en", "el"]) {
    const mp4 = fs.statSync(path.join(ROOT, "welcome/tour-" + l + ".mp4")).size;
    const webp = fs.statSync(path.join(ROOT, "welcome/tour-" + l + ".webp")).size;
    assert.ok(mp4 > 200000 && mp4 < 3 * 1024 * 1024, l + " mp4 " + mp4);
    assert.ok(webp < 100 * 1024, l + " poster " + webp);
  }
});

test("welcome.js sets the video only on a press and pauses it on close", () => {
  const js = read("welcome/welcome.js");
  assert.match(js, /addEventListener\("click"[\s\S]*setAttribute\("src", b\.getAttribute\("data-video"\)\)[\s\S]*showModal\(\)/);
  assert.match(js, /addEventListener\("close", function \(\) \{ vid\.pause\(\); \}\)/);
});
