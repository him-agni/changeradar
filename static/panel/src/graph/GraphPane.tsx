/**
 * The radar graph with its evidence drawer and legend. Used in the issue panel and, larger, in the
 * full-screen modal that the panel's Expand button opens.
 */
import { useCallback, useMemo } from 'react';
import type { Edge, ImpactResult } from '../types';
import ImpactGraph from './ImpactGraph';
import EvidenceDetails from '../components/EvidenceDetails';

interface Props {
  result: ImpactResult;
  selectedId?: string;
  /** Called with the clicked node, or undefined when the drawer is closed. */
  onSelect: (id?: string) => void;
  /** Fill the available height instead of the panel's fixed graph height. */
  full?: boolean;
}

export default function GraphPane({ result, selectedId, onSelect, full }: Props) {
  const edgeById = useMemo(() => new Map(result.edges.map((e) => [e.id, e])), [result]);
  const selected = result.items.find((i) => i.nodeId === selectedId);
  const selectedEdges = selected ? selected.edgeIds.map((id) => edgeById.get(id)).filter((e): e is Edge => !!e) : [];
  // Clicking the selected node again closes the drawer. Kept stable so the graph does not rebuild its nodes needlessly.
  const toggle = useCallback((id: string) => onSelect(id === selectedId ? undefined : id), [onSelect, selectedId]);

  return (
    <div className={full ? 'graph-pane full' : 'graph-pane'}>
      <div className="graph-wrap">
        <ImpactGraph result={result} selectedId={selectedId} onSelect={toggle} />
        {selected && (
          <aside className="drawer" aria-label="Evidence">
            <EvidenceDetails
              item={selected}
              edges={selectedEdges}
              changeKey={result.issueKey}
              showHeader
              onClose={() => onSelect(undefined)}
            />
          </aside>
        )}
      </div>
      <Legend />
    </div>
  );
}

function Legend() {
  return (
    <div className="legend muted small">
      <span>
        <i className="dot affected" /> Affected
      </span>
      <span>
        <i className="dot maybe" /> Maybe
      </span>
      <span>
        <i className="dot unaffected" /> Unaffected
      </span>
      <span>
        <i className="line solid" /> Jira link or mention
      </span>
      <span>
        <i className="line dashed" /> Found by ChangeRadar
      </span>
      <span>Click a node for its evidence.</span>
    </div>
  );
}
