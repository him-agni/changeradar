/** Who needs to know: one row per owner of an affected or maybe item. */
import type { ImpactItem, Notification } from '../types';
import { itemLabel } from '../labels';

interface Props {
  notifications: Notification[];
  items: ImpactItem[];
  onSelect: (nodeId: string) => void;
  onReview: () => void;
  /** There are flagged items to post about, even if none has an owner. */
  canReview: boolean;
}

function initials(name?: string): string {
  if (!name) return '?';
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export default function People({ notifications, items, onSelect, onReview, canReview }: Props) {
  if (notifications.length === 0 && !canReview) return null;
  const byId = new Map(items.map((i) => [i.nodeId, i]));
  return (
    <section className="people" aria-labelledby="people-heading">
      <div className="people-head">
        <h3 id="people-heading">Who needs to know ({notifications.length})</h3>
        <button className="primary" onClick={onReview}>
          Review and notify…
        </button>
      </div>
      {notifications.length === 0 && (
        <p className="muted small">No owners found for the flagged items. You can still post a heads-up on the issue.</p>
      )}
      <ul>
        {notifications.map((n) => (
          <li key={n.accountId}>
            <span className="avatar" aria-hidden="true">
              {initials(n.displayName)}
            </span>
            <span className="person-name">{n.displayName ?? 'Unknown user'}</span>
            <span className="person-items">
              {n.nodeIds.map((id) => {
                const item = byId.get(id);
                if (!item) return null;
                return (
                  <button key={id} className={`link-chip ${item.verdict}`} onClick={() => onSelect(id)} title={item.title}>
                    {item.type === 'issue' ? itemLabel(item) : item.title}
                  </button>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
