import React, { useState } from 'react';
import { X, FolderPlus, FileText, Download, Upload, Check } from 'lucide-react';
import {
  DEMO_DOCUMENTS,
  DemoDocumentTemplate,
  downloadDemoDocumentFile,
} from '../data/demoDocuments';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateProject: (
    name: string,
    industry: string,
    nextAction: 'empty' | 'upload' | DemoDocumentTemplate
  ) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  onClose,
  onCreateProject,
}) => {
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [selectedDemoId, setSelectedDemoId] = useState<string | null>(null);

  if (!isOpen) return null;

  const selectedDemo =
    DEMO_DOCUMENTS.find((d) => d.id === selectedDemoId) ?? null;

  const resetAndClose = () => {
    setName('');
    setIndustry('');
    setSelectedDemoId(null);
    onClose();
  };

  const handleToggleDemo = (doc: DemoDocumentTemplate) => {
    if (selectedDemoId === doc.id) {
      setSelectedDemoId(null);
      return;
    }
    setSelectedDemoId(doc.id);
    // Auto-fill clean name/industry if the user hasn't typed custom values yet or if switching presets
    const isPrevDemoName =
      !name.trim() ||
      DEMO_DOCUMENTS.some(
        (d) => d.title.replace(/^[^:]+:\s*/, '') === name.trim()
      );
    const isPrevDemoIndustry =
      !industry.trim() ||
      DEMO_DOCUMENTS.some((d) => d.industry === industry.trim());

    if (isPrevDemoName) {
      setName(doc.title.replace(/^[^:]+:\s*/, ''));
    }
    if (isPrevDemoIndustry) {
      setIndustry(doc.industry);
    }
  };

  const handleCreateEmpty = () => {
    const finalName = name.trim() || 'Новый инвестиционный проект';
    const finalIndustry = industry.trim() || 'Проектное финансирование';
    onCreateProject(finalName, finalIndustry, 'empty');
    resetAndClose();
  };

  const handleCreateAndUpload = () => {
    const finalName = name.trim() || 'Новый инвестиционный проект';
    const finalIndustry = industry.trim() || 'Проектное финансирование';
    onCreateProject(
      finalName,
      finalIndustry,
      selectedDemo ? selectedDemo : 'upload'
    );
    resetAndClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl max-h-[88vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <FolderPlus className="w-4 h-4 text-blue-700 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Новый проект финансовой модели
              </h2>
              <p className="text-xs text-slate-500">
                Создайте пустую модель и заполните её из ТЭО, сметы или готового демо-документа
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Название проекта
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например: Тепличный агрокомплекс «Юг»"
                autoFocus
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Отрасль
              </label>
              <input
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="Например: Агропромышленный комплекс"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Demo documents gallery */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Демо-документы для загрузки в проект (опционально)
              </span>
              <span className="text-[11px] text-slate-500">
                Выберите для автозагрузки или скачайте как .txt
              </span>
            </div>

            <div className="space-y-2">
              {DEMO_DOCUMENTS.map((doc) => {
                const isSelected = selectedDemoId === doc.id;
                return (
                  <div
                    key={doc.id}
                    className={`p-3 rounded-lg border transition-colors flex items-start justify-between gap-3 ${
                      isSelected
                        ? 'bg-blue-50/50 border-blue-500'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleDemo(doc)}
                      className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-blue-700 border-blue-700 text-white'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-slate-900">
                            {doc.title}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {doc.fileName}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                          {doc.description}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadDemoDocumentFile(doc)}
                      title={`Скачать ${doc.fileName}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>.txt</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>
              {selectedDemo
                ? `Будет открыт разбор: ${selectedDemo.fileName}`
                : 'Модель создаётся с чистым слоем параметров, CAPEX и OPEX'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateEmpty}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Создать пустой проект
            </button>
            <button
              type="button"
              onClick={handleCreateAndUpload}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {selectedDemo
                  ? 'Создать и загрузить демо'
                  : 'Создать и загрузить файл'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
