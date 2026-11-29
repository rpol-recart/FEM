import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Mail,
  Trash2,
} from 'lucide-react';
import type {
  KnowledgeDocCategory,
  KnowledgeDocument,
} from '../../../shared/contracts/knowledge';
import { CATEGORY_LABELS } from './constants';

interface DocumentsTabProps {
  documents: KnowledgeDocument[];
  docCategoryFilter: 'all' | KnowledgeDocCategory;
  onChangeCategoryFilter: (cat: 'all' | KnowledgeDocCategory) => void;
  expandedDocs: Record<string, boolean>;
  onToggleExpandDoc: (docId: string) => void;
  onDeleteDoc: (docId: string, docName: string) => void;
}

const FILTER_OPTIONS: Array<['all' | KnowledgeDocCategory, string]> = [
  ['all', 'Все источники'],
  ['methodology', 'Методички'],
  ['letter', 'Письма и протоколы'],
  ['past_excel_project', 'Excel-проекты'],
  ['benchmark', 'Нормативы'],
];

export const DocumentsTab: React.FC<DocumentsTabProps> = ({
  documents,
  docCategoryFilter,
  onChangeCategoryFilter,
  expandedDocs,
  onToggleExpandDoc,
  onDeleteDoc,
}) => {
  return (
    <div className="space-y-3">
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

      <div className="space-y-2.5">
        {documents.map((doc) => {
          const isOpen = expandedDocs[doc.id] ?? false;
          return (
            <div
              key={doc.id}
              className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2"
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
                    <div className="flex items-center gap-2 flex-wrap">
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
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {CATEGORY_LABELS[doc.category]}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {doc.chunkCount} чанков RAG · +{doc.extractedRelationsCount} связей
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{doc.summary}</p>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-slate-400 font-mono">
                    {doc.uploadedAt}
                  </span>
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

              {isOpen && doc.previewChunks && doc.previewChunks.length > 0 && (
                <div className="pl-6 pt-2 border-t border-slate-100 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Проиндексированные фрагменты (RAG Chunks)
                  </div>
                  {doc.previewChunks.map((ch) => (
                    <div
                      key={ch.id}
                      className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-md text-xs space-y-1"
                    >
                      <div className="font-semibold text-slate-800">{ch.sectionTitle}</div>
                      <div className="text-slate-600 leading-relaxed whitespace-pre-wrap">
                        {ch.text}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
