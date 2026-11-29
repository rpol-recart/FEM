import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  FileText,
  Loader2,
  AlertCircle,
  Link2,
  Check,
  ArrowLeft,
  Plus,
  Download,
} from 'lucide-react';
import {
  CapexItem,
  FinancialProject,
  OpexItem,
  ProposedChange,
  SourceDocument,
  SourceReference,
} from '../types/model';
import { formatNumberRu } from '../engine/calcEngine';
import {
  DEMO_DOCUMENTS,
  DemoDocumentTemplate,
  downloadDemoDocumentFile,
} from '../data/demoDocuments';
import { ReadableFormula, VisualFormulaEditor } from './FormulaDisplay';

interface IngestDocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: FinancialProject;
  initialDemoDoc?: DemoDocumentTemplate | null;
  onIngestSuccess: (
    doc: SourceDocument,
    summary: string,
    changes: ProposedChange[],
    applyImmediately?: boolean
  ) => void;
}

export const IngestDocumentModal: React.FC<IngestDocumentModalProps> = ({
  isOpen,
  onClose,
  project,
  initialDemoDoc,
  onIngestSuccess,
}) => {
  const [step, setStep] = useState<'upload' | 'configure'>('upload');
  const [fileName, setFileName] = useState('');
  const [textContent, setTextContent] = useState('');
  const [fileBase64, setFileBase64] = useState<string | null>(null);
  const [fileMime, setFileMime] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 2: Configurable parsed document & editable proposed drivers/links
  const [parsedDoc, setParsedDoc] = useState<SourceDocument | null>(null);
  const [parsedSummary, setParsedSummary] = useState('');
  const [draftChanges, setDraftChanges] = useState<
    Array<{ change: ProposedChange; enabled: boolean }>
  >([]);
  const [openFormulaEditorKey, setOpenFormulaEditorKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && initialDemoDoc) {
      setStep('upload');
      setError(null);
      setFileName(initialDemoDoc.fileName);
      setTextContent(initialDemoDoc.content);
      setFileBase64(null);
      setFileMime(null);
    }
  }, [isOpen, initialDemoDoc]);

  if (!isOpen) return null;

  const resetAll = () => {
    setStep('upload');
    setFileName('');
    setTextContent('');
    setFileBase64(null);
    setFileMime(null);
    setError(null);
    setParsedDoc(null);
    setParsedSummary('');
    setDraftChanges([]);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setFileName(file.name);

    const isTextLike =
      file.type.startsWith('text/') ||
      file.name.endsWith('.csv') ||
      file.name.endsWith('.txt') ||
      file.name.endsWith('.md');

    const reader = new FileReader();
    if (isTextLike) {
      reader.onload = () => {
        setTextContent(String(reader.result ?? ''));
        setFileBase64(null);
        setFileMime(null);
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const result = String(reader.result ?? '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        setFileBase64(base64);
        setFileMime(file.type || 'application/pdf');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSelectDemoDoc = (doc: DemoDocumentTemplate) => {
    setError(null);
    setFileName(doc.fileName);
    setTextContent(doc.content);
    setFileBase64(null);
    setFileMime(null);
  };

  const handleParseDocument = async () => {
    if (!fileName.trim() && !textContent.trim() && !fileBase64) {
      setError('Загрузите файл или вставьте текст коммерческого предложения.');
      return;
    }

    setIsParsing(true);
    setError(null);
    try {
      const resp = await fetch('/api/agent/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: fileName.trim() || 'Смета_подрядчика.txt',
          mimeType: fileMime ?? undefined,
          base64Data: fileBase64 ?? undefined,
          textContent: textContent.trim() || undefined,
          project,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Не удалось разобрать документ.');
      }

      const doc: SourceDocument = data.document;
      const changes: ProposedChange[] = Array.isArray(data.proposedChanges)
        ? data.proposedChanges
        : [];

      setParsedDoc(doc);
      setParsedSummary(data.summary ?? 'Документ разобран.');
      setDraftChanges(changes.map((c) => ({ change: c, enabled: true })));
      setStep('configure');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка разбора документа');
    } finally {
      setIsParsing(false);
    }
  };

  const docLines = parsedDoc?.pages[0]?.lines ?? [];

  const updateDraftChange = (
    idx: number,
    updater: (ch: ProposedChange) => ProposedChange
  ) => {
    setDraftChanges((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, change: updater(row.change) } : row))
    );
  };

  const toggleDraftEnabled = (idx: number) => {
    setDraftChanges((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, enabled: !row.enabled } : row))
    );
  };

  const handleAddManualDriverFromDoc = (kind: 'opex' | 'capex' | 'revenue' | 'param') => {
    if (!parsedDoc) return;
    const firstLine = docLines[0];
    const sourceRef: SourceReference = {
      docId: parsedDoc.id,
      docName: parsedDoc.name,
      page: 1,
      lineNumber: firstLine?.lineNumber ?? 1,
      quote: firstLine?.text ?? parsedDoc.name,
    };

    const id = `manual_ingest_${Date.now()}`;
    let newChange: ProposedChange;
    if (kind === 'param') {
      const pId = `custom_param_${Date.now().toString().slice(-4)}`;
      newChange = {
        id,
        type: 'add_parameter',
        title: 'Новый технологический параметр',
        rationale: `Добавлен вручную из документа «${parsedDoc.name}»`,
        targetId: pId,
        newValue: 100,
        newParameter: {
          id: pId,
          name: 'Новый технологический параметр',
          group: 'production',
          unit: 'ед.',
          value: 100,
          sourceRef,
        },
        sourceRef,
        status: 'pending',
      };
    } else if (kind === 'revenue') {
      newChange = {
        id,
        type: 'add_revenue',
        title: 'Новый поток выручки из документа',
        rationale: `Привязано вручную к документу «${parsedDoc.name}»`,
        sourceRef,
        status: 'pending',
        newRevenueItem: {
          id: `rev_man_${Date.now()}`,
          name: 'Реализация продукции',
          unit: 'тыс. т',
          volumeFormula: '100 * (ramp_up / 100)',
          formula: 'volume * 10 * inflationFactor',
          vatRate: 20,
          sourceRef,
        },
      };
    } else if (kind === 'opex') {
      newChange = {
        id,
        type: 'add_opex',
        title: 'Новый драйвер OPEX из документа',
        rationale: `Привязано вручную к документу «${parsedDoc.name}»`,
        sourceRef,
        status: 'pending',
        newOpexItem: {
          id: `opex_man_${Date.now()}`,
          name: 'Новый операционный драйвер',
          category: 'Обслуживание и логистика',
          formula: 'max(revenue * 0.02, 0.8) * inflationFactor',
          vatRate: 20,
          sourceRef,
        },
      };
    } else {
      newChange = {
        id,
        type: 'add_capex',
        title: 'Новая статья CAPEX из документа',
        rationale: `Привязано вручную к документу «${parsedDoc.name}»`,
        sourceRef,
        status: 'pending',
        newCapexItem: {
          id: `capex_man_${Date.now()}`,
          name: 'Новое оборудование / СМР',
          category: 'Оборудование',
          schedule: [0, 25, 0, 0, 0, 0, 0, 0],
          vatRate: 20,
          paymentDelayQuarters: 0,
          depreciationYears: 10,
          sourceRef,
        },
      };
    }

    setDraftChanges((prev) => [...prev, { change: newChange, enabled: true }]);
  };

  // Dynamic Russian parameter list = existing project parameters + newly extracted parameters in Step 2
  const modalParameters = (() => {
    const map = new Map<
      string,
      { id: string; name: string; unit: string; value: number | number[] }
    >();
    project.parameters.forEach((p) => {
      map.set(p.id, { id: p.id, name: p.name, unit: p.unit, value: p.value });
    });
    draftChanges.forEach((d) => {
      if (d.change.type === 'add_parameter' && d.change.newParameter) {
        const np = d.change.newParameter;
        map.set(np.id, { id: np.id, name: np.name, unit: np.unit, value: np.value });
      }
    });
    return Array.from(map.values());
  })();

  const modalParamNames = (() => {
    const m: Record<string, string> = {};
    modalParameters.forEach((p) => {
      m[p.id] = p.name;
    });
    return m;
  })();

  const handleCommit = (applyImmediately: boolean) => {
    if (!parsedDoc) return;
    const selected = draftChanges.filter((d) => d.enabled).map((d) => d.change);
    onIngestSuccess(parsedDoc, parsedSummary, selected, applyImmediately);
    resetAll();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-4xl max-h-[88vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className={step === 'upload' ? 'font-semibold text-blue-700' : ''}>
                Шаг 1. Загрузка и разбор
              </span>
              <span aria-hidden="true">/</span>
              <span className={step === 'configure' ? 'font-semibold text-blue-700' : ''}>
                Шаг 2. Настройка связей и драйверов
              </span>
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-0.5">
              {step === 'upload'
                ? 'Агент-парсер: загрузка исходного документа'
                : `Настройка связей и драйверов — ${parsedDoc?.name}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* STEP 1: UPLOAD & PARSE */}
        {step === 'upload' && (
          <>
            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between gap-3 p-4 bg-slate-50 border border-dashed border-slate-300 rounded-lg">
                <div className="flex items-center gap-3 min-w-0">
                  <Upload className="w-5 h-5 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">
                      {fileName || 'Выберите PDF, изображение сметы, CSV или TXT'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {fileBase64
                        ? `Файл готов к мультимодальному разбору (${fileMime})`
                        : 'Агент извлечёт статьи, после чего вы сможете вручную настроить формулы и связи'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.csv,.md,.png,.jpg,.jpeg"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                  >
                    Выбрать файл
                  </button>
                </div>
              </div>

              {/* Curated Demo Documents Gallery */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    Демо-документы для загрузки (подставить в 1 клик или скачать .txt)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {DEMO_DOCUMENTS.length} готовых файла
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DEMO_DOCUMENTS.map((doc) => {
                    const isActive = fileName === doc.fileName && textContent === doc.content;
                    return (
                      <div
                        key={doc.id}
                        className={`p-2.5 rounded-lg border transition-colors flex items-start justify-between gap-2 ${
                          isActive
                            ? 'bg-blue-50/60 border-blue-500'
                            : 'bg-slate-50/60 border-slate-200 hover:bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectDemoDoc(doc)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {doc.title}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 leading-snug">
                            {doc.description}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadDemoDocumentFile(doc)}
                          title={`Скачать ${doc.fileName}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 bg-white border border-slate-200 rounded-md transition-colors shrink-0 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Текст документа / сметы / ТЭО (можно отредактировать перед разбором)
                  </label>
                  {fileName && (
                    <span className="text-[11px] font-mono text-slate-400 truncate max-w-[260px]">
                      {fileName}
                    </span>
                  )}
                </div>
                <textarea
                  value={textContent}
                  onChange={(e) => {
                    setTextContent(e.target.value);
                    if (!fileName) setFileName('КП_подрядчика.txt');
                  }}
                  rows={8}
                  placeholder="Выберите демо-документ выше, загрузите файл или вставьте позиции сметы с суммами, НДС и сроками поставки..."
                  className="w-full px-3 py-2 text-xs font-mono text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-none"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
              <span className="text-xs text-slate-500">
                На следующем шаге вы сможете отредактировать привязки к строкам, формулы OPEX и графики CAPEX
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isParsing}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md transition-colors cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={handleParseDocument}
                  disabled={isParsing || (!textContent.trim() && !fileBase64)}
                  className="inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  {isParsing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isParsing ? 'Разбираю документ...' : 'Разобрать и настроить связи'}</span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* STEP 2: INTERACTIVE LINK & DRIVER CONFIGURATION */}
        {step === 'configure' && parsedDoc && (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <p className="text-xs text-slate-600 max-w-xl">{parsedSummary}</p>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAddManualDriverFromDoc('param')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Параметр</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddManualDriverFromDoc('revenue')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Выручка</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddManualDriverFromDoc('opex')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>OPEX</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddManualDriverFromDoc('capex')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>CAPEX</span>
                  </button>
                </div>
              </div>

              {draftChanges.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-slate-200 rounded-lg">
                  Автоматически позиции не найдены. Добавьте параметр, поток выручки, OPEX или CAPEX кнопками выше и привяжите к нужной строке документа.
                </div>
              ) : (
                <div className="space-y-3">
                  {draftChanges.map(({ change, enabled }, idx) => {
                    const isOpex = change.type === 'add_opex' && change.newOpexItem;
                    const isCapex = change.type === 'add_capex' && change.newCapexItem;
                    const isRevenue = change.type === 'add_revenue' && change.newRevenueItem;
                    const isParam =
                      change.type === 'update_parameter' || change.type === 'add_parameter';
                    const currentLineNum = change.sourceRef?.lineNumber ?? 1;

                    return (
                      <div
                        key={change.id}
                        className={`p-3.5 rounded-lg border transition-colors ${
                          enabled
                            ? 'bg-white border-slate-200'
                            : 'bg-slate-50 border-slate-200/70 opacity-55'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleDraftEnabled(idx)}
                              className="w-4 h-4 accent-blue-700 rounded cursor-pointer shrink-0"
                            />
                            <span
                              className={`text-[11px] font-mono font-semibold shrink-0 ${
                                isRevenue
                                  ? 'text-indigo-700'
                                  : isCapex
                                    ? 'text-blue-700'
                                    : isOpex
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
                              }`}
                            >
                              {isRevenue
                                ? 'ВЫРУЧКА'
                                : isCapex
                                  ? 'CAPEX'
                                  : isOpex
                                    ? 'OPEX'
                                    : 'ПАРАМЕТР'}
                            </span>

                            {isRevenue && (
                              <input
                                type="text"
                                value={change.newRevenueItem!.name}
                                onChange={(e) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    title: `Поток выручки: ${e.target.value}`,
                                    newRevenueItem: {
                                      ...ch.newRevenueItem!,
                                      name: e.target.value,
                                    },
                                  }))
                                }
                                className="flex-1 px-2 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded focus:outline-none focus:bg-white focus:border-blue-500"
                              />
                            )}

                            {isCapex && (
                              <input
                                type="text"
                                value={change.newCapexItem!.name}
                                onChange={(e) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    title: `Добавить CAPEX: ${e.target.value}`,
                                    newCapexItem: { ...ch.newCapexItem!, name: e.target.value },
                                  }))
                                }
                                className="flex-1 px-2 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded focus:outline-none focus:bg-white focus:border-blue-500"
                              />
                            )}

                            {isOpex && (
                              <input
                                type="text"
                                value={change.newOpexItem!.name}
                                onChange={(e) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    title: `Добавить OPEX: ${e.target.value}`,
                                    newOpexItem: { ...ch.newOpexItem!, name: e.target.value },
                                  }))
                                }
                                className="flex-1 px-2 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded focus:outline-none focus:bg-white focus:border-blue-500"
                              />
                            )}

                            {isParam && (
                              <span className="text-xs font-semibold text-slate-900 truncate">
                                {change.title}
                              </span>
                            )}
                          </div>

                          {/* Link to specific source document line */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <select
                              value={currentLineNum}
                              onChange={(e) => {
                                const ln = Number(e.target.value);
                                const found = docLines.find((l) => l.lineNumber === ln);
                                const nextRef: SourceReference = {
                                  docId: parsedDoc.id,
                                  docName: parsedDoc.name,
                                  page: 1,
                                  lineNumber: ln,
                                  quote: found?.text ?? '',
                                };
                                updateDraftChange(idx, (ch) => ({
                                  ...ch,
                                  sourceRef: nextRef,
                                  newParameter: ch.newParameter
                                    ? { ...ch.newParameter, sourceRef: nextRef }
                                    : undefined,
                                  newRevenueItem: ch.newRevenueItem
                                    ? { ...ch.newRevenueItem, sourceRef: nextRef }
                                    : undefined,
                                  newCapexItem: ch.newCapexItem
                                    ? { ...ch.newCapexItem, sourceRef: nextRef }
                                    : undefined,
                                  newOpexItem: ch.newOpexItem
                                    ? { ...ch.newOpexItem, sourceRef: nextRef }
                                    : undefined,
                                }));
                              }}
                              className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2 py-1 max-w-[240px] truncate focus:outline-none focus:border-blue-500"
                            >
                              {docLines.map((l) => (
                                <option key={l.lineNumber} value={l.lineNumber}>
                                  Стр. 1, строка {l.lineNumber}: {l.text.slice(0, 42)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Revenue Stream Russian Formula Viewer & Builder */}
                        {isRevenue && (
                          <div className="mt-3 pl-6 space-y-2.5">
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start">
                              <div className="md:col-span-5 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] text-slate-500">
                                    Формула физического объема
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenFormulaEditorKey((cur) =>
                                        cur === `rev_vol_${idx}` ? null : `rev_vol_${idx}`
                                      )
                                    }
                                    className="text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                                  >
                                    {openFormulaEditorKey === `rev_vol_${idx}`
                                      ? 'Свернуть'
                                      : 'Изменить'}
                                  </button>
                                </div>
                                <div className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded min-h-[32px] flex items-center">
                                  <ReadableFormula
                                    formula={change.newRevenueItem!.volumeFormula ?? ''}
                                    paramNames={modalParamNames}
                                    allowRawToggle
                                  />
                                </div>
                              </div>
                              <div className="md:col-span-5 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] text-slate-500">
                                    Формула выручки без НДС (млн ₽)
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenFormulaEditorKey((cur) =>
                                        cur === `rev_f_${idx}` ? null : `rev_f_${idx}`
                                      )
                                    }
                                    className="text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                                  >
                                    {openFormulaEditorKey === `rev_f_${idx}`
                                      ? 'Свернуть'
                                      : 'Изменить'}
                                  </button>
                                </div>
                                <div className="px-2.5 py-1.5 bg-indigo-50/40 border border-indigo-200 rounded min-h-[32px] flex items-center">
                                  <ReadableFormula
                                    formula={change.newRevenueItem!.formula}
                                    paramNames={modalParamNames}
                                    allowRawToggle
                                  />
                                </div>
                              </div>
                              <div className="md:col-span-2">
                                <label className="text-[11px] text-slate-500 block mb-1">
                                  НДС, %
                                </label>
                                <input
                                  type="number"
                                  value={change.newRevenueItem!.vatRate}
                                  onChange={(e) =>
                                    updateDraftChange(idx, (ch) => ({
                                      ...ch,
                                      newRevenueItem: {
                                        ...ch.newRevenueItem!,
                                        vatRate: Number(e.target.value) || 0,
                                      },
                                    }))
                                  }
                                  className="w-full px-2 py-1.5 text-xs font-mono text-right bg-white border border-slate-200 rounded focus:outline-none"
                                />
                              </div>
                            </div>

                            {openFormulaEditorKey === `rev_vol_${idx}` && (
                              <VisualFormulaEditor
                                value={change.newRevenueItem!.volumeFormula ?? ''}
                                onChange={(next) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    newRevenueItem: {
                                      ...ch.newRevenueItem!,
                                      volumeFormula: next || undefined,
                                    },
                                  }))
                                }
                                parameters={modalParameters}
                                compact
                                saveLabel="Готово"
                                onSave={() => setOpenFormulaEditorKey(null)}
                              />
                            )}

                            {openFormulaEditorKey === `rev_f_${idx}` && (
                              <VisualFormulaEditor
                                value={change.newRevenueItem!.formula}
                                onChange={(next) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    newRevenueItem: {
                                      ...ch.newRevenueItem!,
                                      formula: next,
                                    },
                                  }))
                                }
                                parameters={modalParameters}
                                compact
                                saveLabel="Готово"
                                onSave={() => setOpenFormulaEditorKey(null)}
                              />
                            )}
                          </div>
                        )}

                        {/* OPEX Driver Russian Formula Viewer & Visual Builder */}
                        {isOpex && (
                          <div className="mt-3 pl-6 space-y-2.5">
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start">
                              <div className="md:col-span-7 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] text-slate-500">
                                    Формула расчёта (млн ₽ без НДС)
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenFormulaEditorKey((cur) =>
                                        cur === `opex_${idx}` ? null : `opex_${idx}`
                                      )
                                    }
                                    className="text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                                  >
                                    {openFormulaEditorKey === `opex_${idx}`
                                      ? 'Свернуть конструктор'
                                      : 'Конструктор формулы'}
                                  </button>
                                </div>
                                <div
                                  onClick={() =>
                                    setOpenFormulaEditorKey((cur) =>
                                      cur === `opex_${idx}` ? null : `opex_${idx}`
                                    )
                                  }
                                  className="px-2.5 py-1.5 bg-emerald-50/40 border border-emerald-200 rounded min-h-[32px] flex items-center cursor-pointer hover:bg-emerald-50/70"
                                >
                                  <ReadableFormula
                                    formula={change.newOpexItem!.formula}
                                    paramNames={modalParamNames}
                                    allowRawToggle
                                  />
                                </div>
                              </div>

                              <div className="md:col-span-3">
                                <label className="text-[11px] text-slate-500 block mb-1">
                                  Категория OPEX
                                </label>
                                <select
                                  value={change.newOpexItem!.category}
                                  onChange={(e) =>
                                    updateDraftChange(idx, (ch) => ({
                                      ...ch,
                                      newOpexItem: {
                                        ...ch.newOpexItem!,
                                        category: e.target.value as OpexItem['category'],
                                      },
                                    }))
                                  }
                                  className="w-full px-2 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded focus:outline-none"
                                >
                                  <option value="Прямые затраты">Прямые затраты</option>
                                  <option value="Персонал">Персонал</option>
                                  <option value="Аренда и ЖКХ">Аренда и ЖКХ</option>
                                  <option value="Обслуживание и логистика">
                                    Обслуживание и логистика
                                  </option>
                                </select>
                              </div>

                              <div className="md:col-span-2">
                                <label className="text-[11px] text-slate-500 block mb-1">
                                  НДС, %
                                </label>
                                <input
                                  type="number"
                                  value={change.newOpexItem!.vatRate}
                                  onChange={(e) =>
                                    updateDraftChange(idx, (ch) => ({
                                      ...ch,
                                      newOpexItem: {
                                        ...ch.newOpexItem!,
                                        vatRate: Number(e.target.value) || 0,
                                      },
                                    }))
                                  }
                                  className="w-full px-2 py-1.5 text-xs font-mono text-right bg-white border border-slate-200 rounded focus:outline-none"
                                />
                              </div>
                            </div>

                            {openFormulaEditorKey === `opex_${idx}` && (
                              <VisualFormulaEditor
                                value={change.newOpexItem!.formula}
                                onChange={(next) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    newOpexItem: {
                                      ...ch.newOpexItem!,
                                      formula: next,
                                    },
                                  }))
                                }
                                parameters={modalParameters}
                                compact
                                saveLabel="Готово"
                                onSave={() => setOpenFormulaEditorKey(null)}
                              />
                            )}
                          </div>
                        )}

                        {isCapex && (
                          <div className="mt-3 pl-6 grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
                            <div className="md:col-span-5">
                              <label className="text-[11px] text-slate-500 block mb-1">
                                График CAPEX по 8 кв. (млн ₽ без НДС)
                              </label>
                              <div className="grid grid-cols-4 gap-1">
                                {change.newCapexItem!.schedule.slice(0, 4).map((v, qIdx) => (
                                  <div key={qIdx} className="relative">
                                    <span className="text-[9px] text-slate-400 block">
                                      Q{qIdx + 1} &apos;26
                                    </span>
                                    <input
                                      type="number"
                                      step="0.5"
                                      value={v}
                                      onChange={(e) => {
                                        const num = Number(e.target.value) || 0;
                                        updateDraftChange(idx, (ch) => {
                                          const nextSched = [...ch.newCapexItem!.schedule];
                                          nextSched[qIdx] = Math.max(0, num);
                                          return {
                                            ...ch,
                                            newCapexItem: {
                                              ...ch.newCapexItem!,
                                              schedule: nextSched,
                                            },
                                          };
                                        });
                                      }}
                                      className="w-full px-1.5 py-1 text-xs font-mono text-right bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="md:col-span-3">
                              <label className="text-[11px] text-slate-500 block mb-1">
                                Категория CAPEX
                              </label>
                              <select
                                value={change.newCapexItem!.category}
                                onChange={(e) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    newCapexItem: {
                                      ...ch.newCapexItem!,
                                      category: e.target.value as CapexItem['category'],
                                    },
                                  }))
                                }
                                className="w-full px-2 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded focus:outline-none"
                              >
                                <option value="Оборудование">Оборудование</option>
                                <option value="СМР и монтаж">СМР и монтаж</option>
                                <option value="Инфраструктура">Инфраструктура</option>
                                <option value="ПО и лицензии">ПО и лицензии</option>
                              </select>
                            </div>

                            <div className="md:col-span-2">
                              <label className="text-[11px] text-slate-500 block mb-1">
                                НДС, %
                              </label>
                              <input
                                type="number"
                                value={change.newCapexItem!.vatRate}
                                onChange={(e) =>
                                  updateDraftChange(idx, (ch) => ({
                                    ...ch,
                                    newCapexItem: {
                                      ...ch.newCapexItem!,
                                      vatRate: Number(e.target.value) || 0,
                                    },
                                  }))
                                }
                                className="w-full px-2 py-1.5 text-xs font-mono text-right bg-white border border-slate-200 rounded focus:outline-none"
                              />
                            </div>

                            <div className="md:col-span-2 text-right">
                              <div className="text-[11px] text-slate-500">Сумма</div>
                              <div className="text-xs font-mono font-semibold text-slate-900 py-1.5">
                                {formatNumberRu(
                                  change.newCapexItem!.schedule.reduce((a, b) => a + b, 0),
                                  1
                                )}{' '}
                                млн ₽
                              </div>
                            </div>
                          </div>
                        )}

                        {isParam && (
                          <div className="mt-2.5 pl-6 space-y-2">
                            {Array.isArray(change.newValue) ? (
                              <div>
                                <div className="text-[11px] text-slate-500 mb-1">
                                  Квартальные значения (Q1–Q8):
                                </div>
                                <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                                  {change.newValue.slice(0, 8).map((qv, qIdx) => (
                                    <div key={qIdx}>
                                      <span className="text-[9px] text-slate-400 block">
                                        Q{qIdx + 1}
                                      </span>
                                      <input
                                        type="number"
                                        value={qv}
                                        onChange={(e) => {
                                          const num = Number(e.target.value) || 0;
                                          updateDraftChange(idx, (ch) => {
                                            const prevArr = Array.isArray(ch.newValue)
                                              ? [...ch.newValue]
                                              : [0, 0, 0, 0, 0, 0, 0, 0];
                                            prevArr[qIdx] = num;
                                            return { ...ch, newValue: prevArr };
                                          });
                                        }}
                                        className="w-full px-1.5 py-1 text-xs font-mono text-right bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                                      />
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-3">
                                <label className="text-[11px] text-slate-500">
                                  Новое значение:
                                </label>
                                <input
                                  type="number"
                                  value={
                                    typeof change.newValue === 'number'
                                      ? change.newValue
                                      : typeof change.newParameter?.value === 'number'
                                        ? change.newParameter.value
                                        : 0
                                  }
                                  onChange={(e) => {
                                    const num = Number(e.target.value) || 0;
                                    updateDraftChange(idx, (ch) => ({
                                      ...ch,
                                      newValue: num,
                                      newParameter: ch.newParameter
                                        ? { ...ch.newParameter, value: num }
                                        : undefined,
                                    }));
                                  }}
                                  className="w-28 px-2 py-1 text-xs font-mono text-right bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                                />
                                <span className="text-[11px] text-slate-500 truncate">
                                  {change.rationale}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Step 2 Footer Actions */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setStep('upload')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Назад к загрузке</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCommit(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer"
                >
                  Отправить в Diff таблицы ({draftChanges.filter((d) => d.enabled).length})
                </button>
                <button
                  type="button"
                  onClick={() => handleCommit(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Применить на дашборд</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
