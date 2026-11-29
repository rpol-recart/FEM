import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Mail,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  KnowledgeDocCategory,
  KnowledgeDocStatus,
  KnowledgeDocument,
} from '../../../shared/contracts/knowledge';
import type { UpdateKnowledgeDocumentRequest } from '../../../shared/contracts/api';
import {
  CATEGORY_LABELS,
  DOC_STATUS_LABELS,
  formatValidityPeriodRu,
} from './constants';

export type DocStatusFilter = 'all' | 'active' | 'historical';
export type DocYearFilter = 'all' | '2025' | '2026' | '2027';

interface DocumentsTabProps {
  documents: KnowledgeDocument[];
  allDocuments: KnowledgeDocument[];
  docCategoryFilter: 'all' | KnowledgeDocCategory;
  onChangeCategoryFilter: (cat: 'all' | KnowledgeDocCategory) => void;
  docStatusFilter: DocStatusFilter;
  onChangeStatusFilter: (status: DocStatusFilter) => void;
  docYearFilter: DocYearFilter;
  onChangeYearFilter: (year: DocYearFilter) => void;
  expandedDocs: Record<string, boolean>;
  onToggleExpandDoc: (docId: string) => void;
  onUpdateDoc: (docId: string, patch: UpdateKnowledgeDocumentRequest) => Promise<void>;
  onDeleteDoc: (docId: string, docName: string) => void;
  highlightedDocId?: string | null;
  highlightedChunkId?: string | null;
  highlightedSectionTitle?: string | null;
  focusSeq?: number;
}

const FILTER_OPTIONS: Array<['all' | KnowledgeDocCategory, string]> = [
  ['all', 'Все источники'],
  ['methodology', 'Методички'],
  ['letter', 'Письма и протоколы'],
  ['past_excel_project', 'Excel-проекты'],
  ['benchmark', 'Нормативы'],
];

const STATUS_FILTER_OPTIONS: Array<[DocStatusFilter, string]> = [
  ['all', 'Все статусы'],
  ['active', 'Актуальные'],
  ['historical', 'Заменённые и архив'],
];

const YEAR_FILTER_OPTIONS: Array<[DocYearFilter, string]> = [
  ['all', 'Все периоды'],
  ['2025', 'На 2025 год'],
  ['2026', 'На 2026 год'],
  ['2027', 'На 2027 год'],
];

const STATUS_BADGE_CLASS: Record<KnowledgeDocStatus, string> = {
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  superseded: 'bg-amber-50 text-amber-800 border-amber-200',
  archived: 'bg-slate-100 text-slate-600 border-slate-300',
};

export const DocumentsTab: React.FC<DocumentsTabProps> = ({
  documents,
  allDocuments,
  docCategoryFilter,
  onChangeCategoryFilter,
  docStatusFilter,
  onChangeStatusFilter,
  docYearFilter,
  onChangeYearFilter,
  expandedDocs,
  onToggleExpandDoc,
  onUpdateDoc,
  onDeleteDoc,
  highlightedDocId,
  highlightedChunkId,
  highlightedSectionTitle,
  focusSeq,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editVersion, setEditVersion] = useState<string>('');
  const [editFrom, setEditFrom] = useState<string>('');
  const [editTo, setEditTo] = useState<string>('');
  const [editStatus, setEditStatus] = useState<KnowledgeDocStatus>('active');
  const [isSavingMeta, setIsSavingMeta] = useState<boolean>(false);

  const docsById = useMemo(
    () => new Map(allDocuments.map((d) => [d.id, d])),
    [allDocuments]
  );

  const startEdit = (doc: KnowledgeDocument) => {
    setEditingDocId(doc.id);
    setEditVersion(doc.version ?? '');
    setEditFrom(doc.effectiveFrom ?? '');
    setEditTo(doc.effectiveTo ?? '');
    setEditStatus(doc.status ?? 'active');
  };

  const handleSaveEdit = async (docId: string) => {
    setIsSavingMeta(true);
    try {
      await onUpdateDoc(docId, {
        version: editVersion.trim(),
        effectiveFrom: editFrom.trim() || null,
        effectiveTo: editTo.trim() || null,
        status: editStatus,
      });
      setEditingDocId(null);
    } finally {
      setIsSavingMeta(false);
    }
  };

  useEffect(() => {
    if (!focusSeq) return;
    const timer = setTimeout(() => {
      const root = containerRef.current;
      if (!root) return;
      const targetChunk = root.querySelector<HTMLElement>('[data-highlighted-chunk="true"]');
      if (targetChunk) {
        targetChunk.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (highlightedDocId) {
        const targetDoc = root.querySelector<HTMLElement>(`[data-doc-id="${highlightedDocId}"]`);
        targetDoc?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [focusSeq, highlightedDocId, highlightedChunkId, highlightedSectionTitle, documents.length]);

  return (
    <div ref={containerRef} className="space-y-3">
      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_OPTIONS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onChangeCategoryFilter(key)}
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                  docCategoryFilter === key
                    ? 'bg-slate-900 text-white border-slate-900 font-medium'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTER_OPTIONS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onChangeStatusFilter(key)}
                className={`px-2 py-1 text-[11px] rounded-md border transition-colors cursor-pointer ${
                  docStatusFilter === key
                    ? 'bg-blue-700 text-white border-blue-700 font-medium'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 mr-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span>Действующие на период:</span>
          </span>
          {YEAR_FILTER_OPTIONS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onChangeYearFilter(key)}
              className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer ${
                docYearFilter === key
                  ? 'bg-emerald-700 text-white border-emerald-700 font-medium'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-slate-400">
            Показано: {documents.length} из {allDocuments.length}
          </span>
        </div>
      </div>

      {documents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
          Нет документов, соответствующих выбранным фильтрам периода и статуса.
        </div>
      ) : (
        <div className="space-y-2.5">
          {documents.map((doc) => {
            const isOpen = expandedDocs[doc.id] ?? false;
            const isDocHighlighted = highlightedDocId === doc.id;
            const isEditing = editingDocId === doc.id;
            const status = doc.status ?? 'active';
            const replacedBy = doc.supersededByDocId ? docsById.get(doc.supersededByDocId) : undefined;
            const replacesDoc = doc.supersedesDocId ? docsById.get(doc.supersedesDocId) : undefined;

            return (
              <div
                key={doc.id}
                data-doc-id={doc.id}
                className={`bg-white border rounded-xl p-3.5 space-y-2 transition-colors ${
                  isDocHighlighted
                    ? 'border-blue-400 ring-1 ring-blue-200'
                    : status === 'archived'
                      ? 'border-slate-200 opacity-75'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onToggleExpandDoc(doc.id)}
                    className="flex items-start gap-2 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {doc.category === 'letter' ? (
                          <Mail className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        ) : doc.category === 'past_excel_project' ? (
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-slate-900">
                          {doc.name}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${STATUS_BADGE_CLASS[status]}`}
                        >
                          {DOC_STATUS_LABELS[status]}
                        </span>
                        {doc.version && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                            {doc.version}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          <Calendar className="w-2.5 h-2.5 text-slate-500" />
                          <span>
                            {formatValidityPeriodRu(doc.effectiveFrom, doc.effectiveTo)}
                            {status === 'active' && doc.effectiveFrom && !doc.effectiveTo
                              ? ' (до новой ред.)'
                              : ''}
                          </span>
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {CATEGORY_LABELS[doc.category]}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {doc.chunkCount} чанков · +{doc.extractedRelationsCount} связей
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{doc.summary}</p>
                      {(replacedBy || replacesDoc || doc.autoSupersededReason) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px]">
                          {replacesDoc && (
                            <span className="text-emerald-700">
                              Заменяет: <span className="font-medium">{replacesDoc.name}</span>
                            </span>
                          )}
                          {replacedBy && (
                            <span className="text-amber-700">
                              Заменён документом: <span className="font-medium">{replacedBy.name}</span>
                            </span>
                          )}
                          {doc.autoSupersededReason && (
                            <span className="text-slate-500">
                              · {doc.autoSupersededReason}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-slate-400 font-mono mr-1">
                      {doc.uploadedAt}
                    </span>
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingDocId(null) : startEdit(doc))}
                      className="p-1 text-slate-400 hover:text-blue-700 cursor-pointer"
                      title="Изменить срок действия и статус"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {status === 'archived' ? (
                      <button
                        type="button"
                        onClick={() => onUpdateDoc(doc.id, { status: 'active' })}
                        className="p-1 text-slate-400 hover:text-emerald-700 cursor-pointer"
                        title="Восстановить из архива"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onUpdateDoc(doc.id, { status: 'archived' })}
                        className="p-1 text-slate-400 hover:text-amber-700 cursor-pointer"
                        title="Отправить в архив (скрыть из поиска)"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteDoc(doc.id, doc.name)}
                      className="p-1 text-slate-300 hover:text-red-600 cursor-pointer"
                      title="Удалить из базы знаний"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Validity Period & Status Editor */}
                {isEditing && (
                  <div className="ml-6 p-3 bg-slate-50 border border-blue-200 rounded-lg space-y-2.5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-0.5">
                          Версия / редакция
                        </label>
                        <input
                          type="text"
                          value={editVersion}
                          onChange={(e) => setEditVersion(e.target.value)}
                          placeholder="v4.2 / Ред. 2026"
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-0.5">
                          Действует с
                        </label>
                        <input
                          type="date"
                          value={editFrom}
                          onChange={(e) => setEditFrom(e.target.value)}
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-0.5">
                          Действует по (пусто = бессрочно)
                        </label>
                        <input
                          type="date"
                          value={editTo}
                          onChange={(e) => setEditTo(e.target.value)}
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-0.5">
                          Статус
                        </label>
                        <select
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as KnowledgeDocStatus)}
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                        >
                          <option value="active">Актуален</option>
                          <option value="superseded">Заменён (исторический период)</option>
                          <option value="archived">Архив (исключён из поиска)</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingDocId(null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>Отмена</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSavingMeta}
                        onClick={() => handleSaveEdit(doc.id)}
                        className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>Сохранить</span>
                      </button>
                    </div>
                  </div>
                )}

                {isOpen && doc.previewChunks && doc.previewChunks.length > 0 && (
                  <div className="pl-6 pt-2 border-t border-slate-100 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Проиндексированные разделы ({doc.previewChunks.length})
                    </div>
                    {doc.previewChunks.map((ch) => {
                      const isChunkHighlighted =
                        isDocHighlighted &&
                        ((highlightedChunkId && ch.id === highlightedChunkId) ||
                          (!highlightedChunkId &&
                            highlightedSectionTitle &&
                            ch.sectionTitle.trim() === highlightedSectionTitle.trim()));
                      return (
                        <div
                          key={ch.id}
                          data-highlighted-chunk={isChunkHighlighted ? 'true' : undefined}
                          className={`p-2.5 border rounded-md text-xs space-y-1 transition-colors ${
                            isChunkHighlighted
                              ? 'bg-amber-50/90 border-amber-300 ring-1 ring-amber-300'
                              : 'bg-slate-50 border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {ch.sectionTitle}
                            </span>
                            {isChunkHighlighted && (
                              <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                Цитируемый раздел
                              </span>
                            )}
                          </div>
                          <div className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                            {ch.text}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
