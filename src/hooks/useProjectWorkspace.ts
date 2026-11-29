import { useCallback, useMemo, useState } from 'react';
import type {
  AuditFinding,
  ChatMessage,
  FinancialProject,
  ProposedChange,
  SourceDocument,
  SourceReference,
} from '../../shared/contracts/model';
import { apiClient } from '../api/client';
import { createBlankProject, DemoDocumentTemplate } from '../data/demoDocuments';
import { INITIAL_PROJECTS } from '../data/initialModel';

function formatTimeNow(): string {
  return new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

interface WorkspaceCallbacks {
  showToast: (msg: string) => void;
  onResetSelection: () => void;
  onFocusTable: () => void;
  onOpenIngestModal: (demo: DemoDocumentTemplate | null) => void;
  onOpenDocumentInspector: (docId: string, lineNumber: number | null, tab: 'chat' | 'inspector') => void;
}

/**
 * Encapsulates project collection state, manual edits, Diff application,
 * AI copilot chat, document ingestion, AI audit, and live Excel export.
 */
export function useProjectWorkspace(callbacks: WorkspaceCallbacks) {
  const {
    showToast,
    onResetSelection,
    onFocusTable,
    onOpenIngestModal,
    onOpenDocumentInspector,
  } = callbacks;

  const [projects, setProjects] = useState<FinancialProject[]>(INITIAL_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState<string>(INITIAL_PROJECTS[0].id);
  const [activeScenarioId, setActiveScenarioId] = useState<string>('base');
  const [pendingChanges, setPendingChanges] = useState<ProposedChange[]>([]);
  const [aiAuditFindings, setAiAuditFindings] = useState<AuditFinding[]>([]);
  const [shockPct, setShockPct] = useState<10 | 15 | 25>(15);
  const [isSendingChat, setIsSendingChat] = useState<boolean>(false);
  const [isRunningAudit, setIsRunningAudit] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg_welcome',
      sender: 'agent',
      agentRole: 'analyst',
      timestamp: formatTimeNow(),
      text: 'Модель загружена в детерминированное ядро (Параметры → CAPEX/OPEX → CashFlow). Опишите новую формулу драйвера, стресс-сценарий или загрузите смету — все правки появятся в таблице в режиме Diff до вашего подтверждения.',
    },
  ]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const activePendingList = useMemo(
    () => pendingChanges.filter((c) => c.status === 'pending'),
    [pendingChanges]
  );

  const updateActiveProject = useCallback(
    (updater: (prev: FinancialProject) => FinancialProject) => {
      setProjects((list) =>
        list.map((p) => (p.id === activeProject.id ? updater(p) : p))
      );
    },
    [activeProject.id]
  );

  const handleSelectProject = useCallback(
    (id: string) => {
      setActiveProjectId(id);
      setActiveScenarioId('base');
      setPendingChanges([]);
      setAiAuditFindings([]);
      onResetSelection();
    },
    [onResetSelection]
  );

  const handleCreateProject = useCallback(
    (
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
      onResetSelection();

      if (nextAction === 'empty') {
        showToast(`Создан пустой проект «${newProj.name}»`);
      } else if (nextAction === 'upload') {
        onOpenIngestModal(null);
        showToast(`Создан проект «${newProj.name}» — загрузите смету или ТЭО`);
      } else {
        onOpenIngestModal(nextAction);
        showToast(`Создан проект «${newProj.name}» — подставлен документ «${nextAction.fileName}»`);
      }
    },
    [onOpenIngestModal, onResetSelection, showToast]
  );

  const handleUpdateParameter = useCallback(
    (paramId: string, newVal: number | number[]) => {
      updateActiveProject((prev) => ({
        ...prev,
        parameters: prev.parameters.map((p) =>
          p.id === paramId ? { ...p, value: newVal, origin: 'input' } : p
        ),
      }));
    },
    [updateActiveProject]
  );

  const handleUpdateCapexCell = useCallback(
    (capexId: string, qIdx: number, newVal: number) => {
      updateActiveProject((prev) => ({
        ...prev,
        capex: prev.capex.map((c) => {
          if (c.id !== capexId) return c;
          const nextSched = [...c.schedule];
          nextSched[qIdx] = newVal;
          return { ...c, schedule: nextSched, origin: 'input' };
        }),
      }));
    },
    [updateActiveProject]
  );

  const handleUpdateOpexFormula = useCallback(
    (opexId: string, newFormula: string) => {
      updateActiveProject((prev) => ({
        ...prev,
        opex: prev.opex.map((o) =>
          o.id === opexId ? { ...o, formula: newFormula, origin: 'link' } : o
        ),
      }));
      showToast('Формула драйвера OPEX обновлена и пересчитана');
    },
    [showToast, updateActiveProject]
  );

  const handleUpdateRevenueFormula = useCallback(
    (revId: string, newFormula: string) => {
      updateActiveProject((prev) => ({
        ...prev,
        revenueStreams: (prev.revenueStreams ?? []).map((r) =>
          r.id === revId ? { ...r, formula: newFormula, origin: 'link' } : r
        ),
      }));
      showToast('Формула потока выручки обновлена и пересчитана');
    },
    [showToast, updateActiveProject]
  );

  const handleAddManualParameter = useCallback(
    (param: { id: string; name: string; unit: string; value: number }) => {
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
    },
    [showToast, updateActiveProject]
  );

  const handleApproveAiOrigin = useCallback(
    (section: 'parameters' | 'capex' | 'opex', id: string) => {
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
    },
    [showToast, updateActiveProject]
  );

  const handleAddManualCapex = useCallback(
    (name: string) => {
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
    },
    [updateActiveProject]
  );

  const handleAddManualOpex = useCallback(
    (name: string, formula: string) => {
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
    },
    [updateActiveProject]
  );

  const handleUpdateSourceLink = useCallback(
    (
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
    },
    [showToast, updateActiveProject]
  );

  const handleAddLinkedDriver = useCallback(
    (payload: {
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
    },
    [showToast, updateActiveProject]
  );

  const handleAcceptDiff = useCallback(
    async (diffId: string) => {
      const target = pendingChanges.find((c) => c.id === diffId);
      if (!target || target.status !== 'pending') return;

      const acceptedOne: ProposedChange = { ...target, status: 'accepted' };
      try {
        const { project: updated } = await apiClient.model.applyDiffs({
          project: activeProject,
          changes: [acceptedOne],
          includePending: false,
        });
        setProjects((list) =>
          list.map((p) => (p.id === activeProject.id ? updated : p))
        );
        setPendingChanges((list) =>
          list.map((c) => (c.id === diffId ? { ...c, status: 'accepted' } : c))
        );
        if (target.type === 'create_scenario') {
          setActiveScenarioId(`sc_${target.id}`);
        }
        showToast(`Принято: ${target.title}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка применения правки');
      }
    },
    [activeProject, pendingChanges, showToast]
  );

  const handleRejectDiff = useCallback((diffId: string) => {
    setPendingChanges((list) =>
      list.map((c) => (c.id === diffId ? { ...c, status: 'rejected' } : c))
    );
  }, []);

  const handleAcceptAllDiffs = useCallback(async () => {
    const toAccept = pendingChanges
      .filter((c) => c.status === 'pending')
      .map((c) => ({ ...c, status: 'accepted' as const }));
    if (toAccept.length === 0) return;

    try {
      const { project: updated } = await apiClient.model.applyDiffs({
        project: activeProject,
        changes: toAccept,
        includePending: false,
      });
      setProjects((list) =>
        list.map((p) => (p.id === activeProject.id ? updated : p))
      );
      setPendingChanges((list) =>
        list.map((c) => (c.status === 'pending' ? { ...c, status: 'accepted' } : c))
      );

      const createdScen = toAccept.find((c) => c.type === 'create_scenario');
      if (createdScen) {
        setActiveScenarioId(`sc_${createdScen.id}`);
      }
      showToast(`Принято изменений: ${toAccept.length}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка применения правок');
    }
  }, [activeProject, pendingChanges, showToast]);

  const handleRejectAllDiffs = useCallback(() => {
    setPendingChanges((list) =>
      list.map((c) => (c.status === 'pending' ? { ...c, status: 'rejected' } : c))
    );
    showToast('Предложенные правки отклонены');
  }, [showToast]);

  const handleSendChat = useCallback(
    async (text: string) => {
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        sender: 'user',
        text,
        timestamp: formatTimeNow(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setIsSendingChat(true);

      try {
        const data = await apiClient.agent.chat({
          message: text,
          project: activeProject,
          activeScenarioId,
          history: messages.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
        });

        const newProposals: ProposedChange[] = Array.isArray(data.proposedChanges)
          ? data.proposedChanges
          : [];
        if (newProposals.length > 0) {
          setPendingChanges((prev) => [...prev, ...newProposals]);
          onFocusTable();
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
    },
    [activeProject, activeScenarioId, messages, onFocusTable]
  );

  const handleIngestSuccess = useCallback(
    async (
      doc: SourceDocument,
      summary: string,
      changes: ProposedChange[],
      applyImmediately = false
    ) => {
      if (applyImmediately && changes.length > 0) {
        const acceptedChanges = changes.map((c) => ({ ...c, status: 'accepted' as const }));
        const withDoc: FinancialProject = {
          ...activeProject,
          documents: [doc, ...activeProject.documents],
        };
        try {
          const { project: updated } = await apiClient.model.applyDiffs({
            project: withDoc,
            changes: acceptedChanges,
            includePending: false,
          });
          setProjects((list) =>
            list.map((p) => (p.id === activeProject.id ? updated : p))
          );
          setPendingChanges((prev) => [...prev, ...acceptedChanges]);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Ошибка применения драйверов');
        }
      } else {
        updateActiveProject((prev) => ({
          ...prev,
          documents: [doc, ...prev.documents],
        }));
        if (changes.length > 0) {
          setPendingChanges((prev) => [...prev, ...changes]);
        }
        onFocusTable();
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

      onOpenDocumentInspector(doc.id, 1, applyImmediately ? 'inspector' : 'chat');
      showToast(
        applyImmediately
          ? `Применено драйверов из «${doc.name}»: ${changes.length}`
          : `Разобрано позиций из «${doc.name}»: ${changes.length}`
      );
    },
    [activeProject, onFocusTable, onOpenDocumentInspector, showToast, updateActiveProject]
  );

  const handleRunAiAudit = useCallback(async () => {
    setIsRunningAudit(true);
    try {
      const data = await apiClient.agent.audit({
        project: activeProject,
        activeScenarioId,
      });
      setAiAuditFindings(data.findings ?? []);
      showToast(`AI-аудит завершен: найдено замечаний — ${(data.findings ?? []).length}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка AI-аудита');
    } finally {
      setIsRunningAudit(false);
    }
  }, [activeProject, activeScenarioId, showToast]);

  const handleExportExcel = useCallback(async () => {
    setIsExporting(true);
    try {
      const blob = await apiClient.model.exportXlsx({
        project: activeProject,
        activeScenarioId,
      });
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
  }, [activeProject, activeScenarioId, showToast]);

  return {
    projects,
    activeProject,
    activeScenarioId,
    setActiveScenarioId,
    pendingChanges,
    activePendingList,
    aiAuditFindings,
    shockPct,
    setShockPct,
    messages,
    isSendingChat,
    isRunningAudit,
    isExporting,
    handleSelectProject,
    handleCreateProject,
    handleUpdateParameter,
    handleUpdateCapexCell,
    handleUpdateOpexFormula,
    handleUpdateRevenueFormula,
    handleAddManualParameter,
    handleApproveAiOrigin,
    handleAddManualCapex,
    handleAddManualOpex,
    handleUpdateSourceLink,
    handleAddLinkedDriver,
    handleAcceptDiff,
    handleRejectDiff,
    handleAcceptAllDiffs,
    handleRejectAllDiffs,
    handleSendChat,
    handleIngestSuccess,
    handleRunAiAudit,
    handleExportExcel,
  };
}
