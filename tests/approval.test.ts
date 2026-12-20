import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import {
  ApprovalError,
  buildComment,
  buildPostRecord,
  buildTask,
  defaultIntro,
  FOLLOW_UP_LABEL,
  isOwnFollowUp,
  MAX_MESSAGE,
  planApproval,
  planDigest,
} from '../src/core/approval';
import { demoBundle } from '../src/demo/fixtureBundle';

// The demo story analysed as if it were live, so it can be approved.
const result = analyze(demoBundle(), 'rules');
const everyone = result.notifications.map((n) => ({ accountId: n.accountId, message: n.message }));
const affectedIssue = result.items.find((i) => i.verdict === 'affected' && i.type === 'issue')!;

describe('approval', () => {
  it('refuses without the approval flag', () => {
    expect(() => planApproval({ notify: everyone }, result)).toThrow(ApprovalError);
    expect(() => planApproval({ approved: 'yes', notify: everyone }, result)).toThrow(ApprovalError);
  });

  it('refuses to post demo results', () => {
    expect(() => planApproval({ approved: true, notify: everyone }, analyze(demoBundle(), 'demo'))).toThrow(/Demo/);
  });

  it('refuses people and follow-ups that are not in the analysis', () => {
    expect(() => planApproval({ approved: true, notify: [{ accountId: 'someone-else', message: 'hi' }] }, result)).toThrow(ApprovalError);
    expect(() => planApproval({ approved: true, followUps: ['MOBL-7'] }, result)).toThrow(ApprovalError);
  });

  it('lets the user drop people and reword messages, within limits', () => {
    const [first] = everyone;
    const plan = planApproval(
      { approved: true, intro: '  Please check.  ', notify: [{ accountId: first.accountId, message: 'x'.repeat(5000) }] },
      result,
    );
    expect(plan.notes).toHaveLength(1);
    expect(plan.notes[0].message).toHaveLength(MAX_MESSAGE);
    expect(plan.intro).toBe('Please check.');
  });

  it('falls back to the drafted message when the user clears it', () => {
    const [first] = everyone;
    const plan = planApproval({ approved: true, notify: [{ accountId: first.accountId, message: '   ' }] }, result);
    expect(plan.notes[0].message).toBe(first.message);
  });

  it('builds a comment that mentions each approved person and lists flagged items with links', () => {
    const plan = planApproval({ approved: true, intro: defaultIntro(result), notify: everyone, includeFlagged: true }, result);
    const doc = JSON.stringify(
      buildComment(plan, 'https://example.atlassian.net', [{ key: 'AUTH-99', nodeId: affectedIssue.nodeId, assigned: true, linked: true }]),
    );
    for (const n of everyone) expect(doc).toContain(`"type":"mention","attrs":{"id":"${n.accountId}"`);
    expect(doc).toContain('https://example.atlassian.net/browse/AUTH-99');
    expect(doc).toContain('What ChangeRadar flagged');
    // Demo item URLs are not real links.
    expect(doc).not.toContain('#demo');
  });

  it('lists every affected item, but only the maybe items of people who are mentioned', () => {
    const [first] = everyone;
    const plan = planApproval({ approved: true, notify: [first], includeFlagged: true }, result);
    const affected = result.items.filter((i) => i.verdict === 'affected').map((i) => i.nodeId);
    const theirs = result.notifications[0].nodeIds;
    expect(plan.listed.map((i) => i.nodeId).sort()).toEqual([...new Set([...affected, ...theirs])].sort());
  });

  it('writes a follow-up task that names the item and the change', () => {
    const task = buildTask(affectedIssue, result.issueKey, 'https://example.atlassian.net');
    expect(task.summary).toBe(`Check ${affectedIssue.nodeId} against the ${result.issueKey} change`);
    expect(JSON.stringify(task.description)).toContain(affectedIssue.reason);
  });

  it('puts created follow-up tasks right after the mentions, with what to check and who owns it', () => {
    const plan = planApproval(
      { approved: true, notify: everyone.slice(0, 1), followUps: [affectedIssue.nodeId], includeFlagged: true },
      result,
    );
    const doc = JSON.stringify(
      buildComment(plan, 'https://example.atlassian.net', [{ key: 'AUTH-99', nodeId: affectedIssue.nodeId, assigned: true, linked: true }]),
    );
    const task = doc.indexOf('Follow-up task created');
    expect(task).toBeGreaterThan(doc.indexOf('"type":"mention"'));
    expect(task).toBeLessThan(doc.indexOf('What ChangeRadar flagged'));
    expect(doc).toContain(`to check ${affectedIssue.nodeId}`);
    expect(doc).toContain(`assigned to ${affectedIssue.owner!.displayName}`);
  });

  it('recognises its own follow-up tasks so a later analysis does not flag them', () => {
    const page = result.items.find((i) => i.type === 'page')!;
    for (const item of [affectedIssue, { ...page, title: 'x'.repeat(400) }]) {
      const { summary } = buildTask(item, 'AUTH-12', undefined);
      expect(summary.length).toBeLessThanOrEqual(250);
      expect(isOwnFollowUp({ summary }, 'AUTH-12')).toBe(true);
      expect(isOwnFollowUp({ summary }, 'AUTH-1')).toBe(false);
    }
    expect(isOwnFollowUp({ summary: 'Anything', labels: [FOLLOW_UP_LABEL] }, 'AUTH-12')).toBe(true);
    expect(isOwnFollowUp({ summary: 'Login acceptance tests' }, 'AUTH-12')).toBe(false);
  });

  it('keeps a post record with no personal data: no account ids, names or text', () => {
    const plan = planApproval({ approved: true, notify: everyone, followUps: [affectedIssue.nodeId] }, result);
    const record = buildPostRecord(plan, {
      commentId: '10001',
      created: [{ key: 'AUTH-99', nodeId: affectedIssue.nodeId, assigned: true, linked: true }],
      postedAt: '2026-12-20T12:00:00.000Z',
      digest: planDigest(plan),
      algorithm: 'test',
    });
    expect(record.mentionedCount).toBe(everyone.length);
    expect(record.followUps).toEqual(['AUTH-99']);
    const stored = JSON.stringify(record);
    for (const n of result.notifications) {
      expect(stored).not.toContain(n.accountId);
      if (n.displayName) expect(stored).not.toContain(n.displayName);
    }
    expect(stored).not.toContain(affectedIssue.title);
  });
});
