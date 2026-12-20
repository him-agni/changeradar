/**
 * ChangeRadar issue panel. States: idle, working (three steps), result, error.
 * A live analysis that finds nothing stays on screen, with any failed searches, and offers the demo story.
 * The result shows the radar graph or the ranked list, an evidence drawer, and who needs to know.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, rovo, view } from '@forge/bridge';
import { callBackend } from './api';
import type { ImpactResult } from './types';
import GraphPane from './graph/GraphPane';
import type { GraphModalContext } from './GraphModal';
import ItemList from './components/ItemList';
import People from './components/People';
import Approval from './components/Approval';
import Working from './components/Working';
import { openLink } from './links';
import ErrorBoundary from './components/ErrorBoundary';
import SummaryStrip from './components/SummaryStrip';
import { coverageNotes } from '../../../src/core/summary';

// Must match the rovo:agent module in manifest.yml.
const AGENT = { type: 'forge' as const, agentKey: 'changeradar-agent', agentName: 'ChangeRadar' };

type Result = ImpactResult;
type State =
  | { kind: 'idle' }
  | { kind: 'working'; step: number; demo: boolean }
  | { kind: 'result'; result: Result; notice?: string }
  | { kind: 'error'; message: string };
type ViewMode = 'graph' | 'list';

/** Accepts only a well-formed post record; anything else means "never posted". */
function asLastPost(value: unknown): LastPost | null {
  const v = value as Partial<LastPost> | null | undefined;
  return v &&
    typeof v.commentId === 'string' &&
    typeof v.postedAt === 'string' &&
    typeof v.mentionedCount === 'number' &&
    Array.isArray(v.followUps)
    ? (v as LastPost)
    : null;
}
/** The record of the last approved post: ids and counts only, no personal data. */
interface LastPost {
  issueKey: string;
  postedAt: string;
  commentId: string;
  mentionedCount: number;
  followUps: string[];
}

/** When the working steps advance; the last step holds until the result arrives. */
const STEP_TIMES = [450, 1100];

export default function App() {
  const [issueKey, setIssueKey] = useState<string>();
  const [siteUrl, setSiteUrl] = useState<string>();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [mode, setMode] = useState<ViewMode>('graph');
  const [selectedId, setSelectedId] = useState<string>();
  const [rovoEnabled, setRovoEnabled] = useState<boolean>();
  const timers = useRef<number[]>([]);

  useEffect(() => {
    view
      .getContext()
      .then((ctx) => {
        setIssueKey((ctx.extension as { issue?: { key?: string } }).issue?.key);
        // Makes links in the copied report absolute, so they work outside Jira.
        if (typeof ctx.siteUrl === 'string') setSiteUrl(ctx.siteUrl);
      })
      .catch(() => setState({ kind: 'error', message: 'Could not read the issue this panel is on.' }));
    rovo
      .isEnabled()
      .then(setRovoEnabled)
      .catch(() => setRovoEnabled(false));
    return () => timers.current.forEach(clearTimeout);
  }, []);

  const run = useCallback(async (demo: boolean) => {
    timers.current.forEach(clearTimeout);
    setSelectedId(undefined);
    setState({ kind: 'working', step: 0, demo });
    timers.current = STEP_TIMES.map((ms, i) =>
      window.setTimeout(() => setState((s) => (s.kind === 'working' ? { ...s, step: i + 1 } : s)), ms),
    );
    try {
      const result = await callBackend<Result>(demo ? 'loadDemo' : 'analyzeIssue');
      setState({ kind: 'result', result });
    } catch {
      setState({
        kind: 'error',
        message: demo
          ? 'The demo could not be loaded. Try again.'
          : 'The analysis failed. You may not have access to some of the linked work. Try again, or use demo data.',
      });
    } finally {
      timers.current.forEach(clearTimeout);
    }
  }, []);

  const explainWithRovo = useCallback(() => {
    rovo.open({ ...AGENT, prompt: `What does changing ${issueKey} affect?` }).catch(() => setRovoEnabled(false));
  }, [issueKey]);

  const select = useCallback((id?: string) => setSelectedId(id), []);

  const busy = state.kind === 'working';

  return (
    <main className="panel">
      <div className="toolbar">
        <button className="primary" onClick={() => run(false)} disabled={busy || !issueKey}>
          {state.kind === 'result' && state.result.source === 'rules' ? 'Analyze again' : 'Analyze impact'}
        </button>
        <button onClick={() => run(true)} disabled={busy}>
          Use demo data
        </button>
        <span className="spacer" />
        <button
          onClick={explainWithRovo}
          disabled={!rovoEnabled || !issueKey || busy}
          title={rovoEnabled === false ? 'Rovo is not enabled on this site' : undefined}
        >
          Explain with Rovo
        </button>
      </div>

      {state.kind === 'idle' && <Idle issueKey={issueKey} rovoEnabled={rovoEnabled} />}
      {state.kind === 'working' && <Working issueKey={issueKey} step={state.step} demo={state.demo} />}
      {state.kind === 'error' && (
        <div className="notice error" role="alert">
          <p>{state.message}</p>
          <div className="toolbar">
            <button onClick={() => run(false)} disabled={!issueKey}>
              Try again
            </button>
            <button onClick={() => run(true)}>Use demo data</button>
          </div>
        </div>
      )}
      {state.kind === 'result' && (
        <ErrorBoundary key={state.result.generatedAt + state.result.source} onRetry={() => run(state.result.source === 'demo')}>
          <ResultView
            result={state.result}
            onDemo={() => run(true)}
            issueKey={issueKey}
            siteUrl={siteUrl}
            mode={mode}
            setMode={setMode}
            selectedId={selectedId}
            select={select}
            notice={state.notice}
            onFresh={(fresh, notice) => {
              setSelectedId(undefined);
              setState({ kind: 'result', result: fresh, notice });
            }}
          />
        </ErrorBoundary>
      )}
    </main>
  );
}

function Idle({ issueKey, rovoEnabled }: { issueKey?: string; rovoEnabled?: boolean }) {
  return (
    <div className="idle">
      <p>
        <strong>Before you change {issueKey ?? 'this issue'}, see what it will break and who needs to know.</strong>
      </p>
      <p className="muted">
        ChangeRadar reads this issue's links and edit history, searches Jira and Confluence as you, and shows the evidence for every item it
        flags. Nothing is posted until you approve it.
      </p>
      {rovoEnabled === false && <p className="muted small">Rovo is not enabled on this site, so Explain with Rovo is off.</p>}
    </div>
  );
}

interface ResultProps {
  result: Result;
  /** Shows the demo story, offered when the live result is empty. */
  onDemo: () => void;
  issueKey?: string;
  siteUrl?: string;
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  selectedId?: string;
  select: (id?: string) => void;
  /** Shown above the result, e.g. why it was refreshed. */
  notice?: string;
  /** Replaces the result, e.g. with the fresh one returned when a post was refused as stale. */
  onFresh: (fresh: Result, notice: string) => void;
}

function ResultView({ result, onDemo, issueKey, siteUrl, mode, setMode, selectedId, select, notice, onFresh }: ResultProps) {
  const edgeById = useMemo(() => new Map(result.edges.map((e) => [e.id, e])), [result]);
  const [reviewing, setReviewing] = useState(false);
  const [lastPost, setLastPost] = useState<LastPost | null>(null);
  const refreshLastPost = useCallback(() => {
    if (result.source !== 'rules') return setLastPost(null);
    callBackend<{ lastPost?: unknown }>('getLastPost')
      .then((res) => setLastPost(asLastPost(res?.lastPost)))
      .catch(() => setLastPost(null));
  }, [result]);
  useEffect(refreshLastPost, [refreshLastPost]);
  const [expandFailed, setExpandFailed] = useState(false);
  // Opens the graph full-screen in a Forge modal, handing over this result and the selected item.
  const expand = useCallback(() => {
    const context: GraphModalContext = { kind: 'graph', result, selectedId };
    setExpandFailed(false);
    new Modal({ size: 'fullscreen', title: `ChangeRadar: impact of changing ${result.issueKey}`, context })
      .open()
      .catch(() => setExpandFailed(true));
  }, [result, selectedId]);
  const { before, after, addedTerms } = result.change;
  const coverage = coverageNotes(result.coverage);

  return (
    <section className="result">
      {notice && (
        <div className="notice info" role="status">
          {notice}
        </div>
      )}
      {coverage.incomplete && (
        <div className="notice warning" role="status">
          <strong>Incomplete.</strong> {coverage.incomplete}
        </div>
      )}
      {result.source === 'demo' && <span className="badge demo">Demo data</span>}

      <div className="change">
        <span className="muted small">{result.issueKey} changed</span>
        <div className="change-title">
          {before && before.title !== after.title ? (
            <>
              <s className="muted">{before.title}</s> <span aria-hidden="true">→</span> <strong>{after.title}</strong>
            </>
          ) : (
            <strong>{after.title}</strong>
          )}
        </div>
        {addedTerms.length > 0 && (
          <div className="terms">
            <span className="muted small">Introduces:</span>
            {addedTerms.map((t) => (
              <span key={t} className="term">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>

      {result.items.length === 0 ? (
        <div className="notice info">
          <p>
            {coverage.incomplete
              ? 'Nothing found in the searches that worked'
              : `Nothing on this site connects to ${issueKey ?? result.issueKey} yet`}
            . Link related issues or mention {result.issueKey} in Confluence, then analyze again.
          </p>
          <div className="toolbar">
            <button onClick={onDemo}>See the demo story</button>
          </div>
        </div>
      ) : (
        <>
          <SummaryStrip result={result} siteUrl={siteUrl} />
          <div className="view-bar">
            <div className="tabs" role="tablist" aria-label="View">
              <button role="tab" aria-selected={mode === 'graph'} className={mode === 'graph' ? 'on' : ''} onClick={() => setMode('graph')}>
                Graph
              </button>
              <button role="tab" aria-selected={mode === 'list'} className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>
                List
              </button>
            </div>
            {mode === 'graph' && (
              <button className="expand" onClick={expand} title="Open the graph full-screen">
                <span aria-hidden="true">⤢</span> Expand
              </button>
            )}
          </div>
          {expandFailed && (
            <p className="muted small">The full-screen view could not be opened here. The graph below shows the same result.</p>
          )}

          {mode === 'graph' ? (
            <GraphPane result={result} selectedId={selectedId} onSelect={select} />
          ) : (
            <ItemList items={result.items} edgeById={edgeById} changeKey={result.issueKey} selectedId={selectedId} onSelect={select} />
          )}
        </>
      )}

      {reviewing ? (
        <Approval
          result={result}
          onClose={() => setReviewing(false)}
          onPosted={refreshLastPost}
          onStale={(fresh) =>
            onFresh(
              fresh,
              'Something changed since you reviewed the post, so nothing was posted. This is the fresh result: review it again.',
            )
          }
        />
      ) : (
        <People
          notifications={result.notifications}
          items={result.items}
          canReview={result.items.some((i) => i.verdict !== 'unaffected')}
          onSelect={(id) => select(id)}
          onReview={() => setReviewing(true)}
        />
      )}
      {lastPost && !reviewing && (
        <p className="muted small">
          Last notified {new Date(lastPost.postedAt).toLocaleString()}:{' '}
          {lastPost.mentionedCount === 1 ? '1 person' : `${lastPost.mentionedCount} people`} mentioned
          {lastPost.followUps.length > 0 ? `, follow-ups ${lastPost.followUps.join(', ')}` : ''}.{' '}
          <button className="link" onClick={() => openLink(`/browse/${lastPost.issueKey}?focusedCommentId=${lastPost.commentId}`)}>
            Open the comment
          </button>
        </p>
      )}

      <details className="how">
        <summary>How ChangeRadar found these</summary>
        <p className="muted small">
          Checked {result.stats.candidates} candidates and kept {result.stats.shown}. {result.stats.explicit} explicit links (Jira links and
          mentions) and {result.stats.inferred} inferred connections (shared component or epic, shared terms, conflicting statements).
          Verdicts come from fixed rules, not AI: every item shows the evidence behind it.
        </p>
        <p className="muted small">
          {result.source === 'demo' ? 'Source: demo fixture' : `Analyzed ${new Date(result.generatedAt).toLocaleString()}`}
          {' · '}
          {result.notes.join(' · ')}
        </p>
        {coverage.unavailable && <p className="muted small">{coverage.unavailable}</p>}
        {(result.coverage?.capped.length ?? 0) > 0 && (
          <p className="muted small">Hit a result limit, so older matches were not checked: {result.coverage.capped.join('; ')}.</p>
        )}
      </details>
    </section>
  );
}
