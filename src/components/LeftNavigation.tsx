import React from 'react';
import {
  FileText,
  SlidersHorizontal,
  Layers,
  TrendingUp,
  Upload,
  GitBranch,
  BarChart3,
  Network,
  BookOpen,
} from 'lucide-react';
import { FinancialProject } from '../../shared/contracts/model';

export type NavSectionKey = 'all' | 'parameters' | 'capex' | 'opex' | 'cashflow';
export type CenterViewMode = 'table' | 'graph' | 'dashboard' | 'knowledge';

interface LeftNavigationProps {
  project: FinancialProject;
  activeSection: NavSectionKey;
  onSelectSection: (section: NavSectionKey) => void;
  centerView: CenterViewMode;
  onSelectCenterView: (mode: CenterViewMode) => void;
  activeScenarioId: string;
  onSelectScenario: (id: string) => void;
  onOpenDocument: (docId: string) => void;
  onOpenUploadModal: () => void;
  pendingDiffCount: number;
}

export const LeftNavigation: React.FC<LeftNavigationProps> = ({
  project,
  activeSection,
  onSelectSection,
  centerView,
  onSelectCenterView,
  activeScenarioId,
  onSelectScenario,
  onOpenDocument,
  onOpenUploadModal,
  pendingDiffCount,
}) => {
  const handleLayerClick = (section: NavSectionKey) => {
    onSelectSection(section);
    if (centerView !== 'table') {
      onSelectCenterView('table');
    }
  };

  return (
    <aside className="w-[244px] shrink-0 bg-slate-50 border-r border-slate-200 flex flex-col overflow-y-auto select-none">
      {/* Section 1: Source Documents (Layer 0) */}
      <div className="px-3 pt-4 pb-3 border-b border-slate-200/80">
        <div className="flex items-center justify-between mb-2 px-1.5">
          <span className="text-xs font-semibold text-slate-500">1. Исходные документы</span>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {project.documents.length}
          </span>
        </div>

        <div className="space-y-0.5">
          {project.documents.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => onOpenDocument(doc.id)}
              className="w-full flex items-center gap-2 px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-200/60 hover:text-slate-900 rounded-md transition-colors cursor-pointer"
              title={doc.summary}
            >
              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{doc.name}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenUploadModal}
          className="mt-2 w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-200 rounded-md transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 shrink-0" />
          <span>Загрузить смету / КП</span>
        </button>
      </div>

      {/* Section 2–4: Model Architecture Layers */}
      <div className="px-3 py-3 border-b border-slate-200/80 space-y-3">
        <div>
          <div className="px-1.5 mb-1.5 text-xs font-semibold text-slate-500">
            2. Слои модели
          </div>
          <nav className="space-y-0.5">
            <button
              type="button"
              onClick={() => handleLayerClick('all')}
              className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'table' && activeSection === 'all'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <Layers className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>Вся модель (сводно)</span>
              </span>
              {pendingDiffCount > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-violet-700 font-semibold">
                  +{pendingDiffCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleLayerClick('parameters')}
              className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'table' && activeSection === 'parameters'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Параметры проекта</span>
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {project.parameters.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleLayerClick('capex')}
              className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'table' && activeSection === 'capex'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <span className="w-3.5 text-center font-mono text-[10px] font-semibold text-slate-500">
                  C
                </span>
                <span>Реестр CAPEX</span>
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {project.capex.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleLayerClick('opex')}
              className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'table' && activeSection === 'opex'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <span className="w-3.5 text-center font-mono text-[10px] font-semibold text-emerald-700">
                  O
                </span>
                <span>Реестр OPEX</span>
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {project.opex.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleLayerClick('cashflow')}
              className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'table' && activeSection === 'cashflow'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <TrendingUp className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                <span>CashFlow (БДДС)</span>
              </span>
            </button>
          </nav>
        </div>

        {/* Analytics Views */}
        <div>
          <div className="px-1.5 mb-1.5 text-xs font-semibold text-slate-500">
            3. Аналитика
          </div>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => onSelectCenterView('graph')}
              className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'graph'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <Network className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Граф драйверов</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectCenterView('dashboard')}
              className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'dashboard'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Сценарии и дашборд</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectCenterView('knowledge')}
              className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                centerView === 'knowledge'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                  : 'text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>База знаний и Онтология</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scenarios List */}
      <div className="px-3 py-3 flex-1">
        <div className="px-1.5 mb-1.5 text-xs font-semibold text-slate-500">
          4. Сценарии
        </div>
        <div className="space-y-0.5">
          {project.scenarios.map((s) => {
            const active = s.id === activeScenarioId;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectScenario(s.id)}
                className={`w-full text-left px-2 py-1.5 rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-800 font-medium'
                    : 'text-slate-700 hover:bg-slate-200/50'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs">
                  <GitBranch className="w-3 h-3 shrink-0 opacity-70" />
                  <span className="truncate">{s.name}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quiet Color Legend (Investment Banking Standard) */}
      <div className="px-4 py-3 border-t border-slate-200/80 text-[11px] text-slate-500 space-y-1">
        <div className="font-medium text-slate-600 mb-1">Кодировка ячеек</div>
        <div className="flex items-center justify-between">
          <span className="text-blue-700 font-mono font-medium">120,0</span>
          <span>Ручной ввод</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-900 font-mono font-medium">120,0</span>
          <span>Формула листа</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-emerald-700 font-mono font-medium">120,0</span>
          <span>Связь со слоем</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="px-1 bg-violet-100 text-violet-800 font-mono font-medium rounded-xs">
            120,0
          </span>
          <span>Предложено ИИ</span>
        </div>
      </div>
    </aside>
  );
};
