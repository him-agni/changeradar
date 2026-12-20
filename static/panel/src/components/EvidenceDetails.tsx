/** Why ChangeRadar flagged one item: verdict, reason, suggested action and every piece of evidence. */
import type { Edge, ImpactItem } from '../types';
import { byStrength, hasLink, itemLabel, originLabel, percent, relationLabel } from '../labels';
import { openLink } from '../links';

interface Props {
  item: ImpactItem;
  edges: Edge[];
  changeKey: string;
  /** Shows the header with the title (the drawer); the list row already shows it. */
  showHeader?: boolean;
  onClose?: () => void;
}

export default function EvidenceDetails({ item, edges, changeKey, showHeader, onClose }: Props) {
  return (
    <div className="evidence">
      {showHeader && (
        <div className="evidence-head">
          <div>
            <span className={`verdict ${item.verdict}`}>{item.verdict}</span> <strong>{itemLabel(item)}</strong>
          </div>
          {onClose && (
            <button className="icon" onClick={onClose} aria-label="Close evidence">
              ×
            </button>
          )}
        </div>
      )}
      {showHeader && <h3 className="evidence-title">{item.title}</h3>}

      <dl className="meta">
        <dt>Confidence</dt>
        <dd>{percent(item.confidence)}</dd>
        {item.status && (
          <>
            <dt>Status</dt>
            <dd>{item.status}</dd>
          </>
        )}
        <dt>Owner</dt>
        <dd>{item.owner?.displayName ?? 'No owner found'}</dd>
      </dl>

      <p className="reason">{item.reason}</p>
      {item.verdict !== 'unaffected' && (
        <p className="action">
          <strong>Suggested:</strong> {item.suggestedAction}
        </p>
      )}

      <h4>Evidence ({edges.length})</h4>
      <ul className="evidence-list">
        {byStrength(edges).map((e) => {
          // Component and epic edges say everything in their label; the rest quote the source.
          const structural = e.relation === 'same-component' || e.relation === 'same-epic';
          return (
            <li key={e.id} className={e.kind}>
              <div className="evidence-rel">
                <span>
                  {relationLabel(e.relation, changeKey)}
                  {structural && e.detail ? `: ${e.detail}` : ''}
                </span>
                <span className="edge-id">{e.id}</span>
              </div>
              {!structural && e.evidence.snippet && <blockquote>{e.evidence.snippet}</blockquote>}
              {e.evidence.terms && e.evidence.terms.length > 0 && (
                <div className="terms">
                  {e.evidence.terms.map((t) => (
                    <span key={t} className="term">
                      {t}
                    </span>
                  ))}
                </div>
              )}
              <div className="muted small">
                Source: {originLabel(e.evidence.origin)} · {e.kind === 'explicit' ? 'explicit link' : 'inferred'}
              </div>
            </li>
          );
        })}
      </ul>

      {/* In the drawer and in list rows: the only way to open the item itself. */}
      <div className="evidence-foot">
        {hasLink(item.url) ? (
          <button onClick={() => openLink(item.url)}>Open {item.type === 'issue' ? item.nodeId : 'page'} ↗</button>
        ) : (
          <span className="muted small">Demo item: not on this site.</span>
        )}
      </div>
    </div>
  );
}
