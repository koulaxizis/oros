#!/usr/bin/env node
// REL-1 release train (Chris 2026-12-24, «Ναι, και τα δύο»): one release PR
// carries a whole round of companion releases, and merging it is Chris's
// one click. releases/train.json names the releases in stages; when a
// merged PR changes it, .github/workflows/release-train.yml runs
//
//   node .github/scripts/release-train.js --run
//
// which, stage by stage:
//   "how": "draft"  publishes the draft release the repo already built
//                   (oros-bridge's release.yml makes drafts);
//   "how": "build"  starts the repo's own release workflow with the tag and
//                   waits until that release is published (oros-drive
//                   release.yml, oros-portable and oros-usb build.yml).
// A stage starts only when every release of the stage before is published,
// so Setup and the USB image, which bundle the latest orOS Drive at build
// time, are built after the new Drive is out. Everything is checked before
// anything is published (preflight): an unknown repo, a bad or older tag, a
// draft that is missing or still uploading, or a major bump without Chris's
// recorded yes stops the train with nothing published. A release that is
// already published is skipped, so a re-run (Run workflow) continues a train
// that stopped half way.
//
//   node .github/scripts/release-train.js --check   (offline: the file and
//        the Drive APK pin in .github/oros-drive.env agree; tests run it)
//
// Publishing waits for Chris's Approve on the run (environment "release",
// Waymark's one-click line, 2026-12-24); the job checks the approval is his
// before it uses the token. Cross-repo calls need the secret RELEASE_TOKEN
// of that environment (fine-grained, contents and actions read/write on the
// companion repos). Without it the train stops before it does anything.
'use strict';
const fs = require('fs');
const path = require('path');

const OWNER = 'koulaxizis';
const ROOT = path.join(__dirname, '..', '..');
const TRAIN = path.join(ROOT, 'releases', 'train.json');
const PIN = path.join(ROOT, '.github', 'oros-drive.env');
// How each repo is released. draft: the repo builds drafts on its own.
// build: the train dispatches this workflow with these inputs.
// Each companion's own publish job waits for Chris's Approve in its
// environment "release" too (NO-SILENT-RELEASE, Chris 2026-12-25).
// notes: the release's own EN/EL notes file in that repo, which its
// release workflow puts into the release text; preflight wants it merged.
const REPOS = {
  'oros-drive': { build: { workflow: 'release.yml', inputs: (tag) => ({ version: tag.slice(1) }) }, notes: (tag) => `release-notes/${tag}.md` },
  'oros-portable': { build: { workflow: 'build.yml', inputs: (tag) => ({ tag }) } },
  'oros-usb': { build: { workflow: 'build.yml', inputs: (tag) => ({ tag }) }, notes: (tag) => `release-notes/${tag}.md` },
  'oros-bridge': { draft: true },
};
const TAG = /^v(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})(?:-beta\.(0|[1-9]\d{0,3}))?$/;

function parseTag(tag) {
  const m = TAG.exec(tag || '');
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], beta: m[4] === undefined ? null : +m[4] };
}

// <0, 0, >0 like a sort comparator; a beta comes before its release.
function compareTags(a, b) {
  const x = parseTag(a), y = parseTag(b);
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] - y[k];
  if (x.beta === y.beta) return 0;
  if (x.beta === null) return 1;
  if (y.beta === null) return -1;
  return x.beta - y.beta;
}

// A major bump waits for Chris's explicit yes: a new first number, or a
// release leaving beta (0.1.0-beta.20 -> 0.1.0).
function isMajor(prev, next) {
  if (!prev) return false;
  const x = parseTag(prev), y = parseTag(next);
  if (y.major > x.major) return true;
  return x.beta !== null && y.beta === null;
}

// The file's own rules, offline. Returns a list of problems ([] = fine).
function checkTrain(train, pinText) {
  const errs = [];
  if (!train || train.ver !== 1) return ['releases/train.json: "ver" must be 1'];
  if (typeof train.train !== 'string') errs.push('"train" must be a string (the round, e.g. 2026-12-28)');
  if (!Array.isArray(train.stages)) return errs.concat('"stages" must be a list of lists');
  if (train.major_yes !== undefined && (typeof train.major_yes !== 'object' || Array.isArray(train.major_yes) || train.major_yes === null)) errs.push('"major_yes" must be an object');
  if (train.stages.length && !/^\d{4}-\d{2}-\d{2}$/.test(train.train)) errs.push('"train" must be the round\'s date, YYYY-MM-DD');
  // B3: the round's news, EN and EL, for the Updates feed and the notices.
  if (train.stages.length) {
    const n = train.news;
    if (!n || typeof n !== 'object' || Array.isArray(n)) errs.push('"news" must be {"en": "...", "el": "..."}: the round\'s news for the Updates feed');
    else for (const k of ['en', 'el']) if (typeof n[k] !== 'string' || n[k].trim().length < 20) errs.push(`"news.${k}" must say what the round brings (20 characters or more)`);
  }
  const seen = new Set();
  train.stages.forEach((stage, i) => {
    if (!Array.isArray(stage) || !stage.length) { errs.push(`stage ${i + 1} must be a non-empty list`); return; }
    for (const e of stage) {
      const where = `stage ${i + 1}: ${e && e.repo} ${e && e.tag}`;
      if (!e || typeof e !== 'object') { errs.push(`stage ${i + 1}: an entry is not an object`); continue; }
      const how = REPOS[e.repo];
      if (!how) { errs.push(`${where}: repo must be one of ${Object.keys(REPOS).join(', ')}`); continue; }
      if (!parseTag(e.tag)) errs.push(`${where}: tag must look like v1.2.3 or v1.2.3-beta.4`);
      if (e.how !== 'draft' && e.how !== 'build') errs.push(`${where}: "how" must be "draft" or "build"`);
      else if (!how[e.how]) errs.push(`${where}: ${e.repo} cannot be released with "${e.how}"`);
      if (seen.has(e.repo)) errs.push(`${where}: ${e.repo} appears twice`);
      seen.add(e.repo);
      for (const k of Object.keys(e)) if (!['repo', 'tag', 'how'].includes(k)) errs.push(`${where}: unknown field "${k}"`);
    }
  });
  // The Drive APK (android.yml, F-Droid) must move with the Drive release.
  const drive = train.stages.flat().find((e) => e && e.repo === 'oros-drive');
  if (drive && pinText !== undefined) {
    const m = /^version=(.+)$/m.exec(pinText);
    if (!m || 'v' + m[1].trim() !== drive.tag) errs.push(`.github/oros-drive.env version must be ${String(drive.tag).slice(1)} (the Drive release of this train)`);
  }
  return errs;
}

// What to do with one entry, given the repo's releases as GitHub lists them
// ([{tag_name, draft, assets:[{state}]}], newest first). Returns
// {act: 'skip'|'publish'|'dispatch'|'wait', release?} or {error}.
function decide(entry, releases, majorYes) {
  const mine = releases.find((r) => r.tag_name === entry.tag);
  if (mine && !mine.draft) return { act: 'skip' };
  const published = releases.filter((r) => !r.draft && parseTag(r.tag_name)).map((r) => r.tag_name).sort(compareTags);
  const latest = published[published.length - 1] || null;
  if (latest && compareTags(entry.tag, latest) <= 0) return { error: `${entry.repo} ${entry.tag} is not newer than its latest release ${latest}` };
  if (isMajor(latest, entry.tag) && !(majorYes && typeof majorYes[`${entry.repo} ${entry.tag}`] === 'string' && majorYes[`${entry.repo} ${entry.tag}`].trim()))
    return { error: `${entry.repo} ${latest} -> ${entry.tag} is a major bump: it needs Chris's yes in "major_yes" ("${entry.repo} ${entry.tag}": "<his words and date>")` };
  if (entry.how === 'draft') {
    if (!mine) return { error: `${entry.repo} has no draft ${entry.tag}: its release workflow has not made it yet` };
    if (!mine.assets || !mine.assets.length) return { error: `${entry.repo} draft ${entry.tag} has no files yet` };
    if (mine.assets.some((a) => a.state !== 'uploaded')) return { error: `${entry.repo} draft ${entry.tag} is still uploading` };
    return { act: 'publish', release: mine };
  }
  // build: a draft of this tag means the repo's run is under way (Portable
  // stays a draft until its Windows job publishes it).
  if (mine) return { act: 'wait' };
  return { act: 'dispatch' };
}

// The run's approvals as GitHub lists them ([{state, environments:[{name}],
// user:{login}}]): the "release" environment must be approved by Chris.
function checkApproval(approvals, approver) {
  const ok = (approvals || []).some((a) => a && a.state === 'approved' && a.user && a.user.login === approver
    && (a.environments || []).some((e) => e && e.name === 'release'));
  return ok ? null : `The "release" environment of this run was not approved by ${approver}.`;
}

// ---- GitHub ----
async function gh(token, method, url, body) {
  const res = await fetch('https://api.github.com' + url, {
    method,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'oros-release-train' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}
const listReleases = (t, repo) => gh(t, 'GET', `/repos/${OWNER}/${repo}/releases?per_page=50`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const train = JSON.parse(fs.readFileSync(TRAIN, 'utf8'));
  const errs = checkTrain(train, fs.readFileSync(PIN, 'utf8'));
  if (errs.length) throw new Error(errs.join('\n'));
  if (!train.stages.length) { log('releases/train.json names no releases: nothing to do.'); return; }
  const token = process.env.RELEASE_TOKEN;
  if (!token) throw new Error('The secret RELEASE_TOKEN is missing (Settings > Secrets and variables > Actions). Nothing was published.');
  const waitMin = +(process.env.TRAIN_WAIT_MIN || 150);
  if (process.env.RUN_ID && process.env.APPROVER) {
    const approvals = await gh(process.env.GH_TOKEN, 'GET', `/repos/${OWNER}/oros/actions/runs/${process.env.RUN_ID}/approvals`);
    const err = checkApproval(approvals, process.env.APPROVER);
    if (err) throw new Error(err + ' Nothing was published.');
    log(`approved by ${process.env.APPROVER}`);
  }

  // Preflight: every entry of every stage, before anything changes.
  const problems = [];
  for (const e of train.stages.flat()) {
    const d = decide(e, await listReleases(token, e.repo), train.major_yes);
    if (d.error) problems.push(d.error);
    const nerr = await notesMissing(token, e);
    if (nerr) problems.push(nerr);
  }
  // Drafts are built by their own repos, so every draft of every stage
  // must be ready now, not only the first stage's.
  if (problems.length) throw new Error('Preflight stopped the train, nothing was published:\n- ' + problems.join('\n- '));
  log(`Train ${train.train}: preflight passed.`);

  for (const [i, stage] of train.stages.entries()) {
    for (const e of stage) {
      const d = decide(e, await listReleases(token, e.repo), train.major_yes);
      if (d.error) throw new Error(`stage ${i + 1}: ${d.error}`);
      if (d.act === 'skip') log(`stage ${i + 1}: ${e.repo} ${e.tag} already published`);
      if (d.act === 'publish') {
        await gh(token, 'PATCH', `/repos/${OWNER}/${e.repo}/releases/${d.release.id}`, { draft: false, make_latest: 'true' });
        log(`stage ${i + 1}: ${e.repo} ${e.tag} published`);
      }
      if (d.act === 'wait') log(`stage ${i + 1}: ${e.repo} ${e.tag} is being built, waiting`);
      if (d.act === 'dispatch') {
        const b = REPOS[e.repo].build;
        const runs = await gh(token, 'GET', `/repos/${OWNER}/${e.repo}/actions/workflows/${b.workflow}/runs?event=workflow_dispatch&status=in_progress&per_page=5`);
        if (runs && runs.total_count) log(`stage ${i + 1}: ${e.repo} has a ${b.workflow} run in progress, waiting for it`);
        else {
          await gh(token, 'POST', `/repos/${OWNER}/${e.repo}/actions/workflows/${b.workflow}/dispatches`, { ref: 'main', inputs: b.inputs(e.tag) });
          log(`stage ${i + 1}: ${e.repo} ${b.workflow} started for ${e.tag}`);
        }
      }
    }
    const until = Date.now() + waitMin * 60000;
    const told = new Set();
    for (;;) {
      const left = [];
      for (const e of stage) {
        const r = (await listReleases(token, e.repo)).find((x) => x.tag_name === e.tag);
        if (!r || r.draft) left.push(`${e.repo} ${e.tag}`);
        // NO-SILENT-RELEASE: each companion's publish job waits for Chris's
        // own Approve in its "release" environment; the train never approves
        // for him. It only names the run that waits, once.
        if ((!r || r.draft) && e.how === 'build' && !told.has(e.repo)) {
          const wf = REPOS[e.repo].build.workflow;
          const runs = await gh(token, 'GET', `/repos/${OWNER}/${e.repo}/actions/workflows/${wf}/runs?status=waiting&per_page=5`);
          const w = runs && runs.workflow_runs && runs.workflow_runs[0];
          if (w) { told.add(e.repo); log(`stage ${i + 1}: ${e.repo} ${e.tag} waits for Chris's Approve: ${w.html_url}`); }
        }
      }
      if (!left.length) break;
      if (Date.now() > until) throw new Error(`stage ${i + 1}: not published after ${waitMin} min: ${left.join(', ')}. Look at those repos' Actions; Run workflow here continues the train.`);
      await sleep(60000);
    }
    log(`stage ${i + 1} done`);
  }
  // DL-VER: the downloads page follows at once (same repo: GITHUB_TOKEN may dispatch).
  if (process.env.GH_TOKEN) {
    await gh(process.env.GH_TOKEN, 'POST', `/repos/${OWNER}/oros/actions/workflows/download-versions.yml/dispatches`, { ref: 'main' });
    log('download-versions started');
  }
  if (process.env.GH_TOKEN) {
    const issue = await feedIssue(process.env.GH_TOKEN, train);
    log(`Updates feed item for the Koulaxizis project: ${issue}`);
  }
  log(`Train ${train.train} is out.`);
}

// A release whose repo keeps per-release notes needs them merged first.
async function notesMissing(token, e) {
  const f = REPOS[e.repo] && REPOS[e.repo].notes;
  if (!f) return null;
  const s = await probe(token, 'GET', `/repos/${OWNER}/${e.repo}/contents/${f(e.tag)}?ref=main`);
  return s === 200 ? null : `${e.repo} ${e.tag} has no ${f(e.tag)} on main (its EN/EL release notes; merge them first)`;
}

// B3 (Chris 2026-12-25 «Τώρα όλα τα Β1–Β11»): after the round is out, the
// news goes to the Koulaxizis project, which owns the koulaxizis.gr Updates
// feed and the notices: one open issue in this repo with label
// "updates-feed" (EN, EL and the links); Koulaxizis's routine posts the item
// and closes the issue. Text only, never a secret.
function feedBody(train) {
  const links = train.stages.flat().map((e) => `- ${e.repo} ${e.tag}: https://github.com/${OWNER}/${e.repo}/releases/tag/${e.tag}`);
  return [`Release round ${train.train} is out (release train). For the koulaxizis.gr Updates feed and the notices; close this issue when the item is posted.`,
    '', '## EN', '', train.news.en.trim(), '', '## EL', '', train.news.el.trim(), '', '## Releases', '', ...links,
    '', 'Downloads: https://useoros.online/download/'].join('\n');
}

async function feedIssue(token, train) {
  const title = `Updates feed: orOS release round ${train.train}`;
  const open = await gh(token, 'GET', `/repos/${OWNER}/oros/issues?labels=updates-feed&state=all&per_page=50`);
  const had = (open || []).find((i) => i.title === title);
  if (had) return had.html_url;
  const made = await gh(token, 'POST', `/repos/${OWNER}/oros/issues`, { title, body: feedBody(train), labels: ['updates-feed'] });
  return made.html_url;
}

// --dry-run (Run workflow with "dry_run"): the whole route without a
// release. The job still waits in the "release" environment for Chris's own
// Approve and checks that the approval is his; then it checks the train
// (preflight, if it names releases) and that RELEASE_TOKEN reaches every
// companion repo with the rights the train needs, by calls that change
// nothing: reading the releases (contents read), listing the workflows
// (actions read), cancelling a run that is already finished (actions write:
// GitHub answers 409, without the right 403) and making a tag from the
// all-zero commit (contents write: 422 "object does not exist", without the
// right 403). Nothing is published, dispatched, tagged or cancelled.
async function probe(token, method, url, body) {
  const res = await fetch('https://api.github.com' + url, {
    method,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'oros-release-train' },
    body: body ? JSON.stringify(body) : undefined,
  });
  await res.text();
  return res.status;
}

// What a probe status means: [ok, words].
function judge(kind, status) {
  if (kind === 'read') return status === 200 ? [true, 'ok'] : [false, `HTTP ${status}`];
  if (kind === 'actions-write') return status === 409 ? [true, 'ok'] : [false, status === 403 || status === 404 ? 'missing (Actions: Read and write)' : `HTTP ${status}`];
  if (kind === 'contents-write') return status === 422 ? [true, 'ok'] : [false, status === 403 || status === 404 ? 'missing (Contents: Read and write)' : `HTTP ${status}`];
  return [false, 'unknown check'];
}

async function dryRun() {
  const train = JSON.parse(fs.readFileSync(TRAIN, 'utf8'));
  const errs = checkTrain(train, fs.readFileSync(PIN, 'utf8'));
  if (errs.length) throw new Error(errs.join('\n'));
  if (!process.env.RUN_ID || !process.env.APPROVER) throw new Error('dry run: RUN_ID and APPROVER are needed to check the approval.');
  const approvals = await gh(process.env.GH_TOKEN, 'GET', `/repos/${OWNER}/oros/actions/runs/${process.env.RUN_ID}/approvals`);
  const aerr = checkApproval(approvals, process.env.APPROVER);
  if (aerr) throw new Error(aerr);
  log(`dry run: approved by ${process.env.APPROVER}`);
  const token = process.env.RELEASE_TOKEN;
  if (!token) throw new Error('dry run: the secret RELEASE_TOKEN is missing from the "release" environment.');
  const failed = [];
  for (const repo of Object.keys(REPOS)) {
    const base = `/repos/${OWNER}/${repo}`;
    const row = [];
    let s = await probe(token, 'GET', `${base}/releases?per_page=1`);
    row.push(['releases', judge('read', s)]);
    s = await probe(token, 'GET', `${base}/actions/workflows?per_page=1`);
    row.push(['workflows', judge('read', s)]);
    const done = await probe(token, 'GET', `${base}/actions/runs?status=completed&per_page=1`);
    let runId = null;
    if (done === 200) {
      const r = await gh(token, 'GET', `${base}/actions/runs?status=completed&per_page=1`);
      runId = r && r.workflow_runs && r.workflow_runs[0] && r.workflow_runs[0].id;
    }
    if (runId) row.push(['actions write', judge('actions-write', await probe(token, 'POST', `${base}/actions/runs/${runId}/cancel`))]);
    else row.push(['actions write', [false, 'no finished run to test with']]);
    s = await probe(token, 'POST', `${base}/git/refs`, { ref: 'refs/tags/release-train-dry-run', sha: '0000000000000000000000000000000000000000' });
    row.push(['contents write', judge('contents-write', s)]);
    const bad = row.filter(([, [ok]]) => !ok);
    if (bad.length) failed.push(repo);
    log(`dry run: ${repo}: ` + row.map(([n, [ok, w]]) => `${n} ${ok ? 'ok' : w}`).join(', '));
  }
  if (train.stages.length) {
    const problems = [];
    for (const e of train.stages.flat()) {
      const d = decide(e, await listReleases(token, e.repo), train.major_yes);
      if (d.error) problems.push(d.error);
      else log(`dry run: ${e.repo} ${e.tag} would ${d.act}`);
      const nerr = await notesMissing(token, e);
      if (nerr) problems.push(nerr);
    }
    if (problems.length) failed.push('preflight: ' + problems.join('; '));
  } else log('dry run: releases/train.json names no releases (preflight not needed).');
  if (failed.length) throw new Error('dry run failed: ' + failed.join(', ') + '. Nothing was published.');
  log('dry run passed. Nothing was published.');
}

function log(s) {
  console.log(s);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + s + '\n');
}

if (require.main === module) {
  const mode = process.argv[2];
  if (mode === '--check') {
    const errs = checkTrain(JSON.parse(fs.readFileSync(TRAIN, 'utf8')), fs.readFileSync(PIN, 'utf8'));
    if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
    const t = JSON.parse(fs.readFileSync(TRAIN, 'utf8'));
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `empty=${t.stages.length ? 'false' : 'true'}\n`);
    if (!t.stages.length) log('releases/train.json names no releases: nothing to publish.');
    else t.stages.forEach((st, i) => log(`round ${t.train}, stage ${i + 1}: ${st.map((e) => `${e.repo} ${e.tag} (${e.how})`).join(', ')}`));
    console.log('releases/train.json is fine');
  } else if (mode === '--dry-run') {
    dryRun().catch((e) => { console.error(e.message); process.exit(1); });
  } else if (mode === '--run') {
    run().catch((e) => { log('STOPPED: ' + e.message); process.exit(1); });
  } else {
    console.error('usage: release-train.js --check | --run | --dry-run');
    process.exit(2);
  }
}

module.exports = { parseTag, compareTags, isMajor, checkTrain, decide, checkApproval, judge, feedBody, REPOS };
