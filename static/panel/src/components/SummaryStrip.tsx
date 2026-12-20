/**
 * The impact at a glance: a level with its reason, how many items Jira's own links show against how many
 * ChangeRadar found, and a Copy report button that puts the same result on the clipboard as Markdown.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { impactMarkdown } from '../../../../src/core/report';
import { impactOverview } from '../../../../src/core/summary';
import type { ImpactResult } from '../types';
import { copyText } from '../copy';

const LEVEL = { high: 'High impact', medium: 'Medium impact', low: 'Low impact' } as const;

type CopyState = 'idle' | 'copied' | 'manual';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function SummaryStrip({ result, siteUrl }: { result: ImpactResult; siteUrl?: string }) {
  const o = useMemo(() => impactOverview(result), [result]);
  const report = useMemo(() => impactMarkdown(result, siteUrl), [result, siteUrl]);
  const [copy, setCopy] = useState<CopyState>('idle');
  const timer = useRef<number>(undefined);
  const manual = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (copy === 'manual') manual.current?.select();
  }, [copy]);

  const onCopy = async () => {
    clearTimeout(timer.current);
    if (await copyText(report)) {
      setCopy('copied');
      timer.current = window.setTimeout(() => setCopy('idle'), 2000);
    } else {
      setCopy('manual');
    }
  };

  return (
    <section className="summary-strip" aria-label="Impact summary">
      <div className="summary-head">
        <span className={`level ${o.level}`}>{LEVEL[o.level]}</span>
        <span className="summary-reason">{o.reason}</span>
        <button className="copy" onClick={onCopy} title="Copy this result as a Markdown report">
          {copy === 'copied' ? 'Copied' : 'Copy report'}
        </button>
        <span className="sr-only" role="status">
          {copy === 'copied' ? 'Report copied to the clipboard.' : ''}
        </span>
      </div>

      <dl className="tiles">
        <div className="tile">
          <dt>linked in Jira</dt>
          <dd>{o.jiraLinked}</dd>
        </div>
        <span className="tiles-arrow" aria-hidden="true">
          →
        </span>
        <div className="tile found">
          <dt>found by ChangeRadar</dt>
          <dd>{o.found}</dd>
        </div>
        <div className="tile affected">
          <dt>affected</dt>
          <dd>{o.affected}</dd>
        </div>
        <div className="tile maybe">
          <dt>maybe</dt>
          <dd>{o.maybe}</dd>
        </div>
        <div className="tile">
          <dt>{o.people === 1 ? 'person to tell' : 'people to tell'}</dt>
          <dd>{o.people}</dd>
        </div>
      </dl>

      <p className="muted small summary-scope">
        Checked {plural(o.issues, 'issue')} and {plural(o.pages, 'page')}
        {o.conflicts > 0 ? ` · ${plural(o.conflicts, 'conflict')}` : ''}
        {o.unaffected > 0 ? ` · ${o.unaffected} ruled out` : ''}
      </p>

      {copy === 'manual' && (
        <div className="copy-manual">
          <p className="muted small">
            This page blocked the clipboard. The report is selected below: press Ctrl+C (⌘C on a Mac) to copy it.
          </p>
          <textarea ref={manual} readOnly value={report} rows={8} aria-label="Impact report as Markdown" />
          <button className="link" onClick={() => setCopy('idle')}>
            Hide
          </button>
        </div>
      )}
    </section>
  );
}
