import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Loader2,
  Network,
  RotateCcw,
  Table2,
} from 'lucide-react';
import type { KnowledgeCitation } from '../shared/contracts/knowledge';
import type { SelectedCellInfo, SourceReference } from '../shared/contracts/model';
import type { KnowledgeFocusTarget } from './features/knowledge/constants';
import { DashboardScenariosView } from './components/DashboardScenariosView';
import { DriverGraphView } from './components/DriverGraphView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FinancialGrid } from './components/FinancialGrid';
import { IngestDocumentModal } from './components/IngestDocumentModal';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { CenterViewMode, LeftNavigation, NavSectionKey } from './components/LeftNavigation';
import { NewProjectModal } from './components/NewProjectModal';
import { RightCopilotPanel, RightPanelTab } from './components/RightCopilotPanel';
import { TopBarAndKpiStrip } from './components/TopBarAndKpiStrip';
import type { DemoDocumentTemplate } from './data/demoDocuments';
import { useModelEvaluation } from './hooks/useModelEvaluation';
import { useProjectWorkspace } from './hooks/useProjectWorkspace';
import { useToast } from './hooks/useToast';

const LAYER_TABS: Array<[NavSectionKey, string]> = [
  ['all', 'Все слои'],
  ['parameters', 'Параметры'],
  ['capex', 'CAPEX'],
  ['opex', 'OPEX'],
  ['cashflow', 'CashFlow'],
];

export default function App() {
  const { toastMessage, showToast } = useToast();

  // Pure UI layout & selection state
  const [activeSection, setActiveSection] = useState<NavSectionKey>('all');
  const [centerView, setCenterView] = useState<CenterViewMode>('dashboard');
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<RightPanelTab>('chat');
  const [uploadModalOpen, setUploadModalOpen] = useState<boolean>(false);
  const [newProjectModalOpen, setNewProjectModalOpen] = useState<boolean>(false);
  const [prefillDemoDoc, setPrefillDemoDoc] = useState<DemoDocumentTemplate | null>(null);
  const [selectedCell, setSelectedCell] = useState<SelectedCellInfo | null>(null);
  const [focusedRow, setFocusedRow] = useState<{
    section: 'parameters' | 'capex' | 'opex' | 'cashflow';
    rowId?: string;
    seq: number;
  } | null>(null);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [knowledgeFocus, setKnowledgeFocus] = useState<KnowledgeFocusTarget | null>(null);

  const handleResetSelection = useCallback(() => {
    setSelectedCell(null);
    setActiveDocId(null);
    setHighlightedLine(null);
    setCenterView('dashboard');
  }, []);

  const handleFocusTable = useCallback(() => {
    setCenterView('table');
    setActiveSection('all');
  }, []);

  const handleOpenIngestModal = useCallback((demo: DemoDocumentTemplate | null) => {
    setPrefillDemoDoc(demo);
    setUploadModalOpen(true);
  }, []);

  const handleOpenDocumentInspector = useCallback(
    (docId: string, lineNumber: number | null, tab: 'chat' | 'inspector') => {
      setActiveDocId(docId);
      setHighlightedLine(lineNumber);
      setRightPanelOpen(true);
      setRightTab(tab);
    },
    []
  );

  const handleOpenKnowledgeCitation = useCallback((cit: KnowledgeCitation) => {
    setCenterView('knowledge');
    setKnowledgeFocus({
      kind: cit.kind,
      docId: cit.docId,
      chunkId: cit.chunkId,
      entityId: cit.entityId,
      pastProjectId: cit.pastProjectId,
      source: cit.source,
      title: cit.title,
      seq: Date.now(),
    });
  }, []);

  // Domain workspace state & backend actions
  const workspace = useProjectWorkspace({
    showToast,
    onResetSelection: handleResetSelection,
    onFocusTable: handleFocusTable,
    onOpenIngestModal: handleOpenIngestModal,
    onOpenDocumentInspector: handleOpenDocumentInspector,
  });

  // Authoritative backend calculation sync (debounced + abortable + retryable)
  const { evaluation, evalError, retryEvaluation } = useModelEvaluation({
    project: workspace.activeProject,
    activeScenarioId: workspace.activeScenarioId,
    pendingChanges: workspace.pendingChanges,
    shockPct: workspace.shockPct,
    onError: showToast,
  });

  const allAuditFindings = useMemo(() => {
    const det = evaluation?.deterministicAudit ?? [];
    return [...det, ...workspace.aiAuditFindings];
  }, [evaluation, workspace.aiAuditFindings]);

  const handleOpenSourceRef = useCallback((ref: SourceReference) => {
    setActiveDocId(ref.docId);
    setHighlightedLine(ref.lineNumber);
    setRightPanelOpen(true);
    setRightTab('inspector');
  }, []);

  const handleOpenDocument = useCallback(
    (docId: string, lineNumber?: number) => {
      const foundDoc = workspace.activeProject.documents.find((d) => d.id === docId);
      setActiveDocId(docId);
      setHighlightedLine(lineNumber ?? null);
      setRightPanelOpen(true);
      setRightTab('inspector');
      if (foundDoc) {
        showToast(
          `Открыт «${foundDoc.name}»${lineNumber ? ` (строка #${lineNumber})` : ''} в панели «Инспектор» справа`
        );
      }
    },
    [showToast, workspace.activeProject.documents]
  );

  const handleJumpToRow = useCallback(
    (section: 'parameters' | 'capex' | 'opex' | 'cashflow', rowId?: string) => {
      setActiveSection((prev) => (prev === 'all' || prev === section ? prev : section));
      setCenterView('table');
      setFocusedRow({ section, rowId, seq: Date.now() });
    },
    []
  );

  const activeDocument =
    workspace.activeProject.documents.find((d) => d.id === activeDocId) ?? null;

  if (!evaluation) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-white text-slate-600 text-sm p-6">
        {evalError ? (
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-rose-700 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Не удалось подключиться к расчётному ядру</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{evalError}</p>
            <button
              type="button"
              onClick={retryEvaluation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Повторить загрузку</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
            <span>Инициализация расчётного ядра ФЭМ Лаб...</span>
          </div>
        )}
      </div>
    );
  }

  const {
    baseComputed,
    computed,
    previewProject,
    previewComputed,
    scenarioComparisons,
    waterfallQuarterly,
    waterfallBridge,
    tornadoBars,
    diffImpacts,
  } = evaluation;

  const hasPendingDiffs = workspace.activePendingList.length > 0;
  const kpisShown = hasPendingDiffs ? previewComputed.kpis : computed.kpis;
  const kpisBaseline = hasPendingDiffs ? computed.kpis : baseComputed.kpis;
  const deltaContextLabel = hasPendingDiffs
    ? 'Предпросмотр правок ИИ'
    : workspace.activeScenarioId !== 'base'
      ? 'vs Базовый сценарий'
      : null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-white text-slate-900">
      <TopBarAndKpiStrip
        projects={workspace.projects}
        activeProject={workspace.activeProject}
        onSelectProject={workspace.handleSelectProject}
        onOpenNewProjectModal={() => setNewProjectModalOpen(true)}
        activeScenarioId={workspace.activeScenarioId}
        onSelectScenario={workspace.setActiveScenarioId}
        kpis={kpisShown}
        baselineKpis={kpisBaseline}
        deltaContextLabel={deltaContextLabel}
        onExportExcel={workspace.handleExportExcel}
        isExporting={workspace.isExporting}
        rightPanelOpen={rightPanelOpen}
        onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftNavigation
          project={workspace.activeProject}
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          centerView={centerView}
          onSelectCenterView={setCenterView}
          activeScenarioId={workspace.activeScenarioId}
          onSelectScenario={workspace.setActiveScenarioId}
          onOpenDocument={handleOpenDocument}
          onOpenUploadModal={() => handleOpenIngestModal(null)}
          pendingDiffCount={workspace.activePendingList.length}
        />

        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-white">
          <div className="px-4 py-1.5 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {(
                [
                  ['table', 'Таблица', Table2, ''],
                  ['graph', 'Граф драйверов', Network, ''],
                  ['dashboard', 'Сценарии и дашборд', BarChart3, ''],
                  ['knowledge', 'База знаний', BookOpen, 'text-blue-600'],
                ] as const
              ).map(([mode, label, Icon, iconClass]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setCenterView(mode)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    centerView === mode
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${iconClass}`} />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {centerView === 'table' && (
              <div className="hidden lg:flex items-center gap-1 text-xs">
                {LAYER_TABS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveSection(key)}
                    className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      activeSection === key
                        ? 'bg-slate-900 text-white font-medium'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <ErrorBoundary fallbackTitle="Ошибка отображения рабочей области">
            {centerView === 'table' && (
              <FinancialGrid
                project={workspace.activeProject}
                previewProject={previewProject}
                computed={computed}
                previewComputed={previewComputed}
                activeSection={activeSection}
                focusedRow={focusedRow}
                selectedCell={selectedCell}
                onSelectCell={(info) => {
                  setSelectedCell(info);
                  if (info.sourceRef) {
                    setActiveDocId(info.sourceRef.docId);
                    setHighlightedLine(info.sourceRef.lineNumber);
                  }
                }}
                onOpenSourceRef={handleOpenSourceRef}
                onUpdateParameter={workspace.handleUpdateParameter}
                onUpdateCapexCell={workspace.handleUpdateCapexCell}
                onUpdateOpexFormula={workspace.handleUpdateOpexFormula}
                onApproveAiOrigin={workspace.handleApproveAiOrigin}
                onAddManualParameter={workspace.handleAddManualParameter}
                onAddManualCapex={workspace.handleAddManualCapex}
                onAddManualOpex={workspace.handleAddManualOpex}
                pendingChanges={workspace.pendingChanges}
                onAcceptDiff={workspace.handleAcceptDiff}
                onRejectDiff={workspace.handleRejectDiff}
                onAcceptAllDiffs={workspace.handleAcceptAllDiffs}
                onRejectAllDiffs={workspace.handleRejectAllDiffs}
                auditFindings={allAuditFindings}
                activeScenarioId={workspace.activeScenarioId}
                diffImpacts={diffImpacts}
                onOpenInspector={() => {
                  setRightPanelOpen(true);
                  setRightTab('inspector');
                }}
              />
            )}

            {centerView === 'graph' && (
              <DriverGraphView
                project={previewProject}
                computed={previewComputed}
                onJumpToRow={handleJumpToRow}
                onOpenDocument={handleOpenDocument}
              />
            )}

            {centerView === 'dashboard' && (
              <DashboardScenariosView
                project={previewProject}
                activeScenarioId={workspace.activeScenarioId}
                onSelectScenario={workspace.setActiveScenarioId}
                computed={previewComputed}
                scenarioComparisons={scenarioComparisons}
                waterfallQuarterly={waterfallQuarterly}
                waterfallBridge={waterfallBridge}
                tornadoBars={tornadoBars}
                shockPct={workspace.shockPct}
                onChangeShockPct={workspace.setShockPct}
                onOpenUploadModal={() => handleOpenIngestModal(null)}
                onOpenUploadWithDemo={(demo) => handleOpenIngestModal(demo)}
                onUpdateParameter={workspace.handleUpdateParameter}
                onUpdateRevenueFormula={workspace.handleUpdateRevenueFormula}
                onUpdateOpexFormula={workspace.handleUpdateOpexFormula}
                onUpdateSourceLink={workspace.handleUpdateSourceLink}
                onAddLinkedDriver={workspace.handleAddLinkedDriver}
                onOpenDocument={handleOpenDocument}
              />
            )}

            {centerView === 'knowledge' && (
              <KnowledgeBaseView
                project={workspace.activeProject}
                focusedTarget={knowledgeFocus}
                onAskAgentWithPrompt={(prompt) => {
                  setRightPanelOpen(true);
                  setRightTab('chat');
                  workspace.handleSendChat(prompt);
                }}
                onNotify={showToast}
              />
            )}
          </ErrorBoundary>
        </main>

        {rightPanelOpen && (
          <ErrorBoundary fallbackTitle="Ошибка панели Копилота">
            <RightCopilotPanel
              activeTab={rightTab}
              onChangeTab={setRightTab}
              project={workspace.activeProject}
              previewProject={previewProject}
              activeScenarioId={workspace.activeScenarioId}
              computed={computed}
              previewComputed={previewComputed}
              diffImpacts={diffImpacts}
              messages={workspace.messages}
              isSendingChat={workspace.isSendingChat}
              onSendChat={workspace.handleSendChat}
              pendingChanges={workspace.pendingChanges}
              onAcceptDiff={workspace.handleAcceptDiff}
              onRejectDiff={workspace.handleRejectDiff}
              onAcceptAllDiffs={workspace.handleAcceptAllDiffs}
              onRejectAllDiffs={workspace.handleRejectAllDiffs}
              auditFindings={allAuditFindings}
              isRunningAudit={workspace.isRunningAudit}
              onRunAiAudit={workspace.handleRunAiAudit}
              onJumpToRow={handleJumpToRow}
              selectedCell={selectedCell}
              activeDocument={activeDocument}
              highlightedLine={highlightedLine}
              onSelectDocument={(id) => {
                setActiveDocId(id);
                setHighlightedLine(null);
              }}
              onOpenUploadModal={() => handleOpenIngestModal(null)}
              onApproveAiOrigin={workspace.handleApproveAiOrigin}
              onOpenKnowledgeBase={() => setCenterView('knowledge')}
              onOpenKnowledgeCitation={handleOpenKnowledgeCitation}
            />
          </ErrorBoundary>
        )}
      </div>

      <NewProjectModal
        isOpen={newProjectModalOpen}
        onClose={() => setNewProjectModalOpen(false)}
        onCreateProject={workspace.handleCreateProject}
      />

      <IngestDocumentModal
        isOpen={uploadModalOpen}
        onClose={() => {
          setUploadModalOpen(false);
          setPrefillDemoDoc(null);
        }}
        project={workspace.activeProject}
        initialDemoDoc={prefillDemoDoc}
        onIngestSuccess={workspace.handleIngestSuccess}
      />

      {toastMessage && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
