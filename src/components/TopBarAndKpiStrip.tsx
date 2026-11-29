import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronDown,
  Download,
  PanelRightClose,
  PanelRightOpen,
  Loader2,
  FolderKanban,
  GitBranch,
  Plus,
} from 'lucide-react';
import { FinancialProject, ModelKPIs } from '../../shared/contracts/model';
import { formatDeltaRu, formatNumberRu } from '../utils/formatters';

interface TopBarAndKpiStripProps {
  projects: FinancialProject[];
  activeProject: FinancialProject;
  onSelectProject: (id: string) => void;
  onOpenNewProjectModal: () => void;
  activeScenarioId: string;
  onSelectScenario: (id: string) => void;
  kpis: ModelKPIs;
  baselineKpis: ModelKPIs;
  deltaContextLabel: string | null; // e.g. 'vs Базовый' or 'Предпросмотр правок ИИ'
  onExportExcel: () => void;
  isExporting: boolean;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
}

export const TopBarAndKpiStrip: React.FC<TopBarAndKpiStripProps> = ({
  projects,
  activeProject,
  onSelectProject,
  onOpenNewProjectModal,
  activeScenarioId,
  onSelectScenario,
  kpis,
  baselineKpis,
  deltaContextLabel,
  onExportExcel,
  isExporting,
  rightPanelOpen,
  onToggleRightPanel,
}) => {
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [scenarioMenuOpen, setScenarioMenuOpen] = useState(false);
  const projRef = useRef<HTMLDivElement>(null);
  const scenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (projRef.current && !projRef.current.contains(e.target as Node)) {
        setProjectMenuOpen(false);
      }
      if (scenRef.current && !scenRef.current.contains(e.target as Node)) {
        setScenarioMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeScenario =
    activeProject.scenarios.find((s) => s.id === activeScenarioId) ??
    activeProject.scenarios[0];

  const showDelta = Boolean(deltaContextLabel);
  const npvDelta = kpis.npv - baselineKpis.npv;
  const irrDelta =
    kpis.irr !== null && baselineKpis.irr !== null ? kpis.irr - baselineKpis.irr : null;
  const cashGapDelta = kpis.minCashBalance - baselineKpis.minCashBalance;
  const capexDelta = kpis.totalCapex - baselineKpis.totalCapex;

  return (
    <div className="shrink-0 bg-white border-b border-slate-200 z-20">
      {/* Top Bar: Clean 3-zone structure */}
      <header className="h-12 px-4 flex items-center justify-between gap-6 border-b border-slate-200/80">
        {/* Zone 1: Brand + Context Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            ФЭМ Лаб
          </span>
          <span className="text-slate-300 select-none" aria-hidden="true">
            /
          </span>

          {/* Project Switcher */}
          <div className="relative" ref={projRef}>
            <button
              type="button"
              onClick={() => setProjectMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 px-2 py-1 text-sm font-medium text-slate-800 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap max-w-[260px]"
            >
              <FolderKanban className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="truncate">{activeProject.name}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
            {projectMenuOpen && (
              <div className="absolute left-0 top-full mt-1 w-72 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-50">
                <div className="px-3 py-1.5 text-xs font-medium text-slate-400">
                  Проекты моделей
                </div>
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(p.id);
                      setProjectMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 text-sm hover:bg-slate-50 transition-colors flex flex-col cursor-pointer ${
                      p.id === activeProject.id ? 'bg-blue-50/60 text-blue-800' : 'text-slate-800'
                    }`}
                  >
                    <span className="font-medium truncate">{p.name}</span>
                    <span className="text-xs text-slate-500">{p.industry}</span>
                  </button>
                ))}
                <div className="border-t border-slate-100 mt-1 pt-1 px-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      onOpenNewProjectModal();
                    }}
                    className="w-full flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Создать новый проект</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenNewProjectModal}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50/80 hover:bg-blue-100 border border-blue-200/80 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Новый проект</span>
          </button>

          <span className="text-slate-300 select-none hidden sm:inline" aria-hidden="true">
            /
          </span>

          {/* Scenario Switcher */}
          <div className="relative hidden sm:block" ref={scenRef}>
            <button
              type="button"
              onClick={() => setScenarioMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Сценарий: {activeScenario.name}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
            {scenarioMenuOpen && (
              <div className="absolute left-0 top-full mt-1 w-72 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-50">
                <div className="px-3 py-1.5 text-xs font-medium text-slate-400">
                  Сценарии расчета
                </div>
                {activeProject.scenarios.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onSelectScenario(s.id);
                      setScenarioMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 text-sm hover:bg-slate-50 transition-colors flex flex-col ${
                      s.id === activeScenarioId ? 'bg-blue-50/60 text-blue-800' : 'text-slate-800'
                    }`}
                  >
                    <span className="font-medium">{s.name}</span>
                    <span className="text-xs text-slate-500 line-clamp-2">{s.description}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Zone 3: Primary Action + Copilot Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportExcel}
            disabled={isExporting}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Экспорт Excel</span>
          </button>

          <button
            type="button"
            onClick={onToggleRightPanel}
            title={rightPanelOpen ? 'Свернуть панель ассистента' : 'Открыть панель ассистента'}
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
          >
            {rightPanelOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* Sticky Live KPI Strip (always visible across all layers & views) */}
      <div className="px-4 py-2 bg-slate-50/90 flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center divide-x divide-slate-200 min-w-max">
          {/* NPV */}
          <div className="pr-5 flex items-baseline gap-2">
            <span className="text-xs text-slate-500 font-medium">NPV</span>
            <span
              className={`text-sm font-semibold font-mono tabular-nums ${
                kpis.npv < 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {formatNumberRu(kpis.npv, 1)} млн ₽
            </span>
            {showDelta && Math.abs(npvDelta) >= 0.05 && (
              <span
                className={`text-xs font-mono tabular-nums font-medium ${
                  npvDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatDeltaRu(npvDelta, 1, ' млн')}
              </span>
            )}
          </div>

          {/* IRR */}
          <div className="px-5 flex items-baseline gap-2">
            <span className="text-xs text-slate-500 font-medium">IRR</span>
            <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
              {kpis.irr !== null ? `${formatNumberRu(kpis.irr, 1)}%` : 'н/д'}
            </span>
            {showDelta && irrDelta !== null && Math.abs(irrDelta) >= 0.05 && (
              <span
                className={`text-xs font-mono tabular-nums font-medium ${
                  irrDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatDeltaRu(irrDelta, 1, ' п.п.')}
              </span>
            )}
          </div>

          {/* Payback */}
          <div className="px-5 flex items-baseline gap-2">
            <span className="text-xs text-slate-500 font-medium">Окупаемость</span>
            <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
              {kpis.paybackQuarters !== null
                ? `${formatNumberRu(kpis.paybackQuarters, 1)} кв.`
                : '> 8 кв.'}
            </span>
          </div>

          {/* Cash Gap / Min Cash */}
          <div className="px-5 flex items-baseline gap-2">
            <span className="text-xs text-slate-500 font-medium">Мин. остаток ДС</span>
            <span
              className={`text-sm font-semibold font-mono tabular-nums ${
                kpis.minCashBalance < 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {formatNumberRu(kpis.minCashBalance, 1)} млн ₽
            </span>
            {kpis.minCashQuarter && kpis.minCashBalance < 0 && (
              <span className="text-xs text-slate-500">в {kpis.minCashQuarter}</span>
            )}
            {showDelta && Math.abs(cashGapDelta) >= 0.05 && (
              <span
                className={`text-xs font-mono tabular-nums font-medium ${
                  cashGapDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatDeltaRu(cashGapDelta, 1)}
              </span>
            )}
          </div>

          {/* Total CAPEX */}
          <div className="px-5 flex items-baseline gap-2">
            <span className="text-xs text-slate-500 font-medium">CAPEX</span>
            <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
              {formatNumberRu(kpis.totalCapex, 1)} млн ₽
            </span>
            {showDelta && Math.abs(capexDelta) >= 0.05 && (
              <span
                className={`text-xs font-mono tabular-nums font-medium ${
                  capexDelta < 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatDeltaRu(capexDelta, 1)}
              </span>
            )}
          </div>

          {/* Avg EBITDA Margin */}
          <div className="pl-5 flex items-baseline gap-2">
            <span className="text-xs text-slate-500 font-medium">EBITDA</span>
            <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
              {formatNumberRu(kpis.avgEbitdaMargin, 1)}%
            </span>
          </div>
        </div>

        {deltaContextLabel && (
          <div className="text-xs font-medium text-blue-700 whitespace-nowrap shrink-0">
            Дельта: {deltaContextLabel}
          </div>
        )}
      </div>
    </div>
  );
};
