/**
 * The approval step: the user reviews the drafted comment, drops or rewords per-person notes,
 * picks optional follow-up tasks, and only then approves. Posting happens on the server, which
 * re-checks everything against its own analysis. Demo results can be reviewed but not posted.
 */
import { useMemo, useState } from 'react';
import { callBackend } from '../api';
import type { ImpactResult } from '../types';
import { defaultIntro, MAX_FOLLOW_UPS, MAX_INTRO, MAX_MESSAGE } from '../../../../src/core/approval';
import { itemLabel } from '../labels';
import { openLink } from '../links';

interface Posted {
  ok: true;
  commentUrl: string;
  created: { key: string; nodeId: string }[];
  failedFollowUps: string[];
  postedAt: string;
}
type PostResponse = Posted | { ok: false; error: string };

interface Props {
  result: ImpactResult;
  onClose: () => void;
  onPosted: () => void;
}

export default function Approval({ result, onClose, onPosted }: Props) {
  const demo = result.source === 'demo';
  const [intro, setIntro] = useState(() => defaultIntro(result));
  const [people, setPeople] = useState(() =>
    Object.fromEntries(result.notifications.map((n) => [n.accountId, { include: true, message: n.message }])),
  );
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [showMaybe, setShowMaybe] = useState(false);
  const [state, setState] = useState<
    { kind: 'editing' } | { kind: 'posting' } | { kind: 'done'; posted: Posted } | { kind: 'error'; message: string }
  >({
    kind: 'editing',
  });

  const flagged = useMemo(() => result.items.filter((i) => i.verdict !== 'unaffected'), [result]);
  const included = result.notifications.filter((n) => people[n.accountId]?.include);
  const nothing = included.length === 0 && followUps.length === 0 && !intro.trim();

  async function approve() {
    setState({ kind: 'posting' });
    try {
      const res = await callBackend<PostResponse>('approveAndPost', {
        approved: true,
        intro,
        notify: included.map((n) => ({ accountId: n.accountId, message: people[n.accountId].message })),
        followUps,
      });
      if (res.ok) {
        setState({ kind: 'done', posted: res });
        onPosted();
      } else setState({ kind: 'error', message: res.error });
    } catch {
      setState({ kind: 'error', message: 'Posting failed. Try again.' });
    }
  }

  if (state.kind === 'done') {
    const { posted } = state;
    return (
      <section className="approval done" aria-live="polite">
        <h3>Posted on {result.issueKey}</h3>
        <p>
          Mentioned {included.length} {included.length === 1 ? 'person' : 'people'}
          {posted.created.length > 0 ? ` and created ${posted.created.map((c) => c.key).join(', ')}` : ''}.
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

      {state.kind === 'error' && (
        <p className="notice error" role="alert">
          {state.message}
        </p>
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
