/**
 * Ranked list of items with verdict filters. Selecting a row expands its evidence in place.
 * This is also the keyboard- and screen-reader-friendly view of the graph.
 */
import { useState } from 'react';
import type { Edge, ImpactItem, Verdict } from '../types';
import { itemLabel, percent } from '../labels';
import EvidenceDetails from './EvidenceDetails';

type Filter = 'all' | Verdict;

interface Props {
  items: ImpactItem[];
  edgeById: Map<string, Edge>;
  changeKey: string;
  selectedId?: string;
  onSelect: (nodeId?: string) => void;
}

export default function ItemList({ items, edgeById, changeKey, selectedId, onSelect }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const count = (v: Verdict) => items.filter((i) => i.verdict === v).length;
  const filters: [Filter, string][] = [
    ['all', `All ${items.length}`],
    ['affected', `Affected ${count('affected')}`],
    ['maybe', `Maybe ${count('maybe')}`],
    ['unaffected', `Unaffected ${count('unaffected')}`],
  ];
  const shown = filter === 'all' ? items : items.filter((i) => i.verdict === filter);

  return (
    <div>
      <div className="filters" role="group" aria-label="Filter by verdict">
        {filters.map(([f, label]) => (
          <button key={f} className={`chip${filter === f ? ' on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {label}
          </button>
        ))}
      </div>
      <ol className="item-list">
        {shown.map((item) => {
          const open = item.nodeId === selectedId;
          return (
            <li key={item.nodeId} className={`row ${item.verdict}${open ? ' open' : ''}`}>
              <button className="row-head" aria-expanded={open} onClick={() => onSelect(open ? undefined : item.nodeId)}>
                <span className={`verdict ${item.verdict}`}>{item.verdict}</span>
                <strong>{itemLabel(item)}</strong>
                <span className="row-title">{item.title}</span>
                <span className="muted small row-meta">
                  {percent(item.confidence)} · {item.owner?.displayName ?? 'no owner'}
                </span>
              </button>
              {!open && <div className="muted row-reason">{item.reason}</div>}
              {open && (
                <EvidenceDetails
                  item={item}
                  edges={item.edgeIds.map((id) => edgeById.get(id)).filter((e): e is Edge => !!e)}
                  changeKey={changeKey}
                  showHeader={false}
                />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
