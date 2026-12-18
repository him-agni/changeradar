/**
 * Interim panel (Phase 2): runs the real analysis and lists the result, so retrieval can be checked
 * on live data. Phase 3 replaces this with the graph, ranked list and evidence drawer.
 */
import { useEffect, useState } from 'react';
import { rovo, view } from '@forge/bridge';
import { callBackend } from './api';
import type { ImpactResult } from './types';

// Must match the rovo:agent module in manifest.yml.
const AGENT = { type: 'forge' as const, agentKey: 'changeradar-agent', agentName: 'ChangeRadar' };

type Result = ImpactResult & { cached: boolean };

export default function App() {
  const [issueKey, setIssueKey] = useState<string>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [rovoEnabled, setRovoEnabled] = useState<boolean>();

  useEffect(() => {
    view
      .getContext()
      .then((ctx) => setIssueKey((ctx.extension as { issue?: { key?: string } }).issue?.key))
      .catch(() => setError('Could not read the issue context.'));
    rovo
      .isEnabled()
      .then(setRovoEnabled)
      .catch(() => setRovoEnabled(false));
  }, []);

  async function run(fn: 'analyzeIssue' | 'loadDemo', force = false) {
    setLoading(true);
    setError(undefined);
    try {
      setResult(await callBackend<Result>(fn, { force }));
    } catch {
      setError('Analysis failed. Try again, or use demo data.');
    } finally {
      setLoading(false);
    }
  }

  async function explainWithRovo() {
    await rovo.open({ ...AGENT, prompt: `What does changing ${result?.issueKey ?? issueKey} affect?` });
  }

  const edges = new Map(result?.edges.map((e) => [e.id, e]));

  return (
    <main className="panel">
      <div className="actions">
        <button className="primary" onClick={() => run('analyzeIssue', true)} disabled={loading || !issueKey}>
          {loading ? 'Analyzing…' : 'Analyze impact'}
        </button>
        <button onClick={() => run('loadDemo')} disabled={loading}>
          Use demo data
        </button>
        <button onClick={explainWithRovo} disabled={!rovoEnabled || !issueKey}>
          Explain with Rovo
        </button>
      </div>
      {rovoEnabled === false && <p className="muted">Rovo is not enabled on this site.</p>}
      {error && <p className="error">{error}</p>}

      {result && (
        <section>
          {result.source === 'demo' && <p className="badge">Demo data</p>}
          <p>{result.summary}</p>
          <ol className="items">
            {result.items.map((i) => (
              <li key={i.nodeId} className={`item ${i.verdict}`}>
                <div>
                  <span className={`verdict ${i.verdict}`}>{i.verdict}</span> <strong>{i.type === 'issue' ? i.nodeId : 'Page'}</strong>{' '}
                  {i.title} <span className="muted">· {Math.round(i.confidence * 100)}% · {i.owner?.displayName ?? 'no owner'}</span>
                </div>
                <div className="muted">{i.reason}</div>
                <div className="muted small">
                  Evidence: {i.edgeIds.map((id) => `${edges.get(id)?.relation} (${edges.get(id)?.evidence.origin})`).join(', ')}
                </div>
              </li>
            ))}
          </ol>
          <p className="muted small">
            {result.cached ? 'Cached result · ' : ''}
            {result.stats.candidates} candidates checked · {result.notes.join(' · ')}
          </p>
        </section>
      )}
    </main>
  );
}
