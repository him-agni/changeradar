/**
 * The approval step: the user reviews the drafted comment, drops or rewords per-person notes,
 * picks optional follow-up tasks, chooses whether to list the flagged items, and sees exactly what
 * will be posted before approving. The server rebuilds the plan from a fresh analysis and posts only
 * if it matches what was shown here (same digest). Demo results can be reviewed but not posted.
 */
import { useMemo, useState } from 'react';
import { callBackend } from '../api';
import type { ImpactResult } from '../types';
import {
  commentText,
  defaultIntro,
  MAX_FOLLOW_UPS,
  MAX_INTRO,
  MAX_MESSAGE,
  planApproval,
  planDigest,
  taskText,
  type ApprovalRequest,
} from '../../../../src/core/approval';
import { itemLabel } from '../labels';
import { openLink } from '../links';

interface Task {
  key: string;
  nodeId: string;
  assigned: boolean;
  linked: boolean;
}
interface Posted {
  ok: true;
  commentUrl: string;
  created: Task[];
  failedFollowUps: string[];
  postedAt: string;
}
interface Refused {
  ok: false;
  error: string;
  /** The analysis changed since review: the fresh result to review again. */
  stale?: boolean;
  result?: ImpactResult;
  /** Tasks created before the post stopped. */
  created?: Task[];
  /** The same content was just posted: its comment. */
  commentUrl?: string;
}
type PostResponse = Posted | Refused;

interface Props {
  result: ImpactResult;
  onClose: () => void;
  onPosted: () => void;
  /** Called with the fresh result when the analysis changed between review and approval. */
  onStale: (fresh: ImpactResult) => void;
}

/** A created task and what Jira did not accept, in words. */
function taskStatus(t: Task, changeKey: string): string {
  const missing = [!t.assigned && 'not assigned', !t.linked && `not linked to ${changeKey}`].filter(Boolean);
  return missing.length ? `${t.key} (${missing.join(', ')})` : t.key;
}

export default function Approval({ result, onClose, onPosted, onStale }: Props) {
  const demo = result.source === 'demo';
  const [intro, setIntro] = useState(() => defaultIntro(result));
  const [people, setPeople] = useState(() =>
    Object.fromEntries(result.notifications.map((n) => [n.accountId, { include: true, message: n.message }])),
  );
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [includeFlagged, setIncludeFlagged] = useState(true);
  const [showMaybe, setShowMaybe] = useState(false);
  const [state, setState] = useState<
    { kind: 'editing' } | { kind: 'posting' } | { kind: 'done'; posted: Posted } | { kind: 'error'; refused: Refused }
  >({
    kind: 'editing',
  });

  const flagged = useMemo(() => result.items.filter((i) => i.verdict !== 'unaffected'), [result]);
  const included = result.notifications.filter((n) => people[n.accountId]?.include);

  // The request exactly as it will be sent, and the plan the server must reproduce to post it.
  const request: ApprovalRequest = {
    approved: true,
    intro,
    notify: included.map((n) => ({ accountId: n.accountId, message: people[n.accountId].message })),
    followUps,
    includeFlagged,
  };
  const plan = useMemo(() => {
    try {
      return planApproval(request, result, { preview: true });
    } catch {
      return undefined; // Nothing to post yet.
    }
    // The request is rebuilt from these on every render.
  }, [result, intro, people, followUps, includeFlagged]);
  const preview = useMemo(() => plan && { comment: commentText(plan), tasks: taskText(plan) }, [plan]);

  async function approve() {
    if (!plan) return;
    setState({ kind: 'posting' });
    try {
      const res = await callBackend<PostResponse>('approveAndPost', { ...request, digest: planDigest(plan) });
      if (res.ok) {
        setState({ kind: 'done', posted: res });
        onPosted();
      } else if (res.stale && res.result) {
        onStale(res.result);
      } else {
        setState({ kind: 'error', refused: res });
        if (res.created?.length) onPosted();
      }
    } catch {
      setState({
        kind: 'error',
        refused: { ok: false, error: 'No answer from ChangeRadar. Check the comments on this issue before trying again.' },
      });
    }
  }

  if (state.kind === 'done') {
    const { posted } = state;
    return (
      <section className="approval done" aria-live="polite">
        <h3>Posted on {result.issueKey}</h3>
        <p>
          Mentioned {included.length} {included.length === 1 ? 'person' : 'people'}
          {posted.created.length > 0 ? ` and created ${posted.created.map((t) => taskStatus(t, result.issueKey)).join(', ')}` : ''}.
        </p>
        {posted.failedFollowUps.length > 0 && (
          <p className="muted small">
            Could not create follow-up tasks for {posted.failedFollowUps.join(', ')}. You may not have permission in this project.
          </p>
        )}
        <div className="toolbar">
          <button className="primary" onClick={() => openLink(posted.commentUrl)}>
            Open the comment ↗
          </button>
          <button onClick={onClose}>Done</button>
        </div>
      </section>
    );
  }

  const busy = state.kind === 'posting';
  const nothing = !plan;
  const toggleFollowUp = (id: string) => setFollowUps((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <section className="approval" aria-labelledby="approval-heading">
      <h3 id="approval-heading">Review and notify</h3>
      <p className="muted small">
        This posts one comment on {result.issueKey} as you, mentioning the people you keep below. Nothing is posted until you click Approve
        and post.
      </p>

      <label className="field">
        <span>Message to everyone</span>
        <textarea value={intro} maxLength={MAX_INTRO} rows={3} onChange={(e) => setIntro(e.target.value)} disabled={busy} />
      </label>

      <h4>
        People to mention ({included.length} of {result.notifications.length})
      </h4>
      <ul className="approval-people">
        {result.notifications.map((n) => {
          const p = people[n.accountId];
          return (
            <li key={n.accountId} className={p.include ? '' : 'excluded'}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={p.include}
                  disabled={busy}
                  onChange={(e) => setPeople({ ...people, [n.accountId]: { ...p, include: e.target.checked } })}
                />
                <strong>@{n.displayName ?? 'Unknown user'}</strong>
              </label>
              {p.include && (
                <textarea
                  aria-label={`Note for ${n.displayName ?? 'this person'}`}
                  value={p.message}
                  maxLength={MAX_MESSAGE}
                  rows={2}
                  disabled={busy}
                  onChange={(e) => setPeople({ ...people, [n.accountId]: { ...p, message: e.target.value } })}
                />
              )}
            </li>
          );
        })}
      </ul>

      {flagged.length > 0 && (
        <>
          <h4>Follow-up tasks (optional)</h4>
          <p className="muted small">
            Creates a task in {result.issueKey.split('-')[0]} for each item you tick, assigned to its owner and linked to {result.issueKey}.
          </p>
          <ul className="approval-tasks">
            {flagged
              .filter((i) => showMaybe || i.verdict === 'affected' || followUps.includes(i.nodeId))
              .map((i) => {
                const on = followUps.includes(i.nodeId);
                const full = !on && followUps.length >= MAX_FOLLOW_UPS;
                return (
                  <li key={i.nodeId}>
                    <label className="check">
                      <input type="checkbox" checked={on} disabled={busy || full} onChange={() => toggleFollowUp(i.nodeId)} />
                      <span className={`verdict ${i.verdict}`}>{i.verdict}</span>
                      <span>
                        Check {i.type === 'issue' ? itemLabel(i) : `"${i.title}"`} against the change
                        <span className="muted"> · {i.owner?.displayName ? `assigned to ${i.owner.displayName}` : 'unassigned'}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
          </ul>
          {!showMaybe && flagged.some((i) => i.verdict === 'maybe') && (
            <button className="link small" onClick={() => setShowMaybe(true)}>
              Show {flagged.filter((i) => i.verdict === 'maybe').length} maybe items
            </button>
          )}
        </>
      )}

      <label className="check flagged-toggle">
        <input type="checkbox" checked={includeFlagged} disabled={busy} onChange={(e) => setIncludeFlagged(e.target.checked)} />
        <span>
          List the flagged items in the comment
          <span className="muted small">
            {' '}
            · titles, owners and reasons. Reasons can quote pages or issues that some people who see {result.issueKey} cannot open.
          </span>
        </span>
      </label>

      <h4>What will be posted</h4>
      {preview ? (
        <div className="post-preview">
          <p className="muted small">One comment on {result.issueKey}, as you:</p>
          <pre className="preview-text" role="region" aria-label="Comment preview" tabIndex={0}>
            {preview.comment}
          </pre>
          {preview.tasks.map((t) => (
            <details key={t.summary} className="preview-task">
              <summary>New task: {t.summary}</summary>
              <pre className="preview-text" role="region" aria-label={`Task: ${t.summary}`} tabIndex={0}>
                {t.description}
              </pre>
            </details>
          ))}
        </div>
      ) : (
        <p className="muted small">Nothing yet: write a message, keep someone to mention, or pick a follow-up task.</p>
      )}

      {state.kind === 'error' && (
        <div className="notice error" role="alert">
          <p>{state.refused.error}</p>
          {state.refused.created && state.refused.created.length > 0 && (
            <p>
              Created before it stopped: {state.refused.created.map((t) => taskStatus(t, result.issueKey)).join(', ')}. Untick those items
              before trying again.
            </p>
          )}
          {state.refused.commentUrl && (
            <button className="link" onClick={() => openLink(state.refused.commentUrl!)}>
              Open the comment
            </button>
          )}
        </div>
      )}

      <div className="toolbar">
        <button className="primary" onClick={approve} disabled={demo || busy || nothing}>
          {busy ? 'Posting…' : 'Approve and post'}
        </button>
        <button onClick={onClose} disabled={busy}>
          Cancel
        </button>
        {demo && <span className="muted small approval-note">Demo data: posting is off. Analyze a real issue to notify people.</span>}
      </div>
    </section>
  );
}
