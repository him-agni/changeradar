/**
 * The summary strip and the Markdown report, checked against the demo story.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { demoBundle } from '../src/demo/fixtureBundle';
import { escapeMarkdown, impactMarkdown } from '../src/core/report';
import { impactOverview } from '../src/core/summary';
import type { ImpactItem, ImpactResult } from '../src/types';

const result = analyze(demoBundle(), 'demo', new Date('2026-12-18T12:00:00Z'));

describe('impact overview', () => {
  it('rates the demo change high because it contradicts what two items state', () => {
    const o = impactOverview(result);
    expect(o.level).toBe('high');
    expect(o.conflicts).toBe(2);
    expect(o.reason).toBe('2 items state something this change contradicts.');
    expect(o.jiraLinked).toBe(3);
    expect(o.found).toBe(o.affected + o.maybe);
    expect(o.found).toBeGreaterThan(o.jiraLinked);
    expect(o.issues + o.pages).toBe(result.items.length);
    expect(o.people).toBe(result.notifications.length);
  });

  it('uses fixed thresholds for medium and low', () => {
    const item = (verdict: ImpactItem['verdict'], n: number): ImpactItem => ({
      nodeId: `X-${n}`,
      type: 'issue',
      title: 't',
      url: '#',
      verdict,
      confidence: 0.5,
      prescore: 0,
      reason: 'r',
      suggestedAction: 'a',
      edgeIds: [],
    });
    const level = (...items: ImpactItem[]) => impactOverview({ items, edges: [], notifications: [] }).level;
    expect(level(item('affected', 1), item('affected', 2), item('affected', 3))).toBe('high');
    expect(level(item('affected', 1))).toBe('medium');
    expect(level(item('maybe', 1), item('maybe', 2), item('maybe', 3))).toBe('medium');
    expect(level(item('maybe', 1))).toBe('low');
    expect(level()).toBe('low');
  });
});

describe('markdown report', () => {
  const md = impactMarkdown(result);

  it('leads with the change, the level and the Jira-links comparison', () => {
    expect(md.startsWith(`## Impact of changing ${result.issueKey}\n`)).toBe(true);
    expect(md).toContain('~~Add email login~~ → **Add email or SSO login**');
    expect(md).toContain('**High impact:**');
    expect(md).toContain('Jira links show 3;');
    expect(md).toContain('_Demo data, not from this site._');
  });

  it('lists conflicts first with their quote, and every other item exactly once', () => {
    expect(md.indexOf('### Conflicts')).toBeLessThan(md.indexOf('### Affected'));
    expect(md).toContain(
      'says “We will not integrate third-party identity providers in 2026”. Revisit this decision before approving the change.',
    );
    for (const i of result.items) {
      const name = i.type === 'issue' ? `${i.nodeId} ` : escapeMarkdown(i.title);
      const hits = md
        .split('### Who needs to know')[0]
        .split('\n')
        .filter((l) => l.startsWith('- ') && l.includes(name)).length;
      expect(hits, i.nodeId).toBe(i.verdict === 'unaffected' ? 0 : 1);
    }
    expect(md).toMatch(/\*\*Checked and not affected:\*\* .*AUTH-9/);
  });

  it('links live items to the site and never links demo items', () => {
    expect(md).not.toContain('](#');
    const live: ImpactResult = { ...result, source: 'rules', items: result.items.map((i) => ({ ...i, url: `/browse/${i.nodeId}` })) };
    const liveMd = impactMarkdown(live, 'https://example.atlassian.net/');
    expect(liveMd).toContain('](https://example.atlassian.net/browse/AUTH-14)');
    expect(liveMd).not.toContain('Demo data');
  });

  it('escapes Markdown in titles so they cannot break the report', () => {
    expect(escapeMarkdown('Fix [login] *now* _please_ <b>')).toBe('Fix \\[login\\] \\*now\\* \\_please\\_ \\<b\\>');
  });
});
