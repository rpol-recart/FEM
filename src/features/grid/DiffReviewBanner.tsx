import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react';
import type {
  ComputedModelResult,
  DiffKpiImpact,
  FinancialProject,
  ProposedChange,
} from '../../../shared/contracts/model';
import { ParamMeta, ReadableFormula } from '../../components/FormulaDisplay';
import {
  buildDiffPreviewDetail,
  formatImpactBadges,
} from '../../utils/diffSummary';

interface DiffReviewBannerProps {
  activePending: ProposedChange[];
  project: FinancialProject;
  computed: ComputedModelResult;
  activeScenarioId: string;
  diffImpacts?: Record<string, DiffKpiImpact | null>;
  paramNamesMap: Record<string, string>;
  paramMetaMap: Record<string, ParamMeta>;
  onAcceptDiff: (diffId: string) => void;
  onRejectDiff: (diffId: string) => void;
  onAcceptAllDiffs: () => void;
  onRejectAllDiffs: () => void;
}

export const DiffReviewBanner: React.FC<DiffReviewBannerProps> = ({
  activePending,
  project,
  computed,
  activeScenarioId,
  diffImpacts,
  paramNamesMap,
  paramMetaMap,
  onAcceptDiff,
  onRejectDiff,
  onAcceptAllDiffs,
  onRejectAllDiffs,
}) => {
  const [diffDetailsOpen, setDiffDetailsOpen] = useState<boolean>(true);

  if (activePending.length === 0) return null;

  return (
    <div className="bg-violet-50 border-b border-violet-200 shrink-0">
      <div className="px-4 py-2 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setDiffDetailsOpen((v) => !v)}
          className="flex items-center gap-2 text-xs text-violet-950 min-w-0 cursor-pointer text-left"
        >
          {diffDetailsOpen ? (
            <ChevronDown className="w-4 h-4 text-violet-600 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-violet-600 shrink-0" />
          )}
          <span className="font-semibold whitespace-nowrap">
            Проверка правок ИИ в Diff ({activePending.length})
          </span>
          <span className="text-violet-400" aria-hidden="true">
            ·
          </span>
          <span className="truncate text-violet-800">
            {activePending.map((d) => d.title).join('; ')}
          </span>
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDiffDetailsOpen((v) => !v)}
            className="px-2 py-1 text-xs font-medium text-violet-800 hover:bg-violet-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            {diffDetailsOpen ? 'Скрыть детали' : 'Показать изменения'}
          </button>
          <button
            type="button"
            onClick={onAcceptAllDiffs}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Принять всё</span>
          </button>
          <button
            type="button"
            onClick={onRejectAllDiffs}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Отклонить</span>
          </button>
        </div>
      </div>

      {diffDetailsOpen && (
        <div className="px-4 pb-3 pt-0.5 space-y-2 max-h-56 overflow-y-auto">
          {activePending.map((diff) => {
            const detail = buildDiffPreviewDetail(
              diff,
              project,
              computed,
              activeScenarioId,
              diffImpacts
            );
            const badges = formatImpactBadges(detail.kpiImpact);
            return (
              <div
                key={diff.id}
                className="p-2.5 bg-white border border-violet-200/90 rounded-lg flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-violet-800 bg-violet-100 px-1.5 py-0.5 rounded-xs">
                      {detail.sectionLabel}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {diff.title}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{detail.targetLabel}</span>
                    {badges.map((b, i) => (
                      <span
                        key={i}
                        className={`px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-xs border ${
                          b.positive
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {b.label}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px]">
                    {detail.isFormulaDiff ? (
                      <>
                        {detail.beforeFormula ? (
                          <div className="px-2 py-1.5 bg-red-50/90 border border-red-200/80 rounded text-red-900 space-y-0.5">
                            <div className="font-sans font-semibold text-[10px] text-red-700">
                              Было:
                            </div>
                            <ReadableFormula
                              formula={detail.beforeFormula}
                              paramNames={paramNamesMap}
                              paramMeta={paramMetaMap}
                              tone="before"
                              allowRawToggle
                            />
                          </div>
                        ) : (
                          <div className="px-2 py-1.5 bg-slate-50 border border-slate-200/80 rounded text-slate-500 font-sans text-[11px] flex items-center">
                            Новая позиция в модели ({detail.fieldLabel})
                          </div>
                        )}
                        <div className="px-2 py-1.5 bg-emerald-50/90 border border-emerald-200/80 rounded text-emerald-950 space-y-1">
                          <div className="font-sans font-semibold text-[10px] text-emerald-700">
                            {detail.isNewItem ? 'Добавить формулу:' : 'Станет:'}
                          </div>
                          {detail.afterVolumeFormula && (
                            <div className="space-y-0.5">
                              <span className="text-[10px] text-slate-500">
                                Объем выпуска:
                              </span>{' '}
                              <ReadableFormula
                                formula={detail.afterVolumeFormula}
                                paramNames={paramNamesMap}
                                paramMeta={paramMetaMap}
                                tone="after"
                              />
                            </div>
                          )}
                          {detail.afterFormula && (
                            <ReadableFormula
                              formula={detail.afterFormula}
                              paramNames={paramNamesMap}
                              paramMeta={paramMetaMap}
                              tone="after"
                              allowRawToggle
                            />
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        {detail.beforeText ? (
                          <div className="px-2 py-1 bg-red-50/90 border border-red-200/80 rounded text-red-900 font-mono break-words">
                            <span className="font-sans font-semibold text-[10px] text-red-700 mr-1.5">
                              Было:
                            </span>
                            {detail.beforeText}
                          </div>
                        ) : (
                          <div className="px-2 py-1 bg-slate-50 border border-slate-200/80 rounded text-slate-500 font-sans text-[11px]">
                            Новая позиция в модели ({detail.fieldLabel})
                          </div>
                        )}
                        <div className="px-2 py-1 bg-emerald-50/90 border border-emerald-200/80 rounded text-emerald-950 font-mono break-words">
                          <span className="font-sans font-semibold text-[10px] text-emerald-700 mr-1.5">
                            {detail.isNewItem ? 'Добавить:' : 'Станет:'}
                          </span>
                          {detail.afterText}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRejectDiff(diff.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-md cursor-pointer transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Отклонить</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAcceptDiff(diff.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Применить</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
