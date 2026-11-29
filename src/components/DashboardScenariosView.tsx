import React, { useMemo, useState } from 'react';
import {
  GitBranch,
  TrendingUp,
  SlidersHorizontal,
  Upload,
  FileText,
  Link2,
  Plus,
  Check,
  X,
  Download,
} from 'lucide-react';
import {
  DEMO_DOCUMENTS,
  DemoDocumentTemplate,
  downloadDemoDocumentFile,
} from '../data/demoDocuments';
import {
  ComputedModelResult,
  FinancialProject,
  PERIODS,
  SourceReference,
  WaterfallStep,
} from '../types/model';
import {
  computeCashFlowWaterfallBridge,
  computeFinancialModel,
  computeQuarterlyCashFlowWaterfall,
  computeTornadoSensitivity,
  formatDeltaRu,
  formatNumberRu,
} from '../engine/calcEngine';
import { formulaToReadableChips } from '../engine/safeFormula';

interface DashboardScenariosViewProps {
  project: FinancialProject;
  activeScenarioId: string;
  onSelectScenario: (id: string) => void;
  computed: ComputedModelResult;
  onOpenUploadModal: () => void;
  onOpenUploadWithDemo?: (doc: DemoDocumentTemplate) => void;
  onUpdateParameter: (paramId: string, newVal: number | number[]) => void;
  onUpdateRevenueFormula?: (revId: string, newFormula: string) => void;
  onUpdateOpexFormula: (opexId: string, newFormula: string) => void;
  onUpdateSourceLink: (
    section: 'parameters' | 'revenue' | 'capex' | 'opex',
    id: string,
    sourceRef: SourceReference | undefined
  ) => void;
  onAddLinkedDriver: (payload: {
    kind: 'opex' | 'capex' | 'revenue';
    name: string;
    formula?: string;
    capexQ2Amount?: number;
    vatRate: number;
    sourceRef?: SourceReference;
  }) => void;
  onOpenDocument: (docId: string, lineNumber?: number) => void;
}

type WaterfallMode = 'quarterly' | 'bridge';
type ShockAmplitude = 10 | 15 | 25;
type MappingFilter = 'revenue' | 'opex' | 'parameters' | 'capex';

const SCENARIO_COLORS = ['#1D4ED8', '#DC2626', '#15803D', '#7C3AED', '#D97706'];

const FORMULA_PRESETS = [
  {
    label: '% от выручки с мин.',
    formula: 'max(revenue * 0.035, 1.2) * inflationFactor',
  },
  {
    label: 'От объема выпуска',
    formula: 'volume * 0.045 * inflationFactor',
  },
  {
    label: 'На линию производства',
    formula: 'lines_count * 0.9 * inflationFactor',
  },
  {
    label: 'Фикс. с инфляцией',
    formula: '1.5 * inflationFactor',
  },
];

export const DashboardScenariosView: React.FC<DashboardScenariosViewProps> = ({
  project,
  activeScenarioId,
  onSelectScenario,
  computed,
  onOpenUploadModal,
  onOpenUploadWithDemo,
  onUpdateParameter,
  onUpdateRevenueFormula,
  onUpdateOpexFormula,
  onUpdateSourceLink,
  onAddLinkedDriver,
  onOpenDocument,
}) => {
  const [waterfallMode, setWaterfallMode] = useState<WaterfallMode>('quarterly');
  const [hoveredStepId, setHoveredStepId] = useState<string | null>(null);
  const [shockPct, setShockPct] = useState<ShockAmplitude>(15);
  const [hoveredDriverId, setHoveredDriverId] = useState<string | null>(null);

  // Document & Driver Link Configurator state
  const [selectedDocId, setSelectedDocId] = useState<string>(
    project.documents[0]?.id ?? ''
  );
  const [selectedLineNumber, setSelectedLineNumber] = useState<number>(1);
  const [mappingTab, setMappingTab] = useState<MappingFilter>('opex');
  const [editingOpexId, setEditingOpexId] = useState<string | null>(null);
  const [opexFormulaDraft, setOpexFormulaDraft] = useState<string>('');
  const [editingRevId, setEditingRevId] = useState<string | null>(null);
  const [revFormulaDraft, setRevFormulaDraft] = useState<string>('');
  const [showCreateDriver, setShowCreateDriver] = useState<boolean>(false);
  const [newDriverKind, setNewDriverKind] = useState<'opex' | 'capex' | 'revenue'>('opex');
  const [newDriverName, setNewDriverName] = useState<string>('');
  const [newDriverFormula, setNewDriverFormula] = useState<string>(
    'max(revenue * 0.03, 1.0) * inflationFactor'
  );
  const [newCapexAmount, setNewCapexAmount] = useState<string>('10');

  const activeDoc =
    project.documents.find((d) => d.id === selectedDocId) ?? project.documents[0] ?? null;
  const activeDocLines = activeDoc?.pages.flatMap((p) =>
    p.lines.map((l) => ({ page: p.pageNumber, ...l }))
  ) ?? [];
  const activeLineObj =
    activeDocLines.find((l) => l.lineNumber === selectedLineNumber) ??
    activeDocLines[0] ??
    null;

  const paramNamesMap = useMemo(() => {
    const m: Record<string, string> = {};
    project.parameters.forEach((p) => {
      m[p.id] = p.name;
    });
    return m;
  }, [project.parameters]);

  // Compute all scenarios against Base for instant toggling & comparison
  const scenarioComparisons = useMemo(() => {
    const baseScen = project.scenarios.find((s) => s.isBase) ?? project.scenarios[0];
    const baseCalc = computeFinancialModel(project, baseScen.id);
    return project.scenarios.map((sc) => {
      const calc = computeFinancialModel(project, sc.id);
      return {
        scenario: sc,
        calc,
        npvDelta: calc.kpis.npv - baseCalc.kpis.npv,
        irrDelta:
          calc.kpis.irr !== null && baseCalc.kpis.irr !== null
            ? calc.kpis.irr - baseCalc.kpis.irr
            : null,
        fcfTotal: calc.freeCashFlow.reduce((a, b) => a + b, 0),
        baseFcfTotal: baseCalc.freeCashFlow.reduce((a, b) => a + b, 0),
        baseNpv: baseCalc.kpis.npv,
      };
    });
  }, [project]);

  const activeScenarioEntry =
    scenarioComparisons.find((s) => s.scenario.id === activeScenarioId) ??
    scenarioComparisons[0];
  const activeScenario = activeScenarioEntry.scenario;

  // Deterministic Waterfall steps (Quarterly Progression or Structural Bridge)
  const waterfallSteps: WaterfallStep[] = useMemo(() => {
    return waterfallMode === 'quarterly'
      ? computeQuarterlyCashFlowWaterfall(computed)
      : computeCashFlowWaterfallBridge(computed);
  }, [computed, waterfallMode]);

  const hoveredStep =
    waterfallSteps.find((s) => s.id === hoveredStepId) ?? null;

  // Deterministic Tornado sensitivity for active scenario & chosen shock amplitude
  const tornadoBars = useMemo(
    () => computeTornadoSensitivity(project, activeScenarioId, shockPct),
    [project, activeScenarioId, shockPct]
  );

  const hoveredDriver =
    tornadoBars.find((b) => b.driverId === hoveredDriverId) ?? tornadoBars[0] ?? null;

  // Waterfall SVG geometry
  const wfGeometry = useMemo(() => {
    const allPoints = waterfallSteps.flatMap((s) => [s.start, s.end, 0]);
    const rawMax = Math.max(...allPoints, 10);
    const rawMin = Math.min(...allPoints, -10);
    const padSpan = (rawMax - rawMin) * 0.16 || 10;
    const maxVal = rawMax + padSpan;
    const minVal = rawMin - padSpan;
    const range = maxVal - minVal || 1;

    const W = 680;
    const H = 290;
    const padL = 54;
    const padR = 18;
    const padT = 26;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const yScale = (v: number) => padT + ((maxVal - v) / range) * plotH;
    const zeroY = yScale(0);
    const colStep = plotW / Math.max(waterfallSteps.length, 1);
    const barW = Math.min(48, Math.max(24, colStep * 0.56));
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(
      (t) => maxVal - t * (maxVal - minVal)
    );

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      maxVal,
      minVal,
      yScale,
      zeroY,
      colStep,
      barW,
      ticks,
    };
  }, [waterfallSteps]);

  // Tornado axis scaling (symmetric around base NPV)
  const tornadoScale = useMemo(() => {
    const deltas = tornadoBars.flatMap((b) => [Math.abs(b.lowDelta), Math.abs(b.highDelta)]);
    const maxDelta = Math.max(...deltas, 5) * 1.12;
    const baseNpv = computed.kpis.npv;
    const zeroDelta = -baseNpv;
    const zeroInRange = Math.abs(zeroDelta) <= maxDelta;
    const zeroPct = 50 + (zeroDelta / maxDelta) * 50;
    return { maxDelta, baseNpv, zeroInRange, zeroPct };
  }, [tornadoBars, computed.kpis.npv]);

  // Multi-Scenario Cumulative CashFlow Overlay geometry
  const scenChart = useMemo(() => {
    const allVals = [0, ...scenarioComparisons.flatMap((s) => s.calc.cumulativeCashFlow)];
    const maxVal = Math.max(...allVals, 10) * 1.14;
    const minVal = Math.min(...allVals, -10) * 1.14;
    const range = maxVal - minVal || 1;
    const W = 640;
    const H = 205;
    const padL = 52;
    const padR = 20;
    const padT = 16;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const yScale = (v: number) => padT + ((maxVal - v) / range) * plotH;
    const xScale = (i: number) => padL + (i / (PERIODS.length - 1)) * plotW;
    return { W, H, padL, padR, padT, padB, maxVal, minVal, yScale, xScale, zeroY: yScale(0) };
  }, [scenarioComparisons]);

  const totalFcf = computed.freeCashFlow.reduce((a, b) => a + b, 0);
  const fcfDelta = totalFcf - activeScenarioEntry.baseFcfTotal;

  // Count how many model entities link to each document
  const linkCountByDoc = useMemo(() => {
    const counts: Record<string, number> = {};
    project.parameters.forEach((p) => {
      if (p.sourceRef) counts[p.sourceRef.docId] = (counts[p.sourceRef.docId] ?? 0) + 1;
    });
    project.capex.forEach((c) => {
      if (c.sourceRef) counts[c.sourceRef.docId] = (counts[c.sourceRef.docId] ?? 0) + 1;
    });
    project.opex.forEach((o) => {
      if (o.sourceRef) counts[o.sourceRef.docId] = (counts[o.sourceRef.docId] ?? 0) + 1;
    });
    return counts;
  }, [project]);

  const buildActiveLineSourceRef = (): SourceReference | undefined => {
    if (!activeDoc || !activeLineObj) return undefined;
    return {
      docId: activeDoc.id,
      docName: activeDoc.name,
      page: activeLineObj.page,
      lineNumber: activeLineObj.lineNumber,
      quote: activeLineObj.text,
    };
  };

  const handleCreateLinkedDriver = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDriverName.trim()) return;
    onAddLinkedDriver({
      kind: newDriverKind,
      name: newDriverName.trim(),
      formula:
        newDriverKind === 'opex' || newDriverKind === 'revenue'
          ? newDriverFormula.trim()
          : undefined,
      capexQ2Amount: newDriverKind === 'capex' ? Number(newCapexAmount) || 0 : undefined,
      vatRate: 20,
      sourceRef: buildActiveLineSourceRef(),
    });
    setNewDriverName('');
    setShowCreateDriver(false);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-white">
      {/* Dynamic Scenario Toggle Bar + Upload Source CTA */}
      <div className="px-6 py-4 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Активный сценарий модели</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{activeScenario.description}</span>
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            Дашборд CashFlow, чувствительности и настройки драйверов
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Interactive Scenario Switcher Buttons */}
          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full"
            role="tablist"
            aria-label="Переключение сценариев проекта"
          >
            {scenarioComparisons.map(({ scenario, calc, npvDelta }, idx) => {
              const isSelected = scenario.id === activeScenarioId;
              const color = SCENARIO_COLORS[idx % SCENARIO_COLORS.length];
              return (
                <button
                  key={scenario.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectScenario(scenario.id)}
                  className={`px-3 py-1.5 rounded-md text-xs transition-all whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span>{scenario.name}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      scenario.isBase
                        ? 'text-slate-400'
                        : npvDelta >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                    }`}
                  >
                    {scenario.isBase
                      ? `${formatNumberRu(calc.kpis.npv, 0)}M`
                      : formatDeltaRu(npvDelta, 0, 'M')}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenUploadModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Загрузить документ</span>
          </button>
        </div>
      </div>

      {/* Main Dashboard Body */}
      <div className="p-6 space-y-6">
        {/* Flat Single-Elevation KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-5 border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-white">
          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">NPV проекта</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-lg font-semibold font-mono tabular-nums ${
                  computed.kpis.npv < 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formatNumberRu(computed.kpis.npv, 1)}
              </span>
              <span className="text-xs text-slate-500">млн ₽</span>
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
              {activeScenario.isBase ? (
                'Базовый ориентир'
              ) : (
                <span
                  className={
                    activeScenarioEntry.npvDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }
                >
                  {formatDeltaRu(activeScenarioEntry.npvDelta, 1, ' млн vs база')}
                </span>
              )}
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">IRR (годовых)</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {computed.kpis.irr !== null
                  ? `${formatNumberRu(computed.kpis.irr, 1)}%`
                  : 'н/д'}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
              {activeScenario.isBase || activeScenarioEntry.irrDelta === null ? (
                'Внутренняя доходность'
              ) : (
                <span
                  className={
                    activeScenarioEntry.irrDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }
                >
                  {formatDeltaRu(activeScenarioEntry.irrDelta, 1, ' п.п. vs база')}
                </span>
              )}
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">Итоговый FCF (8 кв.)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-lg font-semibold font-mono tabular-nums ${
                  totalFcf < 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formatNumberRu(totalFcf, 1)}
              </span>
              <span className="text-xs text-slate-500">млн ₽</span>
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
              {activeScenario.isBase ? (
                'Свободный поток'
              ) : (
                <span className={fcfDelta >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                  {formatDeltaRu(fcfDelta, 1, ' млн vs база')}
                </span>
              )}
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">Срок окупаемости</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {computed.kpis.paybackQuarters !== null
                  ? `${formatNumberRu(computed.kpis.paybackQuarters, 1)} кв.`
                  : '> 8 кв.'}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {computed.kpis.paybackQuarters !== null
                ? `≈ ${formatNumberRu(computed.kpis.paybackQuarters / 4, 1)} года`
                : 'За пределами горизонта'}
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">Пиковый кассовый разрыв</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-lg font-semibold font-mono tabular-nums ${
                  computed.kpis.minCashBalance < 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {formatNumberRu(computed.kpis.minCashBalance, 1)}
              </span>
              <span className="text-xs text-slate-500">млн ₽</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {computed.kpis.minCashQuarter && computed.kpis.minCashBalance < 0
                ? `Минимум в ${computed.kpis.minCashQuarter}`
                : 'Дефицит отсутствует'}
            </div>
          </div>
        </div>

        {/* Row 1: Cash Flow Waterfall Chart + Tornado Sensitivity Analysis */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* WATERFALL CHART (7 cols on XL) */}
          <section className="xl:col-span-7 border border-slate-200 rounded-lg p-5 bg-white flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-blue-700 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Каскадная диаграмма CashFlow (Waterfall)
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {waterfallMode === 'quarterly'
                      ? `Прогрессия свободного денежного потока по кварталам · сценарий «${activeScenario.name}»`
                      : `Факторный мост от выручки с НДС до итогового FCF · сценарий «${activeScenario.name}»`}
                  </p>
                </div>

                {/* Waterfall Mode Toggle */}
                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setWaterfallMode('quarterly');
                      setHoveredStepId(null);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      waterfallMode === 'quarterly'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    По кварталам
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWaterfallMode('bridge');
                      setHoveredStepId(null);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      waterfallMode === 'bridge'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Структура (Bridge)
                  </button>
                </div>
              </div>

              {/* Clean Legend */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 mb-2">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 bg-emerald-600 rounded-xs inline-block" />
                  Приток (+)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 bg-red-600/85 rounded-xs inline-block" />
                  Отток (−)
                </span>
                {waterfallMode === 'bridge' && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-slate-700 rounded-xs inline-block" />
                    Промежуточный итог (OCF)
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 bg-blue-700 rounded-xs inline-block" />
                  Итоговый FCF
                </span>
              </div>

              {/* True Floating-Bar Waterfall SVG */}
              <svg
                viewBox={`0 0 ${wfGeometry.W} ${wfGeometry.H}`}
                className="w-full h-auto overflow-visible select-none"
                role="img"
                aria-label="Каскадная диаграмма денежного потока Waterfall"
              >
                {wfGeometry.ticks.map((tick, idx) => {
                  const y = wfGeometry.yScale(tick);
                  return (
                    <g key={idx}>
                      <line
                        x1={wfGeometry.padL}
                        x2={wfGeometry.W - wfGeometry.padR}
                        y1={y}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={wfGeometry.padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-400 text-[10px] font-mono tabular-nums"
                      >
                        {formatNumberRu(tick, 0)}
                      </text>
                    </g>
                  );
                })}

                <line
                  x1={wfGeometry.padL}
                  x2={wfGeometry.W - wfGeometry.padR}
                  y1={wfGeometry.zeroY}
                  y2={wfGeometry.zeroY}
                  stroke="#64748B"
                  strokeWidth={1.25}
                />

                {/* Dashed step connectors */}
                {waterfallSteps.map((step, i) => {
                  if (i >= waterfallSteps.length - 1) return null;
                  const nextStep = waterfallSteps[i + 1];
                  const x1 =
                    wfGeometry.padL +
                    wfGeometry.colStep * i +
                    wfGeometry.colStep / 2 +
                    wfGeometry.barW / 2;
                  const x2 =
                    wfGeometry.padL +
                    wfGeometry.colStep * (i + 1) +
                    wfGeometry.colStep / 2 -
                    wfGeometry.barW / 2;
                  const yLevel = wfGeometry.yScale(
                    nextStep.kind === 'total' || nextStep.kind === 'subtotal'
                      ? step.end
                      : nextStep.start
                  );

                  return (
                    <line
                      key={`conn_${step.id}`}
                      x1={x1}
                      x2={x2}
                      y1={yLevel}
                      y2={yLevel}
                      stroke="#94A3B8"
                      strokeWidth={1}
                      strokeDasharray="3 2"
                    />
                  );
                })}

                {/* Floating Waterfall Bars */}
                {waterfallSteps.map((step, i) => {
                  const cx =
                    wfGeometry.padL + wfGeometry.colStep * i + wfGeometry.colStep / 2;
                  const bx = cx - wfGeometry.barW / 2;
                  const yStart = wfGeometry.yScale(step.start);
                  const yEnd = wfGeometry.yScale(step.end);
                  const barTop = Math.min(yStart, yEnd);
                  const barH = Math.max(2.5, Math.abs(yEnd - yStart));
                  const isHovered = hoveredStepId === step.id;

                  const fill =
                    step.kind === 'total'
                      ? step.value < 0
                        ? '#B91C1C'
                        : '#1D4ED8'
                      : step.kind === 'subtotal'
                        ? '#334155'
                        : step.kind === 'positive'
                          ? '#16A34A'
                          : '#DC2626';

                  const isAbove = step.value >= 0;
                  const labelY = isAbove ? barTop - 6 : barTop + barH + 12;

                  const formattedVal =
                    step.kind === 'total' || step.kind === 'subtotal'
                      ? formatNumberRu(step.value, 1)
                      : formatDeltaRu(step.value, 1);

                  return (
                    <g
                      key={step.id}
                      onMouseEnter={() => setHoveredStepId(step.id)}
                      onMouseLeave={() => setHoveredStepId(null)}
                      className="cursor-pointer"
                    >
                      {isHovered && (
                        <rect
                          x={wfGeometry.padL + wfGeometry.colStep * i + 2}
                          y={wfGeometry.padT - 8}
                          width={wfGeometry.colStep - 4}
                          height={wfGeometry.plotH + 14}
                          fill="#F1F5F9"
                          rx={4}
                        />
                      )}

                      <rect
                        x={bx}
                        y={barTop}
                        width={wfGeometry.barW}
                        height={barH}
                        fill={fill}
                        opacity={isHovered ? 1 : 0.88}
                        rx={2}
                      />

                      <text
                        x={cx}
                        y={labelY}
                        textAnchor="middle"
                        className={`text-[10px] font-mono tabular-nums ${
                          step.kind === 'total' || isHovered
                            ? 'fill-slate-900 font-semibold'
                            : 'fill-slate-600'
                        }`}
                      >
                        {formattedVal}
                      </text>

                      <text
                        x={cx}
                        y={wfGeometry.H - 12}
                        textAnchor="middle"
                        className={`text-[10px] ${
                          step.kind === 'total' || step.kind === 'subtotal' || isHovered
                            ? 'fill-slate-900 font-semibold'
                            : 'fill-slate-500'
                        }`}
                      >
                        {step.shortLabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs min-h-[28px]">
              {hoveredStep ? (
                <>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {hoveredStep.label}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500">{hoveredStep.detail}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span
                      className={
                        hoveredStep.value < 0
                          ? 'text-red-700 font-semibold'
                          : 'text-emerald-700 font-semibold'
                      }
                    >
                      Шаг: {formatDeltaRu(hoveredStep.value, 1, ' млн ₽')}
                    </span>
                    <span className="text-slate-600">
                      Итого на шаге: {formatNumberRu(hoveredStep.end, 1)} млн ₽
                    </span>
                  </div>
                </>
              ) : (
                <span className="text-slate-400">
                  Наведите на столбец диаграммы для просмотра вклада шага и накопленного остатка
                </span>
              )}
            </div>
          </section>

          {/* TORNADO SENSITIVITY CHART (5 cols on XL) */}
          <section className="xl:col-span-5 border border-slate-200 rounded-lg p-5 bg-white flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <SlidersHorizontal className="w-4 h-4 text-slate-700 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Диаграмма Торнадо (чувствительность NPV)
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Опорный NPV:{' '}
                    <span className="font-mono tabular-nums font-medium text-slate-800">
                      {formatNumberRu(computed.kpis.npv, 1)} млн ₽
                    </span>{' '}
                    · ранжирование по размаху
                  </p>
                </div>

                {/* Dynamic Shock Amplitude Switcher */}
                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md shrink-0">
                  {([10, 15, 25] as ShockAmplitude[]).map((amp) => (
                    <button
                      key={amp}
                      type="button"
                      onClick={() => setShockPct(amp)}
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded transition-colors cursor-pointer ${
                        shockPct === amp
                          ? 'bg-white text-slate-900 font-semibold shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ±{amp}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500 mb-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-red-600/85 rounded-xs inline-block" />
                    Ухудшение фактора
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-emerald-600/85 rounded-xs inline-block" />
                    Улучшение фактора
                  </span>
                </div>
                {tornadoScale.zeroInRange && (
                  <span className="text-[10px] text-amber-700 font-medium">
                    Пунктир: NPV = 0
                  </span>
                )}
              </div>

              <div className="relative space-y-3 pt-1">
                {tornadoBars.map((bar) => {
                  const negDelta = Math.min(bar.lowDelta, bar.highDelta, 0);
                  const posDelta = Math.max(bar.lowDelta, bar.highDelta, 0);
                  const negPct = Math.min(
                    100,
                    (Math.abs(negDelta) / tornadoScale.maxDelta) * 100
                  );
                  const posPct = Math.min(
                    100,
                    (Math.abs(posDelta) / tornadoScale.maxDelta) * 100
                  );
                  const isActive = hoveredDriver?.driverId === bar.driverId;

                  return (
                    <div
                      key={bar.driverId}
                      onMouseEnter={() => setHoveredDriverId(bar.driverId)}
                      onClick={() => setHoveredDriverId(bar.driverId)}
                      className={`space-y-1 p-1.5 -mx-1.5 rounded-md transition-colors cursor-pointer ${
                        isActive ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-slate-800 truncate">
                          {bar.driverName}{' '}
                          <span className="text-slate-400 font-normal font-mono text-[11px]">
                            ({bar.deltaLabel})
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] shrink-0">
                          <span className="text-red-700">{formatDeltaRu(negDelta, 1)}</span>
                          <span className="text-slate-300 mx-1">/</span>
                          <span className="text-emerald-700">
                            {formatDeltaRu(posDelta, 1)}
                          </span>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 h-5 bg-slate-50 border border-slate-200/80 rounded-xs overflow-hidden relative">
                        {tornadoScale.zeroInRange && (
                          <div
                            style={{ left: `${tornadoScale.zeroPct}%` }}
                            className="absolute top-0 bottom-0 border-l border-dashed border-amber-600/90 z-10 pointer-events-none"
                            title="Граница NPV = 0 млн ₽"
                          />
                        )}
                        <div className="flex justify-end items-center border-r border-slate-400">
                          <div
                            style={{ width: `${negPct}%` }}
                            className={`h-3.5 rounded-l-xs transition-all duration-200 ${
                              isActive ? 'bg-red-700' : 'bg-red-600/80'
                            }`}
                          />
                        </div>
                        <div className="flex justify-start items-center">
                          <div
                            style={{ width: `${posPct}%` }}
                            className={`h-3.5 rounded-r-xs transition-all duration-200 ${
                              isActive ? 'bg-emerald-700' : 'bg-emerald-600/85'
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {hoveredDriver && (
              <div className="mt-4 pt-3 border-t border-slate-100 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    {hoveredDriver.driverName}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                    Размах: {formatNumberRu(hoveredDriver.spread, 1)} млн ₽
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px] font-mono tabular-nums">
                  <div className="text-red-700">
                    Стресс ({hoveredDriver.lowParamLabel}) → NPV{' '}
                    {formatNumberRu(hoveredDriver.lowNpv, 1)}
                  </div>
                  <div className="text-emerald-700 text-right">
                    Апсайд ({hoveredDriver.highParamLabel}) → NPV{' '}
                    {formatNumberRu(hoveredDriver.highNpv, 1)}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Row 2: DOCUMENT UPLOAD & INTERACTIVE LINK / DRIVER CONFIGURATOR */}
        <section className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-blue-700 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Исходные документы, связи и настройка драйверов
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Загружайте сметы/КП, привязывайте конкретные строки документов к статьям и настраивайте формулы драйверов — графики выше пересчитываются мгновенно
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateDriver((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Новый драйвер из строки</span>
              </button>
              <button
                type="button"
                onClick={onOpenUploadModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Загрузить смету / КП</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200">
            {/* Left Column (5 cols): Source Documents + Clickable Lines to Bind */}
            <div className="xl:col-span-5 p-4 space-y-3 bg-slate-50/40">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">
                  1. Выберите документ и строку-основание
                </span>
                {activeDoc && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDocument(activeDoc.id, activeLineObj?.lineNumber)
                    }
                    title="Открыть полный текст документа и связанные статьи в правой панели «Инспектор»"
                    className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-white hover:bg-blue-50 border border-blue-200 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Открыть в Инспекторе →
                  </button>
                )}
              </div>

              {/* Document Selector List or Empty Blank Project Starter */}
              {project.documents.length === 0 ? (
                <div className="p-4 rounded-md border border-dashed border-slate-300 bg-white space-y-3">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-slate-800">
                      В проекте пока нет исходных документов
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Загрузите собственное ТЭО / смету или выберите готовый демо-документ — агент заполнит параметры, CAPEX и OPEX, а графики пересчитаются автоматически.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    {DEMO_DOCUMENTS.map((demo) => (
                      <div
                        key={demo.id}
                        className="px-2.5 py-2 rounded border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-slate-800 truncate">
                            {demo.title}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {demo.fileName}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => downloadDemoDocumentFile(demo)}
                            title={`Скачать ${demo.fileName}`}
                            className="p-1 text-slate-500 hover:text-slate-900 bg-white border border-slate-200 rounded transition-colors cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenUploadWithDemo
                                ? onOpenUploadWithDemo(demo)
                                : onOpenUploadModal()
                            }
                            className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-white hover:bg-blue-50 border border-blue-200 rounded transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Загрузить
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  {project.documents.map((doc) => {
                    const isSel = doc.id === activeDoc?.id;
                    const count = linkCountByDoc[doc.id] ?? 0;
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setSelectedDocId(doc.id);
                          setSelectedLineNumber(1);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          isSel
                            ? 'bg-white border-blue-500 text-slate-900 font-semibold shadow-2xs'
                            : 'bg-white/60 border-slate-200/80 text-slate-700 hover:bg-white'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{doc.name}</span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {count} связ.
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Active Document Lines for Direct Binding */}
              {activeDoc && (
                <div className="border border-slate-200 rounded-md bg-white overflow-hidden">
                  <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600 flex items-center justify-between">
                    <span>Строки документа «{activeDoc.name}»</span>
                    <span className="text-slate-400">клик — выбрать для привязки</span>
                  </div>
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 font-mono text-[11px]">
                    {activeDocLines.map((line) => {
                      const isPicked = line.lineNumber === activeLineObj?.lineNumber;
                      return (
                        <button
                          key={`${line.page}_${line.lineNumber}`}
                          type="button"
                          onClick={() => setSelectedLineNumber(line.lineNumber)}
                          className={`w-full text-left px-3 py-1.5 transition-colors flex items-start gap-2 cursor-pointer ${
                            isPicked
                              ? 'bg-amber-100/80 text-slate-950 font-medium'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-slate-400 shrink-0 w-5">
                            #{line.lineNumber}
                          </span>
                          <span className="leading-snug">{line.text}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column (7 cols): Interactive Driver & Link Configurator */}
            <div className="xl:col-span-7 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  2. Настройте драйверы и привяжите к выбранной строке
                  {activeLineObj ? ` (#${activeLineObj.lineNumber})` : ''}
                </span>

                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                  {(
                    [
                      ['revenue', `Выручка (${(project.revenueStreams ?? []).length})`],
                      ['opex', `OPEX (${project.opex.length})`],
                      ['parameters', `Параметры (${project.parameters.length})`],
                      ['capex', `CAPEX (${project.capex.length})`],
                    ] as Array<[MappingFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMappingTab(key)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        mappingTab === key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Inline Create Linked Driver Form */}
              {showCreateDriver && (
                <form
                  onSubmit={handleCreateLinkedDriver}
                  className="p-3.5 bg-blue-50/50 border border-blue-200 rounded-lg space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">
                      Создать драйвер с привязкой к «{activeDoc?.name ?? 'модели'}»
                      {activeLineObj ? ` (строка #${activeLineObj.lineNumber})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCreateDriver(false)}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                    <select
                      value={newDriverKind}
                      onChange={(e) =>
                        setNewDriverKind(e.target.value as 'opex' | 'capex' | 'revenue')
                      }
                      className="md:col-span-3 px-2 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none"
                    >
                      <option value="opex">OPEX (формула)</option>
                      <option value="revenue">Выручка (формула)</option>
                      <option value="capex">CAPEX (инвестиция)</option>
                    </select>
                    <input
                      type="text"
                      value={newDriverName}
                      onChange={(e) => setNewDriverName(e.target.value)}
                      placeholder="Название статьи (например, Реализация заготовки или Шихта)"
                      className="md:col-span-9 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                      required
                    />
                  </div>

                  {newDriverKind === 'opex' || newDriverKind === 'revenue' ? (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        value={newDriverFormula}
                        onChange={(e) => setNewDriverFormula(e.target.value)}
                        placeholder="DSL формула, напр.: volume * billet_price_kt * inflationFactor"
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-500">Шаблоны:</span>
                        {FORMULA_PRESETS.map((pr) => (
                          <button
                            key={pr.label}
                            type="button"
                            onClick={() => setNewDriverFormula(pr.formula)}
                            className="px-2 py-0.5 text-[11px] text-blue-700 bg-white hover:bg-blue-50 border border-blue-200 rounded cursor-pointer"
                          >
                            {pr.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-600">Сумма в Q2 2026 (млн ₽ без НДС):</span>
                      <input
                        type="number"
                        step="0.5"
                        value={newCapexAmount}
                        onChange={(e) => setNewCapexAmount(e.target.value)}
                        className="w-28 px-2 py-1 text-xs font-mono text-right bg-white border border-slate-200 rounded focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Добавить и пересчитать</span>
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 0: FORMULA-DRIVEN REVENUE STREAMS */}
              {mappingTab === 'revenue' && (
                <div className="divide-y divide-slate-200/80 border border-slate-200 rounded-md max-h-[300px] overflow-y-auto">
                  {(project.revenueStreams ?? []).length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      Потоки выручки пока не заданы. Загрузите ТЭО проекта или добавьте поток выручки кнопкой «Новый драйвер из строки».
                    </div>
                  ) : (
                    (project.revenueStreams ?? []).map((rs) => {
                      const isEditing = editingRevId === rs.id;
                      const tot = (computed.revenueByStream[rs.id] ?? []).reduce(
                        (a, b) => a + b,
                        0
                      );
                      const isLinkedToActiveDoc = rs.sourceRef?.docId === activeDoc?.id;
                      const chips = formulaToReadableChips(rs.formula, paramNamesMap);

                      return (
                        <div key={rs.id} className="p-3 hover:bg-slate-50/70 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {rs.name}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                                <span>НДС {rs.vatRate}%</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-indigo-700 font-medium">
                                  {formatNumberRu(tot, 1)} млн ₽ / 8 кв.
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {activeDoc && activeLineObj && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateSourceLink(
                                      'revenue',
                                      rs.id,
                                      buildActiveLineSourceRef()
                                    )
                                  }
                                  className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                                    isLinkedToActiveDoc &&
                                    rs.sourceRef?.lineNumber === activeLineObj.lineNumber
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-medium'
                                      : 'bg-white border-slate-200 text-slate-700 hover:border-blue-400 hover:text-blue-700'
                                  }`}
                                >
                                  {isLinkedToActiveDoc &&
                                  rs.sourceRef?.lineNumber === activeLineObj.lineNumber
                                    ? `Привязано к #${activeLineObj.lineNumber}`
                                    : `Привязать к #${activeLineObj.lineNumber}`}
                                </button>
                              )}

                              {onUpdateRevenueFormula && !isEditing && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRevId(rs.id);
                                    setRevFormulaDraft(rs.formula);
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Формула
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditing && onUpdateRevenueFormula ? (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                value={revFormulaDraft}
                                onChange={(e) => setRevFormulaDraft(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono text-indigo-900 bg-white border border-indigo-400 rounded focus:outline-none"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingRevId(null)}
                                  className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  Отмена
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateRevenueFormula(rs.id, revFormulaDraft);
                                    setEditingRevId(null);
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded cursor-pointer"
                                >
                                  Применить
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1 text-[11px]">
                              <span className="text-slate-400 font-mono mr-0.5">=</span>
                              {chips.map((c, idx) => (
                                <span
                                  key={idx}
                                  className={
                                    c.kind === 'var'
                                      ? 'px-1.5 py-0.5 bg-indigo-50 text-indigo-800 rounded font-medium'
                                      : c.kind === 'fn'
                                        ? 'text-slate-700 font-semibold font-mono'
                                        : 'text-slate-600 font-mono'
                                  }
                                >
                                  {c.label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB A: OPEX FORMULA DRIVERS & DOCUMENT LINKS */}
              {mappingTab === 'opex' && (
                <div className="divide-y divide-slate-200/80 border border-slate-200 rounded-md max-h-[300px] overflow-y-auto">
                  {project.opex.map((item) => {
                    const isEditing = editingOpexId === item.id;
                    const tot = (computed.opexByItem[item.id] ?? []).reduce((a, b) => a + b, 0);
                    const isLinkedToActiveDoc = item.sourceRef?.docId === activeDoc?.id;
                    const chips = formulaToReadableChips(item.formula, paramNamesMap);

                    return (
                      <div key={item.id} className="p-3 hover:bg-slate-50/70 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                              <span>{item.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-slate-700">
                                {formatNumberRu(tot, 1)} млн ₽ / 8 кв.
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {item.sourceRef ? (
                              <span
                                className={`text-[11px] truncate max-w-[170px] ${
                                  isLinkedToActiveDoc
                                    ? 'text-blue-700 font-medium'
                                    : 'text-slate-500'
                                }`}
                                title={item.sourceRef.quote}
                              >
                                {item.sourceRef.docName} · #{item.sourceRef.lineNumber}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">Без источника</span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSourceLink('opex', item.id, buildActiveLineSourceRef())
                              }
                              title="Привязать к выбранной строке документа слева"
                              className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded cursor-pointer whitespace-nowrap"
                            >
                              Привязать #{activeLineObj?.lineNumber ?? 1}
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={opexFormulaDraft}
                                onChange={(e) => setOpexFormulaDraft(e.target.value)}
                                className="flex-1 px-2 py-1 text-xs font-mono bg-white border border-blue-400 rounded focus:outline-none"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    onUpdateOpexFormula(item.id, opexFormulaDraft);
                                    setEditingOpexId(null);
                                  }
                                  if (e.key === 'Escape') setEditingOpexId(null);
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateOpexFormula(item.id, opexFormulaDraft);
                                  setEditingOpexId(null);
                                }}
                                className="p-1 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingOpexId(null)}
                                className="p-1 text-slate-500 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 text-[11px]">
                              {FORMULA_PRESETS.map((pr) => (
                                <button
                                  key={pr.label}
                                  type="button"
                                  onClick={() => setOpexFormulaDraft(pr.formula)}
                                  className="px-1.5 py-0.5 text-[10px] text-slate-600 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 rounded cursor-pointer"
                                >
                                  {pr.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOpexId(item.id);
                              setOpexFormulaDraft(item.formula);
                            }}
                            className="w-full text-left flex flex-wrap items-center gap-1 px-2 py-1 bg-slate-50 hover:bg-blue-50/40 border border-slate-200/70 rounded cursor-text"
                            title="Нажмите для настройки формулы драйвера"
                          >
                            <span className="text-[11px] font-mono text-slate-400">=</span>
                            {chips.map((c, idx) =>
                              c.kind === 'var' ? (
                                <span
                                  key={idx}
                                  className="px-1.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/80 rounded-xs"
                                >
                                  {c.label}
                                </span>
                              ) : (
                                <span key={idx} className="text-[11px] font-mono text-slate-600">
                                  {c.label}
                                </span>
                              )
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* TAB B: PARAMETERS INLINE TUNING & DOCUMENT LINKS */}
              {mappingTab === 'parameters' && (
                <div className="divide-y divide-slate-200/80 border border-slate-200 rounded-md max-h-[300px] overflow-y-auto">
                  {project.parameters
                    .filter((p) => !Array.isArray(p.value))
                    .map((param) => {
                      const val = param.value as number;
                      return (
                        <div
                          key={param.id}
                          className="px-3 py-2 flex items-center justify-between gap-3 hover:bg-slate-50/80"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 truncate">
                              {param.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {param.sourceRef
                                ? `${param.sourceRef.docName} · строка #${param.sourceRef.lineNumber}`
                                : 'Ручной ввод без документа'}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="any"
                                value={val}
                                onChange={(e) => {
                                  const num = parseFloat(e.target.value);
                                  if (Number.isFinite(num)) {
                                    onUpdateParameter(param.id, num);
                                  }
                                }}
                                className="w-24 px-2 py-1 text-xs font-mono tabular-nums text-right text-blue-700 font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                              />
                              <span className="text-[11px] text-slate-400 w-14 truncate">
                                {param.unit}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSourceLink(
                                  'parameters',
                                  param.id,
                                  buildActiveLineSourceRef()
                                )
                              }
                              className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded cursor-pointer whitespace-nowrap"
                            >
                              Привязать #{activeLineObj?.lineNumber ?? 1}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}

              {/* TAB C: CAPEX DOCUMENT LINKS */}
              {mappingTab === 'capex' && (
                <div className="divide-y divide-slate-200/80 border border-slate-200 rounded-md max-h-[300px] overflow-y-auto">
                  {project.capex.map((item) => {
                    const tot = (computed.capexByItem[item.id] ?? item.schedule).reduce(
                      (a, b) => a + b,
                      0
                    );
                    return (
                      <div
                        key={item.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                            <span>{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-700">
                              {formatNumberRu(tot, 1)} млн ₽
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {item.sourceRef
                                ? `${item.sourceRef.docName} #${item.sourceRef.lineNumber}`
                                : 'Без привязки'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSourceLink('capex', item.id, buildActiveLineSourceRef())
                          }
                          className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Привязать #{activeLineObj?.lineNumber ?? 1}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Row 3: Scenario Comparison Matrix + Multi-Scenario Cumulative CashFlow Overlay */}
        <section className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Матрица сценариев и траектория накопленного CashFlow
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Кликните на строку сценария для мгновенного пересчёта Waterfall и Торнадо
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200">
            <div className="xl:col-span-7 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr className="h-9">
                    <th className="text-left px-4 font-semibold text-slate-600">Сценарий</th>
                    <th className="text-right px-3 font-semibold text-slate-600">NPV, млн ₽</th>
                    <th className="text-right px-3 font-semibold text-slate-600">Δ NPV</th>
                    <th className="text-right px-3 font-semibold text-slate-600">IRR</th>
                    <th className="text-right px-3 font-semibold text-slate-600">Окупаемость</th>
                    <th className="text-right px-4 font-semibold text-slate-600">Мин. остаток</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {scenarioComparisons.map(({ scenario, calc, npvDelta }, idx) => {
                    const isActive = scenario.id === activeScenarioId;
                    const color = SCENARIO_COLORS[idx % SCENARIO_COLORS.length];
                    return (
                      <tr
                        key={scenario.id}
                        onClick={() => onSelectScenario(scenario.id)}
                        className={`h-11 cursor-pointer transition-colors ${
                          isActive ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: color }}
                            />
                            <div>
                              <div className="font-semibold text-slate-900">{scenario.name}</div>
                              <div className="text-[11px] text-slate-500 line-clamp-1">
                                {scenario.description}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td
                          className={`px-3 text-right font-mono tabular-nums font-semibold ${
                            calc.kpis.npv < 0 ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {formatNumberRu(calc.kpis.npv, 1)}
                        </td>
                        <td
                          className={`px-3 text-right font-mono tabular-nums ${
                            scenario.isBase
                              ? 'text-slate-400'
                              : npvDelta >= 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                          }`}
                        >
                          {scenario.isBase ? 'база' : formatDeltaRu(npvDelta, 1)}
                        </td>
                        <td className="px-3 text-right font-mono tabular-nums text-slate-800">
                          {calc.kpis.irr !== null
                            ? `${formatNumberRu(calc.kpis.irr, 1)}%`
                            : 'н/д'}
                        </td>
                        <td className="px-3 text-right font-mono tabular-nums text-slate-700">
                          {calc.kpis.paybackQuarters !== null
                            ? `${formatNumberRu(calc.kpis.paybackQuarters, 1)} кв.`
                            : '> 8 кв.'}
                        </td>
                        <td
                          className={`px-4 text-right font-mono tabular-nums ${
                            calc.kpis.minCashBalance < 0 ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatNumberRu(calc.kpis.minCashBalance, 1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="xl:col-span-5 p-4">
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Накопленный CashFlow по сценариям (млн ₽)
              </div>
              <svg viewBox={`0 0 ${scenChart.W} ${scenChart.H}`} className="w-full h-auto">
                <line
                  x1={scenChart.padL}
                  x2={scenChart.W - scenChart.padR}
                  y1={scenChart.zeroY}
                  y2={scenChart.zeroY}
                  stroke="#64748B"
                  strokeWidth={1}
                />
                {[0, 0.5, 1].map((t) => {
                  const v = scenChart.maxVal - t * (scenChart.maxVal - scenChart.minVal);
                  const y = scenChart.yScale(v);
                  return (
                    <g key={t}>
                      <line
                        x1={scenChart.padL}
                        x2={scenChart.W - scenChart.padR}
                        y1={y}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={scenChart.padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-400 text-[10px] font-mono"
                      >
                        {formatNumberRu(v, 0)}
                      </text>
                    </g>
                  );
                })}

                {scenarioComparisons.map(({ scenario, calc }, idx) => {
                  const color = SCENARIO_COLORS[idx % SCENARIO_COLORS.length];
                  const pts = calc.cumulativeCashFlow
                    .map((v, i) => `${scenChart.xScale(i)},${scenChart.yScale(v)}`)
                    .join(' ');
                  const isAct = scenario.id === activeScenarioId;
                  return (
                    <g key={scenario.id}>
                      <polyline
                        fill="none"
                        stroke={color}
                        strokeWidth={isAct ? 2.8 : 1.6}
                        strokeDasharray={isAct ? undefined : '5 3'}
                        opacity={isAct ? 1 : 0.65}
                        points={pts}
                      />
                      {isAct &&
                        calc.cumulativeCashFlow.map((v, i) => (
                          <circle
                            key={i}
                            cx={scenChart.xScale(i)}
                            cy={scenChart.yScale(v)}
                            r={3}
                            fill={v < 0 ? '#DC2626' : color}
                            stroke="#FFFFFF"
                            strokeWidth={1.25}
                          />
                        ))}
                    </g>
                  );
                })}

                {PERIODS.map((p, i) => (
                  <text
                    key={p}
                    x={scenChart.xScale(i)}
                    y={scenChart.H - 8}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {p.replace('20', "'")}
                  </text>
                ))}
              </svg>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
