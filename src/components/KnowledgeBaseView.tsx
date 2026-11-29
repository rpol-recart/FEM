import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpen,
  Network,
  FileSpreadsheet,
  Search,
  Upload,
  Plus,
  Trash2,
  Loader2,
  FileText,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  KnowledgeDocCategory,
  KnowledgeQueryResponse,
  KnowledgeStorePublicView,
  OntologyEntityKind,
  OntologyRelationType,
} from '../../shared/contracts/knowledge';
import { FinancialProject } from '../../shared/contracts/model';
import type { KnowledgeIngestRequest } from '../../shared/contracts/api';
import { apiClient } from '../api/client';
import { ExcelKnowledgeWizardModal } from './ExcelKnowledgeWizardModal';
import {
  ReadableFormula,
  VisualFormulaEditor,
  buildParamNamesMap,
} from './FormulaDisplay';
import {
  CATEGORY_LABELS,
  ENTITY_KIND_LABELS,
  RELATION_TYPE_LABELS,
  KbSubTab,
  fileToBase64,
} from '../features/knowledge/constants';
import { PastProjectsTab } from '../features/knowledge/PastProjectsTab';
import { DocumentsTab } from '../features/knowledge/DocumentsTab';
import { SearchConsoleTab } from '../features/knowledge/SearchConsoleTab';

interface DemoTemplate {
  id: string;
  title: string;
  fileName: string;
  category: KnowledgeDocCategory;
  industry: string;
  description: string;
  textContent: string;
}

interface KnowledgeBaseViewProps {
  project: FinancialProject;
  onAskAgentWithPrompt: (prompt: string) => void;
  onNotify: (msg: string) => void;
}

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  project,
  onAskAgentWithPrompt,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<KbSubTab>('ontology');
  const [store, setStore] = useState<KnowledgeStorePublicView | null>(null);
  const [demoTemplates, setDemoTemplates] = useState<DemoTemplate[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Upload drawer state
  const [showUploadPanel, setShowUploadPanel] = useState<boolean>(false);
  const [excelWizardOpen, setExcelWizardOpen] = useState<boolean>(false);
  const [uploadCategory, setUploadCategory] = useState<KnowledgeDocCategory>('past_excel_project');
  const [uploadIndustry, setUploadIndustry] = useState<string>(project.industry);
  const [uploadFileName, setUploadFileName] = useState<string>('');
  const [uploadText, setUploadText] = useState<string>('');
  const [uploadFileObj, setUploadFileObj] = useState<File | null>(null);
  const [isIngesting, setIsIngesting] = useState<boolean>(false);
  const [lastIngestSummary, setLastIngestSummary] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Ontology state
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [ontologyFilter, setOntologyFilter] = useState<string>('all');
  const [showAddRelation, setShowAddRelation] = useState<boolean>(false);
  const [newRelSource, setNewRelSource] = useState<string>('');
  const [newRelTarget, setNewRelTarget] = useState<string>('');
  const [newRelType, setNewRelType] = useState<OntologyRelationType>('requires_opex');
  const [newRelLabel, setNewRelLabel] = useState<string>('');
  const [newRelFormula, setNewRelFormula] = useState<string>('');

  const [showAddEntity, setShowAddEntity] = useState<boolean>(false);
  const [newEntName, setNewEntName] = useState<string>('');
  const [newEntKind, setNewEntKind] = useState<OntologyEntityKind>('driver');
  const [newEntIndustry, setNewEntIndustry] = useState<string>(project.industry);
  const [newEntRange, setNewEntRange] = useState<string>('');
  const [newEntFormula, setNewEntFormula] = useState<string>('');
  const [newEntDesc, setNewEntDesc] = useState<string>('');
  const [showRelFormulaBuilder, setShowRelFormulaBuilder] = useState<boolean>(false);
  const [showEntFormulaBuilder, setShowEntFormulaBuilder] = useState<boolean>(false);

  const paramNamesMap = useMemo(() => buildParamNamesMap(project), [project]);

  // Documents filter & expansion
  const [docCategoryFilter, setDocCategoryFilter] = useState<'all' | KnowledgeDocCategory>('all');
  const [expandedDocs, setExpandedDocs] = useState<Record<string, boolean>>({});

  // Hybrid Search console state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchResult, setSearchResult] = useState<KnowledgeQueryResponse | null>(null);

  const loadStore = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiClient.knowledge.overview();
      setStore(data.store);
      setDemoTemplates(data.demoTemplates ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки базы знаний');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadStore();
  }, []);

  const entityMap = useMemo(() => {
    const m = new Map<string, KnowledgeStorePublicView['entities'][number]>();
    store?.entities.forEach((e) => m.set(e.id, e));
    return m;
  }, [store]);

  const handleFilePick = (file: File | null) => {
    if (!file) return;
    setUploadFileObj(file);
    setUploadFileName(file.name);
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
      setUploadCategory('past_excel_project');
    } else if (/письм|записк|протокол|memo|mail/i.test(file.name)) {
      setUploadCategory('letter');
    } else {
      setUploadCategory('methodology');
    }
    if (ext === 'txt' || ext === 'md' || ext === 'csv') {
      file.text().then((t) => setUploadText(t.slice(0, 18000))).catch(() => {});
    }
  };

  const handleIngestSubmit = async (override?: {
    fileName: string;
    category: KnowledgeDocCategory;
    industry: string;
    textContent: string;
  }) => {
    setIsIngesting(true);
    setError(null);
    setLastIngestSummary(null);
    try {
      let body: KnowledgeIngestRequest;
      if (override) {
        body = override;
      } else {
        if (!uploadFileName.trim() && !uploadFileObj) {
          throw new Error('Выберите файл (.xlsx, .pdf, .txt, .csv) или вставьте текст документа.');
        }
        let base64Data: string | undefined;
        let mimeType: string | undefined;
        if (uploadFileObj) {
          const ext = uploadFileObj.name.split('.').pop()?.toLowerCase();
          if (ext === 'xlsx' || ext === 'pdf' || ext === 'png' || ext === 'jpg') {
            base64Data = await fileToBase64(uploadFileObj);
            mimeType =
              uploadFileObj.type ||
              (ext === 'xlsx'
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : ext === 'pdf'
                  ? 'application/pdf'
                  : 'application/octet-stream');
          }
        }
        body = {
          fileName: uploadFileName.trim() || uploadFileObj?.name || 'Документ_знаний.txt',
          category: uploadCategory,
          industry: uploadIndustry,
          mimeType,
          base64Data,
          textContent: uploadText.trim() || undefined,
        };
      }

      const data = await apiClient.knowledge.ingest(body);

      setStore(data.store);
      const summary = `Проиндексировано «${data.document.name}»: ${data.chunksIndexed} фрагментов RAG (${data.embeddedCount} векторов), +${data.addedEntities.length} узлов и +${data.addedRelations.length} связей онтологии${
        data.addedPastProject ? `, добавлен прошлый проект «${data.addedPastProject.name}»` : ''
      }.`;
      setLastIngestSummary(summary);
      onNotify(summary);

      // Reset form
      setUploadFileObj(null);
      setUploadFileName('');
      setUploadText('');
      if (data.addedPastProject) {
        setSubTab('projects');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки в базу знаний');
    } finally {
      setIsIngesting(false);
    }
  };

  const handleRunSearch = async (queryOverride?: string) => {
    const q = (queryOverride ?? searchQuery).trim();
    if (!q) return;
    if (queryOverride) setSearchQuery(queryOverride);
    setIsSearching(true);
    setError(null);
    try {
      const data = await apiClient.knowledge.query({ query: q, project });
      setSearchResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка поиска по базе знаний');
    } finally {
      setIsSearching(false);
    }
  };

  const handleCreateEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEntName.trim() || !newEntDesc.trim()) return;
    try {
      const data = await apiClient.knowledge.createEntity({
        name: newEntName.trim(),
        kind: newEntKind,
        industry: newEntIndustry.trim() || 'Общекорпоративная методология',
        typicalRange: newEntRange.trim() || undefined,
        dslFormulaTemplate: newEntFormula.trim() || undefined,
        description: newEntDesc.trim(),
      });
      setStore(data.store);
      setNewEntName('');
      setNewEntRange('');
      setNewEntFormula('');
      setNewEntDesc('');
      setShowAddEntity(false);
      onNotify(`Добавлен узел онтологии «${data.entity.name}»`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить узел');
    }
  };

  const handleCreateRelation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRelSource || !newRelTarget || !newRelLabel.trim()) return;
    try {
      const data = await apiClient.knowledge.createRelation({
        sourceId: newRelSource,
        targetId: newRelTarget,
        relationType: newRelType,
        label: newRelLabel.trim(),
        formulaHint: newRelFormula.trim() || undefined,
      });
      setStore(data.store);
      setNewRelLabel('');
      setNewRelFormula('');
      setShowAddRelation(false);
      onNotify('Добавлена новая связь в онтологию');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить связь');
    }
  };

  const handleDeleteDoc = async (docId: string, docName: string) => {
    try {
      const data = await apiClient.knowledge.deleteDocument(docId);
      if (data.store) {
        setStore(data.store);
        onNotify(`Документ «${docName}» удален из базы знаний`);
      }
    } catch {
      onNotify('Ошибка удаления документа');
    }
  };

  const handleDeleteRelation = async (relId: string) => {
    try {
      const data = await apiClient.knowledge.deleteRelation(relId);
      if (data.store) {
        setStore(data.store);
        onNotify('Связь удалена из онтологии');
      }
    } catch {
      onNotify('Ошибка удаления связи');
    }
  };

  // Filtered ontology entities & relations
  const filteredEntities = useMemo(() => {
    if (!store) return [];
    if (ontologyFilter === 'all') return store.entities;
    return store.entities.filter((e) => e.kind === ontologyFilter);
  }, [store, ontologyFilter]);

  const filteredRelations = useMemo(() => {
    if (!store) return [];
    if (!selectedEntityId) return store.relations;
    return store.relations.filter(
      (r) => r.sourceId === selectedEntityId || r.targetId === selectedEntityId
    );
  }, [store, selectedEntityId]);

  // Layered SVG layout for the Ontology Knowledge Graph
  const svgGraph = useMemo(() => {
    if (!store) return null;
    const colOrder: Array<{ label: string; kinds: OntologyEntityKind[]; x: number }> = [
      { label: 'Агрегаты и переделы', kinds: ['equipment', 'process'], x: 115 },
      { label: 'Драйверы Слоя 1', kinds: ['driver', 'benchmark'], x: 355 },
      { label: 'Статьи CAPEX / OPEX', kinds: ['cost_item'], x: 600 },
      { label: 'Правила и регламенты', kinds: ['tax_rule', 'project_case'], x: 845 },
    ];

    const nodes: Array<{
      id: string;
      name: string;
      kind: OntologyEntityKind;
      x: number;
      y: number;
    }> = [];

    let maxY = 260;
    colOrder.forEach((col) => {
      const items = store.entities.filter((e) => col.kinds.includes(e.kind)).slice(0, 8);
      items.forEach((ent, idx) => {
        const y = 62 + idx * 54;
        if (y + 46 > maxY) maxY = y + 46;
        nodes.push({ id: ent.id, name: ent.name, kind: ent.kind, x: col.x, y });
      });
    });

    const posMap = new Map(nodes.map((n) => [n.id, n]));
    const edges = store.relations
      .map((r) => {
        const s = posMap.get(r.sourceId);
        const t = posMap.get(r.targetId);
        if (!s || !t) return null;
        return { ...r, s, t };
      })
      .filter((e): e is NonNullable<typeof e> => Boolean(e));

    return { colOrder, nodes, edges, height: Math.max(300, maxY + 14) };
  }, [store]);

  const filteredDocs = useMemo(() => {
    if (!store) return [];
    if (docCategoryFilter === 'all') return store.documents;
    return store.documents.filter((d) => d.category === docCategoryFilter);
  }, [store, docCategoryFilter]);

  if (isLoading && !store) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-slate-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
        <span>Загрузка корпоративной базы знаний и онтологии...</span>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50/70">
      <div className="max-w-6xl mx-auto p-5 space-y-4">
        {/* Header & Hybrid Architecture Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Корпоративный слой знаний, Онтология и Память Excel-проектов
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                Все агенты (Методолог, Парсер смет и Аудитор) автоматически подтягивают связи из онтологии,
                регламенты и письма через векторный RAG и бенчмарки прошлых Excel-моделей.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setExcelWizardOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Разобрать Excel проекта с агентом</span>
              </button>
              <button
                type="button"
                onClick={() => setShowUploadPanel((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Загрузить методичку / письмо</span>
              </button>
            </div>
          </div>

          {store && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-lg">
                <div className="text-[11px] text-slate-500">Онтология (узлы / связи)</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {store.stats.entitiesCount}{' '}
                  <span className="text-xs font-normal text-slate-400">/</span>{' '}
                  {store.stats.relationsCount}
                </div>
              </div>
              <div className="px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-lg">
                <div className="text-[11px] text-slate-500">Прошлые проекты (Excel)</div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                  {store.stats.pastProjectsCount}
                </div>
              </div>
              <div className="px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-lg">
                <div className="text-[11px] text-slate-500">Документы в RAG</div>
                <div className="text-base font-bold font-mono tabular-nums text-blue-700 mt-0.5">
                  {store.stats.documentsCount}
                </div>
              </div>
              <div className="px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-lg">
                <div className="text-[11px] text-slate-500">Фрагменты (векторный индекс)</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {store.stats.chunksCount}{' '}
                  <span className="text-[11px] font-normal text-slate-500">
                    ({store.stats.embeddedChunksCount} эмб.)
                  </span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-center justify-between">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-red-600 hover:text-red-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {lastIngestSummary && (
            <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{lastIngestSummary}</span>
            </div>
          )}
        </div>

        {/* Collapsible Knowledge Ingestion Panel (Excel + Methodology + Letters) */}
        {showUploadPanel && (
          <div className="bg-white border border-blue-200 rounded-xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Индексация в гибридную базу знаний (ExcelJS → Онтология + Векторный RAG)
                </div>
                <div className="text-[11px] text-slate-500">
                  Загрузите файл Excel (.xlsx) прошлого проекта, PDF-методичку или письмо — система автоматически
                  извлечет формулы Excel, узлы онтологии, связи и эмбеддинги.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowUploadPanel(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              {/* Left: File / Text Upload */}
              <div className="lg:col-span-7 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Тип источника
                    </label>
                    <select
                      value={uploadCategory}
                      onChange={(e) => setUploadCategory(e.target.value as KnowledgeDocCategory)}
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-600"
                    >
                      <option value="past_excel_project">Прошлый проект (Excel .xlsx / .csv)</option>
                      <option value="methodology">Методичка / Регламент ФЭМ (.pdf / .txt)</option>
                      <option value="letter">Служебное письмо / Протокол ИК</option>
                      <option value="benchmark">Отраслевые нормативы и справочник</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Отрасль / Область
                    </label>
                    <input
                      type="text"
                      value={uploadIndustry}
                      onChange={(e) => setUploadIndustry(e.target.value)}
                      placeholder="Металлургия, ГОК, Строительство..."
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,.pdf,.txt,.md"
                    onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md cursor-pointer shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Выбрать файл (.xlsx, .pdf, .txt)</span>
                  </button>
                  <input
                    type="text"
                    value={uploadFileName}
                    onChange={(e) => setUploadFileName(e.target.value)}
                    placeholder="Название документа (например ФЭМ_Прокатный_Стан_2024.xlsx)"
                    className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-600"
                  />
                </div>

                <textarea
                  rows={4}
                  value={uploadText}
                  onChange={(e) => setUploadText(e.target.value)}
                  placeholder="Или вставьте текст письма, выдержку из регламента или таблицы (для .xlsx и .pdf файл разбирается автоматически на сервере)..."
                  className="w-full px-2.5 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-600"
                />

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isIngesting}
                    onClick={() => handleIngestSubmit()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer"
                  >
                    {isIngesting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Извлекаем формулы, онтологию и векторы...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Проиндексировать в базу знаний</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Right: Quick Demo Knowledge Uploads */}
              <div className="lg:col-span-5 bg-slate-50 border border-slate-200/80 rounded-lg p-3 space-y-2">
                <div className="text-[11px] font-semibold text-slate-700">
                  Быстрый тест: загрузить готовый демо-источник
                </div>
                <div className="space-y-1.5">
                  {demoTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="p-2 bg-white border border-slate-200 rounded-md space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-800 leading-snug">
                          {tpl.title}
                        </div>
                        <button
                          type="button"
                          disabled={isIngesting}
                          onClick={() =>
                            handleIngestSubmit({
                              fileName: tpl.fileName,
                              category: tpl.category,
                              industry: tpl.industry,
                              textContent: tpl.textContent,
                            })
                          }
                          className="px-2 py-0.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Загрузить
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-500">{tpl.description}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Sub-Tabs Navigation */}
        <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg w-fit">
          {(
            [
              ['ontology', 'Онтология связей', Network],
              ['projects', 'Прошлые проекты (Excel)', FileSpreadsheet],
              ['documents', 'Методички и письма (RAG)', FileText],
              ['search', 'Проверка поиска (Hybrid)', Search],
            ] as Array<[KbSubTab, string, React.ElementType]>
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === key
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* ==================== SUBTAB 1: ONTOLOGY GRAPH & RELATIONS ==================== */}
        {subTab === 'ontology' && store && (
          <div className="space-y-4">
            {/* Layered Interactive Ontology Graph */}
            {svgGraph && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Граф корпоративной онтологии (Оборудование → Драйверы → Затраты → Правила)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Кликните по любому узлу, чтобы отфильтровать связанные с ним драйверы, формулы и обязательные статьи
                    </div>
                  </div>
                  {selectedEntityId && (
                    <button
                      type="button"
                      onClick={() => setSelectedEntityId(null)}
                      className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      Сбросить выбор узла
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto border border-slate-100 rounded-lg bg-slate-50/60">
                  <svg
                    viewBox={`0 0 980 ${svgGraph.height}`}
                    className="w-full min-w-[780px] h-auto"
                  >
                    <defs>
                      <marker
                        id="ont-arrow"
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3.5"
                        orient="auto"
                      >
                        <path d="M0,0 L7,3.5 L0,7 Z" fill="#94a3b8" />
                      </marker>
                      <marker
                        id="ont-arrow-active"
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3.5"
                        orient="auto"
                      >
                        <path d="M0,0 L7,3.5 L0,7 Z" fill="#2563eb" />
                      </marker>
                    </defs>

                    {/* Column headers */}
                    {svgGraph.colOrder.map((col) => (
                      <text
                        key={col.label}
                        x={col.x}
                        y={24}
                        textAnchor="middle"
                        className="fill-slate-500 text-[11px] font-semibold"
                      >
                        {col.label}
                      </text>
                    ))}

                    {/* Edges */}
                    {svgGraph.edges.map((e) => {
                      const isActive =
                        selectedEntityId &&
                        (e.sourceId === selectedEntityId || e.targetId === selectedEntityId);
                      const dimmed = selectedEntityId && !isActive;
                      const x1 = e.s.x + 92;
                      const y1 = e.s.y;
                      const x2 = e.t.x - 92;
                      const y2 = e.t.y;
                      const cx = (x1 + x2) / 2;
                      return (
                        <path
                          key={e.id}
                          d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                          fill="none"
                          stroke={isActive ? '#2563eb' : '#cbd5e1'}
                          strokeWidth={isActive ? 2 : 1.2}
                          opacity={dimmed ? 0.2 : 0.9}
                          markerEnd={isActive ? 'url(#ont-arrow-active)' : 'url(#ont-arrow)'}
                        />
                      );
                    })}

                    {/* Nodes */}
                    {svgGraph.nodes.map((n) => {
                      const isSelected = selectedEntityId === n.id;
                      const isConnected =
                        selectedEntityId &&
                        store.relations.some(
                          (r) =>
                            (r.sourceId === selectedEntityId && r.targetId === n.id) ||
                            (r.targetId === selectedEntityId && r.sourceId === n.id)
                        );
                      const dimmed = selectedEntityId && !isSelected && !isConnected;
                      const fillColor =
                        n.kind === 'tax_rule'
                          ? '#fef3c7'
                          : n.kind === 'equipment' || n.kind === 'process'
                            ? '#eff6ff'
                            : n.kind === 'cost_item'
                              ? '#ecfdf5'
                              : '#ffffff';
                      const strokeColor = isSelected
                        ? '#1d4ed8'
                        : isConnected
                          ? '#3b82f6'
                          : n.kind === 'tax_rule'
                            ? '#f59e0b'
                            : '#cbd5e1';

                      const shortName = n.name.length > 26 ? `${n.name.slice(0, 25)}…` : n.name;
                      return (
                        <g
                          key={n.id}
                          transform={`translate(${n.x - 92}, ${n.y - 19})`}
                          onClick={() =>
                            setSelectedEntityId((prev) => (prev === n.id ? null : n.id))
                          }
                          className="cursor-pointer"
                          opacity={dimmed ? 0.35 : 1}
                        >
                          <rect
                            width="184"
                            height="38"
                            rx="7"
                            fill={fillColor}
                            stroke={strokeColor}
                            strokeWidth={isSelected ? 2 : 1}
                          />
                          <text
                            x="10"
                            y="15"
                            className="fill-slate-800 text-[10.5px] font-semibold"
                          >
                            {shortName}
                          </text>
                          <text x="10" y="29" className="fill-slate-500 text-[9px]">
                            {ENTITY_KIND_LABELS[n.kind]}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            )}

            {/* Two-column Ontology Editor: Relations & Entities */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Relations Table */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Связи и правила онтологии ({filteredRelations.length})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Используются агентами для проверки полноты OPEX/CAPEX и генерации формул
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddRelation((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Добавить связь</span>
                  </button>
                </div>

                {showAddRelation && (
                  <form
                    onSubmit={handleCreateRelation}
                    className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={newRelSource}
                        onChange={(e) => setNewRelSource(e.target.value)}
                        required
                        className="px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                      >
                        <option value="">От узла (источник)...</option>
                        {store.entities.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={newRelTarget}
                        onChange={(e) => setNewRelTarget(e.target.value)}
                        required
                        className="px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                      >
                        <option value="">К узлу (цель)...</option>
                        {store.entities.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={newRelType}
                        onChange={(e) => setNewRelType(e.target.value as OntologyRelationType)}
                        className="px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                      >
                        {Object.entries(RELATION_TYPE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        value={newRelLabel}
                        onChange={(e) => setNewRelLabel(e.target.value)}
                        placeholder="Описание связи (напр. требует ТОиР 4% в год)"
                        className="px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-600">
                          Типовая формула расчёта (опционально)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowRelFormulaBuilder((v) => !v)}
                          className="text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          {showRelFormulaBuilder ? 'Скрыть конструктор' : 'Конструктор формулы'}
                        </button>
                      </div>
                      {newRelFormula.trim() && !showRelFormulaBuilder && (
                        <div className="px-2 py-1 bg-white border border-slate-200 rounded">
                          <ReadableFormula
                            formula={newRelFormula}
                            paramNames={paramNamesMap}
                            allowRawToggle
                          />
                        </div>
                      )}
                      {showRelFormulaBuilder && (
                        <VisualFormulaEditor
                          compact
                          value={newRelFormula}
                          onChange={setNewRelFormula}
                          parameters={project.parameters}
                          placeholder="Соберите формулу связи из параметров..."
                        />
                      )}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddRelation(false);
                          setShowRelFormulaBuilder(false);
                        }}
                        className="px-2.5 py-1 text-xs text-slate-600 cursor-pointer"
                      >
                        Отмена
                      </button>
                      <button
                        type="submit"
                        className="px-3 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                      >
                        Сохранить связь
                      </button>
                    </div>
                  </form>
                )}

                <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                  {filteredRelations.map((r) => {
                    const src = entityMap.get(r.sourceId);
                    const tgt = entityMap.get(r.targetId);
                    return (
                      <div key={r.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900">
                              {src?.name ?? r.sourceId}
                            </span>
                            <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-semibold text-blue-800">
                              {tgt?.name ?? r.targetId}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            <span className="text-slate-400">
                              [{RELATION_TYPE_LABELS[r.relationType]}]
                            </span>{' '}
                            {r.label}
                          </div>
                          {r.formulaHint && (
                            <div className="bg-emerald-50/60 border border-emerald-200/70 px-2 py-1 rounded w-fit max-w-full">
                              <ReadableFormula
                                formula={r.formulaHint}
                                paramNames={paramNamesMap}
                                allowRawToggle
                              />
                            </div>
                          )}
                          {r.sourceDocName && (
                            <div className="text-[10px] text-slate-400">
                              Источник: {r.sourceDocName}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteRelation(r.id)}
                          className="p-1 text-slate-300 hover:text-red-600 cursor-pointer shrink-0"
                          title="Удалить связь"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Entities Catalog */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900">
                    Узлы онтологии ({filteredEntities.length})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={ontologyFilter}
                      onChange={(e) => setOntologyFilter(e.target.value)}
                      className="text-[11px] px-2 py-1 bg-slate-50 border border-slate-200 rounded"
                    >
                      <option value="all">Все типы</option>
                      {Object.entries(ENTITY_KIND_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowAddEntity((v) => !v)}
                      className="p-1 text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer"
                      title="Добавить узел"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {showAddEntity && (
                  <form
                    onSubmit={handleCreateEntity}
                    className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs"
                  >
                    <input
                      type="text"
                      required
                      value={newEntName}
                      onChange={(e) => setNewEntName(e.target.value)}
                      placeholder="Название узла (напр. Кислородная станция)"
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={newEntKind}
                        onChange={(e) => setNewEntKind(e.target.value as OntologyEntityKind)}
                        className="px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                      >
                        {Object.entries(ENTITY_KIND_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={newEntRange}
                        onChange={(e) => setNewEntRange(e.target.value)}
                        placeholder="Норма (напр. 35–45 м³/т)"
                        className="px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-600">
                          Типовая формула узла (опционально)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowEntFormulaBuilder((v) => !v)}
                          className="text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          {showEntFormulaBuilder ? 'Скрыть конструктор' : 'Задать формулу'}
                        </button>
                      </div>
                      {newEntFormula.trim() && !showEntFormulaBuilder && (
                        <div className="px-2 py-1 bg-white border border-slate-200 rounded">
                          <ReadableFormula
                            formula={newEntFormula}
                            paramNames={paramNamesMap}
                            allowRawToggle
                          />
                        </div>
                      )}
                      {showEntFormulaBuilder && (
                        <VisualFormulaEditor
                          compact
                          value={newEntFormula}
                          onChange={setNewEntFormula}
                          parameters={project.parameters}
                          placeholder="Соберите формулу узла из параметров..."
                        />
                      )}
                    </div>
                    <textarea
                      rows={2}
                      required
                      value={newEntDesc}
                      onChange={(e) => setNewEntDesc(e.target.value)}
                      placeholder="Краткое методологическое описание..."
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddEntity(false);
                          setShowEntFormulaBuilder(false);
                        }}
                        className="px-2 py-1 text-xs text-slate-500 cursor-pointer"
                      >
                        Отмена
                      </button>
                      <button
                        type="submit"
                        className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-700 rounded cursor-pointer"
                      >
                        Добавить
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-2 max-h-[420px] overflow-y-auto">
                  {filteredEntities.map((ent) => {
                    const active = selectedEntityId === ent.id;
                    return (
                      <div
                        key={ent.id}
                        onClick={() =>
                          setSelectedEntityId((prev) => (prev === ent.id ? null : ent.id))
                        }
                        className={`p-2.5 rounded-lg border text-xs space-y-1 cursor-pointer transition-colors ${
                          active
                            ? 'bg-blue-50/70 border-blue-300'
                            : 'bg-slate-50/50 border-slate-200/80 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-slate-900">{ent.name}</span>
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-xs bg-white border border-slate-200 text-slate-600 shrink-0">
                            {ENTITY_KIND_LABELS[ent.kind]}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 leading-snug">
                          {ent.description}
                        </div>
                        {ent.dslFormulaTemplate && (
                          <div className="pt-0.5">
                            <ReadableFormula
                              formula={ent.dslFormulaTemplate}
                              paramNames={paramNamesMap}
                              allowRawToggle
                            />
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                          {ent.typicalRange && (
                            <span className="font-mono text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                              {ent.typicalRange}
                            </span>
                          )}
                          <span>{ent.industry}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SUBTAB 2: PAST EXCEL PROJECTS MEMORY ==================== */}
        {subTab === 'projects' && store && (
          <PastProjectsTab
            projectName={project.name}
            pastProjects={store.pastProjects}
            onOpenExcelWizard={() => setExcelWizardOpen(true)}
            onAskAgentWithPrompt={onAskAgentWithPrompt}
          />
        )}

        {/* ==================== SUBTAB 3: RAG DOCUMENTS (METHODOLOGIES & LETTERS) ==================== */}
        {subTab === 'documents' && store && (
          <DocumentsTab
            documents={filteredDocs}
            docCategoryFilter={docCategoryFilter}
            onChangeCategoryFilter={setDocCategoryFilter}
            expandedDocs={expandedDocs}
            onToggleExpandDoc={(docId) =>
              setExpandedDocs((prev) => ({ ...prev, [docId]: !prev[docId] }))
            }
            onDeleteDoc={handleDeleteDoc}
          />
        )}

        {/* ==================== SUBTAB 4: HYBRID SEARCH TEST CONSOLE ==================== */}
        {subTab === 'search' && (
          <SearchConsoleTab
            projectName={project.name}
            searchQuery={searchQuery}
            onChangeSearchQuery={setSearchQuery}
            isSearching={isSearching}
            searchResult={searchResult}
            paramNamesMap={paramNamesMap}
            onRunSearch={handleRunSearch}
          />
        )}
      </div>

      {/* Collaborative Excel Past Project Dissection Wizard */}
      <ExcelKnowledgeWizardModal
        isOpen={excelWizardOpen}
        onClose={() => setExcelWizardOpen(false)}
        demoExcelItems={demoTemplates.filter((t) => t.category === 'past_excel_project')}
        onCommitted={(newStore, summary) => {
          setStore(newStore);
          setLastIngestSummary(summary);
          setSubTab('projects');
          onNotify(summary);
        }}
      />
    </div>
  );
};
