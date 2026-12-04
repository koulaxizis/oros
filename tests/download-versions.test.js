'use strict';
// DL-VER: tools/download-versions.js moves the downloads page to the latest
// companion releases (links, version labels, sizes) and never to a file the
// release does not carry.
const test = require('node:test');
const assert = require('node:assert');
const { update, sizeText } = require('../tools/download-versions.js');

const P = 'https://github.com/koulaxizis/oros-portable/releases/download/';
const rel = {
  'oros-portable': { version: '0.10.1', assets: { 'orOS-Setup-0.10.1.exe': 220200960, 'oros_0.10.1_amd64.deb': 230686720 } },
  'oros-usb': { version: '0.1.0-beta.11', assets: { 'orOS-USB-0.1.0-beta.11.iso': 1560281088 } },
  'oros-drive': { version: '0.8.1', assets: {} },
};

test('links, labels and sizes follow the latest release', () => {
  const html = `<p class="dim"><b>Version 0.9.1:</b> <a href="${P}v0.9.1/orOS-Setup-0.9.1.exe">Windows setup</a> (about 240 MB) · <a href="${P}v0.9.1/oros_0.9.1_amd64.deb">.deb</a> for Debian (about 240 MB).</p>`
    + `<p class="dim"><b>Beta 0.1.0-beta.6:</b> <a href="https://github.com/koulaxizis/oros-usb/releases/download/v0.1.0-beta.6/orOS-USB-0.1.0-beta.6.iso">λήψη του ISO</a> (περίπου 1,4 GB).</p>`;
  const out = update(html, rel);
  assert.match(out, /<b>Version 0\.10\.1:<\/b>/);
  assert.match(out, /v0\.10\.1\/orOS-Setup-0\.10\.1\.exe">Windows setup<\/a> \(about 210 MB\)/);
  assert.match(out, /\.deb<\/a> for Debian \(about 220 MB\)/);
  assert.match(out, /<b>Beta 0\.1\.0-beta\.11:<\/b>/);
  assert.match(out, /v0\.1\.0-beta\.11\/orOS-USB-0\.1\.0-beta\.11\.iso">λήψη του ISO<\/a> \(περίπου 1,5 GB\)/);
  assert.ok(!out.includes('\u0000'));
});

test('a file the latest release lacks keeps its link and label', () => {
  const html = `<p><b>Beta 0.8.0:</b> <a href="https://github.com/koulaxizis/oros-drive/releases/download/v0.8.0/orOS-Drive-Setup-0.8.0.exe">download</a> (setup, about 9 MB)</p>`;
  assert.strictEqual(update(html, rel), html);
});

test('an up-to-date page does not change', () => {
  const html = `<p><b>Version 0.10.1:</b> <a href="${P}v0.10.1/orOS-Setup-0.10.1.exe">x</a> (about 210 MB)</p>`;
  assert.strictEqual(update(html, rel), html);
});

test('sizes', () => {
  assert.strictEqual(sizeText(9 * 1048576, false), 'about 9 MB');
  assert.strictEqual(sizeText(1488 * 1048576, true), 'περίπου 1,5 GB');
});
