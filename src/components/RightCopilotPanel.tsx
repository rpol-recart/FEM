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
import { extractFormulaIdentifiers, formulaToReadableChips } from '../engine/safeFormula';

export type RightPanelTab = 'chat' | 'audit' | 'inspector';

interface RightCopilotPanelProps {
  activeTab: RightPanelTab;
  onChangeTab: (tab: RightPanelTab) => void;
  project: FinancialProject;
  computed: ComputedModelResult;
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
  computed,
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
}) => {
  const [input, setInput] = useState('');
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const docViewerRef = useRef<HTMLDivElement>(null);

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

  const paramNamesMap: Record<string, string> = {};
  project.parameters.forEach((p) => {
    paramNamesMap[p.id] = p.name;
  });

  // Resolve values of variables used in selected cell formula
  const formulaVarValues = React.useMemo(() => {
    if (!selectedCell?.formula) return [];
    const q = selectedCell.quarterIndex ?? 0;
    const ids = extractFormulaIdentifiers(selectedCell.formula);
    return ids.map((id) => {
      if (id === 'volume') {
        return { id, label: 'Объем выпуска', value: `${formatNumberRu(computed.volume[q], 1)} тыс. ед.` };
      }
      if (id === 'revenue') {
        return { id, label: 'Выручка (без НДС)', value: `${formatNumberRu(computed.revenueExclVat[q], 1)} млн ₽` };
      }
      if (id === 'rampUp') {
        return { id, label: 'Загрузка линий', value: `${formatNumberRu(computed.rampUp[q], 0)}%` };
      }
      if (id === 'inflationFactor') {
        return { id, label: 'Индекс инфляции', value: formatNumberRu(computed.inflationFactor[q], 3) };
      }
      const p = project.parameters.find((x) => x.id === id);
      if (p) {
        const v = Array.isArray(p.value) ? p.value[q] ?? 0 : p.value;
        return { id, label: p.name, value: `${formatNumberRu(v, 1)} ${p.unit}` };
      }
      return { id, label: id, value: '—' };
    });
  }, [selectedCell, computed, project.parameters]);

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
            <div className="p-3 bg-violet-50/80 border-b border-violet-200 space-y-2 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-violet-900">
                  Ожидают подтверждения ({activePending.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onAcceptAllDiffs}
                    className="text-emerald-700 hover:text-emerald-900 font-semibold cursor-pointer"
                  >
                    Принять всё
                  </button>
                  <span className="text-slate-300">/</span>
                  <button
                    type="button"
                    onClick={onRejectAllDiffs}
                    className="text-slate-600 hover:text-red-700 cursor-pointer"
                  >
                    Отклонить
                  </button>
                </div>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {activePending.map((diff) => (
                  <div
                    key={diff.id}
                    className="p-2 bg-white border border-violet-200/80 rounded-md text-xs flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">{diff.title}</div>
                      {diff.rationale && (
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {diff.rationale}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onAcceptDiff(diff.id)}
                        className="p-1 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                        title="Принять"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectDiff(diff.id)}
                        className="p-1 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                        title="Отклонить"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {messages.map((msg) => {
              const linkedProposals = (msg.proposalIds ?? [])
                .map((id) => pendingChanges.find((p) => p.id === id))
                .filter(Boolean) as ProposedChange[];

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

                    {linkedProposals.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-1.5">
                        {linkedProposals.map((pr) => (
                          <div
                            key={pr.id}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="text-slate-700 truncate font-medium">
                              {pr.title}
                            </span>
                            <span
                              className={`shrink-0 font-medium ${
                                pr.status === 'accepted'
                                  ? 'text-emerald-700'
                                  : pr.status === 'rejected'
                                    ? 'text-slate-400 line-through'
                                    : 'text-violet-700'
                              }`}
                            >
                              {pr.status === 'accepted'
                                ? 'Принято'
                                : pr.status === 'rejected'
                                  ? 'Отклонено'
                                  : 'В Diff'}
                            </span>
                          </div>
                        ))}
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
                    {formatNumberRu(selectedCell.value, 1)}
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
                <div className="flex flex-wrap items-center gap-1 p-2 bg-slate-50 border border-slate-200/80 rounded-md">
                  <span className="text-xs font-mono text-slate-400">=</span>
                  {formulaToReadableChips(selectedCell.formula, paramNamesMap).map((c, idx) =>
                    c.kind === 'var' ? (
                      <span
                        key={idx}
                        className="px-1.5 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xs"
                      >
                        {c.label}
                      </span>
                    ) : (
                      <span key={idx} className="text-xs font-mono text-slate-700">
                        {c.label}
                      </span>
                    )
                  )}
                </div>

                {formulaVarValues.length > 0 && (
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
