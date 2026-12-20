/**
 * The tuning loop for the ranking rules: the "at the time" run only, on one split of projects.
 *   EVAL_SPLIT=tune  KAFKA and WFLY: change the rules while looking at these.
 *   EVAL_SPLIT=test  SPARK and WFCORE: check once at the end, no tuning.
 * Writes eval/results/tune-<split>.json (not committed) with recall and per-link diagnostics.
 *
 * Run: EVAL_SPLIT=tune npx vitest run --config vitest.eval.config.mts eval/tune.eval.ts
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ALGORITHM_VERSION, analyze, MAX_ITEMS } from '../src/core/analyze';
import { getChange } from '../src/retrieval/jira';
import { retrieve } from '../src/retrieval/retrieve';
import { current, SITES } from './jiraSites';
import { scoreIssue, summarize, type IssueScore } from './metrics';
import { atTime, componentBaseline, existing, sample, textBaseline } from './sample';

vi.mock('@forge/api', async () => {
  const a = await import('./jiraSites');
  return {
    default: { asUser: () => ({ requestJira: a.requestJira, requestConfluence: a.requestConfluence }) },
    route: a.route,
    assumeTrustedRoute: (s: string) => s,
  };
});

const SPLIT = process.env.EVAL_SPLIT === 'test' ? 'test' : 'tune';
const PROJECTS = SPLIT === 'tune' ? { apache: 'KAFKA', redhat: 'WFLY' } : { apache: 'SPARK', redhat: 'WFCORE' };
const NOW = new Date('2026-12-20T00:00:00Z');

describe(`ranking, ${SPLIT} split`, () => {
  it('scores the at-the-time run', async () => {
    const out: Record<string, unknown> = { split: SPLIT, algorithm: ALGORITHM_VERSION };
    for (const [site, project] of Object.entries(PROJECTS) as ['apache' | 'redhat', string][]) {
      current.site = SITES[site];
      current.project = project;
      current.variant = 'atTime';
      const cr: IssueScore[] = [];
      const text: IssueScore[] = [];
      const comp: IssueScore[] = [];
      const diag: unknown[] = [];
      let shown = 0;
      let other = 0;
      let retrievedLinks = 0;
      for (const s of (await sample(project, 40)).picked) {
        current.holdout = s.key;
        current.until = atTime(s.created);
        const meta = await existing(s.links.map((l) => l.key));
        const relevant = new Set(s.links.filter((l) => meta.has(l.key)).map((l) => l.key));
        if (!relevant.size) continue;
        const { change, raw } = await getChange(s.key);
        const bundle = await retrieve(change, raw);
        const result = analyze(bundle, 'rules', NOW);
        const ids = result.items.map((i) => i.nodeId);
        cr.push(scoreIssue(ids, relevant, MAX_ITEMS));
        text.push(scoreIssue(await textBaseline(s.key, project, change.after.title, current.until), relevant, MAX_ITEMS));
        comp.push(scoreIssue(await componentBaseline(s.key, project, change.components, s.created), relevant, MAX_ITEMS));
        shown += ids.length;
        other += ids.filter((id) => !id.startsWith(`${project}-`)).length;
        const retrieved = bundle.candidates.filter((c) => relevant.has(c.id));
        retrievedLinks += retrieved.length;
        diag.push({
          key: s.key,
          links: relevant.size,
          candidates: bundle.candidates.length,
          notes: bundle.notes,
          linked: retrieved.map((c) => {
            const item = result.items.find((i) => i.nodeId === c.id);
            return {
              key: c.id,
              rank: item ? ids.indexOf(c.id) + 1 : null,
              verdict: item?.verdict,
              prescore: item?.prescore,
              via: [...new Set(bundle.edges.filter((e) => e.target === c.id).map((e) => e.relation))],
            };
          }),
          top: result.items.slice(0, 5).map((i) => ({
            key: i.nodeId,
            verdict: i.verdict,
            prescore: i.prescore,
            status: i.status,
            relations: i.edgeIds.map((id) => result.edges.find((e) => e.id === id)!.relation),
            terms: result.edges.find((e) => i.edgeIds.includes(e.id) && e.relation === 'text-match')?.evidence.terms?.length,
          })),
          addedTerms: result.change.addedTerms.length,
          changeTerms: result.change.changeTerms.length,
          lastShownPrescore: result.items.at(-1)?.prescore,
        });
      }
      const links = cr.reduce((a, x) => a + x.relevant, 0);
      out[site] = {
        project,
        changeRadar: summarize(cr),
        textSearch: summarize(text),
        sameComponent: summarize(comp),
        linksRetrieved: `${retrievedLinks} of ${links}`,
        otherProjectShare: shown ? other / shown : 0,
        diag,
      };
      const f = (x: { macroRecall: number; hitRate: number; mrr: number }) =>
        `recall ${(x.macroRecall * 100).toFixed(1)}% hit ${(x.hitRate * 100).toFixed(1)}% mrr ${x.mrr.toFixed(3)}`;
      console.log(
        `${SPLIT} ${project}: ChangeRadar ${f(summarize(cr))} | text ${f(summarize(text))} | component ${f(summarize(comp))} | ` +
          `retrieved ${retrievedLinks}/${links} | other-project ${((other / shown) * 100).toFixed(0)}%`,
      );
    }
    writeFileSync(join(__dirname, 'results', `tune-${SPLIT}.json`), JSON.stringify(out, null, 1));
    expect(out).toBeTruthy();
  });
});
