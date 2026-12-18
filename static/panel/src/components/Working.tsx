/** Progress while the analysis runs: the three stages the backend goes through. */
interface Props {
  issueKey?: string;
  step: number;
  demo: boolean;
}

export default function Working({ issueKey, step, demo }: Props) {
  const steps = demo
    ? ['Loading the demo story', 'Matching it against the demo fixture', 'Weighing the evidence']
    : [
        `Reading ${issueKey ?? 'the issue'} and what changed in it`,
        'Searching Jira links, JQL and Confluence',
        'Weighing the evidence for each item',
      ];
  return (
    <ol className="working" aria-live="polite">
      {steps.map((s, i) => (
        <li key={s} className={i < step ? 'done' : i === step ? 'active' : 'todo'}>
          <span className="step-mark" aria-hidden="true">
            {i < step ? '✓' : i === step ? '' : '·'}
          </span>
          {s}
        </li>
      ))}
    </ol>
  );
}
