/**
 * The demo story is the test suite: the analysis is correct when it finds the planted items with the
 * expected verdicts, and never shows an item without evidence.
 */
import { describe, expect, it } from 'vitest';
import answerKey from '../fixtures/answer-key.json';
import { analyze, MAX_ITEMS, textSignal } from '../src/core/analyze';
import { changeTerms } from '../src/core/terms';
import { demoBundle, demoNodeIds } from '../src/demo/fixtureBundle';

const result = analyze(demoBundle(), 'demo', new Date('2026-12-18T12:00:00Z'));
const ids = demoNodeIds();
const verdictOf = (fixtureId: string) => result.items.find((i) => i.nodeId === ids[fixtureId])?.verdict ?? 'unaffected';

describe('analysis of the AUTH-12 demo story', () => {
  it('ranks at least 7 of the 8 connected answer-key items in the shown list', () => {
    const connected = answerKey.items.filter((i) => i.how !== 'none');
    const shown = connected.filter((i) => result.items.some((x) => x.nodeId === ids[i.id]));
    expect(result.items.length).toBeLessThanOrEqual(MAX_ITEMS);
    expect(shown.length).toBeGreaterThanOrEqual(7);
  });

  it('matches the expected verdict for at least 6 of the 9 answer-key items', () => {
    const report = answerKey.items.map((i) => ({ id: i.id, expected: i.verdict, actual: verdictOf(i.id) }));
    const correct = report.filter((r) => r.expected === r.actual);
    // Printed so a failing run shows exactly which items moved.
    console.table(report);
    expect(correct.length).toBeGreaterThanOrEqual(6);
  });

  it('never shows the unrelated decoy', () => {
    expect(result.items.some((i) => i.nodeId === ids['mobl-push-copy'])).toBe(false);
  });

  it('gives every item at least one edge, and every edge id exists', () => {
    const edgeIds = new Set(result.edges.map((e) => e.id));
    for (const item of result.items) {
      expect(item.edgeIds.length).toBeGreaterThan(0);
      for (const id of item.edgeIds) expect(edgeIds.has(id)).toBe(true);
    }
  });

  it('keeps every evidence snippet within 300 characters', () => {
    for (const e of result.edges) expect(e.evidence.snippet.length).toBeLessThanOrEqual(300);
  });

  it('works out what the change introduces from the old and new text', () => {
    expect(result.change.addedTerms).toEqual(expect.arrayContaining(['sso', 'idp', 'saml', 'oidc']));
    expect(result.change.addedTerms).not.toContain('email');
  });

  it('drafts one note per owner of an affected or maybe item', () => {
    const owners = new Set(result.items.filter((i) => i.verdict !== 'unaffected' && i.owner).map((i) => i.owner!.accountId));
    expect(result.notifications.map((n) => n.accountId).sort()).toEqual([...owners].sort());
  });

  it('counts demo links the same way as live Jira links in the summary', () => {
    expect(result.summary).toContain('Jira links show 3;');
  });

  it('quotes the sentence with what the change introduces over one with more shared words', () => {
    const ct = changeTerms({ title: 'Add email or SSO login', text: '' }, { title: 'Add email login', text: '' });
    const page = {
      id: 'page:1',
      type: 'page' as const,
      title: 'Benefits',
      url: '#',
      text: 'You will receive an email with your login details and password. Sign in to the portal with SSO.',
    };
    expect(textSignal(page, ct).bestSentence).toBe('Sign in to the portal with SSO.');
  });

  describe('conflicting statements', () => {
    const ct = changeTerms({ title: 'Add email or SSO login', text: '' }, { title: 'Add email login', text: '' });
    const conflictIn = (text: string) => textSignal({ id: 'QA-1', type: 'issue', title: 'Login rules', url: '#', text }, ct).conflict;

    it('flags a rule that limits things to the old way', () => {
      expect(conflictIn('Users sign in with an email address and a password; there is no other way to sign in.')).toBeTruthy();
      expect(conflictIn('Only email login is supported.')).toBeTruthy();
    });

    it('flags a statement that rules out what the change adds', () => {
      expect(conflictIn('We will not support SSO login this year.')).toBeTruthy();
      expect(conflictIn('There is no SSO login.')).toBeTruthy();
      expect(conflictIn('SSO is out of scope for this release.')).toBeTruthy();
      expect(conflictIn('SSO login is not supported.')).toBeTruthy();
      expect(conflictIn('We have no plans to offer SSO.')).toBeTruthy();
    });

    it('does not flag "cannot" or "not supported" about the old topic only (dataset eval finding)', () => {
      // Bug reports say this all the time; on real Jira data it made most top items "affected".
      expect(conflictIn('Login is not supported on the TV app.')).toBeUndefined();
      expect(conflictIn('Users cannot login after the upgrade.')).toBeUndefined();
    });

    it('flags no conflict when the change introduces nothing (no edit in its history)', () => {
      const unedited = changeTerms({ title: 'Add email login', text: '' });
      const c = { id: 'QA-1', type: 'issue' as const, title: 'Login rules', url: '#', text: 'Only email login is supported.' };
      expect(textSignal(c, unedited).conflict).toBeUndefined();
    });

    it('does not flag a statement that agrees with the change (audit finding)', () => {
      expect(conflictIn('Only SSO login is allowed.')).toBeUndefined();
      expect(conflictIn('SSO is the only login for contractors; there is no other way in.')).toBeUndefined();
    });
  });
});
