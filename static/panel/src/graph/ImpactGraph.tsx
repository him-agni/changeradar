/**
 * The impact radar: the changed issue at the centre, one node per item, one spoke per item.
 * Solid spokes are Jira links or mentions; dashed spokes are connections ChangeRadar inferred.
 * Clicking a node or spoke selects the item so the drawer can show its evidence.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge as FlowEdge,
  type Node,
  type NodeProps,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { Edge, ImpactItem, ImpactResult, Verdict } from '../types';
import { hasExplicit, itemLabel, spokeLabel, strongest } from '../labels';
import { CENTER_H, CENTER_W, ITEM_H, ITEM_W, radarLayout, type Ring } from './layout';

const STROKE: Record<Verdict, string> = {
  affected: 'var(--ds-border-danger, #e2483d)',
  maybe: 'var(--ds-border-warning, #e06c00)',
  unaffected: 'var(--ds-border-bold, #7d818a)',
};

type ItemNode = Node<{ item: ImpactItem; conflict: boolean; selected: boolean; onSelect: (id: string) => void }, 'item'>;
type CenterNode = Node<{ issueKey: string; title: string }, 'center'>;
type RingsNode = Node<{ rings: Ring[]; width: number; height: number }, 'rings'>;

/** An invisible handle at the node's centre, so spokes run centre to centre. */
function CenterHandles() {
  return (
    <>
      <Handle type="source" position={Position.Top} className="center-handle" isConnectable={false} />
      <Handle type="target" position={Position.Top} className="center-handle" isConnectable={false} />
    </>
  );
}

const ItemNodeView = memo(function ItemNodeView({ data }: NodeProps<ItemNode>) {
  const { item, conflict, selected, onSelect } = data;
  return (
    <div
      className={`radar-node ${item.verdict}${selected ? ' selected' : ''}`}
      style={{ width: ITEM_W, height: ITEM_H }}
      role="button"
      tabIndex={0}
      aria-label={`${item.verdict}${conflict ? ', conflict' : ''}: ${itemLabel(item)} ${item.title}`}
      title={item.title}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(item.nodeId);
        }
      }}
    >
      <CenterHandles />
      <div className="radar-node-top">
        <span className={`verdict ${item.verdict}`}>{item.verdict}</span>
        <span className="radar-node-key">{itemLabel(item)}</span>
        {conflict && (
          <span className="conflict-tag" title="States something the change contradicts">
            conflict
          </span>
        )}
      </div>
      <div className="radar-node-title">{item.title}</div>
    </div>
  );
});

const CenterNodeView = memo(function CenterNodeView({ data }: NodeProps<CenterNode>) {
  return (
    <div className="radar-center" style={{ width: CENTER_W, height: CENTER_H }} title={data.title}>
      <CenterHandles />
      <div className="radar-center-key">{data.issueKey} · the change</div>
      <div className="radar-center-title">{data.title}</div>
    </div>
  );
});

/** Concentric radar rings drawn behind everything else. */
const RingsNodeView = memo(function RingsNodeView({ data }: NodeProps<RingsNode>) {
  const { rings, width, height } = data;
  return (
    <svg width={width} height={height} className="radar-rings" aria-hidden="true">
      {rings.map((r, i) => (
        <ellipse key={i} cx={width / 2} cy={height / 2} rx={r.rx} ry={r.ry} className={`ring ${r.verdict}`} />
      ))}
    </svg>
  );
});

const nodeTypes = { item: ItemNodeView, center: CenterNodeView, rings: RingsNodeView };

/** Must match .drawer's width in styles.css. */
const drawerWidth = (panelWidth: number) => Math.min(340, panelWidth * 0.62);

/**
 * Keeps the selected node in view: pans it to the middle of the area left of the evidence drawer,
 * at the current zoom. Clearing the selection fits the whole radar again.
 */
function FocusSelected({ selectedId, container }: { selectedId?: string; container: React.RefObject<HTMLDivElement | null> }) {
  const { getNode, getZoom, setCenter, fitView } = useReactFlow();
  const mounted = useRef(false);
  useEffect(() => {
    const first = !mounted.current;
    mounted.current = true;
    if (!selectedId) {
      if (!first) void fitView({ padding: 0.04, duration: 300 });
      return;
    }
    // On first mount, let the initial fit finish before panning.
    const timer = setTimeout(
      () => {
        const node = getNode(selectedId);
        if (!node) return;
        const zoom = getZoom();
        const shift = drawerWidth(container.current?.clientWidth ?? 700) / 2 / zoom;
        void setCenter(node.position.x + ITEM_W / 2 + shift, node.position.y + ITEM_H / 2, { zoom, duration: 300 });
      },
      first ? 60 : 0,
    );
    return () => clearTimeout(timer);
  }, [selectedId, getNode, getZoom, setCenter, fitView, container]);
  return null;
}

interface Props {
  result: ImpactResult;
  selectedId?: string;
  onSelect: (nodeId: string) => void;
}

export default function ImpactGraph({ result, selectedId, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const { nodes, edges } = useMemo(() => {
    const edgeById = new Map(result.edges.map((e) => [e.id, e]));
    const { placed, rings } = radarLayout(result.items);
    const items = new Map(result.items.map((i) => [i.nodeId, i]));
    const outer = rings[rings.length - 1] ?? { rx: CENTER_W, ry: CENTER_H };
    const ringsW = Math.ceil(outer.rx * 2 + ITEM_W);
    const ringsH = Math.ceil(outer.ry * 2 + ITEM_H);

    const nodes: Node[] = [
      {
        id: '__rings',
        type: 'rings',
        position: { x: -ringsW / 2, y: -ringsH / 2 },
        data: { rings, width: ringsW, height: ringsH },
        selectable: false,
        draggable: false,
        focusable: false,
        zIndex: -1,
      } satisfies RingsNode,
      {
        id: '__center',
        type: 'center',
        position: { x: -CENTER_W / 2, y: -CENTER_H / 2 },
        data: { issueKey: result.issueKey, title: result.change.after.title },
        selectable: false,
        draggable: false,
        focusable: false,
        zIndex: 2,
      } satisfies CenterNode,
      ...placed.map((p): ItemNode => ({
        id: p.nodeId,
        type: 'item',
        position: { x: p.x - ITEM_W / 2, y: p.y - ITEM_H / 2 },
        data: {
          item: items.get(p.nodeId)!,
          conflict: items.get(p.nodeId)!.edgeIds.some((id) => edgeById.get(id)?.relation === 'conflict'),
          selected: p.nodeId === selectedId,
          onSelect,
        },
        draggable: false,
        focusable: false,
        zIndex: 2,
      })),
    ];

    const edges: FlowEdge[] = result.items.map((item) => {
      const itemEdges = item.edgeIds.map((id) => edgeById.get(id)).filter((e): e is Edge => !!e);
      const best = strongest(itemEdges);
      const explicit = hasExplicit(itemEdges);
      const label = best ? spokeLabel(best.relation) : undefined;
      const isSelected = item.nodeId === selectedId;
      const width = item.verdict === 'unaffected' ? 1 : 1 + item.confidence * 2;
      return {
        id: `spoke:${item.nodeId}`,
        source: '__center',
        target: item.nodeId,
        type: 'straight',
        label,
        focusable: false,
        zIndex: 1,
        style: {
          stroke: STROKE[item.verdict],
          strokeWidth: isSelected ? width + 1.5 : width,
          strokeDasharray: explicit ? undefined : '6 5',
          opacity: selectedId && !isSelected ? 0.45 : 1,
        },
        labelStyle: { fontSize: 11, fill: 'var(--ds-text-subtle, #44546f)' },
        labelBgStyle: { fill: 'var(--ds-surface, #ffffff)' },
        labelBgPadding: [4, 2] as [number, number],
      };
    });
    return { nodes, edges };
  }, [result, selectedId, onSelect]);

  return (
    <ReactFlow
      ref={container}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={(_, node) => node.type === 'item' && onSelect(node.id)}
      onEdgeClick={(_, edge) => onSelect(edge.target)}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      zoomOnScroll={false}
      zoomOnDoubleClick={false}
      preventScrolling={false}
      fitView
      fitViewOptions={{ padding: 0.04 }}
      minZoom={0.3}
      maxZoom={2}
    >
      <Background gap={24} size={1} />
      <Controls showInteractive={false} position="bottom-left" />
      <FocusSelected selectedId={selectedId} container={container} />
    </ReactFlow>
  );
}
