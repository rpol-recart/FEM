import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Check,
  X,
  Plus,
  Search,
  FunctionSquare,
  AlertTriangle,
} from 'lucide-react';
import {
  AuditFinding,
  CellOrigin,
  ComputedModelResult,
  FinancialProject,
  PERIODS,
  ProposedChange,
  SelectedCellInfo,
  SourceReference,
} from '../types/model';
import { formatNumberRu } from '../engine/calcEngine';
import {
  extractFormulaIdentifiers,
  transliterateToParamId,
} from '../engine/safeFormula';
import { buildDiffPreviewDetail, formatImpactBadges } from '../utils/diffSummary';
import {
  ReadableFormula,
  VisualFormulaEditor,
  buildParamNamesMap,
  buildParamMetaMap,
} from './FormulaDisplay';
import { NavSectionKey } from './LeftNavigation';

interface FinancialGridProps {
  project: FinancialProject;
  previewProject: FinancialProject;
  computed: ComputedModelResult;
  previewComputed: ComputedModelResult;
  activeSection: NavSectionKey;
  focusedRow?: {
    section: 'parameters' | 'capex' | 'opex' | 'cashflow';
    rowId?: string;
    seq: number;
  } | null;
  selectedCell: SelectedCellInfo | null;
  onSelectCell: (info: SelectedCellInfo) => void;
  onOpenSourceRef: (ref: SourceReference) => void;
  onUpdateParameter: (paramId: string, newVal: number | number[]) => void;
  onUpdateCapexCell: (capexId: string, qIdx: number, newVal: number) => void;
  onUpdateOpexFormula: (opexId: string, newFormula: string) => void;
  onApproveAiOrigin: (section: 'parameters' | 'capex' | 'opex', id: string) => void;
  onAddManualParameter?: (param: { id: string; name: string; unit: string; value: number }) => void;
  onAddManualCapex: (name: string) => void;
  onAddManualOpex: (name: string, formula: string) => void;
  pendingChanges: ProposedChange[];
  onAcceptDiff: (diffId: string) => void;
  onRejectDiff: (diffId: string) => void;
  onAcceptAllDiffs: () => void;
  onRejectAllDiffs: () => void;
  auditFindings: AuditFinding[];
  activeScenarioId: string;
  onOpenInspector?: () => void;
}

interface EditingCellState {
  section: 'parameters' | 'capex';
  rowId: string;
  qIdx: number | null;
  draft: string;
}

export const FinancialGrid: React.FC<FinancialGridProps> = ({
  project,
  previewProject,
  computed,
  previewComputed,
  activeSection,
  focusedRow,
  selectedCell,
  onSelectCell,
  onOpenSourceRef,
  onUpdateParameter,
  onUpdateCapexCell,
  onUpdateOpexFormula,
  onApproveAiOrigin,
  onAddManualParameter,
  onAddManualCapex,
  onAddManualOpex,
  pendingChanges,
  onAcceptDiff,
  onRejectDiff,
  onAcceptAllDiffs,
  onRejectAllDiffs,
  auditFindings,
  activeScenarioId,
  onOpenInspector,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<EditingCellState | null>(null);
  const [editingFormula, setEditingFormula] = useState<string | null>(null);
  const [addingKind, setAddingKind] = useState<'param' | 'capex' | 'opex' | null>(null);
  const [newRowName, setNewRowName] = useState('');
  const [newParamUnit, setNewParamUnit] = useState('т');
  const [newParamValue, setNewParamValue] = useState('100');
  const [newRowFormula, setNewRowFormula] = useState('revenue * 0.02 * inflationFactor');
  const [selectedValues, setSelectedValues] = useState<number[]>([]);
  const [diffDetailsOpen, setDiffDetailsOpen] = useState<boolean>(true);
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  const activePending = useMemo(
    () => pendingChanges.filter((c) => c.status === 'pending'),
    [pendingChanges]
  );
  const hasDiff = activePending.length > 0;
  const isBaseScenario =
    (project.scenarios.find((s) => s.id === activeScenarioId)?.isBase ?? true) === true;

  useEffect(() => {
    if (editing && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editing]);

  // Scroll & highlight exact row when user clicks "Показать в таблице"
  useEffect(() => {
    if (!focusedRow) return;
    setCollapsed((prev) => ({ ...prev, [focusedRow.section]: false }));
    setSearchQuery('');

    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    const scrollTimer = setTimeout(() => {
      const container = gridContainerRef.current;
      if (!container) return;

      const targetId = focusedRow.rowId;
      let targetEl: HTMLElement | null = null;
      if (targetId) {
        const rows = container.querySelectorAll<HTMLElement>('tr[data-row-id]');
        for (const row of rows) {
          if (row.dataset.rowId === targetId) {
            targetEl = row;
            break;
          }
        }
      }
      if (!targetEl) {
        targetEl = container.querySelector<HTMLElement>(
          `tr[data-section-id="${focusedRow.section}"]`
        );
      }

      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      if (targetId) {
        setHighlightedRowId(targetId);
        clearTimer = setTimeout(() => {
          setHighlightedRowId((curr) => (curr === targetId ? null : curr));
        }, 2800);

        // Also select Q1 cell of the focused row so Formula Bar / Inspector sync immediately
        const activeProj = hasDiff ? previewProject : project;
        const activeComp = hasDiff ? previewComputed : computed;
        if (focusedRow.section === 'parameters') {
          const p = activeProj.parameters.find((x) => x.id === targetId);
          if (p) {
            const val = Array.isArray(p.value) ? p.value[0] ?? 0 : p.value;
            onSelectCell({
              section: 'parameters',
              rowId: p.id,
              rowName: p.name,
              quarterIndex: 0,
              value: val,
              origin: p.origin,
              unit: p.unit,
              sourceRef: p.sourceRef,
            });
          }
        } else if (focusedRow.section === 'opex') {
          const o = activeProj.opex.find((x) => x.id === targetId);
          if (o) {
            onSelectCell({
              section: 'opex',
              rowId: o.id,
              rowName: o.name,
              quarterIndex: 0,
              value: activeComp.opexByItem[o.id]?.[0] ?? 0,
              origin: o.origin,
              formula: o.formula,
              unit: 'млн ₽',
              sourceRef: o.sourceRef,
              upstreamIds: extractFormulaIdentifiers(o.formula),
            });
          }
        } else if (focusedRow.section === 'capex') {
          const c = activeProj.capex.find((x) => x.id === targetId);
          if (c) {
            onSelectCell({
              section: 'capex',
              rowId: c.id,
              rowName: c.name,
              quarterIndex: 0,
              value: activeComp.capexByItem[c.id]?.[0] ?? c.schedule[0] ?? 0,
              origin: c.origin,
              unit: 'млн ₽',
              sourceRef: c.sourceRef,
            });
          }
        }
      }
    }, 50);

    return () => {
      clearTimeout(scrollTimer);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [focusedRow?.seq]);

  // Map param ID -> Russian Name & tooltip metadata for readable formula chips
  const paramNamesMap = useMemo(
    () => buildParamNamesMap(previewProject, pendingChanges),
    [previewProject, pendingChanges]
  );

  const paramMetaMap = useMemo(
    () =>
      buildParamMetaMap(
        previewProject,
        hasDiff ? previewComputed : computed,
        selectedCell?.quarterIndex ?? 0
      ),
    [previewProject, hasDiff, previewComputed, computed, selectedCell?.quarterIndex]
  );

  // Map row ID -> highest audit finding severity
  const auditByRow = useMemo(() => {
    const map: Record<string, AuditFinding> = {};
    for (const f of auditFindings) {
      if (!f.targetId) continue;
      const existing = map[f.targetId];
      if (!existing || (f.severity === 'error' && existing.severity !== 'error')) {
        map[f.targetId] = f;
      }
    }
    return map;
  }, [auditFindings]);

  // Helper to locate a pending diff targeting a specific row
  const findRowDiff = (
    section: 'parameters' | 'capex' | 'opex',
    rowId: string
  ): ProposedChange | undefined => {
    return activePending.find((d) => {
      if (d.targetId === rowId) return true;
      if (section === 'parameters' && d.type === 'add_parameter' && d.newParameter?.id === rowId)
        return true;
      if (section === 'capex' && d.type === 'add_capex' && d.newCapexItem?.id === rowId)
        return true;
      if (section === 'opex' && d.type === 'add_opex' && d.newOpexItem?.id === rowId)
        return true;
      if (
        section === 'capex' &&
        (d.type === 'shift_capex_quarters' || d.type === 'scale_capex_percent') &&
        (!d.targetId || d.targetId === rowId)
      ) {
        return true;
      }
      if (section === 'parameters' && rowId === 'ramp_up' && d.type === 'shift_capex_quarters') {
        return true;
      }
      return false;
    });
  };

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const getCellTextColor = (origin: CellOrigin, val: number) => {
    if (val < -0.005) return 'text-red-700';
    if (origin === 'input') return 'text-blue-700';
    if (origin === 'link') return 'text-emerald-700';
    if (origin === 'ai_proposed') return 'text-violet-800';
    return 'text-slate-900';
  };

  const matchesSearch = (text: string) => {
    if (!searchQuery.trim()) return true;
    return text.toLowerCase().includes(searchQuery.trim().toLowerCase());
  };

  const getParamDecimals = (values: number[], unit: string): number => {
    let maxDec = 0;
    for (const v of values) {
      if (!Number.isFinite(v)) continue;
      if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-4) {
        maxDec = Math.max(maxDec, 3);
      } else if (Math.abs(v * 10 - Math.round(v * 10)) > 1e-4) {
        maxDec = Math.max(maxDec, 2);
      } else if (Math.abs(v - Math.round(v)) > 1e-4) {
        maxDec = Math.max(maxDec, 1);
      }
    }
    if (maxDec > 0) return maxDec;
    if (unit === '₽/м²' || unit === 'шт.' || unit === 'чел.' || unit === '%') return 0;
    return 1;
  };

  const startEdit = (
    section: 'parameters' | 'capex',
    rowId: string,
    qIdx: number | null,
    currentVal: number
  ) => {
    if (!isBaseScenario) return;
    setEditing({
      section,
      rowId,
      qIdx,
      draft: String(Math.round(currentVal * 10000) / 10000),
    });
  };

  const commitEdit = () => {
    if (!editing) return;
    const parsed = parseFloat(editing.draft.replace(',', '.').replace(/\s+/g, ''));
    if (Number.isFinite(parsed)) {
      if (editing.section === 'parameters') {
        const param = project.parameters.find((p) => p.id === editing.rowId);
        if (param) {
          if (Array.isArray(param.value) && editing.qIdx !== null) {
            const nextArr = [...param.value];
            nextArr[editing.qIdx] = parsed;
            onUpdateParameter(param.id, nextArr);
          } else {
            onUpdateParameter(param.id, parsed);
          }
        }
      } else if (editing.section === 'capex' && editing.qIdx !== null) {
        onUpdateCapexCell(editing.rowId, editing.qIdx, Math.max(0, parsed));
      }
    }
    setEditing(null);
  };

  const handleSelectWithMulti = (info: SelectedCellInfo, e: React.MouseEvent) => {
    onSelectCell(info);
    setEditingFormula(null);
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      setSelectedValues((prev) => [...prev, info.value]);
    } else {
      setSelectedValues([info.value]);
    }
  };

  const handleCopyKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && selectedCell && !editing) {
      navigator.clipboard?.writeText(String(Math.round(selectedCell.value * 100) / 100));
    }
  };

  const showParams = activeSection === 'all' || activeSection === 'parameters';
  const showCapex = activeSection === 'all' || activeSection === 'capex';
  const showOpex = activeSection === 'all' || activeSection === 'opex';
  const showCashflow = activeSection === 'all' || activeSection === 'cashflow';

  // Display project is previewProject when diffs exist, else project
  const displayProject = hasDiff ? previewProject : project;
  const displayComputed = hasDiff ? previewComputed : computed;

  const revenueStreamRows = (displayProject.revenueStreams ?? []).map((rs) => ({
    id: rs.id,
    name: `Выручка: ${rs.name}`,
    values: displayComputed.revenueByStream[rs.id] ?? Array(PERIODS.length).fill(0),
    oldValues: computed.revenueByStream[rs.id] ?? Array(PERIODS.length).fill(0),
    origin: rs.origin,
    formula: rs.formula,
    upstreamIds: extractFormulaIdentifiers(
      `${rs.volumeFormula ?? ''} ${rs.formula}`
    ),
  }));

  // CashFlow structured rows
  const cashflowRows: Array<{
    id: string;
    name: string;
    values: number[];
    oldValues: number[];
    origin: CellOrigin;
    formula: string;
    isBold?: boolean;
    isPercent?: boolean;
    isTotalLast?: boolean;
    bgClass?: string;
    upstreamIds?: string[];
  }> = [
    {
      id: 'cf_volume',
      name: 'Объем производства / отгрузки',
      values: displayComputed.volume,
      oldValues: computed.volume,
      origin: 'link',
      formula:
        displayProject.revenueStreams && displayProject.revenueStreams.length > 0
          ? displayProject.revenueStreams
              .map((r) => r.volumeFormula)
              .filter(Boolean)
              .join(' + ') || 'Физический объем'
          : 'lines_count * capacity_per_line * (ramp_up / 100)',
      upstreamIds:
        displayProject.revenueStreams && displayProject.revenueStreams.length > 0
          ? extractFormulaIdentifiers(
              displayProject.revenueStreams.map((r) => r.volumeFormula ?? '').join(' ')
            )
          : ['lines_count', 'capacity_per_line', 'ramp_up'],
    },
    ...revenueStreamRows,
    {
      id: 'cf_revenue',
      name: 'Итого Выручка (без НДС)',
      values: displayComputed.revenueExclVat,
      oldValues: computed.revenueExclVat,
      origin: 'link',
      formula: 'volume * unit_price / 1000 * inflationFactor',
      isBold: true,
      upstreamIds: ['unit_price', 'ramp_up', 'inflation_rate'],
    },
    {
      id: 'cf_opex',
      name: 'Операционные расходы (OPEX без НДС)',
      values: displayComputed.opexTotalExclVat.map((v) => -v),
      oldValues: computed.opexTotalExclVat.map((v) => -v),
      origin: 'link',
      formula: '-SUM(OPEX)',
      upstreamIds: displayProject.opex.map((o) => o.id),
    },
    {
      id: 'cf_ebitda',
      name: 'EBITDA',
      values: displayComputed.ebitda,
      oldValues: computed.ebitda,
      origin: 'formula',
      formula: 'revenue - OPEX',
      isBold: true,
      bgClass: 'bg-slate-50/80',
      upstreamIds: ['cf_revenue', 'cf_opex'],
    },
    {
      id: 'cf_ebitda_margin',
      name: 'Рентабельность EBITDA (%)',
      values: displayComputed.ebitdaMargin,
      oldValues: computed.ebitdaMargin,
      origin: 'formula',
      formula: 'EBITDA / revenue * 100',
      isPercent: true,
    },
    {
      id: 'cf_depr',
      name: 'Амортизация основных средств',
      values: displayComputed.depreciation.map((v) => -v),
      oldValues: computed.depreciation.map((v) => -v),
      origin: 'link',
      formula: '-CAPEX_Depreciation',
      upstreamIds: displayProject.capex.map((c) => c.id),
    },
    {
      id: 'cf_tax',
      name: 'Налог на прибыль',
      values: displayComputed.profitTax.map((v) => -v),
      oldValues: computed.profitTax.map((v) => -v),
      origin: 'formula',
      formula: '-max(0, EBIT_after_loss_offset) * profit_tax_rate / 100',
      upstreamIds: ['profit_tax_rate'],
    },
    {
      id: 'cf_vat',
      name: 'Сальдо НДС (возмещение / уплата)',
      values: displayComputed.vatBalance,
      oldValues: computed.vatBalance,
      origin: 'formula',
      formula: 'Input_VAT(CAPEX + OPEX) - Output_VAT(revenue)',
      upstreamIds: ['vat_rate'],
    },
    {
      id: 'cf_ocf',
      name: 'Операционный денежный поток (OCF)',
      values: displayComputed.operatingCashFlow,
      oldValues: computed.operatingCashFlow,
      origin: 'formula',
      formula: 'revenue_incl_VAT - OPEX_incl_VAT - profitTax + vatBalance',
      isBold: true,
      bgClass: 'bg-slate-50/80',
    },
    {
      id: 'cf_icf',
      name: 'Инвестиционный поток (CAPEX с НДС)',
      values: displayComputed.investingCashFlow,
      oldValues: computed.investingCashFlow,
      origin: 'link',
      formula: '-CAPEX_CashOut_incl_VAT',
      upstreamIds: displayProject.capex.map((c) => c.id),
    },
    {
      id: 'cf_fcf',
      name: 'Свободный денежный поток (FCF)',
      values: displayComputed.freeCashFlow,
      oldValues: computed.freeCashFlow,
      origin: 'formula',
      formula: 'OCF + ICF',
      isBold: true,
      bgClass: 'bg-blue-50/50',
    },
    {
      id: 'cf_cumulative',
      name: 'Накопленный денежный поток (Cumulative CF)',
      values: displayComputed.cumulativeCashFlow,
      oldValues: computed.cumulativeCashFlow,
      origin: 'formula',
      formula: 'Cumulative(FCF)',
      isBold: true,
      isTotalLast: true,
      bgClass: 'bg-slate-100/70',
    },
  ];

  const multiSum = selectedValues.reduce((a, b) => a + b, 0);
  const multiAvg = selectedValues.length > 0 ? multiSum / selectedValues.length : 0;

  return (
    <div
      className="flex-1 flex flex-col min-h-0 bg-white outline-none"
      tabIndex={0}
      onKeyDown={handleCopyKeyDown}
    >
      {/* Inline Pending AI Diff Action Banner with Before -> After Inspector */}
      {hasDiff && (
        <div className="bg-violet-50 border-b border-violet-200 shrink-0">
          <div className="px-4 py-2 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setDiffDetailsOpen((v) => !v)}
              className="flex items-center gap-2 text-xs text-violet-950 min-w-0 cursor-pointer text-left"
            >
              {diffDetailsOpen ? (
                <ChevronDown className="w-4 h-4 text-violet-600 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-violet-600 shrink-0" />
              )}
              <span className="font-semibold whitespace-nowrap">
                Проверка правок ИИ в Diff ({activePending.length})
              </span>
              <span className="text-violet-400" aria-hidden="true">
                ·
              </span>
              <span className="truncate text-violet-800">
                {activePending.map((d) => d.title).join('; ')}
              </span>
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDiffDetailsOpen((v) => !v)}
                className="px-2 py-1 text-xs font-medium text-violet-800 hover:bg-violet-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {diffDetailsOpen ? 'Скрыть детали' : 'Показать изменения'}
              </button>
              <button
                type="button"
                onClick={onAcceptAllDiffs}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Принять всё</span>
              </button>
              <button
                type="button"
                onClick={onRejectAllDiffs}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Отклонить</span>
              </button>
            </div>
          </div>

          {diffDetailsOpen && (
            <div className="px-4 pb-3 pt-0.5 space-y-2 max-h-56 overflow-y-auto">
              {activePending.map((diff) => {
                const detail = buildDiffPreviewDetail(
                  diff,
                  project,
                  computed,
                  activeScenarioId
                );
                const badges = formatImpactBadges(detail.kpiImpact);
                return (
                  <div
                    key={diff.id}
                    className="p-2.5 bg-white border border-violet-200/90 rounded-lg flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-violet-800 bg-violet-100 px-1.5 py-0.5 rounded-xs">
                          {detail.sectionLabel}
                        </span>
                        <span className="font-semibold text-slate-900">{diff.title}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">{detail.targetLabel}</span>
                        {badges.map((b, i) => (
                          <span
                            key={i}
                            className={`px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-xs border ${
                              b.positive
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}
                          >
                            {b.label}
                          </span>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px]">
                        {detail.isFormulaDiff ? (
                          <>
                            {detail.beforeFormula ? (
                              <div className="px-2 py-1.5 bg-red-50/90 border border-red-200/80 rounded text-red-900 space-y-0.5">
                                <div className="font-sans font-semibold text-[10px] text-red-700">
                                  Было:
                                </div>
                                <ReadableFormula
                                  formula={detail.beforeFormula}
                                  paramNames={paramNamesMap}
                                  paramMeta={paramMetaMap}
                                  tone="before"
                                  allowRawToggle
                                />
                              </div>
                            ) : (
                              <div className="px-2 py-1.5 bg-slate-50 border border-slate-200/80 rounded text-slate-500 font-sans text-[11px] flex items-center">
                                Новая позиция в модели ({detail.fieldLabel})
                              </div>
                            )}
                            <div className="px-2 py-1.5 bg-emerald-50/90 border border-emerald-200/80 rounded text-emerald-950 space-y-1">
                              <div className="font-sans font-semibold text-[10px] text-emerald-700">
                                {detail.isNewItem ? 'Добавить формулу:' : 'Станет:'}
                              </div>
                              {detail.afterVolumeFormula && (
                                <div className="space-y-0.5">
                                  <span className="text-[10px] text-slate-500">Объем выпуска:</span>{' '}
                                  <ReadableFormula
                                    formula={detail.afterVolumeFormula}
                                    paramNames={paramNamesMap}
                                    paramMeta={paramMetaMap}
                                    tone="after"
                                  />
                                </div>
                              )}
                              {detail.afterFormula && (
                                <ReadableFormula
                                  formula={detail.afterFormula}
                                  paramNames={paramNamesMap}
                                  paramMeta={paramMetaMap}
                                  tone="after"
                                  allowRawToggle
                                />
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            {detail.beforeText ? (
                              <div className="px-2 py-1 bg-red-50/90 border border-red-200/80 rounded text-red-900 font-mono break-words">
                                <span className="font-sans font-semibold text-[10px] text-red-700 mr-1.5">
                                  Было:
                                </span>
                                {detail.beforeText}
                              </div>
                            ) : (
                              <div className="px-2 py-1 bg-slate-50 border border-slate-200/80 rounded text-slate-500 font-sans text-[11px]">
                                Новая позиция в модели ({detail.fieldLabel})
                              </div>
                            )}
                            <div className="px-2 py-1 bg-emerald-50/90 border border-emerald-200/80 rounded text-emerald-950 font-mono break-words">
                              <span className="font-sans font-semibold text-[10px] text-emerald-700 mr-1.5">
                                {detail.isNewItem ? 'Добавить:' : 'Станет:'}
                              </span>
                              {detail.afterText}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRejectDiff(diff.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-md cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Отклонить</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAcceptDiff(diff.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Применить</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Excel-Style Formula Bar + Search + Multi-Select Readout */}
      <div className="bg-white border-b border-slate-200 shrink-0">
        <div className="px-4 py-2 flex items-center justify-between gap-4">
          {/* Left: Formula Bar with Human-Readable Russian Chips */}
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 shrink-0">
              <FunctionSquare className="w-3.5 h-3.5 text-slate-400" />
              <span className="max-w-[170px] truncate text-slate-700 font-semibold">
                {selectedCell ? selectedCell.rowName : 'Выберите ячейку'}
              </span>
            </div>

            <div className="h-4 w-px bg-slate-200 shrink-0" />

            {selectedCell?.formula ? (
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <div
                  onClick={() => {
                    if (selectedCell.section === 'opex' && isBaseScenario) {
                      setEditingFormula(selectedCell.formula ?? '');
                    }
                  }}
                  title={
                    selectedCell.section === 'opex' && isBaseScenario
                      ? 'Нажмите, чтобы открыть конструктор формулы'
                      : undefined
                  }
                  className={`flex items-center overflow-x-auto py-0.5 flex-1 min-w-0 ${
                    selectedCell.section === 'opex' && isBaseScenario
                      ? 'cursor-pointer hover:bg-slate-50 px-1.5 rounded'
                      : ''
                  }`}
                >
                  <ReadableFormula
                    formula={editingFormula !== null ? editingFormula : selectedCell.formula}
                    paramNames={paramNamesMap}
                    paramMeta={paramMetaMap}
                    allowRawToggle={editingFormula === null}
                  />
                </div>
                {selectedCell.section === 'opex' && isBaseScenario && editingFormula === null && (
                  <button
                    type="button"
                    onClick={() => setEditingFormula(selectedCell.formula ?? '')}
                    className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Конструктор
                  </button>
                )}
                {selectedCell.rowId === 'cf_depr' && (() => {
                  const q = selectedCell.quarterIndex ?? 0;
                  const activeDepr = (displayComputed.depreciationByItem ?? []).filter(
                    (d) => (d.values[q] ?? 0) > 0
                  );
                  return (
                    <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded truncate max-w-[340px]">
                      {activeDepr.length > 0
                        ? activeDepr
                            .map((d) => `${d.name.split(' ')[0]}: −${formatNumberRu(d.values[q], 2)}`)
                            .join(' + ')
                        : 'Объекты CAPEX ещё не введены в эксплуатацию'}
                    </span>
                  );
                })()}
                {selectedCell.section === 'cashflow' && onOpenInspector && (
                  <button
                    type="button"
                    onClick={onOpenInspector}
                    className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Расшифровка
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-slate-400 truncate">
                {selectedCell
                  ? `${formatNumberRu(selectedCell.value, 2)} ${selectedCell.unit ?? ''} · Двойной клик по синей ячейке для редактирования`
                  : 'Кликните по любой ячейке для просмотра формулы и первоисточника'}
              </span>
            )}
          </div>

          {/* Right: Multi-select Sum/Avg + Search */}
          <div className="flex items-center gap-3 shrink-0">
            {selectedValues.length > 1 && (
              <div className="text-xs font-mono tabular-nums text-slate-500 hidden xl:flex items-center gap-2">
                <span>Выбрано: {selectedValues.length}</span>
                <span aria-hidden="true">·</span>
                <span>Сумма: {formatNumberRu(multiSum, 1)}</span>
                <span aria-hidden="true">·</span>
                <span>Среднее: {formatNumberRu(multiAvg, 1)}</span>
              </div>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск статьи..."
                className="w-44 pl-8 pr-2.5 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-500 transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Click-to-build Russian Visual Formula Editor when editing an OPEX formula */}
        {selectedCell?.section === 'opex' && editingFormula !== null && (
          <div className="px-4 pb-3 pt-1 border-t border-slate-100 bg-slate-50/70">
            <VisualFormulaEditor
              value={editingFormula}
              onChange={setEditingFormula}
              parameters={previewProject.parameters}
              extraParamNames={paramNamesMap}
              compact
              saveLabel="Применить формулу"
              onSave={() => {
                onUpdateOpexFormula(selectedCell.rowId, editingFormula);
                setEditingFormula(null);
              }}
              onCancel={() => setEditingFormula(null)}
            />
          </div>
        )}
      </div>

      {/* Main Dense Spreadsheet Grid */}
      <div ref={gridContainerRef} className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
            <tr className="h-9">
              <th className="sticky left-0 z-20 bg-slate-50 text-left font-semibold text-slate-600 px-3 border-r border-slate-200 min-w-[270px] max-w-[320px]">
                Статья / Показатель
              </th>
              <th className="text-left font-medium text-slate-500 px-2 border-r border-slate-200 w-[76px] whitespace-nowrap">
                Ед.
              </th>
              {PERIODS.map((p) => (
                <th
                  key={p}
                  className="text-right font-semibold text-slate-600 px-2.5 border-r border-slate-200/80 min-w-[82px] whitespace-nowrap font-mono tabular-nums"
                >
                  {p}
                </th>
              ))}
              <th className="text-right font-semibold text-slate-800 px-3 min-w-[92px] whitespace-nowrap bg-slate-100/70">
                Итого / Ср.
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200/70">
            {/* ==================== LAYER 1: PARAMETERS ==================== */}
            {showParams && (
              <>
                <tr data-section-id="parameters" className="bg-slate-100/70 hover:bg-slate-100">
                  <td
                    colSpan={PERIODS.length + 3}
                    className="px-3 py-1.5 font-semibold text-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleGroup('parameters')}
                        className="flex items-center gap-1.5 text-left cursor-pointer"
                      >
                        {collapsed['parameters'] ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span>Слой 1 · Параметры и драйверы проекта</span>
                        <span className="text-[11px] font-normal text-slate-500 ml-1">
                          {isBaseScenario ? 'двойной клик для ввода' : 'активен сценарий'}
                        </span>
                      </button>
                      {isBaseScenario && onAddManualParameter && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddingKind('param');
                            setNewRowName('');
                            setNewParamUnit('т');
                            setNewParamValue('100');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Добавить параметр</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                {addingKind === 'param' && onAddManualParameter && (
                  <tr className="bg-blue-50/40">
                    <td colSpan={PERIODS.length + 3} className="px-3 py-2">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newRowName.trim()) return;
                          const cleanId = transliterateToParamId(newRowName);
                          onAddManualParameter({
                            id: cleanId,
                            name: newRowName.trim(),
                            unit: newParamUnit.trim() || 'ед.',
                            value: Number(newParamValue.replace(',', '.')) || 0,
                          });
                          setAddingKind(null);
                        }}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input
                          type="text"
                          value={newRowName}
                          onChange={(e) => setNewRowName(e.target.value)}
                          placeholder="Название параметра (напр. Содержание Fe в руде)"
                          autoFocus
                          className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded w-72 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="text"
                          value={newParamUnit}
                          onChange={(e) => setNewParamUnit(e.target.value)}
                          placeholder="Ед. изм."
                          className="px-2 py-1 text-xs bg-white border border-slate-300 rounded w-24 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="number"
                          step="any"
                          value={newParamValue}
                          onChange={(e) => setNewParamValue(e.target.value)}
                          placeholder="Значение"
                          className="px-2 py-1 text-xs font-mono text-right bg-white border border-slate-300 rounded w-28 focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                        >
                          Добавить
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingKind(null)}
                          className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Отмена
                        </button>
                      </form>
                    </td>
                  </tr>
                )}

                {!collapsed['parameters'] &&
                  displayProject.parameters
                    .filter((p) => matchesSearch(p.name))
                    .map((param) => {
                      const origParam = project.parameters.find((x) => x.id === param.id);
                      const isNewlyAdded = hasDiff && !origParam;
                      const isHighlighted = highlightedRowId === param.id;
                      const rowDiff = findRowDiff('parameters', param.id);
                      const audit = auditByRow[param.id];

                      const getVals = (pObj: typeof param | undefined): number[] => {
                        if (!pObj) return Array(PERIODS.length).fill(0);
                        if (Array.isArray(pObj.value)) return pObj.value;
                        return Array(PERIODS.length).fill(pObj.value);
                      };

                      const vals = getVals(param);
                      const oldVals = getVals(origParam);
                      const avgVal = vals.reduce((a, b) => a + b, 0) / vals.length;
                      const paramDecimals = getParamDecimals(
                        hasDiff ? [...vals, ...oldVals] : vals,
                        param.unit
                      );
                      const avgDecimals = Math.max(
                        paramDecimals,
                        Math.abs(avgVal - Math.round(avgVal)) > 1e-4 ? 1 : 0
                      );

                      return (
                        <tr
                          key={param.id}
                          data-row-id={param.id}
                          className={`h-9 hover:bg-slate-50/90 transition-colors ${
                            isHighlighted
                              ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500'
                              : isNewlyAdded
                                ? 'bg-emerald-50/60'
                                : param.origin === 'ai_proposed'
                                  ? 'bg-violet-50/40'
                                  : ''
                          }`}
                        >
                          <td className="sticky left-0 bg-inherit px-3 border-r border-slate-200 max-w-[320px]">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`truncate text-slate-800 ${
                                    audit
                                      ? audit.severity === 'error'
                                        ? 'audit-underline-error'
                                        : 'audit-underline'
                                      : ''
                                  }`}
                                  title={param.name}
                                >
                                  {param.name}
                                </span>
                                {isNewlyAdded && (
                                  <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                                    Новый
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {param.sourceRef && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenSourceRef(param.sourceRef!)}
                                    title={`Источник: ${param.sourceRef.docName}, стр. ${param.sourceRef.page}`}
                                    className="p-0.5 text-slate-400 hover:text-blue-700 transition-colors cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {rowDiff && (
                                  <div className="flex items-center gap-0.5 ml-1">
                                    <button
                                      type="button"
                                      onClick={() => onAcceptDiff(rowDiff.id)}
                                      title="Принять правку ИИ"
                                      className="p-0.5 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onRejectDiff(rowDiff.id)}
                                      title="Отклонить правку ИИ"
                                      className="p-0.5 text-red-700 hover:bg-red-100 rounded cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-2 text-slate-500 border-r border-slate-200 whitespace-nowrap">
                            {param.unit}
                          </td>
                          {vals.map((val, qIdx) => {
                            const oldVal = oldVals[qIdx];
                            const changed = hasDiff && Math.abs(val - oldVal) > 0.0005;
                            const isSelected =
                              selectedCell?.rowId === param.id &&
                              selectedCell?.quarterIndex === qIdx;
                            const isEditing =
                              editing?.section === 'parameters' &&
                              editing?.rowId === param.id &&
                              (param.isQuarterly ? editing?.qIdx === qIdx : editing?.qIdx === qIdx);

                            return (
                              <td
                                key={qIdx}
                                onClick={(e) =>
                                  handleSelectWithMulti(
                                    {
                                      section: 'parameters',
                                      rowId: param.id,
                                      rowName: param.name,
                                      quarterIndex: qIdx,
                                      value: val,
                                      origin: param.origin,
                                      unit: param.unit,
                                      sourceRef: param.sourceRef,
                                    },
                                    e
                                  )
                                }
                                onDoubleClick={() =>
                                  startEdit('parameters', param.id, qIdx, val)
                                }
                                className={`px-2.5 text-right font-mono tabular-nums border-r border-slate-200/70 cursor-cell select-none ${
                                  isSelected ? 'ring-2 ring-inset ring-blue-600 bg-blue-50/40' : ''
                                } ${changed ? 'bg-emerald-50/70' : ''}`}
                              >
                                {isEditing ? (
                                  <input
                                    ref={editInputRef}
                                    type="text"
                                    value={editing.draft}
                                    onChange={(e) =>
                                      setEditing({ ...editing, draft: e.target.value })
                                    }
                                    onBlur={commitEdit}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') commitEdit();
                                      if (e.key === 'Escape') setEditing(null);
                                    }}
                                    className="w-full text-right bg-white px-1 py-0.5 border border-blue-500 rounded-xs focus:outline-none text-blue-800"
                                  />
                                ) : changed ? (
                                  <div className="flex flex-col items-end leading-tight py-0.5">
                                    <span className="text-[10px] line-through text-red-600/80">
                                      {formatNumberRu(oldVal, paramDecimals)}
                                    </span>
                                    <span className="text-emerald-800 font-semibold">
                                      {formatNumberRu(val, paramDecimals)}
                                    </span>
                                  </div>
                                ) : (
                                  <span className={getCellTextColor(param.origin, val)}>
                                    {formatNumberRu(val, paramDecimals)}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-3 text-right font-mono tabular-nums font-medium text-slate-600 bg-slate-50/60">
                            {formatNumberRu(avgVal, avgDecimals)}
                          </td>
                        </tr>
                      );
                    })}
              </>
            )}

            {/* ==================== LAYER 2A: CAPEX ==================== */}
            {showCapex && (
              <>
                <tr data-section-id="capex" className="bg-slate-100/70 hover:bg-slate-100">
                  <td
                    colSpan={PERIODS.length + 3}
                    className="px-3 py-1.5 font-semibold text-slate-800"
                  >
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => toggleGroup('capex')}
                        className="flex items-center gap-1.5 text-left cursor-pointer"
                      >
                        {collapsed['capex'] ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span>Слой 2 · Реестр CAPEX (без НДС, млн ₽)</span>
                      </button>
                      {isBaseScenario && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddingKind('capex');
                            setNewRowName('');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Статья CAPEX</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                {addingKind === 'capex' && (
                  <tr className="bg-blue-50/50 h-10">
                    <td colSpan={PERIODS.length + 3} className="px-3 py-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newRowName}
                          onChange={(e) => setNewRowName(e.target.value)}
                          placeholder="Название новой статьи CAPEX (например, Складской кран-балка)"
                          className="flex-1 max-w-md px-2.5 py-1 text-xs bg-white border border-blue-300 rounded-md focus:outline-none"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newRowName.trim()) {
                              onAddManualCapex(newRowName.trim());
                              setAddingKind(null);
                            }
                            if (e.key === 'Escape') setAddingKind(null);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (newRowName.trim()) {
                              onAddManualCapex(newRowName.trim());
                              setAddingKind(null);
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-700 rounded-md cursor-pointer"
                        >
                          Добавить
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingKind(null)}
                          className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Отмена
                        </button>
                      </div>
                    </td>
                  </tr>
                )}

                {!collapsed['capex'] &&
                  displayProject.capex
                    .filter((c) => matchesSearch(c.name) || matchesSearch(c.category))
                    .map((item) => {
                      const vals = displayComputed.capexByItem[item.id] ?? item.schedule;
                      const oldVals = computed.capexByItem[item.id] ?? Array(PERIODS.length).fill(0);
                      const isNewlyAdded =
                        hasDiff && !project.capex.some((orig) => orig.id === item.id);
                      const rowDiff = findRowDiff('capex', item.id);
                      const total = vals.reduce((a, b) => a + b, 0);
                      const oldTotal = oldVals.reduce((a, b) => a + b, 0);
                      const audit = auditByRow[item.id];

                      const isHighlighted = highlightedRowId === item.id;

                      return (
                        <tr
                          key={item.id}
                          data-row-id={item.id}
                          className={`h-9 hover:bg-slate-50/90 transition-colors ${
                            isHighlighted
                              ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500'
                              : isNewlyAdded
                                ? 'bg-emerald-50/60'
                                : item.origin === 'ai_proposed'
                                  ? 'bg-violet-50/50'
                                  : ''
                          }`}
                        >
                          <td className="sticky left-0 bg-inherit px-3 border-r border-slate-200 max-w-[320px]">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`truncate text-slate-800 ${
                                    audit ? 'audit-underline' : ''
                                  }`}
                                >
                                  {item.name}
                                </span>
                                {item.origin === 'ai_proposed' && !rowDiff && (
                                  <button
                                    type="button"
                                    onClick={() => onApproveAiOrigin('capex', item.id)}
                                    title="Подтвердить извлеченные ИИ данные"
                                    className="text-[10px] font-semibold text-violet-700 hover:text-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    ИИ · подтвердить
                                  </button>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {item.sourceRef && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenSourceRef(item.sourceRef!)}
                                    title={`Источник: ${item.sourceRef.docName}, стр. ${item.sourceRef.page}`}
                                    className="p-0.5 text-slate-400 hover:text-blue-700 cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {rowDiff && (
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onAcceptDiff(rowDiff.id)}
                                      title="Принять правку"
                                      className="p-0.5 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onRejectDiff(rowDiff.id)}
                                      title="Отклонить правку"
                                      className="p-0.5 text-red-700 hover:bg-red-100 rounded cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-2 text-slate-500 border-r border-slate-200 whitespace-nowrap">
                            НДС {item.vatRate}%
                          </td>
                          {vals.map((val, qIdx) => {
                            const oldVal = oldVals[qIdx] ?? 0;
                            const changed =
                              hasDiff && (isNewlyAdded || Math.abs(val - oldVal) > 0.005);
                            const isSelected =
                              selectedCell?.rowId === item.id &&
                              selectedCell?.quarterIndex === qIdx;
                            const isEditing =
                              editing?.section === 'capex' &&
                              editing?.rowId === item.id &&
                              editing?.qIdx === qIdx;

                            return (
                              <td
                                key={qIdx}
                                onClick={(e) =>
                                  handleSelectWithMulti(
                                    {
                                      section: 'capex',
                                      rowId: item.id,
                                      rowName: item.name,
                                      quarterIndex: qIdx,
                                      value: val,
                                      origin: item.origin,
                                      unit: 'млн ₽',
                                      sourceRef: item.sourceRef,
                                    },
                                    e
                                  )
                                }
                                onDoubleClick={() => startEdit('capex', item.id, qIdx, val)}
                                className={`px-2.5 text-right font-mono tabular-nums border-r border-slate-200/70 cursor-cell select-none ${
                                  isSelected ? 'ring-2 ring-inset ring-blue-600 bg-blue-50/40' : ''
                                } ${changed ? 'bg-emerald-50/70' : ''}`}
                              >
                                {isEditing ? (
                                  <input
                                    ref={editInputRef}
                                    type="text"
                                    value={editing.draft}
                                    onChange={(e) =>
                                      setEditing({ ...editing, draft: e.target.value })
                                    }
                                    onBlur={commitEdit}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') commitEdit();
                                      if (e.key === 'Escape') setEditing(null);
                                    }}
                                    className="w-full text-right bg-white px-1 py-0.5 border border-blue-500 rounded-xs focus:outline-none text-blue-800"
                                  />
                                ) : changed ? (
                                  <div className="flex flex-col items-end leading-tight py-0.5">
                                    {!isNewlyAdded && (
                                      <span className="text-[10px] line-through text-red-600/80">
                                        {oldVal === 0 ? '—' : formatNumberRu(oldVal, 1)}
                                      </span>
                                    )}
                                    <span className="text-emerald-800 font-semibold">
                                      {val === 0 ? '—' : formatNumberRu(val, 1)}
                                    </span>
                                  </div>
                                ) : (
                                  <span
                                    className={
                                      val === 0
                                        ? 'text-slate-300'
                                        : getCellTextColor(item.origin, val)
                                    }
                                  >
                                    {val === 0 ? '—' : formatNumberRu(val, 1)}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-3 text-right font-mono tabular-nums font-semibold text-slate-900 bg-slate-50/60">
                            {hasDiff && Math.abs(total - oldTotal) > 0.05 ? (
                              <span className="text-emerald-800">{formatNumberRu(total, 1)}</span>
                            ) : (
                              formatNumberRu(total, 1)
                            )}
                          </td>
                        </tr>
                      );
                    })}

                {/* CAPEX Total Row */}
                {!collapsed['capex'] && (
                  <tr className="h-9 bg-slate-50 font-semibold border-t border-slate-300/80">
                    <td className="sticky left-0 bg-slate-50 px-3 border-r border-slate-200 text-slate-900">
                      Итого CAPEX (без НДС)
                    </td>
                    <td className="px-2 text-slate-500 font-normal border-r border-slate-200">
                      млн ₽
                    </td>
                    {displayComputed.capexTotalExclVat.map((val, qIdx) => (
                      <td
                        key={qIdx}
                        className="px-2.5 text-right font-mono tabular-nums border-r border-slate-200/70 text-slate-900"
                      >
                        {val === 0 ? '—' : formatNumberRu(val, 1)}
                      </td>
                    ))}
                    <td className="px-3 text-right font-mono tabular-nums text-slate-900 bg-slate-100/80">
                      {formatNumberRu(displayComputed.kpis.totalCapex, 1)}
                    </td>
                  </tr>
                )}
              </>
            )}

            {/* ==================== LAYER 2B: OPEX ==================== */}
            {showOpex && (
              <>
                <tr data-section-id="opex" className="bg-slate-100/70 hover:bg-slate-100">
                  <td
                    colSpan={PERIODS.length + 3}
                    className="px-3 py-1.5 font-semibold text-slate-800"
                  >
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => toggleGroup('opex')}
                        className="flex items-center gap-1.5 text-left cursor-pointer"
                      >
                        {collapsed['opex'] ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span>Слой 2 · Реестр OPEX (формульные драйверы, млн ₽)</span>
                      </button>
                      {isBaseScenario && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddingKind('opex');
                            setNewRowName('');
                            setNewRowFormula('max(revenue * 0.03, 1.0) * inflationFactor');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Статья OPEX</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                {addingKind === 'opex' && (
                  <tr className="bg-blue-50/40">
                    <td colSpan={PERIODS.length + 3} className="px-3 py-2.5">
                      <div className="space-y-2 max-w-4xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={newRowName}
                            onChange={(e) => setNewRowName(e.target.value)}
                            placeholder="Название новой статьи OPEX (например, Логистика и отгрузка)"
                            className="flex-1 min-w-[260px] px-2.5 py-1.5 text-xs bg-white border border-blue-300 rounded-md focus:outline-none focus:border-blue-600"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (newRowName.trim() && newRowFormula.trim()) {
                                onAddManualOpex(newRowName.trim(), newRowFormula.trim());
                                setAddingKind(null);
                              }
                            }}
                            disabled={!newRowName.trim() || !newRowFormula.trim()}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer"
                          >
                            Добавить статью
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddingKind(null)}
                            className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Отмена
                          </button>
                        </div>
                        <VisualFormulaEditor
                          value={newRowFormula}
                          onChange={setNewRowFormula}
                          parameters={previewProject.parameters}
                          extraParamNames={paramNamesMap}
                          compact
                        />
                      </div>
                    </td>
                  </tr>
                )}

                {!collapsed['opex'] &&
                  displayProject.opex
                    .filter((o) => matchesSearch(o.name) || matchesSearch(o.category))
                    .map((item) => {
                      const vals =
                        displayComputed.opexByItem[item.id] ?? Array(PERIODS.length).fill(0);
                      const oldVals =
                        computed.opexByItem[item.id] ?? Array(PERIODS.length).fill(0);
                      const isNewlyAdded =
                        hasDiff && !project.opex.some((orig) => orig.id === item.id);
                      const rowDiff = findRowDiff('opex', item.id);
                      const total = vals.reduce((a, b) => a + b, 0);
                      const audit = auditByRow[item.id];
                      const upstream = extractFormulaIdentifiers(item.formula);

                      const isHighlighted = highlightedRowId === item.id;

                      return (
                        <tr
                          key={item.id}
                          data-row-id={item.id}
                          className={`h-9 hover:bg-slate-50/90 transition-colors ${
                            isHighlighted
                              ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500'
                              : isNewlyAdded
                                ? 'bg-emerald-50/60'
                                : item.origin === 'ai_proposed'
                                  ? 'bg-violet-50/50'
                                  : ''
                          }`}
                        >
                          <td className="sticky left-0 bg-inherit px-3 border-r border-slate-200 max-w-[320px]">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`truncate text-slate-800 ${
                                    audit ? 'audit-underline' : ''
                                  }`}
                                >
                                  {item.name}
                                </span>
                                <span className="text-[10px] font-mono text-emerald-700 shrink-0">
                                  fx
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {item.sourceRef && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenSourceRef(item.sourceRef!)}
                                    title={`Источник: ${item.sourceRef.docName}, стр. ${item.sourceRef.page}`}
                                    className="p-0.5 text-slate-400 hover:text-blue-700 cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {rowDiff && (
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onAcceptDiff(rowDiff.id)}
                                      title="Принять правку"
                                      className="p-0.5 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onRejectDiff(rowDiff.id)}
                                      title="Отклонить правку"
                                      className="p-0.5 text-red-700 hover:bg-red-100 rounded cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-2 text-slate-500 border-r border-slate-200 whitespace-nowrap">
                            НДС {item.vatRate}%
                          </td>
                          {vals.map((val, qIdx) => {
                            const oldVal = oldVals[qIdx] ?? 0;
                            const changed =
                              hasDiff && (isNewlyAdded || Math.abs(val - oldVal) > 0.02);
                            const isSelected =
                              selectedCell?.rowId === item.id &&
                              selectedCell?.quarterIndex === qIdx;

                            return (
                              <td
                                key={qIdx}
                                onClick={(e) =>
                                  handleSelectWithMulti(
                                    {
                                      section: 'opex',
                                      rowId: item.id,
                                      rowName: item.name,
                                      quarterIndex: qIdx,
                                      value: val,
                                      origin: item.origin,
                                      formula: item.formula,
                                      unit: 'млн ₽',
                                      sourceRef: item.sourceRef,
                                      upstreamIds: upstream,
                                    },
                                    e
                                  )
                                }
                                className={`px-2.5 text-right font-mono tabular-nums border-r border-slate-200/70 cursor-pointer select-none ${
                                  isSelected ? 'ring-2 ring-inset ring-blue-600 bg-blue-50/40' : ''
                                } ${changed ? 'bg-emerald-50/70' : ''}`}
                              >
                                {changed ? (
                                  <div className="flex flex-col items-end leading-tight py-0.5">
                                    {!isNewlyAdded && (
                                      <span className="text-[10px] line-through text-red-600/80">
                                        {formatNumberRu(oldVal, 1)}
                                      </span>
                                    )}
                                    <span className="text-emerald-800 font-semibold">
                                      {formatNumberRu(val, 1)}
                                    </span>
                                  </div>
                                ) : (
                                  <span className={getCellTextColor(item.origin, val)}>
                                    {formatNumberRu(val, 1)}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-3 text-right font-mono tabular-nums font-semibold text-slate-900 bg-slate-50/60">
                            {formatNumberRu(total, 1)}
                          </td>
                        </tr>
                      );
                    })}

                {/* OPEX Total Row */}
                {!collapsed['opex'] && (
                  <tr className="h-9 bg-slate-50 font-semibold border-t border-slate-300/80">
                    <td className="sticky left-0 bg-slate-50 px-3 border-r border-slate-200 text-slate-900">
                      Итого OPEX (без НДС)
                    </td>
                    <td className="px-2 text-slate-500 font-normal border-r border-slate-200">
                      млн ₽
                    </td>
                    {displayComputed.opexTotalExclVat.map((val, qIdx) => (
                      <td
                        key={qIdx}
                        className="px-2.5 text-right font-mono tabular-nums border-r border-slate-200/70 text-slate-900"
                      >
                        {formatNumberRu(val, 1)}
                      </td>
                    ))}
                    <td className="px-3 text-right font-mono tabular-nums text-slate-900 bg-slate-100/80">
                      {formatNumberRu(displayComputed.kpis.totalOpex, 1)}
                    </td>
                  </tr>
                )}
              </>
            )}

            {/* ==================== LAYER 3: CASHFLOW (CORE ENGINE) ==================== */}
            {showCashflow && (
              <>
                <tr data-section-id="cashflow" className="bg-slate-100/90 hover:bg-slate-100">
                  <td
                    colSpan={PERIODS.length + 3}
                    className="px-3 py-1.5 font-semibold text-slate-900"
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup('cashflow')}
                      className="flex items-center gap-1.5 w-full text-left cursor-pointer"
                    >
                      {collapsed['cashflow'] ? (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                      )}
                      <span>Слой 3 · CashFlow / БДДС (детерминированное ядро)</span>
                    </button>
                  </td>
                </tr>

                {!collapsed['cashflow'] &&
                  cashflowRows
                    .filter((r) => matchesSearch(r.name))
                    .map((row) => {
                      const total = row.isTotalLast
                        ? row.values[row.values.length - 1]
                        : row.isPercent
                          ? displayComputed.kpis.avgEbitdaMargin
                          : row.values.reduce((a, b) => a + b, 0);
                      const audit = auditByRow[row.id];
                      const isHighlighted = highlightedRowId === row.id;

                      return (
                        <tr
                          key={row.id}
                          data-row-id={row.id}
                          className={`h-9 hover:bg-slate-50 transition-colors ${
                            isHighlighted
                              ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500'
                              : row.bgClass ?? ''
                          } ${row.isBold ? 'font-semibold' : ''}`}
                        >
                          <td className="sticky left-0 bg-inherit px-3 border-r border-slate-200 max-w-[320px]">
                            <div className="flex items-center justify-between gap-1.5">
                              <span
                                className={`truncate text-slate-900 ${
                                  audit
                                    ? audit.severity === 'error'
                                      ? 'audit-underline-error'
                                      : 'audit-underline'
                                    : ''
                                }`}
                              >
                                {row.name}
                              </span>
                              {audit && (
                                <AlertTriangle
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    audit.severity === 'error' ? 'text-red-600' : 'text-amber-600'
                                  }`}
                                />
                              )}
                            </div>
                          </td>
                          <td className="px-2 text-slate-500 font-normal border-r border-slate-200 whitespace-nowrap">
                            {row.isPercent ? '%' : row.id === 'cf_volume' ? 'тыс. ед.' : 'млн ₽'}
                          </td>
                          {row.values.map((val, qIdx) => {
                            const oldVal = row.oldValues[qIdx] ?? val;
                            const changed = hasDiff && Math.abs(val - oldVal) > 0.05;
                            const isSelected =
                              selectedCell?.rowId === row.id &&
                              selectedCell?.quarterIndex === qIdx;

                            return (
                              <td
                                key={qIdx}
                                onClick={(e) =>
                                  handleSelectWithMulti(
                                    {
                                      section: 'cashflow',
                                      rowId: row.id,
                                      rowName: row.name,
                                      quarterIndex: qIdx,
                                      value: val,
                                      origin: row.origin,
                                      formula: row.formula,
                                      unit: row.isPercent ? '%' : 'млн ₽',
                                      upstreamIds: row.upstreamIds,
                                    },
                                    e
                                  )
                                }
                                className={`px-2.5 text-right font-mono tabular-nums border-r border-slate-200/70 cursor-pointer select-none ${
                                  isSelected ? 'ring-2 ring-inset ring-blue-600 bg-blue-50/40' : ''
                                } ${changed ? 'bg-amber-50/60' : ''}`}
                              >
                                <span className={getCellTextColor(row.origin, val)}>
                                  {row.isPercent
                                    ? `${formatNumberRu(val, 1)}%`
                                    : formatNumberRu(val, 1)}
                                </span>
                              </td>
                            );
                          })}
                          <td className="px-3 text-right font-mono tabular-nums font-semibold bg-slate-100/60">
                            <span className={total < -0.005 ? 'text-red-700' : 'text-slate-900'}>
                              {row.isPercent
                                ? `${formatNumberRu(total, 1)}%`
                                : formatNumberRu(total, 1)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
