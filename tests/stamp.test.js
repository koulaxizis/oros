'use strict';
// STAMP-1 + QUEUE-1 (trip automations Β1, Β2): the stamp commit written from a
// PR's ```stamp block, and the merge queue ordered by PR labels.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../.github/scripts/stamp.js');
const Q = require('../.github/scripts/merge-queue.js');

const block = (lines) => 'Text of the PR\n\n```stamp\n' + lines.join('\n') + '\n```\nmore';
const good = ['bump: minor', 'title: Dashboard: Project bench', 'en: **Dashboard.** A bench.', 'el: **Πίνακας.** Πάγκος.',
  'bible: - **Why:** Chris said yes.', '- **Changes:** today/bench.js.', 'precache: today/bench.js, audioviz2.js'];

test('a stamp block is read, with Bible lines and precache paths', () => {
  const p = S.parseNotes(block(good));
  assert.ok(!p.error, p.error);
  assert.strictEqual(p.notes.bump, 'minor');
  assert.deepStrictEqual(p.notes.bible, ['- **Why:** Chris said yes.', '- **Changes:** today/bench.js.']);
  assert.deepStrictEqual(p.notes.precache, ['today/bench.js', 'audioviz2.js']);
});

test('a block that could do harm or is incomplete is refused', () => {
  assert.ok(S.parseNotes('no block').error);
  // A ```stamp written inline in the text (like this PR's own body) is not the block.
  const inline = 'Writes the stamp from a ```` ```stamp ```` block.\n- **Other** text\n\n' + block(good);
  assert.strictEqual(S.parseNotes(inline).notes.bump, 'minor');
  assert.ok(S.parseNotes(block(['bump: major', 'title: t', 'en: e', 'el: g'])).error, 'major waits for Chris');
  assert.ok(S.parseNotes(block(['bump: patch', 'title: t', 'en: e'])).error, 'Greek is required');
  assert.ok(S.parseNotes(block(['bump: patch', 'title: t', 'en: e', 'el: g', 'precache: ../x.js'])).error);
  assert.ok(S.parseNotes(block(['bump: patch', 'title: t', 'en: e', 'el: g', 'run: rm -rf'])).error);
});

test('the number counts from main; 99 never rolls into a major', () => {
  const sh = (v) => '  var APP_VERSION = "' + v + '";   // bump';
  assert.strictEqual(S.nextVersion(sh('10.98.00'), 'minor').version, '10.99.00');
  assert.strictEqual(S.nextVersion(sh('10.98.04'), 'patch').version, '10.98.05');
  assert.ok(S.nextVersion(sh('10.99.00'), 'minor').error);
  assert.ok(S.nextVersion(sh('10.98.99'), 'patch').error);
  assert.strictEqual(S.setShell(sh('10.98.00'), '10.99.00'), sh('10.99.00'));
});

test("What's new gets the entry above the newest version, once", () => {
  const en = '# What\'s new\nIntro.\n\n## Version 10.98.00\n- old\n';
  const out = S.addWhatsNew(en, '10.99.00', '**New.** Thing.', 'en');
  assert.ok(out.indexOf('## Version 10.99.00\n- **New.** Thing.\n\n## Version 10.98.00') > 0);
  assert.strictEqual(S.addWhatsNew(out, '10.99.00', 'x', 'en'), out);
  const el = '# Τι νέο\n\n## Έκδοση 10.98.00\n- παλιό\n';
  assert.ok(S.addWhatsNew(el, '10.99.00', 'Νέο', 'el').startsWith('# Τι νέο\n\n## Έκδοση 10.99.00\n- Νέο\n\n## Έκδοση 10.98.00'));
});

test('the Bible entry goes at the end with the PR number', () => {
  const out = S.addBible('# Bible\n\n### old\n- x\n', '2026-12-25', '10.99.00', 'Bench', 1700, []);
  assert.ok(out.endsWith('\n\n### 2026-12-25 — orOS 10.99.00 — Bench (#1700)\n- **Changes:** see PR #1700.\n'));
  assert.strictEqual(S.addBible(out, '2026-12-25', '10.99.00', 'Bench', 1700, []), out);
});

test('precache paths land next to their folder, or before bundle.js', () => {
  const sw = 'x\nvar PRECACHE_URLS = [\n  "./",\n  "vizkit.js",\n  "bundle.js",\n  "today/",\n  "today/host.js",\n  "zzz/a.js"\n];\nrest';
  const out = S.addPrecache(sw, ['today/bench.js', 'audioviz2.js', 'vizkit.js']);
  assert.ok(out.includes('"today/host.js",\n  "today/bench.js",\n  "zzz/a.js"'));
  assert.ok(out.includes('"vizkit.js",\n  "audioviz2.js",\n  "bundle.js"'));
  assert.strictEqual(out.split('"vizkit.js"').length, 2, 'no double entry');
});

test('the real files take a stamp (shell, What\'s new, sw.js anchors exist)', () => {
  const root = path.join(__dirname, '..');
  const shell = fs.readFileSync(path.join(root, 'shell.js'), 'utf8');
  assert.ok(S.nextVersion(shell, 'patch').version);
  for (const [f, h] of [['help/topics/whatsnew.en.txt', '\n## Version '], ['help/topics/whatsnew.el.txt', '\n## Έκδοση ']]) {
    assert.ok(fs.readFileSync(path.join(root, f), 'utf8').includes(h), f);
  }
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.ok(/var PRECACHE_URLS = \[[\s\S]*?\n  "bundle\.js",[\s\S]*?\n\];/.test(sw));
});

test('the queue: urgent first, then by the time "queue" was added; hold is never first', () => {
  const p = (number, labels, queued, draft) => ({ number, title: 'PR ' + number, labels, queued, draft: !!draft });
  const { list, first } = Q.order([
    p(3, ['queue'], '2026-12-25T10:00:00Z'),
    p(1, ['queue', 'hold'], '2026-12-25T08:00:00Z'),
    p(2, ['queue'], '2026-12-25T09:00:00Z', true),
    p(5, ['queue', 'queue-first'], '2026-12-25T11:00:00Z'),
    p(4, [], '2026-12-25T07:00:00Z')
  ]);
  assert.deepStrictEqual(list.map((x) => x.number), [5, 1, 2, 3]);
  assert.strictEqual(first.number, 5);
  const b = Q.board(list, first, 'now');
  assert.ok(b.includes('1. #5 PR 5 — **first**, urgent'));
  assert.ok(b.includes('2. #1 PR 1 — hold'));
  assert.ok(Q.hasStamp('x\n```stamp\nbump: patch\n```'));
  assert.ok(!Q.hasStamp('```js\n```'));
});
