/**
 * Phase 0 panel: proves the three connections the rest of the build depends on.
 * 1. Forge context: which issue the panel is open on.
 * 2. Backend resolver: reads that issue and its links as the current user.
 * 3. Rovo: opens the ChangeRadar agent with a pre-filled prompt.
 */
import { useEffect, useState } from 'react';
import { rovo, view } from '@forge/bridge';
import { callBackend } from './api';

interface IssueSummary {
  issueKey: string;
  summary: string;
  links: { relation: string; key: string; summary: string }[];
}

// Must match the rovo:agent module in manifest.yml.
const AGENT = { type: 'forge' as const, agentKey: 'changeradar-agent', agentName: 'ChangeRadar' };

export default function App() {
  const [issueKey, setIssueKey] = useState<string>();
  const [result, setResult] = useState<IssueSummary>();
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

  async function analyze() {
    setLoading(true);
    setError(undefined);
    try {
      setResult(await callBackend<IssueSummary>('getIssueSummary'));
    } catch {
      setError('Analysis failed. Try again.');
    } finally {
      setLoading(false);
    }
  }

  async function explainWithRovo() {
    await rovo.open({ ...AGENT, prompt: `What does changing ${issueKey} affect?` });
  }

  return (
    <main className="panel">
      <p className="muted">Issue: {issueKey ?? '…'}</p>

      <div className="actions">
        <button className="primary" onClick={analyze} disabled={loading || !issueKey}>
          {loading ? 'Analyzing…' : 'Analyze impact'}
        </button>
        <button onClick={explainWithRovo} disabled={!rovoEnabled || !issueKey}>
          Explain with Rovo
        </button>
      </div>
      {rovoEnabled === false && <p className="muted">Rovo is not enabled on this site.</p>}

      {error && <p className="error">{error}</p>}

      {result && (
        <section>
          <h3>{result.summary}</h3>
          {result.links.length === 0 ? (
            <p className="muted">No linked issues.</p>
          ) : (
            <ul>
              {result.links.map((l) => (
                <li key={`${l.relation}-${l.key}`}>
                  <span className="muted">{l.relation}</span> <strong>{l.key}</strong> {l.summary}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
