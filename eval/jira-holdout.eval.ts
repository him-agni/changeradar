/**
 * Held-out-links eval on real, public Jira data:
 * - Apache Jira (issues.apache.org/jira): KAFKA and SPARK. The source of the Apache part of the
 *   Public Jira Dataset (Montgomery et al., MSR 2022).
 * - Red Hat Jira (redhat.atlassian.net, Jira Cloud): WFLY and WFCORE (WildFly). Red Hat's Jira is
 *   also in the Public Jira Dataset; here ChangeRadar's own Cloud requests run unchanged.
 *
 * For each sampled issue, its Jira links are removed and ChangeRadar runs exactly as in the panel
 * (getChange -> retrieve -> analyze; Confluence unavailable). The question: if nobody had linked these
 * issues yet, would ChangeRadar have put the linked issues in front of you?
 *
 * Run: npm run eval   (the first run fetches politely and caches; later runs make no requests)
 * EVAL_N=3 runs a small trial and writes *.trial.json instead; EVAL_SITE=apache|redhat runs one site.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ALGORITHM_VERSION, analyze, MAX_ITEMS } from '../src/core/analyze';
import { getChange } from '../src/retrieval/jira';
import { retrieve } from '../src/retrieval/retrieve';
import { current, SITES, stats, type Site, type Variant } from './jiraSites';
import { atTime, componentBaseline, existing, sample, textBaseline, WINDOW } from './sample';
import { bootstrap, scoreIssue, summarize, type IssueScore } from './metrics';

vi.mock('@forge/api', async () => {
  const a = await import('./jiraSites');
  return {
    default: {
      asUser: () => ({ requestJira: a.requestJira, requestConfluence: a.requestConfluence }),
      asApp: () => {
        throw new Error('the eval runs as the user only');
      },
    },
    route: a.route,
    assumeTrustedRoute: (s: string) => s,
  };
});

const RUNS: { site: Site; projects: string[]; label: string }[] = [
  { site: SITES.apache, projects: ['KAFKA', 'SPARK'], label: 'Apache Jira (issues.apache.org/jira, Jira Data Center)' },
  { site: SITES.redhat, projects: ['WFLY', 'WFCORE'], label: 'Red Hat Jira (redhat.atlassian.net, Jira Cloud)' },
];
const PER_PROJECT = Number(process.env.EVAL_N ?? 40);

const K = MAX_ITEMS; // 25: what the panel shows.
const NOW = new Date('2026-12-20T00:00:00Z');
const OUT = join(__dirname, 'results');

const METHODS = [
  'jiraLinksOnly',
  'textSearch',
  'sameComponent',
  'changeRadar',
  'changeRadarPrescoreOrder',
  'changeRadarCandidates',
  'textSearchAtTime',
  'changeRadarAtTime',
] as const;
type Method = (typeof METHODS)[number];

describe('held-out Jira links', () => {
  for (const run of RUNS.filter((r) => !process.env.EVAL_SITE || r.site.name === process.env.EVAL_SITE)) {
    it(run.label, async () => {
      current.site = run.site;
      stats.requests = stats.cached = 0;
      const rows: any[] = [];
      const scores = Object.fromEntries(METHODS.map((m) => [m, [] as IssueScore[]])) as Record<Method, IssueScore[]>;
      const pools: Record<string, number> = {};

      for (const project of run.projects) {
        const { poolSize, picked } = await sample(project, PER_PROJECT);
        pools[project] = poolSize;
        for (const s of picked) {
          current.holdout = s.key;
          const meta = await existing(s.links.map((l) => l.key));
          const links = s.links.filter((l) => meta.has(l.key));
          if (!links.length) continue;
          const relevant = new Set(links.map((l) => l.key));

          current.project = project;
          const runVariant = async (variant: Variant) => {
            current.variant = variant;
            const { change, raw } = await getChange(s.key);
            const bundle = await retrieve(change, raw);
            return { change, raw, bundle, result: analyze(bundle, 'rules', NOW) };
          };
          current.until = atTime(s.created);
          const atTimeRun = await runVariant('atTime');
          const { change, bundle, result } = await runVariant('today');
          // getChange does not read the creation date, so it comes from the sample query.
          const created = s.created;

          const ranked: Record<Method, string[]> = {
            jiraLinksOnly: [], // The links are held out, so Jira's link list is empty by construction.
            textSearch: await textBaseline(s.key, project, change.after.title),
            sameComponent: await componentBaseline(s.key, project, change.components, created),
            changeRadar: result.items.map((i) => i.nodeId),
            changeRadarPrescoreOrder: [...result.items].sort((a, b) => b.prescore - a.prescore).map((i) => i.nodeId),
            changeRadarCandidates: bundle.candidates.map((c) => c.id), // Everything retrieval returned, unranked.
            textSearchAtTime: await textBaseline(s.key, project, change.after.title, current.until),
            changeRadarAtTime: atTimeRun.result.items.map((i) => i.nodeId),
          };
          const row: any = { key: s.key, project, links: links.length, shown: result.items.length, candidates: bundle.candidates.length };
          for (const m of METHODS) {
            const k = m === 'changeRadarCandidates' ? Infinity : K;
            const sc = scoreIssue(ranked[m], relevant, k);
            scores[m].push(sc);
            row[m] = { found: ranked[m].slice(0, k).filter((id) => relevant.has(id)), rr: Number(sc.rr.toFixed(3)) };
          }
          // How ChangeRadar reached each linked issue it showed, and what it said about it.
          row.foundLinks = result.items
            .filter((i) => relevant.has(i.nodeId))
            .map((i) => ({
              key: i.nodeId,
              linkType: links.find((l) => l.key === i.nodeId)!.type,
              verdict: i.verdict,
              via: [...new Set(i.edgeIds.map((id) => result.edges.find((e) => e.id === id)!.relation))],
            }));
          row.missed = links
            .filter((l) => !ranked.changeRadar.includes(l.key))
            .map((l) => ({ key: l.key, linkType: l.type, retrieved: ranked.changeRadarCandidates.includes(l.key) }));
          row.linkMeta = links.map((l) => ({
            key: l.key,
            type: l.type,
            crossProject: meta.get(l.key)!.project !== project,
            earlier: Date.parse(meta.get(l.key)!.created) < Date.parse(created),
          }));
          row.shownOtherProjects = result.items.filter((i) => !i.nodeId.startsWith(`${project}-`)).length;
          row.atTimeFoundLinks = atTimeRun.result.items
            .filter((i) => relevant.has(i.nodeId))
            .map((i) => ({ key: i.nodeId, verdict: i.verdict }));
          row.atTimeOtherProjects = atTimeRun.result.items.filter((i) => !i.nodeId.startsWith(`${project}-`)).length;
          row.atTimeShown = atTimeRun.result.items.length;
          row.coverage = result.coverage;
          rows.push(row);
        }
      }

      const summary = Object.fromEntries(
        METHODS.map((m) => {
          const s = summarize(scores[m]);
          return [m, { ...s, macroRecallCI: bootstrap(scores[m].map((x) => x.recall)), hitRateCI: bootstrap(scores[m].map((x) => x.hit)) }];
        }),
      );
      const out = {
        dataset: run.label,
        runOn: NOW.toISOString().slice(0, 10),
        algorithm: ALGORITHM_VERSION,
        design: { projects: run.projects, window: WINDOW, perProject: PER_PROJECT, k: K, pools },
        requests: { ...stats },
        summary,
        rows,
      };
      const file = `${run.site.name}-jira${process.env.EVAL_N ? '.trial' : ''}.json`;
      writeFileSync(join(OUT, file), JSON.stringify(out, null, 1));
      expect(rows.length).toBeGreaterThan(0);
    });
  }
});
