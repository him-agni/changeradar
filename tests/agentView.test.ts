/**
 * The Rovo agent only sees what the analyze-impact action returns, so the payload must carry the
 * change itself and checkable evidence for every item.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { forAgent } from '../src/core/agentView';
import { demoBundle } from '../src/demo/fixtureBundle';

const result = analyze(demoBundle(), 'demo', new Date('2026-12-18T12:00:00Z'));
const payload = forAgent(result);

describe('agent payload', () => {
  it('describes the change before and after, not just the titles', () => {
    expect(payload.change.before?.title).toBe('Add email login');
    expect(payload.change.after.title).toBe('Add email or SSO login');
    expect(payload.change.after.description).toContain('no password');
    expect(payload.change.introduces).toContain('sso');
  });

  it('gives every item evidence the agent can cite by edge id', () => {
    const edgeIds = new Set(result.edges.map((e) => e.id));
    expect(payload.items.length).toBeGreaterThan(0);
    for (const item of payload.items) {
      expect(item.evidence.length).toBeGreaterThan(0);
      expect(item.where).toMatch(/^(Jira project|Confluence space) /);
      for (const e of item.evidence) {
        expect(edgeIds.has(e.edgeId)).toBe(true);
        expect(e.snippet.length).toBeLessThanOrEqual(300);
      }
    }
  });

  it('names who to tell only for items in the payload', () => {
    const shown = new Set(payload.items.map((i) => i.id));
    for (const p of payload.peopleToNotify) for (const id of p.items) expect(shown.has(id)).toBe(true);
  });
});
