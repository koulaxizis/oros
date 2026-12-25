'use strict';
// REL-1: the release train publishes a round of companion releases from one
// merged PR, checks everything before it publishes anything, and never
// takes a major bump without Chris's recorded yes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { compareTags, isMajor, checkTrain, decide, checkApproval, judge, feedBody } = require('../.github/scripts/release-train.js');

const pin = (v) => `commit=32cbb7773ac0f23ac84305c4271ea0ea03bdaa09\nversion=${v}\n`;
const NEWS = { en: 'orOS Drive 0.12.0 and the USB stick beta.20 are out.', el: 'Βγήκαν το orOS Drive 0.12.0 και το USB stick beta.20.' };
const train = (stages, extra) => Object.assign({ ver: 1, train: '2026-12-28', stages, major_yes: {}, news: NEWS }, extra);
const rel = (tag, draft, assets) => ({ id: 1, tag_name: tag, draft: !!draft, assets: assets || [{ state: 'uploaded' }] });

test('the committed train file and the Drive APK pin agree', () => {
  const t = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'releases', 'train.json'), 'utf8'));
  const p = fs.readFileSync(path.join(__dirname, '..', '.github', 'oros-drive.env'), 'utf8');
  assert.deepStrictEqual(checkTrain(t, p), []);
});

test('tags order like releases, a beta before its release', () => {
  assert.ok(compareTags('v0.12.0', 'v0.11.1') > 0);
  assert.ok(compareTags('v0.1.0-beta.20', 'v0.1.0-beta.9') > 0);
  assert.ok(compareTags('v0.1.0', 'v0.1.0-beta.20') > 0);
  assert.strictEqual(compareTags('v1.2.3', 'v1.2.3'), 0);
});

test('a new first number or leaving beta is a major bump', () => {
  assert.ok(isMajor('v0.11.1', 'v1.0.0'));
  assert.ok(isMajor('v0.1.0-beta.20', 'v0.1.0'));
  assert.ok(!isMajor('v0.11.1', 'v0.12.0'));
  assert.ok(!isMajor('v0.1.0-beta.19', 'v0.1.0-beta.20'));
  assert.ok(!isMajor(null, 'v1.0.0'));
});

test('the file is checked: repos, tags, how, fields, the Drive pin', () => {
  const ok = train([[{ repo: 'oros-drive', tag: 'v0.12.0', how: 'build' }], [{ repo: 'oros-usb', tag: 'v0.1.0-beta.20', how: 'build' }]]);
  assert.deepStrictEqual(checkTrain(ok, pin('0.12.0')), []);
  assert.match(checkTrain(ok, pin('0.11.1')).join(), /oros-drive\.env version must be 0\.12\.0/);
  assert.match(checkTrain(train([[{ repo: 'oros', tag: 'v1.0.0', how: 'build' }]]), pin('0.11.1')).join(), /repo must be one of/);
  assert.match(checkTrain(train([[{ repo: 'oros-usb', tag: '1.0', how: 'build' }]]), pin('0.11.1')).join(), /tag must look like/);
  assert.match(checkTrain(train([[{ repo: 'oros-bridge', tag: 'v0.19.0', how: 'build' }]]), pin('0.11.1')).join(), /cannot be released with "build"/);
  assert.match(checkTrain(train([[{ repo: 'oros-usb', tag: 'v0.1.0-beta.20', how: 'build', run: 'x' }]]), pin('0.11.1')).join(), /unknown field "run"/);
  assert.match(checkTrain(train([[{ repo: 'oros-usb', tag: 'v0.1.0-beta.20', how: 'build' }], [{ repo: 'oros-usb', tag: 'v0.1.0-beta.21', how: 'build' }]]), pin('0.11.1')).join(), /appears twice/);
  assert.match(checkTrain(train([[]]), pin('0.11.1')).join(), /non-empty list/);
  assert.match(checkTrain(train([[{ repo: 'oros-usb', tag: 'v0.1.0-beta.20', how: 'build' }]], { train: '' }), pin('0.11.1')).join(), /round's date/);
  assert.match(checkTrain({ ver: 2, stages: [] }, '').join(), /"ver" must be 1/);
});

test('a published release is skipped, so a re-run continues', () => {
  assert.deepStrictEqual(decide({ repo: 'oros-drive', tag: 'v0.12.0', how: 'build' }, [rel('v0.12.0'), rel('v0.11.1')], {}), { act: 'skip' });
});

test('an older or equal tag stops the train', () => {
  assert.match(decide({ repo: 'oros-drive', tag: 'v0.11.0', how: 'build' }, [rel('v0.11.1')], {}).error, /not newer/);
});

test('a major bump needs Chris\'s yes in major_yes', () => {
  const e = { repo: 'oros-drive', tag: 'v1.0.0', how: 'build' };
  assert.match(decide(e, [rel('v0.11.1')], {}).error, /major bump/);
  assert.match(decide(e, [rel('v0.11.1')], { 'oros-drive v1.0.0': '  ' }).error, /major bump/);
  assert.deepStrictEqual(decide(e, [rel('v0.11.1')], { 'oros-drive v1.0.0': 'Chris 2027-01-02 «Ναι»' }), { act: 'dispatch' });
  const usb = { repo: 'oros-usb', tag: 'v0.1.0', how: 'build' };
  assert.match(decide(usb, [rel('v0.1.0-beta.20')], {}).error, /major bump/);
});

test('a draft must be there and fully uploaded before it is published', () => {
  const e = { repo: 'oros-bridge', tag: 'v0.19.0', how: 'draft' };
  assert.match(decide(e, [rel('v0.18.1')], {}).error, /no draft/);
  assert.match(decide(e, [rel('v0.19.0', true, []), rel('v0.18.1')], {}).error, /no files/);
  assert.match(decide(e, [rel('v0.19.0', true, [{ state: 'uploaded' }, { state: 'open' }]), rel('v0.18.1')], {}).error, /still uploading/);
  const d = decide(e, [rel('v0.19.0', true), rel('v0.18.1')], {});
  assert.strictEqual(d.act, 'publish');
});

test('a build already under way is waited for, never started twice', () => {
  const e = { repo: 'oros-portable', tag: 'v0.14.0', how: 'build' };
  assert.deepStrictEqual(decide(e, [rel('v0.14.0', true), rel('v0.13.0')], {}), { act: 'wait' });
  assert.deepStrictEqual(decide(e, [rel('v0.13.0')], {}), { act: 'dispatch' });
});

test('an empty train does nothing and needs no token', () => {
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', '.github', 'scripts', 'release-train.js'), '--run'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /nothing to do/);
});

test('only Chris\'s Approve of the release environment lets the train publish', () => {
  const ok = [{ state: 'approved', user: { login: 'koulaxizis' }, environments: [{ name: 'release' }] }];
  assert.strictEqual(checkApproval(ok, 'koulaxizis'), null);
  assert.match(checkApproval([], 'koulaxizis'), /not approved/);
  assert.match(checkApproval([{ state: 'rejected', user: { login: 'koulaxizis' }, environments: [{ name: 'release' }] }], 'koulaxizis'), /not approved/);
  assert.match(checkApproval([{ state: 'approved', user: { login: 'someone' }, environments: [{ name: 'release' }] }], 'koulaxizis'), /not approved/);
  assert.match(checkApproval([{ state: 'approved', user: { login: 'koulaxizis' }, environments: [{ name: 'other' }] }], 'koulaxizis'), /not approved/);
});

test('--check says an empty train is empty, so nothing waits for an Approve', () => {
  const os = require('os');
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'train-')), 'out');
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', '.github', 'scripts', 'release-train.js'), '--check'], { encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: out } });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(out, 'utf8'), /^empty=true$/m);
});

test('a dry run reads token rights from answers that change nothing', () => {
  assert.deepStrictEqual(judge('read', 200), [true, 'ok']);
  assert.strictEqual(judge('read', 404)[0], false);
  // Cancelling a finished run: 409 means the right is there, 403 that it is not.
  assert.deepStrictEqual(judge('actions-write', 409), [true, 'ok']);
  assert.match(judge('actions-write', 403)[1], /Actions: Read and write/);
  // A tag from the all-zero commit: 422 means the right is there.
  assert.deepStrictEqual(judge('contents-write', 422), [true, 'ok']);
  assert.match(judge('contents-write', 403)[1], /Contents: Read and write/);
  // Anything else (a 201 would mean something was made) is a failure.
  assert.strictEqual(judge('contents-write', 201)[0], false);
  assert.strictEqual(judge('actions-write', 202)[0], false);
});

test('a dry run publishes nothing: it only probes, and waits in the same environment', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '.github', 'scripts', 'release-train.js'), 'utf8');
  const body = src.slice(src.indexOf('async function dryRun()'), src.indexOf('function log(s)'));
  assert.ok(body.length > 100);
  assert.doesNotMatch(body, /PATCH|dispatches|draft: false/);
  assert.match(body, /checkApproval/);
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'release-train.yml'), 'utf8');
  assert.match(wf, /dry_run:/);
  assert.match(wf, /environment: release/);
  assert.match(wf, /github\.ref == 'refs\/heads\/main'/);
});

test('a round says its news in EN and EL, and the feed item carries both and the links', () => {
  const st = [[{ repo: 'oros-drive', tag: 'v0.12.0', how: 'build' }], [{ repo: 'oros-usb', tag: 'v0.1.0-beta.20', how: 'build' }]];
  assert.deepStrictEqual(checkTrain(train(st), pin('0.12.0')), []);
  assert.match(checkTrain(train(st, { news: undefined }), pin('0.12.0')).join(), /"news" must be/);
  assert.match(checkTrain(train(st, { news: { en: NEWS.en, el: '' } }), pin('0.12.0')).join(), /news\.el/);
  assert.match(checkTrain(train(st, { news: { en: 'x', el: NEWS.el } }), pin('0.12.0')).join(), /news\.en/);
  // An empty train needs no news.
  assert.deepStrictEqual(checkTrain({ ver: 1, train: '', stages: [], major_yes: {} }, pin('0.12.0')), []);
  const body = feedBody(train(st));
  assert.match(body, /## EN\n\norOS Drive 0\.12\.0/);
  assert.match(body, /## EL\n\nΒγήκαν/);
  assert.match(body, /oros-usb\/releases\/tag\/v0\.1\.0-beta\.20/);
  assert.doesNotMatch(body, /TOKEN|secret/i);
});
