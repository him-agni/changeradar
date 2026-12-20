/**
 * Incomplete searches are part of the result: one unreadable page does not stop the analysis, Confluence
 * missing from a Jira-only site is "not searched" rather than a failure, and failed searches reach the
 * panel's summary, the copied report and the Rovo agent.
 */
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ confluence: vi.fn() }));
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestConfluence: mocks.confluence }) },
  route: (parts: TemplateStringsArray, ...values: unknown[]) => parts.reduce((s, p, i) => s + p + (values[i] ?? ''), ''),
}));

import { analyze } from '../src/core/analyze';
import { forAgent } from '../src/core/agentView';
import { impactMarkdown } from '../src/core/report';
import { impactOverview } from '../src/core/summary';
import { changeTerms, queryGroups } from '../src/core/terms';
import { demoBundle } from '../src/demo/fixtureBundle';
import { findRelatedPages } from '../src/retrieval/confluence';
import type { ChangeInfo } from '../src/types';

const change: ChangeInfo = {
  key: 'AUTH-12',
  url: '/browse/AUTH-12',
  status: 'In Progress',
  statusCategory: 'indeterminate',
  projectKey: 'AUTH',
  components: [],
  updated: '2026-12-18T12:00:00.000Z',
  before: { title: 'Add email login', text: '' },
  after: { title: 'Add email or SSO login', text: 'Users can sign in with SSO.' },
};
const ct = changeTerms(change.after, change.before);
const response = (status: number, body?: unknown) => ({ ok: status < 400, status, json: async () => body });
const hit = (id: string) => ({
  content: { id, type: 'page', title: `Login page ${id}`, _links: { webui: `/p/${id}` } },
  excerpt: 'SSO login',
});

describe('Confluence retrieval', () => {
  it('keeps going when one page cannot be read, and says so', async () => {
    mocks.confluence.mockImplementation(async (url: string) => {
      if (url.includes('/rest/api/search')) return response(200, { results: [hit('1'), hit('2')] });
      if (url.includes('/pages/2')) throw new Error('socket hang up');
      return response(200, { title: 'Login page 1', body: { storage: { value: '<p>SSO login only.</p>' } } });
    });
    const found = await findRelatedPages(change, queryGroups(ct), ct);
    expect(found.candidates.map((c) => c.id).sort()).toEqual(['page:1', 'page:2']);
    expect(found.coverage.failed).toEqual(['1 Confluence page could not be read in full']);
    expect(found.coverage.unavailable).toEqual([]);
  });

  it('reports Confluence as not searched, not failed, when the site has none', async () => {
    mocks.confluence.mockResolvedValue(response(404));
    const found = await findRelatedPages(change, queryGroups(ct), ct);
    expect(found.coverage).toEqual({ failed: [], capped: [], unavailable: ['Confluence'] });
  });

  it('reports a failed search with its status, not its message', async () => {
    mocks.confluence.mockImplementation(async (url: string) => (url.includes('AUTH-12') ? response(500) : response(200, { results: [] })));
    const found = await findRelatedPages(change, queryGroups(ct), ct);
    expect(found.coverage.failed).toEqual(['Confluence search for mentions of the issue']);
    expect(found.notes).toContain('confluence mentions: unavailable (500)');
  });
});

describe('an incomplete result says so everywhere', () => {
  const bundle = demoBundle();
  bundle.coverage = { failed: ['Jira component search'], capped: [], unavailable: ['Confluence'] };
  const result = analyze(bundle, 'rules');

  it('in the summary reason', () => {
    const o = impactOverview(result);
    expect(o.incomplete).toBe(true);
    expect(o.reason).toContain('Some searches failed, so there may be more.');
    expect(impactOverview(analyze(demoBundle(), 'rules')).incomplete).toBe(false);
  });

  it('in the copied report', () => {
    const md = impactMarkdown(result);
    expect(md).toContain('**Incomplete:** Some searches failed, so items may be missing: Jira component search.');
    expect(md).toContain('_Not searched: Confluence is not available to you on this site._');
  });

  it('to the Rovo agent (audit finding)', () => {
    const payload = forAgent(result);
    expect(payload.coverage).toMatchObject({ complete: false, failedSearches: ['Jira component search'], notSearched: ['Confluence'] });
    expect(forAgent(analyze(demoBundle(), 'rules')).coverage.complete).toBe(true);
  });
});
