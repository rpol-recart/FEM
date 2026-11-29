import React, { useState, useMemo, useCallback } from 'react';
import { Table2, Network, BarChart3, BookOpen } from 'lucide-react';
import { INITIAL_PROJECTS } from './data/initialModel';
import {
  applyProposedChangesToProject,
  computeFinancialModel,
  runDeterministicAudit,
} from './engine/calcEngine';
import {
  AuditFinding,
  ChatMessage,
  FinancialProject,
  ProposedChange,
  SelectedCellInfo,
  SourceDocument,
  SourceReference,
} from './types/model';
import { TopBarAndKpiStrip } from './components/TopBarAndKpiStrip';
import { CenterViewMode, LeftNavigation, NavSectionKey } from './components/LeftNavigation';
import { FinancialGrid } from './components/FinancialGrid';
import { DriverGraphView } from './components/DriverGraphView';
import { DashboardScenariosView } from './components/DashboardScenariosView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { RightCopilotPanel, RightPanelTab } from './components/RightCopilotPanel';
import { IngestDocumentModal } from './components/IngestDocumentModal';
import { NewProjectModal } from './components/NewProjectModal';
import { createBlankProject, DemoDocumentTemplate } from './data/demoDocuments';

function formatTimeNow(): string {
  return new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export default function App() {
  const [projects, setProjects] = useState<FinancialProject[]>(INITIAL_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState<string>(INITIAL_PROJECTS[0].id);
  const [activeScenarioId, setActiveScenarioId] = useState<string>('base');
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

  const [pendingChanges, setPendingChanges] = useState<ProposedChange[]>([]);
  const [aiAuditFindings, setAiAuditFindings] = useState<AuditFinding[]>([]);
  const [isSendingChat, setIsSendingChat] = useState<boolean>(false);
  const [isRunningAudit, setIsRunningAudit] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg_welcome',
      sender: 'agent',
      agentRole: 'analyst',
      timestamp: formatTimeNow(),
      text: 'Модель загружена в детерминированное ядро (Параметры → CAPEX/OPEX → CashFlow). Опишите новую формулу драйвера, стресс-сценарий или загрузите смету — все правки появятся в таблице в режиме Diff до вашего подтверждения.',
    },
  ]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  // Project with pending AI diffs applied non-destructively for live preview
  const activePendingList = useMemo(
    () => pendingChanges.filter((c) => c.status === 'pending'),
    [pendingChanges]
  );
  const hasPendingDiffs = activePendingList.length > 0;

  const previewProject = useMemo(
    () =>
      hasPendingDiffs
        ? applyProposedChangesToProject(activeProject, pendingChanges, true)
        : activeProject,
    [activeProject, pendingChanges, hasPendingDiffs]
  );

  // Deterministic computations
  const baseComputed = useMemo(
    () => computeFinancialModel(activeProject, 'base'),
    [activeProject]
  );
  const computed = useMemo(
    () => computeFinancialModel(activeProject, activeScenarioId),
    [activeProject, activeScenarioId]
  );
  const previewComputed = useMemo(
    () =>
      hasPendingDiffs
        ? computeFinancialModel(previewProject, activeScenarioId)
        : computed,
    [previewProject, activeScenarioId, hasPendingDiffs, computed]
  );

  // Combine deterministic audit + AI audit findings
  const allAuditFindings = useMemo(() => {
    const det = runDeterministicAudit(activeProject, computed);
    return [...det, ...aiAuditFindings];
  }, [activeProject, computed, aiAuditFindings]);

  // Update active project helper
  const updateActiveProject = useCallback(
    (updater: (prev: FinancialProject) => FinancialProject) => {
      setProjects((list) =>
        list.map((p) => (p.id === activeProject.id ? updater(p) : p))
      );
    },
    [activeProject.id]
  );

  const handleSelectProject = (id: string) => {
    setActiveProjectId(id);
    setActiveScenarioId('base');
    setPendingChanges([]);
    setAiAuditFindings([]);
    setSelectedCell(null);
    setActiveDocId(null);
    setHighlightedLine(null);
  };

  const handleCreateProject = (
    name: string,
    industry: string,
    nextAction: 'empty' | 'upload' | DemoDocumentTemplate
  ) => {
    const newProj = createBlankProject(name, industry);
    setProjects((prev) => [newProj, ...prev]);
    setActiveProjectId(newProj.id);
    setActiveScenarioId('base');
    setPendingChanges([]);
    setAiAuditFindings([]);
    setSelectedCell(null);
    setActiveDocId(null);
    setHighlightedLine(null);
    setCenterView('dashboard');

    if (nextAction === 'empty') {
      showToast(`Создан пустой проект «${newProj.name}»`);
    } else if (nextAction === 'upload') {
      setPrefillDemoDoc(null);
      setUploadModalOpen(true);
      showToast(`Создан проект «${newProj.name}» — загрузите смету или ТЭО`);
    } else {
      setPrefillDemoDoc(nextAction);
      setUploadModalOpen(true);
      showToast(`Создан проект «${newProj.name}» — подставлен документ «${nextAction.fileName}»`);
    }
  };

  // Manual edits
  const handleUpdateParameter = (paramId: string, newVal: number | number[]) => {
    updateActiveProject((prev) => ({
      ...prev,
      parameters: prev.parameters.map((p) =>
        p.id === paramId ? { ...p, value: newVal, origin: 'input' } : p
      ),
    }));
  };

  const handleUpdateCapexCell = (capexId: string, qIdx: number, newVal: number) => {
    updateActiveProject((prev) => ({
      ...prev,
      capex: prev.capex.map((c) => {
        if (c.id !== capexId) return c;
        const nextSched = [...c.schedule];
        nextSched[qIdx] = newVal;
        return { ...c, schedule: nextSched, origin: 'input' };
      }),
    }));
  };

  const handleUpdateOpexFormula = (opexId: string, newFormula: string) => {
    updateActiveProject((prev) => ({
      ...prev,
      opex: prev.opex.map((o) =>
        o.id === opexId ? { ...o, formula: newFormula, origin: 'link' } : o
      ),
    }));
    showToast('Формула драйвера OPEX обновлена и пересчитана');
  };

  const handleUpdateRevenueFormula = (revId: string, newFormula: string) => {
    updateActiveProject((prev) => ({
      ...prev,
      revenueStreams: (prev.revenueStreams ?? []).map((r) =>
        r.id === revId ? { ...r, formula: newFormula, origin: 'link' } : r
      ),
    }));
    showToast('Формула потока выручки обновлена и пересчитана');
  };

  const handleAddManualParameter = (param: {
    id: string;
    name: string;
    unit: string;
    value: number;
  }) => {
    updateActiveProject((prev) => {
      if (prev.parameters.some((p) => p.id === param.id)) {
        return {
          ...prev,
          parameters: prev.parameters.map((p) =>
            p.id === param.id
              ? { ...p, name: param.name, unit: param.unit, value: param.value, origin: 'input' }
              : p
          ),
        };
      }
      return {
        ...prev,
        parameters: [
          ...prev.parameters,
          {
            id: param.id,
            name: param.name,
            group: 'production',
            unit: param.unit,
            value: param.value,
            origin: 'input',
          },
        ],
      };
    });
    showToast(`Добавлен параметр «${param.name}» (${param.id})`);
  };

  const handleApproveAiOrigin = (section: 'parameters' | 'capex' | 'opex', id: string) => {
    updateActiveProject((prev) => {
      if (section === 'parameters') {
        return {
          ...prev,
          parameters: prev.parameters.map((p) =>
            p.id === id ? { ...p, origin: 'input' } : p
          ),
        };
      }
      if (section === 'capex') {
        return {
          ...prev,
          capex: prev.capex.map((c) => (c.id === id ? { ...c, origin: 'input' } : c)),
        };
      }
      return {
        ...prev,
        opex: prev.opex.map((o) => (o.id === id ? { ...o, origin: 'link' } : o)),
      };
    });
    showToast('Позиция подтверждена финансистом');
  };

  const handleAddManualCapex = (name: string) => {
    const newId = `capex_manual_${Date.now()}`;
    updateActiveProject((prev) => ({
      ...prev,
      capex: [
        ...prev.capex,
        {
          id: newId,
          name,
          category: 'Оборудование',
          schedule: [0, 5, 0, 0, 0, 0, 0, 0],
          vatRate: 20,
          paymentDelayQuarters: 0,
          depreciationYears: 5,
          origin: 'input',
        },
      ],
    }));
  };

  const handleAddManualOpex = (name: string, formula: string) => {
    const newId = `opex_manual_${Date.now()}`;
    updateActiveProject((prev) => ({
      ...prev,
      opex: [
        ...prev.opex,
        {
          id: newId,
          name,
          category: 'Обслуживание и логистика',
          formula,
          vatRate: 20,
          origin: 'link',
        },
      ],
    }));
  };

  const handleUpdateSourceLink = (
    section: 'parameters' | 'revenue' | 'capex' | 'opex',
    id: string,
    sourceRef: SourceReference | undefined
  ) => {
    updateActiveProject((prev) => {
      if (section === 'parameters') {
        return {
          ...prev,
          parameters: prev.parameters.map((p) => (p.id === id ? { ...p, sourceRef } : p)),
        };
      }
      if (section === 'revenue') {
        return {
          ...prev,
          revenueStreams: (prev.revenueStreams ?? []).map((r) =>
            r.id === id ? { ...r, sourceRef } : r
          ),
        };
      }
      if (section === 'capex') {
        return {
          ...prev,
          capex: prev.capex.map((c) => (c.id === id ? { ...c, sourceRef } : c)),
        };
      }
      return {
        ...prev,
        opex: prev.opex.map((o) => (o.id === id ? { ...o, sourceRef } : o)),
      };
    });
    if (sourceRef) {
      showToast(`Связь обновлена → ${sourceRef.docName} (#${sourceRef.lineNumber})`);
    }
  };

  const handleAddLinkedDriver = (payload: {
    kind: 'opex' | 'capex' | 'revenue';
    name: string;
    formula?: string;
    capexQ2Amount?: number;
    vatRate: number;
    sourceRef?: SourceReference;
  }) => {
    if (payload.kind === 'revenue') {
      const newId = `rev_linked_${Date.now()}`;
      updateActiveProject((prev) => ({
        ...prev,
        revenueStreams: [
          ...(prev.revenueStreams ?? []),
          {
            id: newId,
            name: payload.name,
            unit: 'тыс. т',
            formula: payload.formula || '10.0 * inflationFactor',
            vatRate: payload.vatRate,
            origin: 'link',
            sourceRef: payload.sourceRef,
          },
        ],
      }));
      showToast(`Добавлен поток выручки «${payload.name}»`);
    } else if (payload.kind === 'opex') {
      const newId = `opex_linked_${Date.now()}`;
      updateActiveProject((prev) => ({
        ...prev,
        opex: [
          ...prev.opex,
          {
            id: newId,
            name: payload.name,
            category: 'Обслуживание и логистика',
            formula: payload.formula || '1.0 * inflationFactor',
            vatRate: payload.vatRate,
            origin: 'link',
            sourceRef: payload.sourceRef,
          },
        ],
      }));
      showToast(`Добавлен драйвер OPEX «${payload.name}»`);
    } else {
      const newId = `capex_linked_${Date.now()}`;
      const amt = Math.max(0, payload.capexQ2Amount ?? 0);
      updateActiveProject((prev) => ({
        ...prev,
        capex: [
          ...prev.capex,
          {
            id: newId,
            name: payload.name,
            category: 'Оборудование',
            schedule: [0, amt, 0, 0, 0, 0, 0, 0],
            vatRate: payload.vatRate,
            paymentDelayQuarters: 0,
            depreciationYears: 10,
            origin: 'input',
            sourceRef: payload.sourceRef,
          },
        ],
      }));
      showToast(`Добавлена статья CAPEX «${payload.name}» (${amt} млн ₽)`);
    }
  };

  // Diff Accept / Reject
  const handleAcceptDiff = (diffId: string) => {
    const target = pendingChanges.find((c) => c.id === diffId);
    if (!target || target.status !== 'pending') return;

    const acceptedOne: ProposedChange = { ...target, status: 'accepted' };
    updateActiveProject((prev) => applyProposedChangesToProject(prev, [acceptedOne], false));
    setPendingChanges((list) =>
      list.map((c) => (c.id === diffId ? { ...c, status: 'accepted' } : c))
    );

    if (target.type === 'create_scenario') {
      setActiveScenarioId(`sc_${target.id}`);
    }
    showToast(`Принято: ${target.title}`);
  };

  const handleRejectDiff = (diffId: string) => {
    setPendingChanges((list) =>
      list.map((c) => (c.id === diffId ? { ...c, status: 'rejected' } : c))
    );
  };

  const handleAcceptAllDiffs = () => {
    const toAccept = pendingChanges
      .filter((c) => c.status === 'pending')
      .map((c) => ({ ...c, status: 'accepted' as const }));
    if (toAccept.length === 0) return;

    updateActiveProject((prev) => applyProposedChangesToProject(prev, toAccept, false));
    setPendingChanges((list) =>
      list.map((c) => (c.status === 'pending' ? { ...c, status: 'accepted' } : c))
    );

    const createdScen = toAccept.find((c) => c.type === 'create_scenario');
    if (createdScen) {
      setActiveScenarioId(`sc_${createdScen.id}`);
    }
    showToast(`Принято изменений: ${toAccept.length}`);
  };

  const handleRejectAllDiffs = () => {
    setPendingChanges((list) =>
      list.map((c) => (c.status === 'pending' ? { ...c, status: 'rejected' } : c))
    );
    showToast('Предложенные правки отклонены');
  };

  // Real LLM Multi-Agent Chat
  const handleSendChat = async (text: string) => {
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      text,
      timestamp: formatTimeNow(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsSendingChat(true);

    try {
      const resp = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          project: activeProject,
          activeScenarioId,
          history: messages.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Ошибка обращения к LLM-агенту');
      }

      const newProposals: ProposedChange[] = Array.isArray(data.proposedChanges)
        ? data.proposedChanges
        : [];
      if (newProposals.length > 0) {
        setPendingChanges((prev) => [...prev, ...newProposals]);
        setCenterView('table');
      }

      const agentMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        sender: 'agent',
        agentRole: data.agentRole ?? 'analyst',
        text: data.reply ?? 'Готово.',
        timestamp: formatTimeNow(),
        proposalIds: newProposals.map((p) => p.id),
        knowledgeCitations: Array.isArray(data.knowledgeCitations)
          ? data.knowledgeCitations
          : undefined,
      };
      setMessages((prev) => [...prev, agentMsg]);
    } catch (err) {
      const errMsg: ChatMessage = {
        id: `err_${Date.now()}`,
        sender: 'agent',
        agentRole: 'analyst',
        text: err instanceof Error ? err.message : 'Не удалось получить ответ от агента.',
        timestamp: formatTimeNow(),
        error: true,
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setIsSendingChat(false);
    }
  };

  // Real Document Ingestion callback (supports direct dashboard apply or table Diff mode)
  const handleIngestSuccess = (
    doc: SourceDocument,
    summary: string,
    changes: ProposedChange[],
    applyImmediately = false
  ) => {
    if (applyImmediately && changes.length > 0) {
      const acceptedChanges = changes.map((c) => ({ ...c, status: 'accepted' as const }));
      updateActiveProject((prev) => {
        const withDoc: FinancialProject = {
          ...prev,
          documents: [doc, ...prev.documents],
        };
        return applyProposedChangesToProject(withDoc, acceptedChanges, false);
      });
      setPendingChanges((prev) => [...prev, ...acceptedChanges]);
    } else {
      updateActiveProject((prev) => ({
        ...prev,
        documents: [doc, ...prev.documents],
      }));
      if (changes.length > 0) {
        setPendingChanges((prev) => [...prev, ...changes]);
      }
      setCenterView('table');
      setActiveSection('all');
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `parse_${Date.now()}`,
        sender: 'agent',
        agentRole: 'parser',
        timestamp: formatTimeNow(),
        text: applyImmediately
          ? `Документ «${doc.name}» загружен, настроенные связи и драйверы (${changes.length}) применены к модели. ${summary}`
          : `Документ «${doc.name}» разобран. ${summary} Сформировано правок для проверки в Diff: ${changes.length}.`,
        proposalIds: changes.map((c) => c.id),
      },
    ]);

    setActiveDocId(doc.id);
    setHighlightedLine(1);
    setRightPanelOpen(true);
    setRightTab(applyImmediately ? 'inspector' : 'chat');
    showToast(
      applyImmediately
        ? `Применено драйверов из «${doc.name}»: ${changes.length}`
        : `Разобрано позиций из «${doc.name}»: ${changes.length}`
    );
  };

  // Real LLM QA & Audit Agent
  const handleRunAiAudit = async () => {
    setIsRunningAudit(true);
    try {
      const resp = await fetch('/api/agent/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: activeProject,
          activeScenarioId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Ошибка AI-аудита');
      }
      setAiAuditFindings(data.findings ?? []);
      showToast(`AI-аудит завершен: найдено замечаний — ${(data.findings ?? []).length}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка AI-аудита');
    } finally {
      setIsRunningAudit(false);
    }
  };

  // Live Excel (.xlsx) Export
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const resp = await fetch('/api/export/xlsx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: activeProject,
          activeScenarioId,
        }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Не удалось сформировать Excel-файл');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `FinModel_${activeProject.id}_${activeScenarioId}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Выгружен живой Excel с формулами (.xlsx)');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка экспорта в Excel');
    } finally {
      setIsExporting(false);
    }
  };

  const handleOpenSourceRef = (ref: SourceReference) => {
    setActiveDocId(ref.docId);
    setHighlightedLine(ref.lineNumber);
    setRightPanelOpen(true);
    setRightTab('inspector');
  };

  const handleOpenDocument = (docId: string, lineNumber?: number) => {
    const foundDoc = activeProject.documents.find((d) => d.id === docId);
    setActiveDocId(docId);
    setHighlightedLine(lineNumber ?? null);
    setRightPanelOpen(true);
    setRightTab('inspector');
    if (foundDoc) {
      showToast(
        `Открыт «${foundDoc.name}»${lineNumber ? ` (строка #${lineNumber})` : ''} в панели «Инспектор» справа`
      );
    }
  };

  const handleJumpToRow = (
    section: 'parameters' | 'capex' | 'opex' | 'cashflow',
    rowId?: string
  ) => {
    setActiveSection((prev) => (prev === 'all' || prev === section ? prev : section));
    setCenterView('table');
    setFocusedRow({ section, rowId, seq: Date.now() });
  };

  const activeDocument =
    activeProject.documents.find((d) => d.id === activeDocId) ?? null;

  // Determine KPI header baseline & delta context
  const kpisShown = hasPendingDiffs ? previewComputed.kpis : computed.kpis;
  const kpisBaseline = hasPendingDiffs ? computed.kpis : baseComputed.kpis;
  const deltaContextLabel = hasPendingDiffs
    ? 'Предпросмотр правок ИИ'
    : activeScenarioId !== 'base'
      ? 'vs Базовый сценарий'
      : null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-white text-slate-900">
      {/* Top Bar + Sticky Real-Time KPI Strip */}
      <TopBarAndKpiStrip
        projects={projects}
        activeProject={activeProject}
        onSelectProject={handleSelectProject}
        onOpenNewProjectModal={() => setNewProjectModalOpen(true)}
        activeScenarioId={activeScenarioId}
        onSelectScenario={setActiveScenarioId}
        kpis={kpisShown}
        baselineKpis={kpisBaseline}
        deltaContextLabel={deltaContextLabel}
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        rightPanelOpen={rightPanelOpen}
        onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
      />

      {/* 3-Panel IDE Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Navigation Tree */}
        <LeftNavigation
          project={activeProject}
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          centerView={centerView}
          onSelectCenterView={setCenterView}
          activeScenarioId={activeScenarioId}
          onSelectScenario={setActiveScenarioId}
          onOpenDocument={handleOpenDocument}
          onOpenUploadModal={() => setUploadModalOpen(true)}
          pendingDiffCount={activePendingList.length}
        />

        {/* Center Main Viewport */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-white">
          {/* Center Mode Switcher Bar */}
          <div className="px-4 py-1.5 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setCenterView('table')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  centerView === 'table'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Таблица</span>
              </button>
              <button
                type="button"
                onClick={() => setCenterView('graph')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  centerView === 'graph'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Network className="w-3.5 h-3.5" />
                <span>Граф драйверов</span>
              </button>
              <button
                type="button"
                onClick={() => setCenterView('dashboard')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  centerView === 'dashboard'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Сценарии и дашборд</span>
              </button>
              <button
                type="button"
                onClick={() => setCenterView('knowledge')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  centerView === 'knowledge'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                <span>База знаний</span>
              </button>
            </div>

            {centerView === 'table' && (
              <div className="hidden lg:flex items-center gap-1 text-xs">
                {(
                  [
                    ['all', 'Все слои'],
                    ['parameters', 'Параметры'],
                    ['capex', 'CAPEX'],
                    ['opex', 'OPEX'],
                    ['cashflow', 'CashFlow'],
                  ] as Array<[NavSectionKey, string]>
                ).map(([key, label]) => (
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

          {/* Active Center Mode */}
          {centerView === 'table' && (
            <FinancialGrid
              project={activeProject}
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
              onUpdateParameter={handleUpdateParameter}
              onUpdateCapexCell={handleUpdateCapexCell}
              onUpdateOpexFormula={handleUpdateOpexFormula}
              onApproveAiOrigin={handleApproveAiOrigin}
              onAddManualParameter={handleAddManualParameter}
              onAddManualCapex={handleAddManualCapex}
              onAddManualOpex={handleAddManualOpex}
              pendingChanges={pendingChanges}
              onAcceptDiff={handleAcceptDiff}
              onRejectDiff={handleRejectDiff}
              onAcceptAllDiffs={handleAcceptAllDiffs}
              onRejectAllDiffs={handleRejectAllDiffs}
              auditFindings={allAuditFindings}
              activeScenarioId={activeScenarioId}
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
              activeScenarioId={activeScenarioId}
              onSelectScenario={setActiveScenarioId}
              computed={previewComputed}
              onOpenUploadModal={() => {
                setPrefillDemoDoc(null);
                setUploadModalOpen(true);
              }}
              onOpenUploadWithDemo={(demo) => {
                setPrefillDemoDoc(demo);
                setUploadModalOpen(true);
              }}
              onUpdateParameter={handleUpdateParameter}
              onUpdateRevenueFormula={handleUpdateRevenueFormula}
              onUpdateOpexFormula={handleUpdateOpexFormula}
              onUpdateSourceLink={handleUpdateSourceLink}
              onAddLinkedDriver={handleAddLinkedDriver}
              onOpenDocument={handleOpenDocument}
            />
          )}
          {centerView === 'knowledge' && (
            <KnowledgeBaseView
              project={activeProject}
              onAskAgentWithPrompt={(prompt) => {
                setRightPanelOpen(true);
                setRightTab('chat');
                handleSendChat(prompt);
              }}
              onNotify={showToast}
            />
          )}
        </main>

        {/* Collapsible Right Copilot, Audit & Lineage Inspector Panel */}
        {rightPanelOpen && (
          <RightCopilotPanel
            activeTab={rightTab}
            onChangeTab={setRightTab}
            project={activeProject}
            previewProject={previewProject}
            activeScenarioId={activeScenarioId}
            computed={computed}
            previewComputed={previewComputed}
            messages={messages}
            isSendingChat={isSendingChat}
            onSendChat={handleSendChat}
            pendingChanges={pendingChanges}
            onAcceptDiff={handleAcceptDiff}
            onRejectDiff={handleRejectDiff}
            onAcceptAllDiffs={handleAcceptAllDiffs}
            onRejectAllDiffs={handleRejectAllDiffs}
            auditFindings={allAuditFindings}
            isRunningAudit={isRunningAudit}
            onRunAiAudit={handleRunAiAudit}
            onJumpToRow={handleJumpToRow}
            selectedCell={selectedCell}
            activeDocument={activeDocument}
            highlightedLine={highlightedLine}
            onSelectDocument={(id) => {
              setActiveDocId(id);
              setHighlightedLine(null);
            }}
            onOpenUploadModal={() => {
              setPrefillDemoDoc(null);
              setUploadModalOpen(true);
            }}
            onApproveAiOrigin={handleApproveAiOrigin}
            onOpenKnowledgeBase={() => setCenterView('knowledge')}
          />
        )}
      </div>

      {/* New Project Modal */}
      <NewProjectModal
        isOpen={newProjectModalOpen}
        onClose={() => setNewProjectModalOpen(false)}
        onCreateProject={handleCreateProject}
      />

      {/* Document Ingestion Modal (Data Ingestion Agent) */}
      <IngestDocumentModal
        isOpen={uploadModalOpen}
        onClose={() => {
          setUploadModalOpen(false);
          setPrefillDemoDoc(null);
        }}
        project={activeProject}
        initialDemoDoc={prefillDemoDoc}
        onIngestSuccess={handleIngestSuccess}
      />

      {/* Quiet Toast Feedback */}
      {toastMessage && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
