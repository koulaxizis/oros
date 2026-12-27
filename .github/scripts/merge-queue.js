'use strict';
// QUEUE-1 (Chris 2026-12-25, trip automations Β2): the merge queue as PR labels
// instead of hand edits to merge-queue.md. A PR joins with the label "queue";
// its place is the time that label was last added. "queue-first" (urgent, e.g.
// a sync data-loss fix) goes ahead of the rest; "hold" keeps its place but is
// never "first". .github/workflows/merge-queue.yml writes the order into the
// issue labelled "merge-queue-board", comments once on the PR that becomes
// first, and starts stamp.yml for it when its body has a ```stamp block and it
// has no "stamped" label yet. It merges nothing: merging stays with the
// owning thread / the merge thread / Chris, as before.

const API = 'https://api.github.com';

function order(prs) {
  // prs: [{ number, title, labels: [names], queued: ISO time, draft }]
  const q = prs.filter((p) => p.labels.includes('queue'));
  q.sort((a, b) => {
    const ua = a.labels.includes('queue-first') ? 0 : 1, ub = b.labels.includes('queue-first') ? 0 : 1;
    if (ua !== ub) return ua - ub;
    if (a.queued !== b.queued) return a.queued < b.queued ? -1 : 1;
    return a.number - b.number;
  });
  const first = q.find((p) => !p.labels.includes('hold') && !p.draft) || null;
  return { list: q, first };
}

function hasStamp(body) { return /(?:^|\n)```stamp[ \t]*\r?\n/.test(String(body || '')); }

function board(list, first, now) {
  const lines = ['<!-- merge-queue-board -->', '# Merge queue', '',
    'Written by `.github/workflows/merge-queue.yml` from the PR labels (`queue`, `queue-first`, `hold`). Updated ' + now + '.', ''];
  if (!list.length) lines.push('_Empty._');
  list.forEach((p, i) => {
    const tags = [];
    if (first && p.number === first.number) tags.push('**first**');
    if (p.labels.includes('queue-first')) tags.push('urgent');
    if (p.labels.includes('hold')) tags.push('hold');
    if (p.draft) tags.push('draft');
    if (p.labels.includes('stamped')) tags.push('stamped');
    lines.push((i + 1) + '. #' + p.number + ' ' + p.title.replace(/[\r\n]+/g, ' ').slice(0, 140) + (tags.length ? ' — ' + tags.join(', ') : ''));
  });
  return lines.join('\n') + '\n';
}

async function gh(method, url, body) {
  const r = await fetch(url.startsWith('http') ? url : API + url, {
    method,
    headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!r.ok && r.status !== 422) throw new Error(method + ' ' + url + ' → ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.status === 204 ? null : r.json().catch(() => null);
}

async function pages(url) {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const a = await gh('GET', url + (url.includes('?') ? '&' : '?') + 'per_page=100&page=' + page);
    if (!Array.isArray(a) || !a.length) break;
    out.push(...a);
    if (a.length < 100) break;
  }
  return out;
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const open = await pages('/repos/' + repo + '/pulls?state=open');
  const prs = [];
  for (const p of open) {
    const labels = p.labels.map((l) => l.name);
    if (!labels.includes('queue')) continue;
    const ev = await pages('/repos/' + repo + '/issues/' + p.number + '/events');
    const added = ev.filter((e) => e.event === 'labeled' && e.label && e.label.name === 'queue').map((e) => e.created_at);
    prs.push({ number: p.number, title: p.title, labels, draft: !!p.draft, body: p.body || '', queued: added.length ? added[added.length - 1] : p.created_at, sameRepo: p.head.repo && p.head.repo.full_name === repo });
  }
  const { list, first } = order(prs);
  const text = board(list, first, new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
  await gh('POST', '/repos/' + repo + '/labels', { name: 'merge-queue-board', color: 'd4af37', description: 'The merge queue board issue' });
  const issues = await pages('/repos/' + repo + '/issues?state=open&labels=merge-queue-board');
  if (issues.length) { if (issues[0].body !== text) await gh('PATCH', '/repos/' + repo + '/issues/' + issues[0].number, { body: text }); }
  else await gh('POST', '/repos/' + repo + '/issues', { title: 'Merge queue', body: text, labels: ['merge-queue-board'] });
  if (!first) return;
  const marker = '<!-- queue-first -->';
  const comments = await pages('/repos/' + repo + '/issues/' + first.number + '/comments');
  if (comments.some((c) => (c.body || '').includes(marker))) return;   // told once; a failed stamp is re-run with the "stamp" label
  {
    const stampNote = hasStamp(first.body) ? (first.labels.includes('stamped') ? ' It is stamped already.' : ' The stamp runs now from the ```stamp block.') : ' It has no ```stamp block: stamp it by hand or add the block.';
    await gh('POST', '/repos/' + repo + '/issues/' + first.number + '/comments', { body: marker + '\nThis PR is now first in the merge queue.' + stampNote + '\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_' });
  }
  if (first.sameRepo && hasStamp(first.body) && !first.labels.includes('stamped')) {
    await gh('POST', '/repos/' + repo + '/actions/workflows/stamp.yml/dispatches', { ref: 'main', inputs: { pr: String(first.number) } });
  }
}

module.exports = { order, board, hasStamp };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
