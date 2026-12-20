/**
 * What the user reviews is what gets posted: the preview text comes from the same comment builder,
 * the flagged list is opt-in, and any change to the outgoing content changes the digest.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import {
  adfToText,
  buildComment,
  commentText,
  expectedTasks,
  NEW_TASK,
  planApproval,
  planDigest,
  taskText,
  type ApprovalRequest,
} from '../src/core/approval';
import { demoBundle } from '../src/demo/fixtureBundle';
import type { ImpactResult } from '../src/types';

const result = analyze(demoBundle(), 'rules');
const affected = result.items.find((i) => i.verdict === 'affected' && i.type === 'issue')!;
const page = result.items.find((i) => i.verdict === 'affected' && i.type === 'page')!;
const first = result.notifications[0];
const request: ApprovalRequest = {
  approved: true,
  intro: 'Please review',
  notify: [{ accountId: first.accountId, message: first.message }],
  followUps: [affected.nodeId],
  includeFlagged: true,
};
const digestFor = (r: ImpactResult, req: ApprovalRequest = request) => planDigest(planApproval(req, r));

describe('review shows exactly what is posted', () => {
  it('leaves the flagged list out unless the user includes it', () => {
    const plan = planApproval({ approved: true, intro: 'Please review' }, result);
    expect(plan.listed).toEqual([]);
    const text = commentText(plan);
    expect(text).not.toContain('What ChangeRadar flagged');
    expect(text).not.toContain(page.title);
    expect(text).not.toContain(page.reason);
  });

  it('renders the comment from the same builder that posts it, mentions and tasks included', () => {
    const plan = planApproval(request, result);
    const text = commentText(plan);
    expect(text).toBe(adfToText(buildComment(plan, 'https://example.atlassian.net', expectedTasks(plan))));
    expect(text.startsWith('Please review\n\n')).toBe(true);
    expect(text).toContain(`• @${first.displayName} ${first.message}`);
    expect(text).toContain(`• ${NEW_TASK} to check ${affected.nodeId}, assigned to ${affected.owner!.displayName}.`);
    expect(text).toContain('What ChangeRadar flagged');
    expect(text).toContain(page.reason);
  });

  it('shows each follow-up task as it will be created', () => {
    const [task] = taskText(planApproval(request, result));
    expect(task.summary).toBe(`Check ${affected.nodeId} against the ${result.issueKey} change`);
    expect(task.description).toContain(affected.reason);
    expect(task.description).toContain(affected.suggestedAction);
  });

  it('previews demo results without allowing them to be posted', () => {
    const demo = analyze(demoBundle(), 'demo');
    expect(() => planApproval(request, demo)).toThrow('Demo results cannot be posted.');
    expect(commentText(planApproval({ ...request, approved: undefined }, demo, { preview: true }))).toContain('Please review');
  });
});

describe('the digest binds approval to the reviewed content', () => {
  it('is stable for the same result and request', () => {
    expect(digestFor(analyze(demoBundle(), 'rules'))).toBe(digestFor(result));
  });

  it('changes when a new affected item would be listed (audit S2)', () => {
    const fresh = structuredClone(result);
    fresh.items.push({ ...affected, nodeId: 'SEC-99', title: 'Not reviewed', reason: 'New private detail' });
    expect(digestFor(fresh)).not.toBe(digestFor(result));
  });

  it('changes when a listed reason, a task owner or a message changes', () => {
    const reason = structuredClone(result);
    reason.items.find((i) => i.nodeId === page.nodeId)!.reason = 'Changed';
    expect(digestFor(reason)).not.toBe(digestFor(result));

    const owner = structuredClone(result);
    owner.items.find((i) => i.nodeId === affected.nodeId)!.owner = { accountId: 'someone-else', displayName: 'Someone else' };
    expect(digestFor(owner)).not.toBe(digestFor(result));

    expect(digestFor(result, { ...request, intro: 'Different' })).not.toBe(digestFor(result));
  });

  it('ignores items that are not posted when the flagged list is left out', () => {
    const minimal = { ...request, includeFlagged: false };
    const fresh = structuredClone(result);
    fresh.items.find((i) => i.nodeId === page.nodeId)!.reason = 'Changed';
    expect(digestFor(fresh, minimal)).toBe(digestFor(result, minimal));
  });
});

describe('the comment reports what Jira actually did', () => {
  it('says when a task could not be assigned or linked', () => {
    const plan = planApproval(request, result);
    const text = adfToText(buildComment(plan, undefined, [{ key: 'AUTH-99', nodeId: affected.nodeId, assigned: false, linked: false }]));
    expect(text).toContain(`AUTH-99 to check ${affected.nodeId}, not assigned; not linked to ${result.issueKey}.`);
    expect(text).not.toContain('assigned to');
  });
});
