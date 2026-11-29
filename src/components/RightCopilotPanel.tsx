import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Loader2,
  Check,
  X,
  AlertTriangle,
  AlertCircle,
  Info,
  FileText,
  ArrowRight,
  RefreshCw,
  Upload,
  ChevronDown,
  ChevronRight,
  BookOpen,
  Database,
  Network,
} from 'lucide-react';
import {
  AgentRole,
  AuditFinding,
  ChatMessage,
  ComputedModelResult,
  FinancialProject,
  PERIODS,
  ProposedChange,
  SelectedCellInfo,
  SourceDocument,
} from '../types/model';
import { formatNumberRu } from '../engine/calcEngine';
import { extractFormulaIdentifiers, resolveVariableLabel } from '../engine/safeFormula';
import { buildDiffPreviewDetail, formatImpactBadges } from '../utils/diffSummary';
import {
  ReadableFormula,
  buildParamNamesMap,
  buildParamMetaMap,
} from './FormulaDisplay';

export type RightPanelTab = 'chat' | 'audit' | 'inspector';

interface RightCopilotPanelProps {
  activeTab: RightPanelTab;
  onChangeTab: (tab: RightPanelTab) => void;
  project: FinancialProject;
  previewProject?: FinancialProject;
  activeScenarioId: string;
  computed: ComputedModelResult;
  previewComputed?: ComputedModelResult;
  messages: ChatMessage[];
  isSendingChat: boolean;
  onSendChat: (text: string) => void;
  pendingChanges: ProposedChange[];
  onAcceptDiff: (diffId: string) => void;
  onRejectDiff: (diffId: string) => void;
  onAcceptAllDiffs: () => void;
  onRejectAllDiffs: () => void;
  auditFindings: AuditFinding[];
  isRunningAudit: boolean;
  onRunAiAudit: () => void;
  onJumpToRow: (section: 'parameters' | 'capex' | 'opex' | 'cashflow', rowId?: string) => void;
  selectedCell: SelectedCellInfo | null;
  activeDocument: SourceDocument | null;
  highlightedLine: number | null;
  onSelectDocument: (docId: string) => void;
  onOpenUploadModal: () => void;
  onApproveAiOrigin: (section: 'parameters' | 'capex' | 'opex', id: string) => void;
  onOpenKnowledgeBase?: () => void;
}

const AGENT_ROLE_LABELS: Record<AgentRole, string> = {
  builder: 'Агент-методолог',
  scenario: 'Агент-аналитик сценариев',
  parser: 'Агент-парсер',
  auditor: 'Агент-аудитор',
  analyst: 'Финансовый аналитик',
};

const QUICK_PROMPTS = [
  'Смоделируй задержку стройки на 1 кв. и рост CAPEX на 15%',
  'Добавь OPEX «Логистика»: 3.5% от выручки, но не менее 1.2 млн ₽/кв.',
  'Подготовь краткую справку по проекту для инвесткомитета',
  'Создай сценарий «Стресс сырья» с ростом цены сырья на 20%',
];

export const RightCopilotPanel: React.FC<RightCopilotPanelProps> = ({
  activeTab,
  onChangeTab,
  project,
  previewProject,
  activeScenarioId,
  computed,
  previewComputed,
  messages,
  isSendingChat,
  onSendChat,
  pendingChanges,
  onAcceptDiff,
  onRejectDiff,
  onAcceptAllDiffs,
  onRejectAllDiffs,
  auditFindings,
  isRunningAudit,
  onRunAiAudit,
  onJumpToRow,
  selectedCell,
  activeDocument,
  highlightedLine,
  onSelectDocument,
  onOpenUploadModal,
  onApproveAiOrigin,
  onOpenKnowledgeBase,
}) => {
  const [input, setInput] = useState('');
  const [collapsedDiffs, setCollapsedDiffs] = useState<Record<string, boolean>>({});
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const docViewerRef = useRef<HTMLDivElement>(null);

  const toggleDiffCollapse = (id: string) => {
    setCollapsedDiffs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    if (activeTab === 'chat') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeTab]);

  useEffect(() => {
    if (activeTab === 'inspector' && activeDocument) {
      docViewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeTab, activeDocument?.id, highlightedLine]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isSendingChat) return;
    onSendChat(input.trim());
    setInput('');
  };

  const errorAndWarnCount = auditFindings.filter(
    (f) => f.severity === 'error' || f.severity === 'warning'
  ).length;
  const activePending = pendingChanges.filter((p) => p.status === 'pending');

  const inspectorProject = previewProject ?? project;
  const inspectorComputed = previewComputed ?? computed;

  const paramNamesMap = React.useMemo(
    () => buildParamNamesMap(inspectorProject, pendingChanges),
    [inspectorProject, pendingChanges]
  );

  const paramMetaMap = React.useMemo(
    () => buildParamMetaMap(inspectorProject, inspectorComputed, selectedCell?.quarterIndex ?? 0),
    [inspectorProject, inspectorComputed, selectedCell?.quarterIndex]
  );

  // Resolve values of variables used in selected cell formula
  const formulaVarValues = React.useMemo(() => {
    if (!selectedCell?.formula) return [];
    const q = selectedCell.quarterIndex ?? 0;
    const ids = extractFormulaIdentifiers(selectedCell.formula);
    return ids.map((id) => {
      if (id === 'volume') {
        return { id, label: 'Объём выпуска', value: `${formatNumberRu(inspectorComputed.volume[q], 1)} тыс. ед.` };
      }
      if (id === 'revenue') {
        return { id, label: 'Выручка (без НДС)', value: `${formatNumberRu(inspectorComputed.revenueExclVat[q], 1)} млн ₽` };
      }
      if (id === 'rampUp') {
        return { id, label: 'Загрузка мощностей', value: `${formatNumberRu(inspectorComputed.rampUp[q], 0)}%` };
      }
      if (id === 'inflationFactor') {
        return { id, label: 'Индекс инфляции', value: formatNumberRu(inspectorComputed.inflationFactor[q], 3) };
      }
      if (id === 'q') {
        return { id, label: 'Номер квартала', value: `${q} (${PERIODS[q]})` };
      }
      if (id === 'CAPEX_Depreciation') {
        return { id, label: 'Амортизация CAPEX (итого)', value: `${formatNumberRu(inspectorComputed.depreciation[q] ?? 0, 2)} млн ₽` };
      }
      if (id === 'OPEX') {
        return { id, label: 'Итого OPEX (без НДС)', value: `${formatNumberRu(inspectorComputed.opexTotalExclVat[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'EBITDA') {
        return { id, label: 'EBITDA', value: `${formatNumberRu(inspectorComputed.ebitda[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'OCF') {
        return { id, label: 'Операционный поток (OCF)', value: `${formatNumberRu(inspectorComputed.operatingCashFlow[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'ICF') {
        return { id, label: 'Инвестиционный поток (ICF)', value: `${formatNumberRu(inspectorComputed.investingCashFlow[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'FCF') {
        return { id, label: 'Свободный поток (FCF)', value: `${formatNumberRu(inspectorComputed.freeCashFlow[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'CAPEX_CashOut_incl_VAT') {
        return { id, label: 'Отток CAPEX с НДС', value: `${formatNumberRu(inspectorComputed.capexCashOutInclVat[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'revenue_incl_VAT') {
        return { id, label: 'Выручка с НДС', value: `${formatNumberRu(inspectorComputed.revenueInclVat[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'OPEX_incl_VAT') {
        return { id, label: 'OPEX с НДС', value: `${formatNumberRu(inspectorComputed.opexCashOutInclVat[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'profitTax') {
        return { id, label: 'Налог на прибыль', value: `${formatNumberRu(inspectorComputed.profitTax[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'vatBalance') {
        return { id, label: 'Сальдо НДС', value: `${formatNumberRu(inspectorComputed.vatBalance[q] ?? 0, 1)} млн ₽` };
      }
      if (id === 'EBIT_after_loss_offset') {
        return { id, label: 'EBIT (прибыль до налогообложения)', value: `${formatNumberRu(inspectorComputed.ebit[q] ?? 0, 1)} млн ₽` };
      }
      const p = inspectorProject.parameters.find((x) => x.id === id);
      if (p) {
        const v = Array.isArray(p.value) ? p.value[q] ?? 0 : p.value;
        const dec = Math.abs(v * 10 - Math.round(v * 10)) > 1e-4 ? 2 : 1;
        return { id, label: p.name, value: `${formatNumberRu(v, dec)} ${p.unit}` };
      }
      return { id, label: resolveVariableLabel(id, paramNamesMap), value: '—' };
    });
  }, [selectedCell, inspectorComputed, inspectorProject.parameters, paramNamesMap]);

  const displayedDoc =
    activeDocument ??
    (selectedCell?.sourceRef
      ? project.documents.find((d) => d.id === selectedCell.sourceRef!.docId) ?? null
      : project.documents[0] ?? null);

  const activeHighlightLine =
    highlightedLine ?? selectedCell?.sourceRef?.lineNumber ?? null;

  return (
    <aside className="w-[372px] shrink-0 bg-slate-50 border-l border-slate-200 flex flex-col min-h-0">
      {/* Segmented Panel Switcher */}
      <div className="p-2 bg-white border-b border-slate-200 shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => onChangeTab('chat')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Агенты
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('audit')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Аудит {errorAndWarnCount > 0 ? `(${errorAndWarnCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('inspector')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'inspector'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Инспектор
          </button>
        </div>
      </div>

      {/* ==================== TAB 1: MULTI-AGENT COPILOT CHAT ==================== */}
      {activeTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Active Pending Diffs Summary */}
          {activePending.length > 0 && (
            <div className="p-3 bg-violet-50/90 border-b border-violet-200 space-y-2 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-violet-950">
                  Правки в Diff ({activePending.length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onAcceptAllDiffs}
                    className="px-2 py-0.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Принять всё
                  </button>
                  <button
                    type="button"
                    onClick={onRejectAllDiffs}
                    className="text-[11px] text-slate-600 hover:text-red-700 font-medium cursor-pointer"
                  >
                    Отклонить
                  </button>
                </div>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                {activePending.map((diff) => {
                  const detail = buildDiffPreviewDetail(
                    diff,
                    project,
                    computed,
                    activeScenarioId
                  );
                  const impactBadges = formatImpactBadges(detail.kpiImpact);
                  const isCollapsed = collapsedDiffs[`top_${diff.id}`] ?? false;

                  return (
                    <div
                      key={diff.id}
                      className="p-2.5 bg-white border border-violet-200 rounded-lg text-xs space-y-2 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleDiffCollapse(`top_${diff.id}`)}
                          className="flex items-start gap-1 text-left min-w-0 flex-1 cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-violet-800 bg-violet-100 px-1.5 py-0.5 rounded-xs">
                                {detail.sectionLabel}
                              </span>
                              <span className="font-semibold text-slate-900 leading-snug">
                                {diff.title}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {detail.targetLabel} · {detail.fieldLabel}
                            </div>
                          </div>
                        </button>
                      </div>

                      {!isCollapsed && (
                        <>
                          <div className="space-y-1 text-[11px] leading-relaxed">
                            {detail.isFormulaDiff ? (
                              <>
                                {detail.beforeFormula && (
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
                                {detail.beforeText && (
                                  <div className="px-2 py-1 bg-red-50/90 border border-red-200/80 rounded text-red-900 font-mono break-words">
                                    <span className="font-sans font-semibold text-[10px] text-red-700 mr-1.5">
                                      Было:
                                    </span>
                                    {detail.beforeText}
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

                          {impactBadges.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {impactBadges.map((b, i) => (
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
                          )}

                          {diff.rationale && (
                            <div className="text-[11px] text-slate-500 leading-snug">
                              {diff.rationale}
                            </div>
                          )}
                        </>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => onJumpToRow(detail.targetSection, diff.targetId)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                        >
                          <span>В таблице</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onRejectDiff(diff.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded cursor-pointer transition-colors"
                          >
                            <X className="w-3 h-3" />
                            <span>Отклонить</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onAcceptDiff(diff.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer transition-colors"
                          >
                            <Check className="w-3 h-3" />
                            <span>Применить</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {messages.map((msg) => {
              const linkedProposals = (msg.proposalIds ?? [])
                .map((id) => pendingChanges.find((p) => p.id === id))
                .filter(Boolean) as ProposedChange[];
              const citations = msg.knowledgeCitations ?? [];
              const citationsOpen = expandedCitations[msg.id] ?? false;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.sender === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mb-1 px-0.5">
                    <span className="font-medium text-slate-600">
                      {msg.sender === 'user'
                        ? 'Финансист'
                        : AGENT_ROLE_LABELS[msg.agentRole ?? 'analyst']}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{msg.timestamp}</span>
                  </div>

                  <div
                    className={`w-full rounded-lg px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.sender === 'user'
                        ? 'bg-slate-900 text-white max-w-[92%]'
                        : msg.error
                          ? 'bg-red-50 border border-red-200 text-red-800'
                          : 'bg-white border border-slate-200 text-slate-800'
                    }`}
                  >
                    {msg.text}

                    {/* Inline Actionable Diff Cards inside Chat Message */}
                    {linkedProposals.length > 0 && (
                      <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-2 whitespace-normal">
                        {linkedProposals.map((pr) => {
                          const detail = buildDiffPreviewDetail(
                            pr,
                            project,
                            computed,
                            activeScenarioId
                          );
                          const impactBadges = formatImpactBadges(detail.kpiImpact);
                          const isPending = pr.status === 'pending';

                          return (
                            <div
                              key={pr.id}
                              className={`p-2.5 rounded-md border text-[11px] space-y-1.5 ${
                                isPending
                                  ? 'bg-violet-50/50 border-violet-200'
                                  : pr.status === 'accepted'
                                    ? 'bg-emerald-50/40 border-emerald-200/80'
                                    : 'bg-slate-50 border-slate-200 opacity-75'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 leading-snug">
                                    {pr.title}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {detail.sectionLabel} · {detail.targetLabel}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 font-semibold text-[10px] px-1.5 py-0.5 rounded-xs ${
                                    pr.status === 'accepted'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : pr.status === 'rejected'
                                        ? 'bg-slate-200 text-slate-500 line-through'
                                        : 'bg-violet-100 text-violet-800'
                                  }`}
                                >
                                  {pr.status === 'accepted'
                                    ? 'Применено'
                                    : pr.status === 'rejected'
                                      ? 'Отклонено'
                                      : 'Ожидает Diff'}
                                </span>
                              </div>

                              {/* Before -> After Preview */}
                              <div className="space-y-1 text-[10.5px] leading-relaxed">
                                {detail.isFormulaDiff ? (
                                  <>
                                    {detail.beforeFormula && (
                                      <div className="px-2 py-1.5 bg-red-50 border border-red-200/70 rounded text-red-900 space-y-0.5">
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
                                    )}
                                    <div className="px-2 py-1.5 bg-emerald-50 border border-emerald-200/70 rounded text-emerald-950 space-y-1">
                                      <div className="font-sans font-semibold text-[10px] text-emerald-700">
                                        {detail.isNewItem ? 'Добавить формулу:' : 'Станет:'}
                                      </div>
                                      {detail.afterVolumeFormula && (
                                        <div className="space-y-0.5">
                                          <span className="text-[10px] text-slate-500">Объем:</span>{' '}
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
                                    {detail.beforeText && (
                                      <div className="px-2 py-1 bg-red-50 border border-red-200/70 rounded text-red-900 font-mono break-words">
                                        <span className="font-sans font-semibold text-[10px] text-red-700 mr-1">
                                          Было:
                                        </span>
                                        {detail.beforeText}
                                      </div>
                                    )}
                                    <div className="px-2 py-1 bg-emerald-50 border border-emerald-200/70 rounded text-emerald-950 font-mono break-words">
                                      <span className="font-sans font-semibold text-[10px] text-emerald-700 mr-1">
                                        {detail.isNewItem ? 'Добавить:' : 'Станет:'}
                                      </span>
                                      {detail.afterText}
                                    </div>
                                  </>
                                )}
                              </div>

                              {impactBadges.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  {impactBadges.map((b, idx) => (
                                    <span
                                      key={idx}
                                      className={`px-1.5 py-0.5 text-[10px] font-mono rounded-xs border ${
                                        b.positive
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                          : 'bg-amber-50 text-amber-900 border-amber-200'
                                      }`}
                                    >
                                      {b.label}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {isPending && (
                                <div className="flex items-center justify-between gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onJumpToRow(
                                        detail.targetSection,
                                        detail.targetRowId ?? pr.targetId
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                                  >
                                    <span>Показать в таблице</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => onRejectDiff(pr.id)}
                                      className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-red-700 bg-white border border-slate-200 hover:border-red-200 rounded cursor-pointer"
                                    >
                                      Отклонить
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onAcceptDiff(pr.id)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>Применить</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Knowledge Base Citations Used by the Agent */}
                    {citations.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-100 whitespace-normal">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCitations((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="w-full flex items-center justify-between text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <BookOpen className="w-3 h-3 text-blue-600" />
                            <span>Опора на базу знаний ({citations.length})</span>
                          </span>
                          {citationsOpen ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                        </button>
                        {citationsOpen && (
                          <div className="mt-1.5 space-y-1.5">
                            {citations.map((cit, idx) => (
                              <div
                                key={idx}
                                className="p-2 bg-slate-50 border border-slate-200/80 rounded text-[11px] space-y-0.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1 font-semibold text-slate-800 truncate">
                                    {cit.kind === 'ontology' ? (
                                      <Network className="w-3 h-3 text-violet-600 shrink-0" />
                                    ) : cit.kind === 'past_project' ? (
                                      <Database className="w-3 h-3 text-emerald-700 shrink-0" />
                                    ) : (
                                      <FileText className="w-3 h-3 text-blue-600 shrink-0" />
                                    )}
                                    <span className="truncate">{cit.title}</span>
                                  </span>
                                  {typeof cit.score === 'number' && (
                                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                                      {cit.score}%
                                    </span>
                                  )}
                                </div>
                                <div className="text-slate-600 leading-snug">{cit.detail}</div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  {cit.kind === 'ontology'
                                    ? 'Онтология'
                                    : cit.kind === 'past_project'
                                      ? 'Прошлый Excel-проект'
                                      : 'RAG'} · {cit.source}
                                </div>
                              </div>
                            ))}
                            {onOpenKnowledgeBase && (
                              <button
                                type="button"
                                onClick={onOpenKnowledgeBase}
                                className="text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                              >
                                Открыть базу знаний и онтологию →
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isSendingChat && (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-1 py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                <span>Агент формирует правки и проверяет формулы...</span>
              </div>
            )}

            <div ref={chatBottomRef} />
          </div>

          {/* Quick Scenario & Builder Commands */}
          <div className="px-3 py-2 border-t border-slate-200 bg-white space-y-2 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-500">Быстрые команды</span>
              <button
                type="button"
                onClick={onOpenUploadModal}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>Загрузить смету</span>
              </button>
            </div>
            <div className="flex flex-col gap-1">
              {QUICK_PROMPTS.slice(0, 3).map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isSendingChat}
                  onClick={() => onSendChat(q)}
                  className="text-left px-2.5 py-1.5 text-[11px] text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 rounded-md transition-colors truncate cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-1.5 pt-1">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Опишите формулу, сценарий или вопрос..."
                disabled={isSendingChat}
                className="flex-1 px-3 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={isSendingChat || !input.trim()}
                className="p-2 text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer shrink-0"
                title="Отправить агенту"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: QA & AUDIT AGENT ==================== */}
      {activeTab === 'audit' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-3.5 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Агент-аудитор модели
              </div>
              <div className="text-[11px] text-slate-500">
                Детерминированные проверки + анализ CFO
              </div>
            </div>
            <button
              type="button"
              onClick={onRunAiAudit}
              disabled={isRunningAudit}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              {isRunningAudit ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>AI-аудит</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
            {auditFindings.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-white border border-slate-200 rounded-lg">
                Критических расхождений не обнаружено. Запустите AI-аудит для проверки полноты статей OPEX и допущений.
              </div>
            ) : (
              auditFindings.map((f) => {
                const isErr = f.severity === 'error';
                const isWarn = f.severity === 'warning';
                return (
                  <div
                    key={f.id}
                    className="p-3 bg-white border border-slate-200 rounded-lg space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isErr
                            ? 'text-red-700'
                            : isWarn
                              ? 'text-amber-700'
                              : 'text-slate-600'
                        }`}
                      >
                        {isErr ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : isWarn ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : (
                          <Info className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isErr ? 'Критично' : isWarn ? 'Предупреждение' : 'Рекомендация'}
                        </span>
                      </span>
                      <span className="text-slate-400">
                        {f.source === 'ai' ? 'AI-аудит' : 'Ядро'}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-slate-900">{f.title}</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{f.detail}</p>
                    {f.knowledgeSource && (
                      <div className="inline-flex items-center gap-1 text-[10px] text-blue-700 bg-blue-50 border border-blue-200/70 px-1.5 py-0.5 rounded-xs">
                        <BookOpen className="w-3 h-3 shrink-0" />
                        <span className="truncate">База знаний: {f.knowledgeSource}</span>
                      </div>
                    )}

                    <div className="pt-1.5 flex items-center gap-3">
                      {f.targetSection && (
                        <button
                          type="button"
                          onClick={() => onJumpToRow(f.targetSection!, f.targetId)}
                          className="text-[11px] font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Показать в таблице</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                      {f.suggestedPrompt && (
                        <button
                          type="button"
                          onClick={() => {
                            onChangeTab('chat');
                            onSendChat(f.suggestedPrompt!);
                          }}
                          className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          Исправить через агента
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: LINEAGE INSPECTOR & SOURCE DOCUMENT VIEWER ==================== */}
      {activeTab === 'inspector' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* Selected Cell Lineage Card */}
          <div className="p-3.5 bg-white border border-slate-200 rounded-lg space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500">
                  {selectedCell
                    ? `${
                        selectedCell.section === 'parameters'
                          ? 'Слой 1 · Параметры'
                          : selectedCell.section === 'capex'
                            ? 'Слой 2 · CAPEX'
                            : selectedCell.section === 'opex'
                              ? 'Слой 2 · OPEX'
                              : 'Слой 3 · CashFlow'
                      }${
                        selectedCell.quarterIndex !== null
                          ? ` · ${PERIODS[selectedCell.quarterIndex]}`
                          : ''
                      }`
                    : 'Инспектор ячейки'}
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                  {selectedCell ? selectedCell.rowName : 'Выберите ячейку в таблице'}
                </div>
              </div>
              {selectedCell && (
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold font-mono tabular-nums text-slate-900">
                    {formatNumberRu(
                      selectedCell.value,
                      Math.abs(selectedCell.value * 10 - Math.round(selectedCell.value * 10)) > 1e-4
                        ? 2
                        : 1
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">{selectedCell.unit ?? ''}</div>
                </div>
              )}
            </div>

            {selectedCell?.origin === 'ai_proposed' &&
              selectedCell.section !== 'cashflow' && (
                <div className="p-2.5 bg-violet-50 border border-violet-200 rounded-md flex items-center justify-between gap-2">
                  <span className="text-[11px] text-violet-900">
                    Предложено ИИ — ожидает ревью
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onApproveAiOrigin(
                        selectedCell.section as 'parameters' | 'capex' | 'opex',
                        selectedCell.rowId
                      )
                    }
                    className="px-2 py-1 text-[11px] font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded cursor-pointer"
                  >
                    Подтвердить
                  </button>
                </div>
              )}

            {/* Formula & Variable Breakdown */}
            {selectedCell?.formula && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-[11px] font-semibold text-slate-600">
                  Формула и дерево зависимостей
                </div>
                <div className="p-2 bg-slate-50 border border-slate-200/80 rounded-md">
                  <ReadableFormula
                    formula={selectedCell.formula}
                    paramNames={paramNamesMap}
                    paramMeta={paramMetaMap}
                    allowRawToggle
                  />
                </div>

                {formulaVarValues.length > 0 && selectedCell.rowId !== 'cf_depr' && (
                  <div className="divide-y divide-slate-100 text-xs">
                    {formulaVarValues.map((fv) => (
                      <div
                        key={fv.id}
                        className="py-1.5 flex items-center justify-between gap-2"
                      >
                        <span className="text-slate-600 truncate">{fv.label}</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                          {fv.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Detailed Item-by-Item Breakdown for Layer 3 CashFlow Rows */}
            {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_depr' && (() => {
              const q = selectedCell.quarterIndex ?? 0;
              const items = inspectorComputed.depreciationByItem ?? [];
              const activeItems = items.filter((d) => (d.values[q] ?? 0) > 0);
              return (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="p-2 bg-blue-50/60 border border-blue-200/70 rounded-md text-[11px] text-slate-700 leading-relaxed">
                    <span className="font-semibold text-slate-900">Правило расчёта:</span>{' '}
                    Линейная амортизация по каждому объекту CAPEX:
                    <div className="font-mono text-[10.5px] text-blue-900 mt-0.5">
                      Стоимость без НДС ÷ (Срок службы × 4 кв.)
                    </div>
                    <span className="text-slate-500">
                      Начисляется со следующего квартала после завершения вложений по объекту.
                    </span>
                  </div>

                  {items.length === 0 ? (
                    <div className="text-[11px] text-slate-500">
                      Статьи CAPEX в модели отсутствуют.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-700 flex items-center justify-between">
                        <span>Разбивка по объектам CAPEX ({PERIODS[q]}):</span>
                        <span className="text-slate-400 font-normal">
                          активно {activeItems.length} из {items.length}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40">
                        {items.map((d) => {
                          const qVal = d.values[q] ?? 0;
                          const isActive = qVal > 0;
                          const startLabel =
                            d.startDeprQ < PERIODS.length ? PERIODS[d.startDeprQ] : 'после горизонта 2027 Q4';
                          return (
                            <div key={d.itemId} className="p-2 text-[11px] space-y-0.5">
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => onJumpToRow('capex', d.itemId)}
                                  className="font-medium text-slate-800 hover:text-blue-700 text-left leading-snug cursor-pointer"
                                  title="Показать этот объект в разделе CAPEX"
                                >
                                  {d.name}
                                </button>
                                <span
                                  className={`font-mono tabular-nums font-semibold shrink-0 ${
                                    isActive ? 'text-red-700' : 'text-slate-400'
                                  }`}
                                >
                                  {isActive ? `−${formatNumberRu(qVal, 2)}` : '0,0'} млн ₽
                                </span>
                              </div>
                              <div className="text-[10.5px] text-slate-500 flex flex-wrap items-center justify-between gap-1">
                                {d.totalCapexExclVat > 0 && d.depreciationYears > 0 ? (
                                  <span className="font-mono">
                                    {formatNumberRu(d.totalCapexExclVat, 1)} млн ÷ ({d.depreciationYears} л. × 4 кв.) ={' '}
                                    {formatNumberRu(d.quarterlyDepr, 2)}/кв.
                                  </span>
                                ) : (
                                  <span>Нет вложений CAPEX или срок = 0</span>
                                )}
                                <span
                                  className={
                                    isActive ? 'text-emerald-700 font-medium' : 'text-amber-700'
                                  }
                                >
                                  {isActive
                                    ? `введён с ${startLabel}`
                                    : d.totalCapexExclVat > 0
                                      ? `старт с ${startLabel}`
                                      : ''}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between text-xs font-semibold pt-1 px-1">
                        <span className="text-slate-700">Итого за {PERIODS[q]}:</span>
                        <span className="font-mono tabular-nums text-red-700">
                          {formatNumberRu(selectedCell.value, 2)} млн ₽
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_opex' && (() => {
              const q = selectedCell.quarterIndex ?? 0;
              return (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-700">
                    Слагаемые OPEX за {PERIODS[q]}:
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40 text-[11px]">
                    {inspectorProject.opex.map((o) => {
                      const v = inspectorComputed.opexByItem[o.id]?.[q] ?? 0;
                      return (
                        <div key={o.id} className="px-2 py-1.5 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onJumpToRow('opex', o.id)}
                            className="text-slate-700 hover:text-blue-700 truncate text-left cursor-pointer"
                          >
                            {o.name}
                          </button>
                          <span className="font-mono tabular-nums font-medium text-red-700 shrink-0">
                            −{formatNumberRu(v, 2)} млн ₽
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_icf' && (() => {
              const q = selectedCell.quarterIndex ?? 0;
              return (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-700">
                    Отток CAPEX с НДС за {PERIODS[q]}:
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40 text-[11px]">
                    {inspectorProject.capex.map((c) => {
                      const base = inspectorComputed.capexByItem[c.id]?.[q] ?? 0;
                      const inclVat = base * (1 + c.vatRate / 100);
                      return (
                        <div key={c.id} className="px-2 py-1.5 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onJumpToRow('capex', c.id)}
                            className="text-slate-700 hover:text-blue-700 truncate text-left cursor-pointer"
                          >
                            {c.name} <span className="text-slate-400">(+{c.vatRate}% НДС)</span>
                          </button>
                          <span
                            className={`font-mono tabular-nums font-medium shrink-0 ${
                              inclVat > 0 ? 'text-red-700' : 'text-slate-400'
                            }`}
                          >
                            {inclVat > 0 ? `−${formatNumberRu(inclVat, 1)}` : '0,0'} млн ₽
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_vat' && (() => {
              const q = selectedCell.quarterIndex ?? 0;
              const outVat = inspectorComputed.revenueOutputVat?.[q] ?? 0;
              const inOpexVat = inspectorComputed.opexInputVat?.[q] ?? 0;
              const inCapexVat = inspectorComputed.capexInputVat?.[q] ?? 0;
              return (
                <div className="space-y-1.5 pt-2 border-t border-slate-100 text-[11px]">
                  <div className="font-semibold text-slate-700">
                    Компоненты НДС за {PERIODS[q]}:
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40">
                    <div className="px-2 py-1.5 flex justify-between">
                      <span className="text-slate-600">+ Входящий НДС по CAPEX (возмещение)</span>
                      <span className="font-mono text-emerald-700">+{formatNumberRu(inCapexVat, 2)}</span>
                    </div>
                    <div className="px-2 py-1.5 flex justify-between">
                      <span className="text-slate-600">+ Входящий НДС по OPEX (вычет)</span>
                      <span className="font-mono text-emerald-700">+{formatNumberRu(inOpexVat, 2)}</span>
                    </div>
                    <div className="px-2 py-1.5 flex justify-between">
                      <span className="text-slate-600">− Исходящий НДС с выручки</span>
                      <span className="font-mono text-red-700">−{formatNumberRu(outVat, 2)}</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Split-Screen Source Document Viewer with Highlighted Citation */}
          <div
            ref={docViewerRef}
            className="bg-white border border-slate-200 rounded-lg overflow-hidden"
          >
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                <span className="text-xs font-semibold text-slate-800 truncate">
                  Первоисточник (трассировка)
                </span>
              </div>
              <select
                value={displayedDoc?.id ?? ''}
                onChange={(e) => onSelectDocument(e.target.value)}
                className="text-[11px] text-slate-700 bg-white border border-slate-200 rounded px-1.5 py-0.5 max-w-[155px] truncate focus:outline-none"
              >
                {project.documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            {displayedDoc ? (
              <div className="p-3.5 space-y-3">
                <div className="text-[11px] text-slate-500">
                  {displayedDoc.name} · {displayedDoc.uploadedAt}
                </div>
                <p className="text-xs text-slate-600">{displayedDoc.summary}</p>

                {/* Linked Model Drivers from this Document */}
                {(() => {
                  const linkedRows: Array<{
                    section: 'parameters' | 'capex' | 'opex';
                    sectionLabel: string;
                    id: string;
                    name: string;
                    line: number;
                  }> = [
                    ...project.parameters
                      .filter((p) => p.sourceRef?.docId === displayedDoc.id)
                      .map((p) => ({
                        section: 'parameters' as const,
                        sectionLabel: 'Параметр',
                        id: p.id,
                        name: p.name,
                        line: p.sourceRef!.lineNumber,
                      })),
                    ...project.capex
                      .filter((c) => c.sourceRef?.docId === displayedDoc.id)
                      .map((c) => ({
                        section: 'capex' as const,
                        sectionLabel: 'CAPEX',
                        id: c.id,
                        name: c.name,
                        line: c.sourceRef!.lineNumber,
                      })),
                    ...project.opex
                      .filter((o) => o.sourceRef?.docId === displayedDoc.id)
                      .map((o) => ({
                        section: 'opex' as const,
                        sectionLabel: 'OPEX',
                        id: o.id,
                        name: o.name,
                        line: o.sourceRef!.lineNumber,
                      })),
                  ];

                  if (linkedRows.length === 0) return null;
                  return (
                    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-md space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-700">
                        Связанные статьи модели ({linkedRows.length})
                      </div>
                      <div className="space-y-1">
                        {linkedRows.map((lr) => (
                          <button
                            key={`${lr.section}_${lr.id}`}
                            type="button"
                            onClick={() => onJumpToRow(lr.section, lr.id)}
                            className="w-full text-left flex items-center justify-between gap-2 text-[11px] px-1.5 py-1 hover:bg-white rounded transition-colors cursor-pointer"
                          >
                            <span className="truncate text-slate-800">{lr.name}</span>
                            <span className="text-slate-400 font-mono shrink-0">
                              {lr.sectionLabel} · #{lr.line}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {displayedDoc.pages.map((page) => (
                  <div
                    key={page.pageNumber}
                    className="border border-slate-200 rounded-md overflow-hidden"
                  >
                    <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600 flex items-center justify-between">
                      <span className="truncate">{page.title}</span>
                      <span className="font-mono text-slate-400 shrink-0">
                        Стр. {page.pageNumber}
                      </span>
                    </div>
                    <div className="p-2 space-y-1 font-mono text-[11px] leading-relaxed bg-white">
                      {page.lines.map((line) => {
                        const isCited =
                          activeHighlightLine === line.lineNumber &&
                          (!selectedCell?.sourceRef ||
                            selectedCell.sourceRef.docId === displayedDoc.id ||
                            activeDocument?.id === displayedDoc.id);
                        return (
                          <div
                            key={line.lineNumber}
                            className={`px-1.5 py-1 rounded-xs transition-colors ${
                              isCited
                                ? 'bg-amber-100/90 text-slate-950 ring-1 ring-amber-300 font-medium'
                                : 'text-slate-600'
                            }`}
                          >
                            {line.text}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 text-xs text-slate-500">
                Нет привязанного документа. Загрузите смету или КП в левой панели.
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
