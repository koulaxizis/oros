// Screen Capture: arrow, box and blur on the picture (QS-MARK-1,
// Soffitta wave 2 tool 3, Chris 2026-12-20).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "capture/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("a preview point becomes a picture point inside the picture", () => {
  assert.deepEqual(C.toImage(50, 25, 100, 50, 1920, 1080), { x: 960, y: 540 });
  assert.deepEqual(C.toImage(-10, 80, 100, 50, 1920, 1080), { x: 0, y: 1080 });
  assert.equal(C.toImage(1, 1, 0, 50, 1920, 1080), null);
});

test("a drag becomes a mark; too small or unknown kinds give none", () => {
  assert.deepEqual(C.mark("box", { x: 300, y: 200 }, { x: 100, y: 50 }, 1920, 1080), { k: "box", x0: 100, y0: 50, x1: 300, y1: 200 });
  assert.deepEqual(C.mark("blur", { x: 0, y: 0 }, { x: 40, y: 30 }, 1920, 1080), { k: "blur", x0: 0, y0: 0, x1: 40, y1: 30 });
  assert.deepEqual(C.mark("arrow", { x: 300, y: 200 }, { x: 100, y: 50 }, 1920, 1080), { k: "arrow", x0: 300, y0: 200, x1: 100, y1: 50 });
  assert.equal(C.mark("box", { x: 10, y: 10 }, { x: 15, y: 400 }, 1920, 1080), null, "too thin");
  assert.equal(C.mark("arrow", { x: 10, y: 10 }, { x: 12, y: 12 }, 1920, 1080), null, "a click is no arrow");
  assert.equal(C.mark("text", { x: 0, y: 0 }, { x: 400, y: 400 }, 1920, 1080), null);
  assert.equal(C.mark("box", null, { x: 1, y: 1 }, 1920, 1080), null);
});

test("sizes follow the picture; the arrow head points back from the tip", () => {
  assert.equal(C.markWidth(1920, 1080), 6);
  assert.equal(C.markWidth(300, 200), 3);
  assert.equal(C.blurBlock(1920, 1080), 18);
  assert.equal(C.blurBlock(200, 100), 8);
  const h = C.arrowHead({ x0: 0, y0: 0, x1: 100, y1: 0 }, 4);
  assert.equal(h.length, 2);
  assert.ok(h[0].x < 100 && h[1].x < 100);
  assert.equal(h[0].y, -h[1].y);
  const short = C.arrowHead({ x0: 0, y0: 0, x1: 20, y1: 0 }, 6);
  assert.ok(short[0].x >= 8, "the head is never longer than 60% of the arrow");
});

test("the app draws marks into what is saved, copied and read, never into the handed-over picture", () => {
  const app = read("capture/app.js");
  assert.match(app, /function finalCanvas\(\) \{\s+var cv = marked\(false\), r = shot\.crop;/);
  assert.match(app, /var out = document\.createElement\("canvas"\);\s+out\.width = cv\.width; out\.height = cv\.height;\s+var ctx = out\.getContext\("2d"\);\s+ctx\.drawImage\(cv, 0, 0\);/);
  assert.match(app, /if \(m && shot\.marks\.length < C\.MARK_MAX\) \{ textOff\(\); shot\.marks\.push\(m\); \}/);
  assert.match(app, /ctx\.imageSmoothingEnabled = false;/, "blur is real pixelation");
  for (const k of ["tools", "tool.crop", "tool.arrow", "tool.box", "tool.blur", "btn.unmark", "hint.arrow", "hint.box", "hint.blur"]) {
    assert.equal(app.split('"' + k + '":').length - 1, 2, k);
  }
  const html = read("capture/index.html");
  for (const k of ["crop", "arrow", "box", "blur"]) assert.match(html, new RegExp('data-tool="' + k + '" role="radio"'));
  assert.match(read("capture/help.en.txt"), /## Arrow, box, blur, text and steps/);
  assert.match(read("capture/help.el.txt"), /## Βέλος, πλαίσιο, θόλωμα, κείμενο και βήματα/);
});

// CAP-TEXT (Soffitta round 2, Chris 2026-12-25): words and numbered steps.
test("a click makes a text or step mark; words are one clean line", () => {
  assert.deepEqual(C.pointMark("text", { x: 10, y: 20 }, "  Press\nhere\u0007 "), { k: "text", x0: 10, y0: 20, s: "Press here" });
  assert.equal(C.pointMark("text", { x: 1, y: 1 }, "   "), null);
  assert.equal(C.pointMark("text", { x: 1, y: 1 }, "x".repeat(300)).s.length, C.TEXT_MAX);
  assert.deepEqual(C.pointMark("step", { x: 5, y: 6 }, 3), { k: "step", x0: 5, y0: 6, n: 3 });
  assert.equal(C.pointMark("step", { x: 5, y: 6 }, 0), null);
  assert.equal(C.pointMark("box", { x: 5, y: 6 }, 1), null);
  assert.equal(C.nextStep([]), 1);
  assert.equal(C.nextStep([{ k: "step", n: 1 }, { k: "box" }, { k: "step", n: 2 }]), 3);
  assert.ok(C.textSize(1920, 1080) > C.textSize(800, 600) - 1 && C.textSize(100, 100) === 16);
  const app = read("capture/app.js");
  assert.match(app, /C\.pointMark\("step", at, C\.nextStep\(shot\.marks\)\)/);
  assert.match(app, /ctx\.fillText\(m\.s, m\.x0, m\.y0\)/, "words are painted on the canvas");
  assert.doesNotMatch(app, /\.innerHTML\s*=/);
  for (const k of ["tool.text", "tool.step", "hint.text", "hint.step", "mark.text"]) assert.equal(app.split('"' + k + '":').length - 1, 2, k);
  const html = read("capture/index.html");
  for (const k of ["text", "step"]) assert.match(html, new RegExp('data-tool="' + k + '" role="radio"'));
  assert.match(html, /<input type="text" id="mark-text"[^>]* hidden>/);
});
