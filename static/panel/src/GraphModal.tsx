/**
 * Full-screen view of the radar graph, opened from the panel's Expand button as a Forge modal.
 * The panel passes the result it is showing in the modal's context, so nothing is fetched again
 * and demo results work the same way. Forge draws the modal's title bar and close button.
 */
import { useState } from 'react';
import type { ImpactResult } from './types';
import GraphPane from './graph/GraphPane';
import ErrorBoundary from './components/ErrorBoundary';

/** What the panel puts in the modal's context. */
export interface GraphModalContext {
  kind: 'graph';
  result: ImpactResult;
  selectedId?: string;
}

/** Accepts only a context the panel built; anything else shows a message instead of a broken graph. */
export function asGraphModalContext(value: unknown): GraphModalContext | undefined {
  const v = value as Partial<GraphModalContext> | undefined;
  const r = v?.result as Partial<ImpactResult> | undefined;
  return v?.kind === 'graph' && r && Array.isArray(r.items) && Array.isArray(r.edges) && typeof r.issueKey === 'string'
    ? (v as GraphModalContext)
    : undefined;
}

export default function GraphModal({ context }: { context?: GraphModalContext }) {
  const [selectedId, setSelectedId] = useState(context?.selectedId);
  const [attempt, setAttempt] = useState(0);
  if (!context) {
    return (
      <main className="panel modal-graph">
        <div className="notice error">This view could not be opened. Close it and press Expand again.</div>
      </main>
    );
  }
  const { result } = context;
  const { before, after } = result.change;
  return (
    <main className="panel modal-graph">
      <div className="modal-head">
        {result.source === 'demo' && <span className="badge demo">Demo data</span>}
        <span className="change-title">
          {before && before.title !== after.title ? (
            <>
              <s className="muted">{before.title}</s> <span aria-hidden="true">→</span> <strong>{after.title}</strong>
            </>
          ) : (
            <strong>{after.title}</strong>
          )}
        </span>
        <span className="muted small">{result.summary}</span>
      </div>
      <ErrorBoundary
        key={attempt}
        onRetry={() => {
          setSelectedId(undefined);
          setAttempt((n) => n + 1);
        }}
      >
        <GraphPane result={result} selectedId={selectedId} onSelect={setSelectedId} full />
      </ErrorBoundary>
    </main>
  );
}
