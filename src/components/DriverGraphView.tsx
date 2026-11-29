import React, { useMemo, useState } from 'react';
import { FileText, ArrowUpRight, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { ComputedModelResult, FinancialProject } from '../../shared/contracts/model';
import { extractFormulaIdentifiers } from '../utils/formulaDisplay';
import { formatNumberRu } from '../utils/formatters';

interface DriverGraphViewProps {
  project: FinancialProject;
  computed: ComputedModelResult;
  onJumpToRow: (section: 'parameters' | 'capex' | 'opex' | 'cashflow', rowId?: string) => void;
  onOpenDocument: (docId: string) => void;
}

interface GraphNode {
  id: string;
  col: 0 | 1 | 2 | 3;
  title: string;
  metric: string;
  subtitle: string;
  kind: 'doc' | 'param' | 'capex' | 'opex' | 'cashflow';
  x: number;
  y: number;
  w: number;
  h: number;
  rawId: string;
}

interface GraphEdge {
  from: string;
  to: string;
}

const COL_X = [28, 300, 588, 888];
const NODE_W = 224;
const NODE_H = 62;
const ROW_GAP = 14;
const TOP_OFFSET = 56;

export const DriverGraphView: React.FC<DriverGraphViewProps> = ({
  project,
  computed,
  onJumpToRow,
  onOpenDocument,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  const { nodes, edges, canvasHeight } = useMemo(() => {
    const list: GraphNode[] = [];
    const linkList: GraphEdge[] = [];

    // Column 0: Source Documents
    project.documents.forEach((doc, idx) => {
      list.push({
        id: `doc:${doc.id}`,
        rawId: doc.id,
        col: 0,
        title: doc.name,
        metric: `${doc.pages.length} стр.`,
        subtitle: doc.kind.toUpperCase(),
        kind: 'doc',
        x: COL_X[0],
        y: TOP_OFFSET + idx * (NODE_H + ROW_GAP),
        w: NODE_W,
        h: NODE_H,
      });
    });

    // Column 1: Dynamically discover parameters actually referenced in Revenue & OPEX formulas (+ discount_rate)
    const revenueParamIds = new Set<string>();
    (project.revenueStreams ?? []).forEach((rs) => {
      if (rs.volumeFormula) {
        extractFormulaIdentifiers(rs.volumeFormula).forEach((v) => revenueParamIds.add(v));
      }
      extractFormulaIdentifiers(rs.formula).forEach((v) => revenueParamIds.add(v));
    });
    const opexParamIds = new Set<string>();
    project.opex.forEach((op) => {
      extractFormulaIdentifiers(op.formula).forEach((v) => opexParamIds.add(v));
    });

    const activeParamIds = new Set<string>([
      ...revenueParamIds,
      ...opexParamIds,
      'discount_rate',
    ]);
    const filteredParams = project.parameters.filter((p) => activeParamIds.has(p.id));
    const shownParams = (
      filteredParams.length > 0 ? filteredParams : project.parameters
    ).slice(0, 10);
    shownParams.forEach((p, idx) => {
      const displayVal = Array.isArray(p.value)
        ? `${p.value[0]}% → ${p.value[p.value.length - 1]}%`
        : `${formatNumberRu(p.value, p.unit === '%' ? 1 : 0)} ${p.unit}`;

      const nodeId = `param:${p.id}`;
      list.push({
        id: nodeId,
        rawId: p.id,
        col: 1,
        title: p.name,
        metric: displayVal,
        subtitle: 'Слой 1 · Параметр',
        kind: 'param',
        x: COL_X[1],
        y: TOP_OFFSET + idx * (NODE_H + ROW_GAP),
        w: NODE_W,
        h: NODE_H,
      });

      if (p.sourceRef) {
        linkList.push({ from: `doc:${p.sourceRef.docId}`, to: nodeId });
      }
    });

    // Column 2: Aggregated CAPEX + Individual OPEX Drivers
    let col2Idx = 0;

    // CAPEX aggregate node
    const capexAggId = 'capex:total';
    list.push({
      id: capexAggId,
      rawId: project.capex[0]?.id ?? '',
      col: 2,
      title: `Реестр CAPEX (${project.capex.length} ст.)`,
      metric: `${formatNumberRu(computed.kpis.totalCapex, 1)} млн ₽`,
      subtitle: 'Слой 2 · Инвестиции без НДС',
      kind: 'capex',
      x: COL_X[2],
      y: TOP_OFFSET + col2Idx * (NODE_H + ROW_GAP),
      w: NODE_W,
      h: NODE_H,
    });
    col2Idx++;

    // Link docs referenced by capex items
    const capexDocs = new Set(project.capex.map((c) => c.sourceRef?.docId).filter(Boolean));
    capexDocs.forEach((dId) => {
      if (dId) linkList.push({ from: `doc:${dId}`, to: capexAggId });
    });

    // OPEX items
    project.opex.forEach((op) => {
      const nodeId = `opex:${op.id}`;
      const tot = (computed.opexByItem[op.id] ?? []).reduce((a, b) => a + b, 0);
      list.push({
        id: nodeId,
        rawId: op.id,
        col: 2,
        title: op.name,
        metric: `${formatNumberRu(tot, 1)} млн ₽`,
        subtitle: `OPEX · ${op.category}`,
        kind: 'opex',
        x: COL_X[2],
        y: TOP_OFFSET + col2Idx * (NODE_H + ROW_GAP),
        w: NODE_W,
        h: NODE_H,
      });
      col2Idx++;

      const vars = extractFormulaIdentifiers(op.formula);
      vars.forEach((v) => {
        if (shownParams.some((sp) => sp.id === v)) {
          linkList.push({ from: `param:${v}`, to: nodeId });
        }
        if (v === 'volume' || v === 'revenue') {
          revenueParamIds.forEach((rp) => {
            if (shownParams.some((sp) => sp.id === rp)) {
              linkList.push({ from: `param:${rp}`, to: nodeId });
            }
          });
        }
      });
      if (op.sourceRef) {
        linkList.push({ from: `doc:${op.sourceRef.docId}`, to: nodeId });
      }
    });

    // Column 3: CashFlow & Final KPIs
    const cfOutputs: Array<{
      id: string;
      rawId: string;
      title: string;
      metric: string;
      subtitle: string;
    }> = [
      {
        id: 'cf:revenue',
        rawId: 'cf_revenue',
        title: 'Выручка (без НДС)',
        metric: `${formatNumberRu(computed.kpis.totalRevenue, 1)} млн ₽`,
        subtitle: 'Слой 3 · Операционный доход',
      },
      {
        id: 'cf:ebitda',
        rawId: 'cf_ebitda',
        title: 'EBITDA проекта',
        metric: `${formatNumberRu(computed.kpis.avgEbitdaMargin, 1)}% маржа`,
        subtitle: 'Выручка − OPEX',
      },
      {
        id: 'cf:ocf',
        rawId: 'cf_ocf',
        title: 'Операционный поток (OCF)',
        metric: `${formatNumberRu(
          computed.operatingCashFlow.reduce((a, b) => a + b, 0),
          1
        )} млн ₽`,
        subtitle: 'С учетом НДС и налога на прибыль',
      },
      {
        id: 'cf:fcf',
        rawId: 'cf_fcf',
        title: 'Свободный поток (FCF)',
        metric: `${formatNumberRu(
          computed.freeCashFlow.reduce((a, b) => a + b, 0),
          1
        )} млн ₽`,
        subtitle: 'OCF − CAPEX (с НДС)',
      },
      {
        id: 'cf:npv',
        rawId: 'cf_cumulative',
        title: 'NPV / IRR проекта',
        metric: `${formatNumberRu(computed.kpis.npv, 1)} млн ₽ · ${
          computed.kpis.irr !== null ? `${formatNumberRu(computed.kpis.irr, 1)}%` : 'н/д'
        }`,
        subtitle: 'Итоговый инвест-критерий',
      },
    ];

    cfOutputs.forEach((out, idx) => {
      list.push({
        id: out.id,
        rawId: out.rawId,
        col: 3,
        title: out.title,
        metric: out.metric,
        subtitle: out.subtitle,
        kind: 'cashflow',
        x: COL_X[3],
        y: TOP_OFFSET + idx * (NODE_H + 22),
        w: NODE_W + 18,
        h: NODE_H,
      });
    });

    // Connect Parameters -> Revenue dynamically from revenueStreams formulas
    const revSources =
      revenueParamIds.size > 0
        ? Array.from(revenueParamIds)
        : ['lines_count', 'capacity_per_line', 'ramp_up', 'unit_price'];
    revSources.forEach((pid) => {
      if (shownParams.some((p) => p.id === pid)) {
        linkList.push({ from: `param:${pid}`, to: 'cf:revenue' });
      }
    });
    // Connect OPEX -> EBITDA & OCF
    project.opex.forEach((op) => {
      linkList.push({ from: `opex:${op.id}`, to: 'cf:ebitda' });
      linkList.push({ from: `opex:${op.id}`, to: 'cf:ocf' });
    });
    // Connect CAPEX -> FCF & NPV
    linkList.push({ from: capexAggId, to: 'cf:fcf' });
    linkList.push({ from: capexAggId, to: 'cf:npv' });
    // Connect WACC -> NPV
    if (shownParams.some((p) => p.id === 'discount_rate')) {
      linkList.push({ from: 'param:discount_rate', to: 'cf:npv' });
    }

    // Deduplicate edges
    const seen = new Set<string>();
    const uniqueEdges = linkList.filter((e) => {
      const k = `${e.from}->${e.to}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const maxY = Math.max(...list.map((n) => n.y + n.h), 520) + 48;
    return { nodes: list, edges: uniqueEdges, canvasHeight: maxY };
  }, [project, computed]);

  // Compute connected set when a node is selected (BFS both upstream and downstream)
  const highlightedIds = useMemo(() => {
    if (!selectedNodeId) return null;
    const set = new Set<string>([selectedNodeId]);
    // Upstream
    const upQueue = [selectedNodeId];
    while (upQueue.length > 0) {
      const curr = upQueue.shift()!;
      edges.forEach((e) => {
        if (e.to === curr && !set.has(e.from)) {
          set.add(e.from);
          upQueue.push(e.from);
        }
      });
    }
    // Downstream
    const downQueue = [selectedNodeId];
    while (downQueue.length > 0) {
      const curr = downQueue.shift()!;
      edges.forEach((e) => {
        if (e.from === curr && !set.has(e.to)) {
          set.add(e.to);
          downQueue.push(e.to);
        }
      });
    }
    return set;
  }, [selectedNodeId, edges]);

  const nodeMap = useMemo(() => {
    const m: Record<string, GraphNode> = {};
    nodes.forEach((n) => {
      m[n.id] = n;
    });
    return m;
  }, [nodes]);

  const selectedNode = selectedNodeId ? nodeMap[selectedNodeId] : null;

  const colHeaders = [
    { label: 'Слой 0 · Документы', x: COL_X[0] },
    { label: 'Слой 1 · Параметры проекта', x: COL_X[1] },
    { label: 'Слой 2 · Реестры CAPEX / OPEX', x: COL_X[2] },
    { label: 'Слой 3 · CashFlow и KPI', x: COL_X[3] },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50/70">
      {/* Graph Toolbar */}
      <div className="px-4 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
        <div className="text-xs text-slate-600">
          {selectedNode ? (
            <span>
              Трассировка связей для{' '}
              <strong className="text-slate-900">{selectedNode.title}</strong> ·{' '}
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="text-blue-700 hover:underline cursor-pointer"
              >
                сбросить выделение
              </button>
            </span>
          ) : (
            <span>
              Кликните по любому узлу, чтобы подсветить цепочку зависимостей от документа до NPV
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedNode && (
            <button
              type="button"
              onClick={() => {
                if (selectedNode.kind === 'doc') {
                  onOpenDocument(selectedNode.rawId);
                } else {
                  const sec =
                    selectedNode.kind === 'param'
                      ? 'parameters'
                      : selectedNode.kind === 'capex'
                        ? 'capex'
                        : selectedNode.kind === 'opex'
                          ? 'opex'
                          : 'cashflow';
                  onJumpToRow(sec, selectedNode.rawId);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer mr-2"
            >
              <span>Открыть в таблице</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.1).toFixed(2))))}
            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
            title="Уменьшить"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono tabular-nums text-slate-500 w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
            title="Увеличить"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setSelectedNodeId(null);
            }}
            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
            title="Сбросить масштаб"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Interactive Node-Link Canvas */}
      <div className="flex-1 overflow-auto p-4">
        <div
          className="relative origin-top-left transition-transform duration-150"
          style={{
            width: 1160,
            height: canvasHeight,
            transform: `scale(${zoom})`,
          }}
        >
          {/* Column Titles */}
          {colHeaders.map((ch) => (
            <div
              key={ch.label}
              style={{ left: ch.x, top: 14 }}
              className="absolute text-xs font-semibold text-slate-500 whitespace-nowrap"
            >
              {ch.label}
            </div>
          ))}

          {/* SVG Bezier Edges */}
          <svg
            width={1160}
            height={canvasHeight}
            className="absolute inset-0 pointer-events-none"
          >
            {edges.map((e, idx) => {
              const fromNode = nodeMap[e.from];
              const toNode = nodeMap[e.to];
              if (!fromNode || !toNode) return null;

              const x1 = fromNode.x + fromNode.w;
              const y1 = fromNode.y + fromNode.h / 2;
              const x2 = toNode.x;
              const y2 = toNode.y + toNode.h / 2;
              const dx = Math.max(40, (x2 - x1) * 0.45);
              const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

              const isHighlighted =
                highlightedIds !== null &&
                highlightedIds.has(e.from) &&
                highlightedIds.has(e.to);
              const isDimmed = highlightedIds !== null && !isHighlighted;

              return (
                <path
                  key={idx}
                  d={d}
                  fill="none"
                  stroke={isHighlighted ? '#1D4ED8' : '#CBD5E1'}
                  strokeWidth={isHighlighted ? 2 : 1.25}
                  opacity={isDimmed ? 0.22 : isHighlighted ? 0.95 : 0.7}
                />
              );
            })}
          </svg>

          {/* HTML Nodes */}
          {nodes.map((node) => {
            const isSelected = selectedNodeId === node.id;
            const isConnected = highlightedIds ? highlightedIds.has(node.id) : true;

            const borderStyle = isSelected
              ? 'border-blue-600 ring-2 ring-blue-600/20 bg-white'
              : node.kind === 'cashflow'
                ? 'border-slate-300 bg-white hover:border-blue-400'
                : node.kind === 'opex'
                  ? 'border-emerald-200 bg-white hover:border-emerald-400'
                  : 'border-slate-200 bg-white hover:border-slate-400';

            return (
              <button
                key={node.id}
                type="button"
                onClick={() =>
                  setSelectedNodeId((prev) => (prev === node.id ? null : node.id))
                }
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.w,
                  height: node.h,
                }}
                className={`absolute text-left px-3 py-2 rounded-lg border transition-all cursor-pointer flex flex-col justify-between ${borderStyle} ${
                  isConnected ? 'opacity-100' : 'opacity-30'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-slate-500 truncate">
                    {node.subtitle}
                  </span>
                  {node.kind === 'doc' && (
                    <FileText className="w-3 h-3 text-slate-400 shrink-0" />
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {node.title}
                </div>
                <div
                  className={`text-[11px] font-mono tabular-nums font-medium truncate ${
                    node.kind === 'param'
                      ? 'text-blue-700'
                      : node.kind === 'opex'
                        ? 'text-emerald-700'
                        : 'text-slate-700'
                  }`}
                >
                  {node.metric}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
