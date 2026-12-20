// Turns eval/results/*.json into the Markdown tables used in docs/eval.md. Run: node eval/report.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('./results/', import.meta.url);
const load = (f) => (existsSync(new URL(f, dir)) ? JSON.parse(readFileSync(new URL(f, dir), 'utf8')) : undefined);
const sites = [
  ['Apache', load('apache-jira.json')],
  ['Red Hat', load('redhat-jira.json')],
].filter(([, d]) => d);
const key = load('answer-key.json');

const pct = (x) => `${Math.round(x * 100)}%`;
const ci = ([lo, hi]) => `${Math.round(lo * 100)}–${Math.round(hi * 100)}`;
const lines = [];
const table = (head, rows) => {
  lines.push(`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`), '');
};

const NAMES = {
  jiraLinksOnly: 'Jira links only (links held out)',
  textSearchAtTime: 'Jira text search on the summary, same project (at the time)',
  sameComponent: 'Newest issues in the same component (at the time)',
  changeRadarAtTime: '**ChangeRadar, at the time**',
  textSearch: 'Jira text search on the summary, same project (today)',
  changeRadar: 'ChangeRadar, as shipped, run today',
  changeRadarPrescoreOrder: 'ChangeRadar today, ranked by pre-score only',
  changeRadarCandidates: 'ChangeRadar today, retrieval before ranking (no cut-off)',
};

lines.push('## Held-out links: summary', '');
for (const [name, d] of sites) {
  const links = d.rows.reduce((a, r) => a + r.links, 0);
  lines.push(
    `- **${name}**: ${d.dataset}. ${d.rows.length} issues (${d.design.projects.map((p) => `${d.rows.filter((r) => r.project === p).length} ${p}`).join(', ')}), ` +
      `created ${d.design.window[0]} to ${d.design.window[1]}, ${links} held-out links. Run ${d.runOn}, ${d.algorithm}.`,
  );
}
lines.push('');
table(
  ['Method', ...sites.flatMap(([n]) => [`${n} recall@25 (95% CI)`, `${n} hit@25`, `${n} MRR`])],
  Object.entries(NAMES).map(([m, label]) => [
    label,
    ...sites.flatMap(([, d]) => {
      const s = d.summary[m];
      return [`${pct(s.macroRecall)} (${ci(s.macroRecallCI)})`, pct(s.hitRate), m === 'changeRadarCandidates' ? 'n/a' : s.mrr.toFixed(3)];
    }),
  ]),
);
lines.push('Recall@25 is per issue (each issue counts once). Per link:', '');
table(
  ['Method', ...sites.map(([n]) => `${n} links found`)],
  [
    'textSearchAtTime',
    'sameComponent',
    'changeRadarAtTime',
    'textSearch',
    'changeRadar',
    'changeRadarCandidates',
  ].map((m) => [
    NAMES[m],
    ...sites.map(([, d]) => {
      const links = d.rows.reduce((a, r) => a + r.links, 0);
      const found = d.rows.reduce((a, r) => a + r[m].found.length, 0);
      return `${found} of ${links} (${pct(found / links)})`;
    }),
  ]),
);

// Before and after the eval-driven changes, per project: KAFKA and WFLY were used for tuning,
// SPARK and WFCORE were held out and checked once.
const before = [
  ['Apache', load('rules-7/apache-jira.json')],
  ['Red Hat', load('rules-7/redhat-jira.json')],
];
const perProject = (d, m) => {
  const out = {};
  for (const p of d.design.projects) {
    const rs = d.rows.filter((r) => r.project === p);
    out[p] = rs.reduce((a, r) => a + r[m].found.length / r.links, 0) / rs.length;
  }
  return out;
};
if (sites.length === 2 && before.every(([, d]) => d)) {
  lines.push('## Before and after (recall@25 at the time, per project)', '');
  const split = { KAFKA: 'tuning', WFLY: 'tuning', SPARK: 'held out', WFCORE: 'held out' };
  const rowsBA = [];
  for (const [i, [name, d]] of sites.entries()) {
    const was = perProject(before[i][1], 'changeRadarAtTime');
    const now = perProject(d, 'changeRadarAtTime');
    const text = perProject(d, 'textSearchAtTime');
    const comp = perProject(d, 'sameComponent');
    for (const p of d.design.projects) rowsBA.push([`${name} ${p}`, split[p] ?? '', pct(was[p]), `**${pct(now[p])}**`, pct(text[p]), pct(comp[p])]);
  }
  table(['Project', 'Used for', `ChangeRadar ${before[0][1].algorithm}`, `ChangeRadar ${sites[0][1].algorithm}`, 'Jira text search', 'Same component'], rowsBA);
}

for (const [name, d] of sites) {
  const { rows } = d;
  const links = rows.reduce((a, r) => a + r.links, 0);
  lines.push(`## ${name}: detail`, '');

  const byType = {};
  for (const r of rows) {
    for (const l of r.linkMeta) {
      const t = (byType[l.type] ??= { n: 0, textSearchAtTime: 0, changeRadarAtTime: 0, changeRadar: 0, changeRadarCandidates: 0 });
      t.n++;
      for (const m of ['textSearchAtTime', 'changeRadarAtTime', 'changeRadar', 'changeRadarCandidates'])
        if (r[m].found.includes(l.key)) t[m]++;
    }
  }
  lines.push('By link type (share of links found):', '');
  table(
    [
      'Link type',
      'Links',
      'Text search (at the time)',
      'ChangeRadar (at the time)',
      'ChangeRadar (today)',
      'ChangeRadar retrieval (today)',
    ],
    Object.entries(byType)
      .sort((a, b) => b[1].n - a[1].n)
      .map(([t, v]) => [
        t,
        v.n,
        pct(v.textSearchAtTime / v.n),
        pct(v.changeRadarAtTime / v.n),
        pct(v.changeRadar / v.n),
        pct(v.changeRadarCandidates / v.n),
      ]),
  );

  const slice = (label, f) => {
    let n = 0,
      cr = 0,
      tx = 0,
      wp = 0;
    for (const r of rows)
      for (const l of r.linkMeta.filter(f)) {
        n++;
        cr += r.changeRadar.found.includes(l.key) ? 1 : 0;
        tx += r.textSearchAtTime.found.includes(l.key) ? 1 : 0;
        wp += r.changeRadarAtTime.found.includes(l.key) ? 1 : 0;
      }
    return [label, n, pct(n / links), n ? pct(tx / n) : '-', n ? pct(cr / n) : '-', n ? pct(wp / n) : '-'];
  };
  lines.push('By kind of link:', '');
  table(
    ['Links that…', 'Links', 'Share', 'Text search (at the time)', 'ChangeRadar (today)', 'ChangeRadar (at the time)'],
    [
      slice('point to an issue created before the change', (l) => l.earlier),
      slice('point to an issue created after it', (l) => !l.earlier),
      slice('stay in the project', (l) => !l.crossProject),
      slice('cross projects', (l) => l.crossProject),
    ],
  );

  const found = rows.flatMap((r) => r.foundLinks);
  const count = (xs) =>
    Object.entries(xs.reduce((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {}))
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') || '-';
  const missed = rows.flatMap((r) => r.missed);
  const shown = rows.reduce((a, r) => a + r.shown, 0);
  const other = rows.reduce((a, r) => a + r.shownOtherProjects, 0);
  const capped = rows.filter((r) => r.coverage.capped.some((c) => c.startsWith('Jira text search'))).length;
  lines.push('What ChangeRadar did:', '');
  table(
    ['Measure', 'Value'],
    [
      ['Linked issues shown (today)', `${found.length} of ${links}`],
      ['Evidence on those (an item can have several kinds)', count(found.flatMap((f) => f.via))],
      ['Verdicts on those (today)', count(found.map((f) => f.verdict))],
      ['Verdicts on linked issues found at the time', count(rows.flatMap((r) => r.atTimeFoundLinks).map((f) => f.verdict))],
      [
        'Missed links that retrieval did return (ranked below 25 or filtered)',
        `${missed.filter((m) => m.retrieved).length} of ${missed.length}`,
      ],
      ['Shown items from another project (today)', `${other} of ${shown} (${pct(other / shown)})`],
      [
        'Shown items from another project (at the time)',
        `${rows.reduce((a, r) => a + r.atTimeOtherProjects, 0)} of ${rows.reduce((a, r) => a + r.atTimeShown, 0)} (${pct(rows.reduce((a, r) => a + r.atTimeOtherProjects, 0) / rows.reduce((a, r) => a + r.atTimeShown, 0))})`,
      ],
      ['Issues where a text search hit its limit', `${capped} of ${rows.length}`],
      [
        'Average items shown / retrieved',
        `${(shown / rows.length).toFixed(1)} / ${(rows.reduce((a, r) => a + r.candidates, 0) / rows.length).toFixed(1)}`,
      ],
      ['Requests to the site (first run; reruns use the cache)', `${d.requests.requests + d.requests.cached}`],
    ],
  );
}

if (key) {
  const r0 = key.runs[0];
  lines.push('## Answer key, 5 runs', '');
  table(
    ['Measure', 'Result'],
    [
      ['Verdicts matching the answer key', key.runs.map((r) => `${r.verdictsCorrect}/${r.verdictsTotal}`).join(', ')],
      ['Connected items shown', key.runs.map((r) => `${r.connectedShown}/${r.connectedTotal}`).join(', ')],
      ['Invented items (not returned by retrieval)', key.runs.map((r) => r.inventedItems).join(', ')],
      ['Items without evidence; snippets over 300 characters', `${r0.itemsWithoutEvidence}; ${r0.longSnippets}`],
      ['Conflicts found', String(r0.conflicts)],
      ['Identical output across runs', key.identical ? 'yes' : 'no'],
      ['Model calls; cost', `${key.modelCalls}; $${key.costUsd}`],
      ['Analysis time per run', `${Math.min(...key.runs.map((r) => r.ms))}–${Math.max(...key.runs.map((r) => r.ms))} ms`],
    ],
  );
}

writeFileSync(new URL('tables.md', dir), lines.join('\n'));
console.log(lines.join('\n'));
