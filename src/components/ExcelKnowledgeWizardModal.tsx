import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  Loader2,
  Send,
  Check,
  Sparkles,
  Network,
  Table2,
  BookOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  ExcelReviewDraft,
  KnowledgeStorePublicView,
  OntologyEntityKind,
  OntologyRelationType,
} from '../types/knowledge';
import { ReadableFormula } from './FormulaDisplay';

const ENTITY_KIND_LABELS: Record<OntologyEntityKind, string> = {
  equipment: 'Оборудование',
  process: 'Передел / Процесс',
  driver: 'Драйвер',
  cost_item: 'Статья CAPEX/OPEX',
  tax_rule: 'Правило / Налог',
  benchmark: 'Норматив',
  project_case: 'Кейс',
};

const RELATION_TYPE_LABELS: Record<OntologyRelationType, string> = {
  drives: 'определяет драйвер',
  requires_opex: 'требует OPEX',
  requires_capex: 'требует CAPEX',
  governed_by: 'регулируется правилом',
  benchmark_for: 'бенчмарк для',
  derived_from: 'выводится из',
};

interface ExcelDemoItem {
  id: string;
  title: string;
  fileName: string;
  description: string;
  textContent: string;
}

interface ExcelKnowledgeWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  demoExcelItems: ExcelDemoItem[];
  onCommitted: (newStore: KnowledgeStorePublicView, summary: string) => void;
}

interface WizardChatMsg {
  id: string;
  sender: 'agent' | 'user';
  text: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result ?? '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(new Error('Не удалось прочитать Excel-файл'));
    reader.readAsDataURL(file);
  });
}

export const ExcelKnowledgeWizardModal: React.FC<ExcelKnowledgeWizardModalProps> = ({
  isOpen,
  onClose,
  demoExcelItems,
  onCommitted,
}) => {
  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<ExcelReviewDraft | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState<number>(0);
  const [reviewSubTab, setReviewSubTab] = useState<'kpis' | 'ontology' | 'sheets' | 'rag'>('kpis');

  const [chatHistory, setChatHistory] = useState<WizardChatMsg[]>([]);
  const [agentQuestions, setAgentQuestions] = useState<string[]>([]);
  const [chatInput, setChatInput] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const resetAll = () => {
    setStep('upload');
    setDraft(null);
    setChatHistory([]);
    setAgentQuestions([]);
    setChatInput('');
    setError(null);
    setActiveSheetIdx(0);
    setReviewSubTab('kpis');
  };

  const handleClose = () => {
    if (isAnalyzing || isCommitting) return;
    resetAll();
    onClose();
  };

  const runAnalyze = async (payload: {
    fileName: string;
    base64Data?: string;
    textContent?: string;
  }) => {
    setIsAnalyzing(true);
    setError(null);
    try {
      const resp = await fetch('/api/knowledge/excel/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Не удалось разобрать Excel-файл');

      setDraft(data.draft);
      setAgentQuestions(data.agentQuestions ?? []);
      setChatHistory([
        {
          id: 'w_init',
          sender: 'agent',
          text: data.agentReply,
        },
      ]);
      setActiveSheetIdx(0);
      setReviewSubTab('kpis');
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка разбора Excel-файла');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    try {
      if (ext === 'csv' || ext === 'txt') {
        const textContent = await file.text();
        await runAnalyze({ fileName: file.name, textContent });
      } else {
        const base64Data = await readFileAsBase64(file);
        await runAnalyze({ fileName: file.name, base64Data });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка чтения файла');
    }
  };

  const handleSendRefinement = async (textOverride?: string) => {
    const msg = (textOverride ?? chatInput).trim();
    if (!msg || !draft || isRefining) return;
    setChatInput('');
    setError(null);

    const nextHistory: WizardChatMsg[] = [
      ...chatHistory,
      { id: `u_${Date.now()}`, sender: 'user', text: msg },
    ];
    setChatHistory(nextHistory);
    setIsRefining(true);

    try {
      const resp = await fetch('/api/knowledge/excel/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft,
          userMessage: msg,
          history: nextHistory.map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Ошибка обновления разбора');

      setDraft(data.updatedDraft);
      setChatHistory((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, sender: 'agent', text: data.agentReply },
      ]);
    } catch (err) {
      setChatHistory((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          sender: 'agent',
          text: err instanceof Error ? err.message : 'Не удалось обновить черновик.',
        },
      ]);
    } finally {
      setIsRefining(false);
    }
  };

  const handleCommit = async () => {
    if (!draft || isCommitting) return;
    setIsCommitting(true);
    setError(null);
    try {
      const resp = await fetch('/api/knowledge/excel/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Ошибка сохранения в базу знаний');

      const summary = `Excel-проект «${data.pastProject.name}» сохранен: +${data.addedEntitiesCount} узлов, +${data.addedRelationsCount} связей онтологии, ${data.chunksIndexed} фрагментов RAG (${data.embeddedCount} векторов).`;
      onCommitted(data.store, summary);
      resetAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения знаний');
    } finally {
      setIsCommitting(false);
    }
  };

  const updateProjectField = (
    field: keyof ExcelReviewDraft['pastProject'],
    value: string | number | null
  ) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            pastProject: {
              ...prev.pastProject,
              [field]: value,
            },
          }
        : prev
    );
  };

  const selectedEntitiesCount = draft?.entities.filter((e) => e.selected).length ?? 0;
  const selectedRelationsCount = draft?.relations.filter((r) => r.selected).length ?? 0;
  const selectedSectionsCount = draft?.sections.filter((s) => s.selected).length ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                Совместный разбор Excel старого проекта с агентом
              </h3>
              <p className="text-[11px] text-slate-500">
                {step === 'upload'
                  ? 'Шаг 1 из 2 · Загрузите Excel-модель (.xlsx / .csv) прошлого проекта'
                  : `Шаг 2 из 2 · Проверьте и уточните с агентом извлеченные знания из «${draft?.fileName}» перед сохранением`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 px-3 py-2 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 shrink-0">
            {error}
          </div>
        )}

        {/* ==================== STEP 1: UPLOAD EXCEL ==================== */}
        {step === 'upload' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            <div
              onClick={() => !isAnalyzing && fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                isAnalyzing
                  ? 'border-blue-300 bg-blue-50/40 cursor-wait'
                  : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50/30 cursor-pointer'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              {isAnalyzing ? (
                <div className="flex flex-col items-center gap-2.5">
                  <Loader2 className="w-7 h-7 text-blue-600 animate-spin" />
                  <div className="text-sm font-semibold text-slate-900">
                    Читаем листы и формулы Excel, готовим разбор с агентом...
                  </div>
                  <div className="text-xs text-slate-500">
                    ExcelJS извлекает все листы, значения и формулы (=...), а агент формирует черновик KPI, связей онтологии и уточняющие вопросы
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <Upload className="w-7 h-7 text-emerald-700" />
                  <div className="text-sm font-semibold text-slate-900">
                    Выберите Excel-файл старого проекта (.xlsx или .csv)
                  </div>
                  <div className="text-xs text-slate-500 max-w-md">
                    Сервер разберет все листы (Параметры, CAPEX, OPEX, CashFlow, План-Факт) вместе с живыми формулами.
                    Ничего не сохранится в базу знаний, пока вы не обсудите и не подтвердите разбор вместе с агентом.
                  </div>
                  <span className="mt-2 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md">
                    Выбрать .xlsx файл
                  </span>
                </div>
              )}
            </div>

            {demoExcelItems.length > 0 && (
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-700">
                  Или протестируйте совместный разбор на готовом демо-Excel:
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {demoExcelItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between gap-2.5"
                    >
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>{item.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{item.description}</div>
                      </div>
                      <button
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() =>
                          runAnalyze({
                            fileName: item.fileName,
                            textContent: item.textContent,
                          })
                        }
                        className="w-fit inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white hover:bg-blue-50 border border-blue-200 rounded-md cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Открыть совместный разбор</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== STEP 2: COLLABORATIVE REVIEW WITH AGENT ==================== */}
        {step === 'review' && draft && (
          <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
            {/* LEFT PANE: Editable Draft Extraction (KPIs, Ontology, Excel Sheets, RAG) */}
            <div className="flex-1 flex flex-col min-w-0 min-h-0 border-r border-slate-200">
              {/* Sub-tab bar */}
              <div className="px-4 py-2 bg-white border-b border-slate-200 flex items-center gap-1 shrink-0 overflow-x-auto">
                {(
                  [
                    ['kpis', 'KPI, нормы и уроки', FileSpreadsheet],
                    ['ontology', `Онтология (${selectedEntitiesCount}/${selectedRelationsCount})`, Network],
                    ['sheets', `Листы и формулы (${draft.sheets.length})`, Table2],
                    ['rag', `Фрагменты RAG (${selectedSectionsCount})`, BookOpen],
                  ] as Array<[typeof reviewSubTab, string, React.ElementType]>
                ).map(([k, label, Icon]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setReviewSubTab(k)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      reviewSubTab === k
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* TAB A: KPIs, Benchmarks & Lessons Learned */}
                {reviewSubTab === 'kpis' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Название прошлого проекта
                        </label>
                        <input
                          type="text"
                          value={draft.pastProject.name}
                          onChange={(e) => updateProjectField('name', e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Отрасль
                        </label>
                        <input
                          type="text"
                          value={draft.industry}
                          onChange={(e) =>
                            setDraft((p) => (p ? { ...p, industry: e.target.value } : p))
                          }
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      {(
                        [
                          ['year', 'Год реализации', draft.pastProject.year],
                          ['capexMln', 'CAPEX без НДС (млн ₽)', draft.pastProject.capexMln],
                          ['annualRevenueMln', 'Выручка / год (млн ₽)', draft.pastProject.annualRevenueMln],
                          ['annualOpexMln', 'OPEX / год (млн ₽)', draft.pastProject.annualOpexMln],
                          ['ebitdaMarginPct', 'EBITDA margin (%)', draft.pastProject.ebitdaMarginPct],
                          ['irrPct', 'IRR (%)', draft.pastProject.irrPct ?? 0],
                        ] as Array<[keyof ExcelReviewDraft['pastProject'], string, number]>
                      ).map(([field, label, val]) => (
                        <div key={field}>
                          <label className="block text-[11px] text-slate-500 mb-1">{label}</label>
                          <input
                            type="number"
                            step="any"
                            value={val}
                            onChange={(e) =>
                              updateProjectField(field, Number(e.target.value) || 0)
                            }
                            className="w-full px-2.5 py-1.5 font-mono bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>

                    {/* Benchmarks */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-800">
                          Удельные нормативы и бенчмарки ({draft.pastProject.keyBenchmarks.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    pastProject: {
                                      ...prev.pastProject,
                                      keyBenchmarks: [
                                        ...prev.pastProject.keyBenchmarks,
                                        { metric: 'Новый норматив', value: '0', unit: 'ед.' },
                                      ],
                                    },
                                  }
                                : prev
                            )
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Добавить норматив</span>
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {draft.pastProject.keyBenchmarks.map((b, idx) => (
                          <div key={idx} className="grid grid-cols-12 gap-1.5 items-center text-xs">
                            <input
                              type="text"
                              value={b.metric}
                              onChange={(e) => {
                                const next = [...draft.pastProject.keyBenchmarks];
                                next[idx] = { ...next[idx], metric: e.target.value };
                                setDraft((p) =>
                                  p
                                    ? { ...p, pastProject: { ...p.pastProject, keyBenchmarks: next } }
                                    : p
                                );
                              }}
                              className="col-span-5 px-2 py-1 bg-slate-50 border border-slate-200 rounded"
                            />
                            <input
                              type="text"
                              value={b.value}
                              onChange={(e) => {
                                const next = [...draft.pastProject.keyBenchmarks];
                                next[idx] = { ...next[idx], value: e.target.value };
                                setDraft((p) =>
                                  p
                                    ? { ...p, pastProject: { ...p.pastProject, keyBenchmarks: next } }
                                    : p
                                );
                              }}
                              className="col-span-3 px-2 py-1 font-mono bg-slate-50 border border-slate-200 rounded"
                            />
                            <input
                              type="text"
                              value={b.unit}
                              onChange={(e) => {
                                const next = [...draft.pastProject.keyBenchmarks];
                                next[idx] = { ...next[idx], unit: e.target.value };
                                setDraft((p) =>
                                  p
                                    ? { ...p, pastProject: { ...p.pastProject, keyBenchmarks: next } }
                                    : p
                                );
                              }}
                              className="col-span-3 px-2 py-1 bg-slate-50 border border-slate-200 rounded"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = draft.pastProject.keyBenchmarks.filter((_, i) => i !== idx);
                                setDraft((p) =>
                                  p
                                    ? { ...p, pastProject: { ...p.pastProject, keyBenchmarks: next } }
                                    : p
                                );
                              }}
                              className="col-span-1 p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Lessons Learned */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-800">
                          Уроки реализации (чтобы агенты предупреждали в новых проектах)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    pastProject: {
                                      ...prev.pastProject,
                                      lessonsLearned: [...prev.pastProject.lessonsLearned, ''],
                                    },
                                  }
                                : prev
                            )
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Добавить урок</span>
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {draft.pastProject.lessonsLearned.map((lesson, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={lesson}
                              onChange={(e) => {
                                const next = [...draft.pastProject.lessonsLearned];
                                next[idx] = e.target.value;
                                setDraft((p) =>
                                  p
                                    ? { ...p, pastProject: { ...p.pastProject, lessonsLearned: next } }
                                    : p
                                );
                              }}
                              placeholder="Например: поставка гидравлики задержалась на 1 квартал..."
                              className="flex-1 px-2.5 py-1.5 text-xs bg-amber-50/40 border border-amber-200 rounded"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = draft.pastProject.lessonsLearned.filter((_, i) => i !== idx);
                                setDraft((p) =>
                                  p
                                    ? { ...p, pastProject: { ...p.pastProject, lessonsLearned: next } }
                                    : p
                                );
                              }}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB B: Ontology Entities & Relations Checkboxes */}
                {reviewSubTab === 'ontology' && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        Узлы онтологии к добавлению ({selectedEntitiesCount} из {draft.entities.length})
                      </div>
                      <div className="space-y-1.5">
                        {draft.entities.map((ent, idx) => (
                          <label
                            key={ent.id}
                            className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer ${
                              ent.selected
                                ? 'bg-blue-50/40 border-blue-200'
                                : 'bg-slate-50 border-slate-200 opacity-60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={ent.selected}
                              onChange={(e) => {
                                const next = [...draft.entities];
                                next[idx] = { ...next[idx], selected: e.target.checked };
                                setDraft((p) => (p ? { ...p, entities: next } : p));
                              }}
                              className="mt-0.5"
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-900">{ent.name}</span>
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-xs bg-white border border-slate-200 text-slate-600">
                                  {ENTITY_KIND_LABELS[ent.kind] ?? ent.kind}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600">{ent.description}</div>
                              {ent.dslFormulaTemplate && (
                                <div className="pt-0.5">
                                  <ReadableFormula
                                    formula={ent.dslFormulaTemplate}
                                    allowRawToggle
                                  />
                                </div>
                              )}
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        Связи драйверов и правил ({selectedRelationsCount} из {draft.relations.length})
                      </div>
                      <div className="space-y-1.5">
                        {draft.relations.map((rel, idx) => (
                          <div
                            key={rel.id}
                            className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                              rel.selected
                                ? 'bg-emerald-50/40 border-emerald-200'
                                : 'bg-slate-50 border-slate-200 opacity-60'
                            }`}
                          >
                            <label className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={rel.selected}
                                onChange={(e) => {
                                  const next = [...draft.relations];
                                  next[idx] = { ...next[idx], selected: e.target.checked };
                                  setDraft((p) => (p ? { ...p, relations: next } : p));
                                }}
                                className="mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-slate-900">
                                  {rel.sourceName} → {rel.targetName}
                                </div>
                                <div className="text-[11px] text-slate-600">
                                  <span className="text-slate-400">
                                    [{RELATION_TYPE_LABELS[rel.relationType] ?? rel.relationType}]
                                  </span>{' '}
                                  {rel.label}
                                </div>
                              </div>
                            </label>
                            {rel.formulaHint && rel.formulaHint.trim() && (
                              <div className="px-2 py-1 bg-white border border-emerald-200/70 rounded">
                                <ReadableFormula formula={rel.formulaHint} allowRawToggle />
                              </div>
                            )}
                            <input
                              type="text"
                              value={rel.formulaHint ?? ''}
                              onChange={(e) => {
                                const next = [...draft.relations];
                                next[idx] = { ...next[idx], formulaHint: e.target.value };
                                setDraft((p) => (p ? { ...p, relations: next } : p));
                              }}
                              placeholder="Уточнить формулу связи (опционально)..."
                              className="w-full px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded text-slate-700"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB C: Parsed Excel Sheets & Live Formulas */}
                {reviewSubTab === 'sheets' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {draft.sheets.map((sh, i) => (
                        <button
                          key={sh.name}
                          type="button"
                          onClick={() => setActiveSheetIdx(i)}
                          className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                            activeSheetIdx === i
                              ? 'bg-emerald-700 text-white border-emerald-700 font-medium'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {sh.name}{' '}
                          <span className="opacity-75 font-mono text-[10px]">
                            ({sh.rowCount} стр. · {sh.formulaCount} ф-л)
                          </span>
                        </button>
                      ))}
                    </div>

                    {draft.sheets[activeSheetIdx] && (
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-[11px] font-mono border-collapse">
                          <tbody className="divide-y divide-slate-100">
                            {draft.sheets[activeSheetIdx].previewRows.map((row, rIdx) => (
                              <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-50 font-semibold' : ''}>
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="px-2 py-1 border-r border-slate-100 text-slate-700 max-w-[220px] truncate"
                                    title={cell}
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {draft.extractedFormulas.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-slate-800">
                          Извлеченные формулы Excel ({draft.extractedFormulas.length})
                        </div>
                        <div className="space-y-1 max-h-48 overflow-y-auto">
                          {draft.extractedFormulas.map((f, idx) => (
                            <div
                              key={idx}
                              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200/80 rounded text-[11px] flex items-center justify-between gap-2"
                            >
                              <span className="text-slate-700 truncate">
                                <span className="font-mono text-slate-400 mr-1.5">
                                  {f.sheet}!{f.cell}
                                </span>
                                {f.label}
                              </span>
                              <span className="font-mono text-emerald-800 shrink-0 max-w-[55%] truncate">
                                {f.formula}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB D: RAG Chunks */}
                {reviewSubTab === 'rag' && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-800">
                      Фрагменты для векторного поиска RAG ({selectedSectionsCount} из {draft.sections.length})
                    </div>
                    {draft.sections.map((sec, idx) => (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                          sec.selected
                            ? 'bg-white border-slate-200'
                            : 'bg-slate-50 border-slate-200 opacity-60'
                        }`}
                      >
                        <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sec.selected}
                            onChange={(e) => {
                              const next = [...draft.sections];
                              next[idx] = { ...next[idx], selected: e.target.checked };
                              setDraft((p) => (p ? { ...p, sections: next } : p));
                            }}
                          />
                          <span>{sec.sectionTitle}</span>
                        </label>
                        <textarea
                          rows={3}
                          value={sec.text}
                          onChange={(e) => {
                            const next = [...draft.sections];
                            next[idx] = { ...next[idx], text: e.target.value };
                            setDraft((p) => (p ? { ...p, sections: next } : p));
                          }}
                          className="w-full px-2 py-1 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT PANE: Interactive Co-Review Chat with Methodology Agent */}
            <div className="w-full lg:w-[370px] shrink-0 bg-slate-50 flex flex-col min-h-0">
              <div className="px-3.5 py-2.5 bg-white border-b border-slate-200 shrink-0">
                <div className="text-xs font-semibold text-slate-900">
                  Диалог разбора с Агентом-методологом
                </div>
                <div className="text-[11px] text-slate-500">
                  Ответьте на вопросы агента или попросите уточнить цифры, НДС, формулы и связи
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {chatHistory.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.sender === 'user'
                        ? 'bg-slate-900 text-white ml-6'
                        : 'bg-white border border-slate-200 text-slate-800 mr-2'
                    }`}
                  >
                    {m.text}
                  </div>
                ))}

                {agentQuestions.length > 0 && chatHistory.length <= 2 && (
                  <div className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-lg space-y-1.5">
                    <div className="text-[11px] font-semibold text-blue-900">
                      Уточняющие вопросы агента (кликните, чтобы ответить):
                    </div>
                    {agentQuestions.map((q, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setChatInput(`По вопросу «${q.slice(0, 60)}»: `)}
                        className="w-full text-left text-[11px] text-blue-950 bg-white hover:bg-blue-50 border border-blue-200/80 rounded px-2 py-1.5 cursor-pointer"
                      >
                        {i + 1}. {q}
                      </button>
                    ))}
                  </div>
                )}

                {isRefining && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                    <span>Агент обновляет черновик знаний...</span>
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendRefinement();
                }}
                className="p-3 bg-white border-t border-slate-200 flex items-center gap-1.5 shrink-0"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  disabled={isRefining}
                  placeholder="Например: переведи CAPEX без НДС, добавь связь с ТОиР..."
                  className="flex-1 px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={isRefining || !chatInput.trim()}
                  className="p-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-md cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Modal Footer (Step 2 Commit Bar) */}
        {step === 'review' && draft && (
          <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-slate-600">
              Будет сохранено: <span className="font-semibold text-slate-900">1 Excel-проект</span>,{' '}
              <span className="font-semibold text-slate-900">{selectedEntitiesCount} узлов</span> и{' '}
              <span className="font-semibold text-slate-900">{selectedRelationsCount} связей</span> онтологии,{' '}
              <span className="font-semibold text-slate-900">{selectedSectionsCount + 1} чанков</span> RAG
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetAll}
                disabled={isCommitting}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md cursor-pointer"
              >
                Загрузить другой файл
              </button>
              <button
                type="button"
                disabled={isCommitting}
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md cursor-pointer"
              >
                {isCommitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Индексируем и сохраняем...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Сохранить в базу знаний для новых проектов</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
