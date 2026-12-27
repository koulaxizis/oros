// Files › Checksum (HASH-1, files/hash-core.js): MD5, SHA-1, SHA-256
// and SHA-512 fed in parts of any size give what Node's crypto gives,
// and a pasted checksum is read whatever its usual written form.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const crypto = require("crypto");
const H = require(path.join(__dirname, "..", "files/hash-core.js"));

const NODE = { md5: "md5", sha1: "sha1", sha256: "sha256", sha512: "sha512" };

function rnd(n, seed) {
  const b = new Uint8Array(n);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x & 255; }
  return b;
}

test("known answers (FIPS / RFC vectors)", () => {
  const abc = new TextEncoder().encode("abc");
  assert.equal(H.create("md5").update(abc).hex(), "900150983cd24fb0d6963f7d28e17f72");
  assert.equal(H.create("sha1").update(abc).hex(), "a9993e364706816aba3e25717850c26c9cd0d89d");
  assert.equal(H.create("sha256").update(abc).hex(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(H.create("sha512").update(abc).hex(),
    "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f");
  assert.equal(H.create("sha256").hex(), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(H.create("MD5").hex(), "d41d8cd98f00b204e9800998ecf8427e");
});

test("every length around the block edges, whole and in parts, matches crypto", () => {
  const lens = [];
  for (let n = 0; n <= 260; n++) lens.push(n);
  lens.push(1000, 4096, 65537, 300001);
  for (const algo of H.ALGOS) {
    for (const n of lens) {
      const data = rnd(n, n + 7);
      const want = crypto.createHash(NODE[algo]).update(data).digest("hex");
      assert.equal(H.create(algo).update(data).hex(), want, algo + " whole " + n);
      if (n > 3) {
        const h = H.create(algo);
        let i = 0, step = 1;
        while (i < n) { h.update(data.subarray(i, i + step)); i += step; step = (step * 3 + 1) % 97 + 1; }
        assert.equal(h.hex(), want, algo + " parts " + n);
      }
    }
  }
});

test("a finished hash refuses more data; unknown names throw", () => {
  const h = H.create("sha1");
  h.hex();
  assert.throws(() => h.update(new Uint8Array(1)));
  assert.throws(() => H.create("crc32"));
});

test("detect reads the usual written forms", () => {
  const s256 = "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD";
  const low = s256.toLowerCase();
  assert.deepEqual(H.detect(s256), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect("  " + low + "  "), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect(low + "  oros-usb.iso"), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect(low + " *abc.iso"), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect(low + "  deadbeef.iso"), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect("sha256:" + low), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect("SHA-256: " + low), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect("SHA256 (oros.iso) = " + low), { algo: "sha256", hex: low });
  assert.deepEqual(H.detect(low.match(/.{8}/g).join(" ")), { algo: "sha256", hex: low });
  assert.equal(H.detect("900150983cd24fb0d6963f7d28e17f72").algo, "md5");
  assert.equal(H.detect("a9993e364706816aba3e25717850c26c9cd0d89d").algo, "sha1");
  assert.equal(H.detect("a".repeat(128)).algo, "sha512");
  assert.equal(H.detect(""), null);
  assert.equal(H.detect("hello"), null);
  assert.equal(H.detect("abc123"), null);
  assert.equal(H.detect(low.slice(1)), null);
  assert.equal(H.detect("z" + low.slice(1)), null);
  assert.equal(H.detect("x".repeat(5000)), null);
});

test("same ignores case and spaces, needs equal length", () => {
  assert.equal(H.same("ABcd", "abcd"), true);
  assert.equal(H.same("ab cd", "abcd"), true);
  assert.equal(H.same("abcd", "abce"), false);
  assert.equal(H.same("abcd", "abcde"), false);
  assert.equal(H.same("", ""), false);
});

// SUMS-1 (Soffitta round 2): SHA256SUMS read and written, never outside.
test("parseSums: sha256sum lines, names kept inside the folder", function () {
  const a = "a".repeat(64), b = "B".repeat(64);
  const rows = H.parseSums([
    a + "  ./disk.iso", b + " *sub/notes.txt", "# a comment", a + "  ../up.txt", a + "  /etc/passwd",
    a + "  C:/x", a + "  sub//y", "f".repeat(40) + "  sha1.txt", "junk", a + "  name with spaces.txt\r"
  ].join("\n"));
  assert.deepEqual(rows, [
    { hex: a, name: "disk.iso" }, { hex: "b".repeat(64), name: "sub/notes.txt" }, { hex: a, name: "name with spaces.txt" }
  ]);
  assert.equal(H.safeName("sub\\file.txt"), "sub/file.txt");
  assert.equal(H.safeName("a/./b"), "");
  assert.deepEqual(H.parseSums(null), []);
});
test("makeSums: sorted, two spaces, unsafe rows dropped; round trip", function () {
  const a = "a".repeat(64), c = "c".repeat(64);
  const text = H.makeSums([{ name: "z.txt", hex: a }, { name: "sub/b.txt", hex: c }, { name: "../x", hex: a }, { name: "q", hex: "xyz" }]);
  assert.equal(text, c + "  sub/b.txt\n" + a + "  z.txt\n");
  assert.deepEqual(H.parseSums(text).map(function (r) { return r.name; }), ["sub/b.txt", "z.txt"]);
  assert.ok(H.isSumsName("SHA256SUMS") && H.isSumsName("sha256sums.txt") && H.isSumsName("ubuntu.iso.sha256"));
  assert.ok(!H.isSumsName("notes.txt"));
});
test("Files wiring: check reads only inside its folder; make never overwrites", function () {
  const fs = require("fs");
  const src = fs.readFileSync(path.join(__dirname, "..", "files/files.js"), "utf8");
  assert.match(src, /var p = join\(folder, r\.name\);/);
  assert.match(src, /uniqueName\("SHA256SUMS", list\.map/);
  assert.match(src, /"menu\.sumsCheck"/);
  assert.match(src, /"menu\.sumsMake"/);
});
