/**
 * Demo scenarios: different changes over the same world give different, explainable answers from
 * the same rules. Nothing here is tuned per scenario; these pin what the rules say today.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { impactOverview } from '../src/core/summary';
import { demoBundle, demoNodeIds, demoScenarios } from '../src/demo/fixtureBundle';

const now = new Date('2026-12-18T12:00:00Z');
const ids = demoNodeIds();
const run = (id: string, after?: { summary: string; description: string[] }) => analyze(demoBundle(id, after), 'demo', now);
const verdictOf = (r: ReturnType<typeof run>, fixtureId: string) => r.items.find((i) => i.nodeId === ids[fixtureId])?.verdict;

describe('demo scenarios', () => {
  it('starts with the main story, unchanged', () => {
    expect(demoScenarios().map((s) => s.id)).toEqual(['sso', 'lockout', 'avatar']);
    expect(demoBundle('sso')).toEqual(demoBundle());
  });

  it('gives each scenario its own changed issue and a different answer', () => {
    const results = demoScenarios().map((s) => run(s.id));
    expect(new Set(results.map((r) => r.issueKey)).size).toBe(3);
    const found = results.map((r) => impactOverview(r).found);
    expect(new Set(found).size).toBe(3);
  });

  it('every shown item carries evidence', () => {
    for (const s of demoScenarios()) {
      const r = run(s.id);
      for (const item of r.items) expect(r.edges.some((e) => e.target === item.nodeId)).toBe(true);
    }
  });

  it('lockout: flags SSO login, whose users have no password to reset', () => {
    const r = run('lockout');
    expect(verdictOf(r, 'auth-sso')).toBe('affected');
    expect(verdictOf(r, 'auth-acceptance-tests')).toBe('affected');
    expect(['affected', 'maybe']).toContain(verdictOf(r, 'auth-password-reset'));
    expect(['affected', 'maybe']).toContain(verdictOf(r, 'auth-rate-limit'));
    expect(verdictOf(r, 'mobl-push-copy')).toBeUndefined();
  });

  it('avatar: a small change gets a small answer', () => {
    const r = run('avatar');
    const o = impactOverview(r);
    expect(o.affected).toBe(0);
    expect(o.level).not.toBe('high');
    expect(verdictOf(r, 'auth-profile')).toBe('maybe');
    expect(verdictOf(r, 'auth-sso')).toBeUndefined();
  });

  it('an edited change is analyzed, not looked up', () => {
    const r = run('avatar', {
      summary: 'Limit avatar upload size to 5 MB and require a password to change it',
      description: ['Changing the avatar asks for the account password again.'],
    });
    expect(verdictOf(r, 'auth-sso')).not.toBeUndefined();
    expect(impactOverview(r).found).toBeGreaterThan(impactOverview(run('avatar')).found);
  });
});
